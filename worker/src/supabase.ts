import type {
  ApproachEvaluation,
  AutopsyScorecard,
  ClientPlatform,
  Env,
  TranscriptTurn,
} from './types';

function supabaseHeaders(env: Env, extra?: Record<string, string>): HeadersInit {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

function baseUrl(env: Env): string {
  return env.SUPABASE_URL.replace(/\/+$/, '');
}

export interface RateLimitResult {
  allowed: boolean;
  currentCount: number;
  resetAt: string | null;
}

interface RateLimitRpcRow {
  allowed: boolean;
  current_count: number;
  reset_at: string;
}

export async function checkAndIncrementRateLimit(
  env: Env,
  ipHash: string,
  maxSessionsPerHour: number
): Promise<RateLimitResult> {
  const url = `${baseUrl(env)}/rest/v1/rpc/check_and_increment_rate_limit`;
  const res = await fetch(url, {
    method: 'POST',
    headers: supabaseHeaders(env),
    body: JSON.stringify({
      p_ip_hash: ipHash,
      p_max_sessions: maxSessionsPerHour,
      p_window_seconds: 3600,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error('Supabase rate limit RPC error:', res.status, errText);
    // Fail-open for hackathon demo reliability if DB RPC is temporarily unreachable
    return { allowed: true, currentCount: 0, resetAt: null };
  }

  const rows = (await res.json()) as RateLimitRpcRow[];
  const row = rows[0];
  if (!row) {
    return { allowed: true, currentCount: 1, resetAt: null };
  }

  return {
    allowed: Boolean(row.allowed),
    currentCount: Number(row.current_count) || 0,
    resetAt: row.reset_at ?? null,
  };
}

export async function createSessionRecord(
  env: Env,
  params: {
    id: string;
    problemId: string;
    platform: ClientPlatform;
    clientIpHash: string;
    judgeTag: string | null;
    audioStoragePath: string;
  }
): Promise<void> {
  const res = await fetch(`${baseUrl(env)}/rest/v1/sessions`, {
    method: 'POST',
    headers: supabaseHeaders(env, { Prefer: 'return=minimal' }),
    body: JSON.stringify({
      id: params.id,
      problem_id: params.problemId,
      platform: params.platform,
      client_ip_hash: params.clientIpHash,
      judge_tag: params.judgeTag,
      status: 'active',
      audio_storage_path: params.audioStoragePath,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Supabase createSession failed (${res.status}): ${errText}`);
  }
}

interface SignedUploadApiResponse {
  url?: string;
  token?: string;
}

export interface SignedUploadResult {
  uploadUrl: string;
  uploadToken: string;
}

/**
 * Calls Supabase Storage `createSignedUploadUrl` equivalent REST endpoint
 * for private bucket `recordings`. Zero audio ever touches the Worker.
 */
export async function createSignedRecordingUploadUrl(
  env: Env,
  objectKey: string
): Promise<SignedUploadResult> {
  const cleanKey = objectKey.replace(/^\/+/, '');
  const storageBase = `${baseUrl(env)}/storage/v1`;
  const endpoint = `${storageBase}/object/upload/sign/recordings/${cleanKey}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      'x-upsert': 'true',
    },
    body: JSON.stringify({}),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Supabase signed upload URL failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as SignedUploadApiResponse;
  if (!data.url) {
    throw new Error('Supabase signed upload response missing `url`');
  }

  const fullUrl = data.url.startsWith('http')
    ? data.url
    : `${storageBase}${data.url.startsWith('/') ? '' : '/'}${data.url}`;

  let uploadToken = data.token ?? '';
  if (!uploadToken) {
    try {
      uploadToken = new URL(fullUrl).searchParams.get('token') ?? '';
    } catch {
      uploadToken = '';
    }
  }

  return {
    uploadUrl: fullUrl,
    uploadToken,
  };
}

export async function logToolEvent(
  env: Env,
  params: {
    sessionId: string;
    toolName: string;
    payload: Record<string, unknown>;
    verdict: ApproachEvaluation;
    latencyMs: number;
  }
): Promise<void> {
  const res = await fetch(`${baseUrl(env)}/rest/v1/tool_events`, {
    method: 'POST',
    headers: supabaseHeaders(env, { Prefer: 'return=minimal' }),
    body: JSON.stringify({
      session_id: params.sessionId,
      tool_name: params.toolName,
      payload: params.payload,
      verdict: params.verdict,
      latency_ms: Math.max(0, Math.round(params.latencyMs)),
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error(`Supabase logToolEvent failed (${res.status}):`, errText);
  }
}

export async function completeSessionRecord(
  env: Env,
  params: {
    sessionId: string;
    durationSec: number;
    transcript: TranscriptTurn[];
    scorecard: AutopsyScorecard;
    audioStoragePath: string | null;
    telemetry: Record<string, unknown>;
  }
): Promise<void> {
  const url = `${baseUrl(env)}/rest/v1/sessions?id=eq.${encodeURIComponent(params.sessionId)}`;
  const body: Record<string, unknown> = {
    status: 'completed',
    duration_sec: Math.max(0, Math.round(params.durationSec)),
    transcript: params.transcript,
    scorecard: params.scorecard,
    telemetry: params.telemetry,
    ended_at: new Date().toISOString(),
  };

  if (params.audioStoragePath !== null) {
    body.audio_storage_path = params.audioStoragePath;
  }

  const res = await fetch(url, {
    method: 'PATCH',
    headers: supabaseHeaders(env, { Prefer: 'return=minimal' }),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error(`Supabase completeSession failed (${res.status}):`, errText);
  }
}
