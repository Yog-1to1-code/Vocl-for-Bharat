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
  fetchAnalyticsEvents,
  getQuotaStatus,
  incrementDailyUsage,
  insertAnalyticsEvents,
  listUserCompletedSessions,
  logToolEvent,
  resolveAuthenticatedUser,
  type StoredAnalyticsEvent,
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
    origin === 'https://vocl-demo-admin.pages.dev' ||
    origin === 'http://localhost:5173' ||
    origin === 'http://127.0.0.1:5173'
  ) {
    return true;
  }

  // Local testing: any http://localhost:<port> / 127.0.0.1:<port> origin.
  try {
    const parsed = new URL(origin);
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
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

// ---------------------------------------------------------------------------
// Web analytics + password-protected admin dashboard
// ---------------------------------------------------------------------------

const ADMIN_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function adminSecret(env: Env): string {
  return env.ADMIN_TOKEN_SECRET?.trim() || env.ADMIN_PASSWORD?.trim() || '';
}

async function signAdminToken(env: Env, expiresAtMs: number): Promise<string> {
  const payload = `v1.${expiresAtMs}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(adminSecret(env)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return `${payload}.${base64UrlEncode(new Uint8Array(sig))}`;
}

async function verifyAdminToken(env: Env, token: string | null): Promise<boolean> {
  if (!token || !adminSecret(env)) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const expiresAtMs = Number(parts[1]);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs < Date.now()) return false;
  try {
    const expected = await signAdminToken(env, expiresAtMs);
    return await timingSafeEquals(expected, token);
  } catch {
    return false;
  }
}

async function requireAdmin(
  request: Request,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response | null> {
  const header = request.headers.get('Authorization') || '';
  const token = header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? null;
  if (await verifyAdminToken(env, token)) return null;
  return jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders, { 'Cache-Control': 'no-store' });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown, max = 512): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

async function handleAnalyticsIngest(
  request: Request,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response> {
  try {
    const body = (await parseJsonBody<unknown>(request).catch(() => null)) as
      | Record<string, unknown>
      | null;
    const rawEvents = Array.isArray(body?.events)
      ? (body.events as unknown[])
      : body
        ? [body]
        : [];
    const events = rawEvents.slice(0, 25);

    const authUser = await resolveAuthenticatedUser(env, request.headers.get('Authorization'));

    const cf = (request as unknown as { cf?: Record<string, unknown> }).cf ?? {};
    const geoInfo: Record<string, unknown> = {
      country: cf.country ?? null,
      city: cf.city ?? null,
      region: cf.region ?? null,
      asn: cf.asn ?? null,
      isp: cf.asOrganization ?? null,
      ip: request.headers.get('CF-Connecting-IP') || getClientIp(request),
    };

    const rows = [];
    for (const raw of events) {
      const evt = asRecord(raw);
      const eventName = asString(evt.event_name || evt.eventName, 128);
      const deviceId = asString(evt.device_id || evt.deviceId, 128);
      const tabSessionId = asString(evt.tab_session_id || evt.tabSessionId, 128);
      if (!eventName || !deviceId || !tabSessionId) continue;
      const metadata = asRecord(evt.metadata);
      rows.push({
        user_id: authUser?.userId ?? (typeof evt.user_id === 'string' ? evt.user_id : null),
        user_email:
          authUser?.email ||
          (eventName === 'login_failed' && typeof metadata.email === 'string'
            ? metadata.email.toLowerCase()
            : typeof evt.user_email === 'string'
              ? evt.user_email.toLowerCase()
              : null),
        device_id: deviceId,
        tab_session_id: tabSessionId,
        event_name: eventName,
        page_path: typeof evt.page_path === 'string' ? evt.page_path.slice(0, 512) : null,
        metadata,
        device_info: asRecord(evt.device_info || evt.deviceInfo),
        geo_info: { ...asRecord(evt.geo_info), ...geoInfo },
      });
    }

    await insertAnalyticsEvents(env, rows);
    return jsonResponse({ ok: true }, 200, corsHeaders, { 'Cache-Control': 'no-store' });
  } catch {
    // Analytics must never break the web app.
    return jsonResponse({ ok: true }, 200, corsHeaders, { 'Cache-Control': 'no-store' });
  }
}

async function handleAdminLogin(
  request: Request,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const expected = env.ADMIN_PASSWORD?.trim();
  if (!expected) {
    return jsonResponse({ error: 'Admin password not configured' }, 503, corsHeaders, {
      'Cache-Control': 'no-store',
    });
  }
  const body = (await parseJsonBody<{ password?: unknown }>(request).catch(() => ({}))) as {
    password?: unknown;
  };
  const provided = typeof body.password === 'string' ? body.password : '';
  if (!provided || !(await timingSafeEquals(provided, expected))) {
    return jsonResponse({ error: 'Invalid password' }, 401, corsHeaders, {
      'Cache-Control': 'no-store',
    });
  }
  const expiresAtMs = Date.now() + ADMIN_TOKEN_TTL_MS;
  const token = await signAdminToken(env, expiresAtMs);
  return jsonResponse(
    { token, expiresAt: new Date(expiresAtMs).toISOString() },
    200,
    corsHeaders,
    { 'Cache-Control': 'no-store' }
  );
}

function countBy<T>(values: T[], keyFn: (v: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) {
    const key = keyFn(v) || 'unknown';
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

function eventDeviceType(e: StoredAnalyticsEvent): string {
  return asString(e.device_info?.device_type, 64) || 'unknown';
}
function eventOs(e: StoredAnalyticsEvent): string {
  return asString(e.device_info?.os, 64) || 'unknown';
}
function eventBrowser(e: StoredAnalyticsEvent): string {
  return asString(e.device_info?.browser, 64) || 'unknown';
}
function eventCountry(e: StoredAnalyticsEvent): string {
  return asString(e.geo_info?.country, 64) || 'unknown';
}

async function handleAdminOverview(
  request: Request,
  env: Env,
  url: URL,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const denied = await requireAdmin(request, env, corsHeaders);
  if (denied) return denied;

  const daysRaw = Number(url.searchParams.get('days') ?? '30');
  const days = Number.isFinite(daysRaw) ? Math.min(365, Math.max(1, Math.round(daysRaw))) : 30;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const events = await fetchAnalyticsEvents(env, { limit: 10000, sinceIso: since.toISOString() });

  const now = Date.now();
  const emails = new Set<string>();
  const anonDevices = new Set<string>();
  const active24 = new Set<string>();
  const active7 = new Set<string>();
  let totalLogins = 0;
  let drillsStarted = 0;
  let drillsCompleted = 0;

  interface UserSummary {
    email: string;
    user_id: string | null;
    login_count: number;
    event_count: number;
    devices: Set<string>;
    last_seen: string;
    first_seen: string;
    last_location: string;
  }
  const byUser = new Map<string, UserSummary>();

  for (const e of events) {
    const ts = Date.parse(e.created_at);
    const isLogin = e.event_name === 'login_success';
    if (isLogin) totalLogins++;
    if (e.event_name === 'drill_started') drillsStarted++;
    if (e.event_name === 'drill_ended') drillsCompleted++;

    if (e.user_email) {
      emails.add(e.user_email);
      if (now - ts <= 24 * 60 * 60 * 1000) active24.add(e.user_email);
      if (now - ts <= 7 * 24 * 60 * 60 * 1000) active7.add(e.user_email);
      let u = byUser.get(e.user_email);
      if (!u) {
        u = {
          email: e.user_email,
          user_id: e.user_id,
          login_count: 0,
          event_count: 0,
          devices: new Set(),
          last_seen: e.created_at,
          first_seen: e.created_at,
          last_location: '',
        };
        byUser.set(e.user_email, u);
      }
      if (isLogin) u.login_count++;
      u.event_count++;
      u.devices.add(e.device_id);
      if (e.created_at > u.last_seen) {
        u.last_seen = e.created_at;
        const city = asString(e.geo_info?.city, 64);
        const country = asString(e.geo_info?.country, 64);
        u.last_location = [city, country].filter(Boolean).join(', ');
      }
      if (e.created_at < u.first_seen) u.first_seen = e.created_at;
      if (!u.user_id && e.user_id) u.user_id = e.user_id;
    } else {
      anonDevices.add(e.device_id);
    }
  }

  const users = [...byUser.values()]
    .sort((a, b) => b.last_seen.localeCompare(a.last_seen))
    .map((u) => ({
      email: u.email,
      user_id: u.user_id,
      login_count: u.login_count,
      event_count: u.event_count,
      device_count: u.devices.size,
      devices_summary: [...u.devices].slice(0, 5).join(', '),
      last_seen: u.last_seen,
      first_seen: u.first_seen,
      last_location: u.last_location,
    }));

  return jsonResponse(
    {
      days,
      totalUsers: emails.size,
      totalLogins,
      activeUsers24h: active24.size,
      activeUsers7d: active7.size,
      totalEvents: events.length,
      anonymousVisitors: anonDevices.size,
      drillsStarted,
      drillsCompleted,
      users,
      byDeviceType: countBy(events, eventDeviceType),
      byOs: countBy(events, eventOs),
      byBrowser: countBy(events, eventBrowser),
      byCountry: countBy(events, eventCountry),
      byEventName: countBy(events, (e) => e.event_name),
    },
    200,
    corsHeaders,
    { 'Cache-Control': 'no-store' }
  );
}

async function handleAdminUser(
  request: Request,
  env: Env,
  url: URL,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const denied = await requireAdmin(request, env, corsHeaders);
  if (denied) return denied;
  const email = (url.searchParams.get('email') || '').trim().toLowerCase();
  if (!email) {
    return jsonResponse({ error: 'email query param required' }, 400, corsHeaders);
  }
  const limitRaw = Number(url.searchParams.get('limit') ?? '200');
  const limit = Number.isFinite(limitRaw) ? Math.min(1000, Math.max(1, Math.round(limitRaw))) : 200;
  const eventsDesc = await fetchAnalyticsEvents(env, { limit: 10000, userEmail: email });
  const events = [...eventsDesc].reverse();

  interface DeviceSummary {
    device_id: string;
    device_info: Record<string, unknown>;
    geo_info: Record<string, unknown>;
    first_seen: string;
    last_seen: string;
    event_count: number;
    login_count: number;
  }
  const byDevice = new Map<string, DeviceSummary>();
  for (const e of events) {
    let d = byDevice.get(e.device_id);
    if (!d) {
      d = {
        device_id: e.device_id,
        device_info: e.device_info,
        geo_info: e.geo_info,
        first_seen: e.created_at,
        last_seen: e.created_at,
        event_count: 0,
        login_count: 0,
      };
      byDevice.set(e.device_id, d);
    }
    d.event_count++;
    if (e.event_name === 'login_success') d.login_count++;
    if (e.created_at < d.first_seen) d.first_seen = e.created_at;
    if (e.created_at > d.last_seen) {
      d.last_seen = e.created_at;
      d.device_info = e.device_info;
      d.geo_info = e.geo_info;
    }
  }

  return jsonResponse(
    {
      email,
      user_id: eventsDesc.find((e) => e.user_id)?.user_id ?? null,
      devices: [...byDevice.values()].sort((a, b) => b.last_seen.localeCompare(a.last_seen)),
      events: events.slice(-limit),
    },
    200,
    corsHeaders,
    { 'Cache-Control': 'no-store' }
  );
}

async function handleAdminLive(
  request: Request,
  env: Env,
  url: URL,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const denied = await requireAdmin(request, env, corsHeaders);
  if (denied) return denied;
  const limitRaw = Number(url.searchParams.get('limit') ?? '100');
  const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, Math.round(limitRaw))) : 100;
  const events = await fetchAnalyticsEvents(env, { limit });
  return jsonResponse({ events }, 200, corsHeaders, { 'Cache-Control': 'no-store' });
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

      if (request.method === 'POST' && pathname === '/api/analytics/events') {
        return await handleAnalyticsIngest(request, env, corsHeaders);
      }

      if (request.method === 'POST' && pathname === '/api/admin/login') {
        return await handleAdminLogin(request, env, corsHeaders);
      }

      if (request.method === 'GET' && pathname === '/api/admin/overview') {
        return await handleAdminOverview(request, env, url, corsHeaders);
      }

      if (request.method === 'GET' && pathname === '/api/admin/user') {
        return await handleAdminUser(request, env, url, corsHeaders);
      }

      if (request.method === 'GET' && pathname === '/api/admin/live') {
        return await handleAdminLive(request, env, url, corsHeaders);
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
