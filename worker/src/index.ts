import {
  buildLiveWsUrl,
  evaluateApproach,
  generateAutopsyScorecard,
  getEvalModel,
  getLiveModel,
  getToolModel,
  mintEphemeralToken,
} from './gemini';
import { getProblemById, PROBLEMS } from './problems';
import {
  buildInterviewerSystemPrompt,
  EVALUATE_APPROACH_TOOL_DECLARATION,
} from './prompts';
import {
  completeSessionRecord,
  createSessionRecord,
  createSignedRecordingUploadUrl,
  getQuotaStatus,
  incrementDailyUsage,
  listUserCompletedSessions,
  logToolEvent,
  resolveAuthenticatedUser,
} from './supabase';
import type {
  ClientPlatform,
  EndSessionRequest,
  Env,
  StartSessionRequest,
  StartSessionResponse,
  ToolRequest,
} from './types';

const BASE_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Content-Encoding, X-Judge-Code, Authorization',
  'Access-Control-Max-Age': '86400',
};

async function parseJsonBody<T>(request: Request): Promise<T> {
  const encoding = (request.headers.get('Content-Encoding') || '').toLowerCase();
  if (encoding.includes('gzip') && request.body) {
    const decompressed = request.body.pipeThrough(new DecompressionStream('gzip'));
    const text = await new Response(decompressed).text();
    return JSON.parse(text) as T;
  }
  return (await request.json()) as T;
}

function isAllowedOrigin(origin: string, env: Env): boolean {
  if (
    origin === 'https://vocl-demo.pages.dev' ||
    origin === 'http://localhost:5173' ||
    origin === 'http://127.0.0.1:5173'
  ) {
    return true;
  }

  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.pages.dev')) {
      return true;
    }
  } catch {
    return false;
  }

  const configured = env.CORS_ORIGIN?.trim();
  if (!configured || configured === '*') {
    return true;
  }

  const allowedList = configured
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return allowedList.includes(origin);
}

function getCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin')?.trim() || '';
  const configured = env.CORS_ORIGIN?.trim();

  if (origin && isAllowedOrigin(origin, env)) {
    return {
      ...BASE_CORS_HEADERS,
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
    };
  }

  return {
    ...BASE_CORS_HEADERS,
    'Access-Control-Allow-Origin': configured && configured !== '*' ? configured.split(',')[0].trim() : '*',
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Record<string, string>,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders,
      ...extraHeaders,
    },
  });
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function timingSafeEquals(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const viewA = new Uint8Array(hashA);
  const viewB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < viewA.length; i++) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

function getClientIp(request: Request): string {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    '127.0.0.1'
  );
}

async function handleStartSession(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  corsHeaders: Record<string, string>
): Promise<Response> {
  let body: StartSessionRequest;
  try {
    body = (await request.json()) as StartSessionRequest;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400, corsHeaders);
  }

  const problem = getProblemById(body.problemId);
  if (!problem) {
    return jsonResponse({ error: `Unknown problemId: ${body.problemId}` }, 404, corsHeaders);
  }

  const platform: ClientPlatform =
    body.platform === 'android' ? 'android' : 'web';

  const url = new URL(request.url);
  const providedJudgeCode =
    body.judgeCode?.trim() ||
    request.headers.get('X-Judge-Code')?.trim() ||
    url.searchParams.get('judge')?.trim() ||
    '';

  const expectedJudgeCode = env.JUDGE_BYPASS_CODE?.trim() || '';
  const isJudgeBypass =
    Boolean(providedJudgeCode) &&
    Boolean(expectedJudgeCode) &&
    (await timingSafeEquals(providedJudgeCode, expectedJudgeCode));

  const clientIpHash = await sha256Hex(getClientIp(request));

  // Resolve optional Supabase JWT and check per-account 15-minute daily quota
  const authUser = await resolveAuthenticatedUser(
    env,
    request.headers.get('Authorization')
  );
  const quota = await getQuotaStatus(env, {
    userId: authUser?.userId ?? null,
    ipHash: clientIpHash,
    forceUnlimited: isJudgeBypass,
  });

  if (!quota.isUnlimited && (quota.remainingSeconds ?? 0) <= 0) {
    return jsonResponse(
      {
        error: 'daily_limit_reached',
        message:
          "You've used your 10 minutes of free drills today. Your quota resets tomorrow.",
        quota,
      },
      429,
      corsHeaders,
      { 'Cache-Control': 'no-store' }
    );
  }

  const sessionId = crypto.randomUUID();
  const shortSessionId = sessionId.slice(0, 8);
  const dateFolder = new Date().toISOString().slice(0, 10);
  const safeProblemId = problem.id.replace(/[^a-zA-Z0-9_-]/g, '-');
  const ext = platform === 'android' ? 'ogg' : 'webm';
  const objectKey = `${dateFolder}/${platform}_${safeProblemId}_${shortSessionId}.${ext}`;
  const audioPath = `recordings/${objectKey}`;
  const liveModel = getLiveModel(env);

  const sanitizeError = (err: unknown): string => {
    let msg = err instanceof Error ? err.message : String(err);
    const secrets = [env.GEMINI_API_KEY, env.SUPABASE_SERVICE_ROLE_KEY];
    for (const secret of secrets) {
      const s = secret?.trim();
      if (s && s.length > 6) {
        msg = msg.split(s).join('[REDACTED]');
      }
    }
    return msg;
  };

  let signedUpload: { uploadUrl: string; uploadToken: string };
  let ephemeralToken: string;
  try {
    [signedUpload, ephemeralToken] = await Promise.all([
      createSignedRecordingUploadUrl(env, objectKey).catch((err) => {
        throw new Error(`[supabase_signed_url] ${sanitizeError(err)}`);
      }),
      mintEphemeralToken(env).catch((err) => {
        throw new Error(`[gemini_ephemeral_token] ${sanitizeError(err)}`);
      }),
    ]);
  } catch (err) {
    const detail = sanitizeError(err);
    const step = detail.startsWith('[supabase_signed_url]')
      ? 'supabase_signed_url'
      : 'gemini_ephemeral_token';
    console.error(`[${step}] failed:`, detail);
    return jsonResponse(
      { step, error: detail },
      502,
      corsHeaders,
      { 'Cache-Control': 'no-store' }
    );
  }

  // Non-blocking DB insert so session start never waits on Supabase Postgres
  ctx.waitUntil(
    createSessionRecord(env, {
      id: sessionId,
      userId: authUser?.userId ?? null,
      problemId: problem.id,
      platform,
      clientIpHash,
      judgeTag: isJudgeBypass ? 'judge' : null,
      audioStoragePath: audioPath,
    }).catch((err) => {
      console.error('[supabase_insert] background error:', sanitizeError(err));
    })
  );

  const payload: StartSessionResponse = {
    sessionId,
    problem,
    ephemeralToken,
    liveModel,
    wsUrl: buildLiveWsUrl(ephemeralToken),
    systemInstruction: buildInterviewerSystemPrompt(problem),
    toolDeclarations: [EVALUATE_APPROACH_TOOL_DECLARATION],
    uploadUrl: signedUpload.uploadUrl,
    uploadToken: signedUpload.uploadToken,
    audioPath,
    quota,
  };

  return jsonResponse(payload, 200, corsHeaders, { 'Cache-Control': 'no-store' });
}

async function handleToolCall(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  corsHeaders: Record<string, string>
): Promise<Response> {
  let body: ToolRequest;
  try {
    body = await parseJsonBody<ToolRequest>(request);
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400, corsHeaders);
  }

  if (!body.sessionId || !body.problemId || !body.toolName) {
    return jsonResponse(
      { error: 'sessionId, problemId, and toolName are required' },
      400,
      corsHeaders
    );
  }

  const problem = getProblemById(body.problemId);
  if (!problem) {
    return jsonResponse({ error: `Unknown problemId: ${body.problemId}` }, 404, corsHeaders);
  }

  if (body.toolName !== 'evaluate_approach') {
    return jsonResponse({ error: `Unsupported tool: ${body.toolName}` }, 400, corsHeaders);
  }

  const startedAt = Date.now();
  const verdict = await evaluateApproach(env, problem, {
    candidateSummary: String(body.args?.candidateSummary || ''),
    claimedTimeComplexity: body.args?.claimedTimeComplexity
      ? String(body.args.claimedTimeComplexity)
      : undefined,
    claimedSpaceComplexity: body.args?.claimedSpaceComplexity
      ? String(body.args.claimedSpaceComplexity)
      : undefined,
    mentionedEdgeCases: Array.isArray(body.args?.mentionedEdgeCases)
      ? body.args.mentionedEdgeCases.map(String)
      : undefined,
    hintRequested: Boolean(body.args?.hintRequested),
  });
  const latencyMs = Date.now() - startedAt;

  ctx.waitUntil(
    logToolEvent(env, {
      sessionId: body.sessionId,
      toolName: body.toolName,
      payload: body.args ?? {},
      verdict,
      latencyMs,
    })
  );

  return jsonResponse(verdict, 200, corsHeaders, { 'Cache-Control': 'no-store' });
}

async function handleEndSession(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  corsHeaders: Record<string, string>
): Promise<Response> {
  let body: EndSessionRequest;
  try {
    body = await parseJsonBody<EndSessionRequest>(request);
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400, corsHeaders);
  }

  if (!body.sessionId || !body.problemId) {
    return jsonResponse({ error: 'sessionId and problemId are required' }, 400, corsHeaders);
  }

  const problem = getProblemById(body.problemId);
  if (!problem) {
    return jsonResponse({ error: `Unknown problemId: ${body.problemId}` }, 404, corsHeaders);
  }

  const durationSec = Math.max(0, Math.round(Number(body.durationSec) || 0));
  const transcript = Array.isArray(body.transcript)
    ? body.transcript
        .map((turn) => ({
          role: turn.role === 'user' ? ('user' as const) : ('model' as const),
          text: String(turn.text || '').replace(/\s+/g, ' ').trim(),
          timestampMs: Number(turn.timestampMs) || Date.now(),
        }))
        .filter((turn) => turn.text.length > 0)
    : [];
  const { scorecard, gradingError } = await generateAutopsyScorecard(
    env,
    problem,
    transcript,
    durationSec
  );

  const telemetry: Record<string, unknown> = {
    ...(body.clientTelemetry ?? {}),
    audioUploaded: Boolean(body.audioUploaded),
    transcriptTurns: transcript.length,
    evalModel: getEvalModel(env),
  };
  if (gradingError) {
    telemetry.grading_error = gradingError;
  }

  const [authUser, clientIpHash] = await Promise.all([
    resolveAuthenticatedUser(env, request.headers.get('Authorization')),
    sha256Hex(getClientIp(request)),
  ]);

  ctx.waitUntil(
    Promise.all([
      completeSessionRecord(env, {
        sessionId: body.sessionId,
        durationSec,
        transcript,
        scorecard,
        audioStoragePath: body.audioUploaded ? null : '',
        telemetry,
      }),
      incrementDailyUsage(env, {
        userId: authUser?.userId ?? null,
        ipHash: clientIpHash,
        deltaSeconds: durationSec,
      }),
    ])
  );

  return jsonResponse(scorecard, 200, corsHeaders, { 'Cache-Control': 'no-store' });
}

async function handleGetSessions(
  request: Request,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const authUser = await resolveAuthenticatedUser(
    env,
    request.headers.get('Authorization')
  );
  if (!authUser) {
    return jsonResponse(
      { error: 'unauthorized', message: 'Valid Supabase Auth token required.' },
      401,
      corsHeaders,
      { 'Cache-Control': 'no-store' }
    );
  }

  try {
    const rows = await listUserCompletedSessions(env, authUser.userId);
    const sessions = rows
      .filter((row) => row.scorecard !== null)
      .map((row) => {
        const problem = getProblemById(row.problem_id) ?? {
          id: row.problem_id,
          title: row.problem_id,
          category: 'DSA' as const,
          difficulty: 'Medium' as const,
          estimatedMinutes: 15,
          tags: [],
          prompt: '',
          constraints: [],
          optimalComplexity: '',
          expectedEdgeCases: [],
          socraticHints: [],
        };
        return {
          id: row.id,
          problem,
          scorecard: row.scorecard,
          durationSec: Math.max(0, row.duration_sec ?? 0),
          completedAt: row.ended_at || row.created_at,
          transcript: Array.isArray(row.transcript) ? row.transcript : [],
          audioUploaded: Boolean(row.audio_storage_path),
        };
      });

    return jsonResponse({ sessions }, 200, corsHeaders, {
      'Cache-Control': 'no-store',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return jsonResponse(
      { error: 'sessions_fetch_failed', message: msg },
      502,
      corsHeaders,
      { 'Cache-Control': 'no-store' }
    );
  }
}

async function handleGetQuota(
  request: Request,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const url = new URL(request.url);
  const providedJudgeCode =
    request.headers.get('X-Judge-Code')?.trim() ||
    url.searchParams.get('judge')?.trim() ||
    '';
  const expectedJudgeCode = env.JUDGE_BYPASS_CODE?.trim() || '';
  const isJudgeBypass =
    Boolean(providedJudgeCode) &&
    Boolean(expectedJudgeCode) &&
    (await timingSafeEquals(providedJudgeCode, expectedJudgeCode));

  const [authUser, clientIpHash] = await Promise.all([
    resolveAuthenticatedUser(env, request.headers.get('Authorization')),
    sha256Hex(getClientIp(request)),
  ]);

  const quota = await getQuotaStatus(env, {
    userId: authUser?.userId ?? null,
    ipHash: clientIpHash,
    forceUnlimited: isJudgeBypass,
  });

  return jsonResponse(quota, 200, corsHeaders, { 'Cache-Control': 'no-store' });
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext
  ): Promise<Response> {
    const corsHeaders = getCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    const { pathname } = url;

    try {
      if (request.method === 'GET' && pathname === '/health') {
        return jsonResponse(
          {
            ok: true,
            liveModel: getLiveModel(env),
            toolModel: getToolModel(env),
            evalModel: getEvalModel(env),
          },
          200,
          corsHeaders
        );
      }

      if (request.method === 'GET' && pathname === '/api/problems') {
        return jsonResponse(PROBLEMS, 200, corsHeaders, {
          'Cache-Control': 'public, max-age=300, s-maxage=300',
          'X-Catalog-Version': 'v3-lc-ordered',
        });
      }

      if (request.method === 'GET' && pathname === '/api/quota') {
        return await handleGetQuota(request, env, corsHeaders);
      }

      if (request.method === 'GET' && pathname === '/api/sessions') {
        return await handleGetSessions(request, env, corsHeaders);
      }

      if (request.method === 'POST' && pathname === '/api/session/start') {
        return await handleStartSession(request, env, ctx, corsHeaders);
      }

      if (request.method === 'POST' && pathname === '/api/tool') {
        return await handleToolCall(request, env, ctx, corsHeaders);
      }

      if (request.method === 'POST' && pathname === '/api/session/end') {
        return await handleEndSession(request, env, ctx, corsHeaders);
      }

      return jsonResponse({ error: 'Not found' }, 404, corsHeaders);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Internal server error';
      console.error(`Unhandled Worker error on ${request.method} ${pathname}:`, err);
      return jsonResponse({ error: message }, 500, corsHeaders, {
        'Cache-Control': 'no-store',
      });
    }
  },
} satisfies ExportedHandler<Env>;
