import type {
  AnalyticsEventRow,
  ApproachEvaluation,
  AutopsyScorecard,
  ClientPlatform,
  Env,
  QuotaStatus,
  TranscriptTurn,
} from './types';

const DEFAULT_DAILY_LIMIT_SECONDS = 600; // 10 minutes/day

export interface AuthenticatedUser {
  userId: string;
  email: string;
}

function getIstDateString(): string {
  // Asia/Kolkata is fixed UTC+05:30 with no DST
  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  return istNow.toISOString().slice(0, 10);
}

/**
 * Validates a caller's Supabase access token via GET /auth/v1/user.
 * Returns null if missing or invalid (allowing guest fallback).
 */
export async function resolveAuthenticatedUser(
  env: Env,
  authHeader: string | null
): Promise<AuthenticatedUser | null> {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  if (!token) return null;

  try {
    const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
    const res = await fetch(`${baseUrl(env)}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: key,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { id?: string; email?: string };
    if (!data.id) return null;
    return {
      userId: data.id,
      email: (data.email || '').trim().toLowerCase(),
    };
  } catch {
    return null;
  }
}

export function buildQuotaSubjectKey(userId: string | null, ipHash: string): string {
  return userId ? `user:${userId}` : `guest:${ipHash}`;
}

export async function getQuotaStatus(
  env: Env,
  params: {
    userId: string | null;
    ipHash: string;
    forceUnlimited?: boolean;
  }
): Promise<QuotaStatus> {
  if (params.forceUnlimited) {
    return {
      isUnlimited: true,
      usedSeconds: 0,
      remainingSeconds: null,
      dailyLimitSeconds: DEFAULT_DAILY_LIMIT_SECONDS,
    };
  }

  const subjectKey = buildQuotaSubjectKey(params.userId, params.ipHash);
  const today = getIstDateString();
  const headers = supabaseHeaders(env);

  const quotaPromise = params.userId
    ? fetch(
        `${baseUrl(env)}/rest/v1/user_quotas?user_id=eq.${encodeURIComponent(params.userId)}&select=is_unlimited,daily_limit_seconds&limit=1`,
        { method: 'GET', headers }
      )
        .then(async (r) => {
          if (!r.ok) return null;
          const rows = (await r.json()) as Array<{
            is_unlimited?: boolean;
            daily_limit_seconds?: number;
          }>;
          return rows[0] ?? null;
        })
        .catch(() => null)
    : Promise.resolve(null);

  const usagePromise = fetch(
    `${baseUrl(env)}/rest/v1/daily_usage?subject_key=eq.${encodeURIComponent(subjectKey)}&usage_date=eq.${encodeURIComponent(today)}&select=used_seconds&limit=1`,
    { method: 'GET', headers }
  )
    .then(async (r) => {
      if (!r.ok) return 0;
      const rows = (await r.json()) as Array<{ used_seconds?: number }>;
      return Math.max(0, Number(rows[0]?.used_seconds) || 0);
    })
    .catch(() => 0);

  const [quotaRow, usedSeconds] = await Promise.all([quotaPromise, usagePromise]);
  const isUnlimited = Boolean(quotaRow?.is_unlimited);
  const dailyLimitSeconds = Math.max(
    60,
    Number(quotaRow?.daily_limit_seconds) || DEFAULT_DAILY_LIMIT_SECONDS
  );

  return {
    isUnlimited,
    usedSeconds,
    remainingSeconds: isUnlimited
      ? null
      : Math.max(0, dailyLimitSeconds - usedSeconds),
    dailyLimitSeconds,
  };
}

export async function incrementDailyUsage(
  env: Env,
  params: {
    userId: string | null;
    ipHash: string;
    deltaSeconds: number;
  }
): Promise<void> {
  const delta = Math.max(0, Math.round(params.deltaSeconds));
  if (delta <= 0) return;

  const subjectKey = buildQuotaSubjectKey(params.userId, params.ipHash);
  const res = await fetch(`${baseUrl(env)}/rest/v1/rpc/increment_daily_usage`, {
    method: 'POST',
    headers: supabaseHeaders(env),
    body: JSON.stringify({
      p_subject_key: subjectKey,
      p_user_id: params.userId,
      p_delta_seconds: delta,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.error(`Supabase increment_daily_usage failed (${res.status}):`, errText);
  }
}

function supabaseHeaders(env: Env, extra?: Record<string, string>): HeadersInit {
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

function baseUrl(env: Env): string {
  return (env.SUPABASE_URL?.trim() || '').replace(/\/+$/, '');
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
    userId?: string | null;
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
      user_id: params.userId ?? null,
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
    headers: supabaseHeaders(env, { 'x-upsert': 'true' }),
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

export interface PersistedSessionRow {
  id: string;
  problem_id: string;
  duration_sec: number | null;
  scorecard: AutopsyScorecard | null;
  transcript: TranscriptTurn[] | null;
  audio_storage_path: string | null;
  created_at: string;
  ended_at: string | null;
}

export async function insertAnalyticsEvents(
  env: Env,
  rows: AnalyticsEventRow[]
): Promise<void> {
  if (rows.length === 0) return;
  try {
    const res = await fetch(`${baseUrl(env)}/rest/v1/web_analytics_events`, {
      method: 'POST',
      headers: supabaseHeaders(env, { Prefer: 'return=minimal' }),
      body: JSON.stringify(rows),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`Supabase insertAnalyticsEvents failed (${res.status}):`, errText);
    }
  } catch (err) {
    console.error('Supabase insertAnalyticsEvents failed:', err);
  }
}

export interface StoredAnalyticsEvent extends AnalyticsEventRow {
  id: string;
  created_at: string;
}

/** Fetches recent analytics rows (newest first) for the admin dashboard. */
export async function fetchAnalyticsEvents(
  env: Env,
  params: { limit?: number; userEmail?: string | null; sinceIso?: string | null }
): Promise<StoredAnalyticsEvent[]> {
  const limit = Math.min(10000, Math.max(1, params.limit ?? 1000));
  let url =
    `${baseUrl(env)}/rest/v1/web_analytics_events` +
    `?select=id,created_at,user_id,user_email,device_id,tab_session_id,event_name,page_path,metadata,device_info,geo_info` +
    `&order=created_at.desc&limit=${limit}`;
  if (params.userEmail) url += `&user_email=ilike.${encodeURIComponent(params.userEmail)}`;
  if (params.sinceIso) url += `&created_at=gte.${encodeURIComponent(params.sinceIso)}`;
  const res = await fetch(url, { method: 'GET', headers: supabaseHeaders(env) });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Supabase fetchAnalyticsEvents failed (${res.status}): ${errText}`);
  }
  const rows = (await res.json()) as StoredAnalyticsEvent[];
  return Array.isArray(rows) ? rows : [];
}

export async function listUserCompletedSessions(
  env: Env,
  userId: string
): Promise<PersistedSessionRow[]> {
  const url =
    `${baseUrl(env)}/rest/v1/sessions` +
    `?user_id=eq.${encodeURIComponent(userId)}` +
    `&status=eq.completed` +
    `&scorecard=not.is.null` +
    `&select=id,problem_id,duration_sec,scorecard,transcript,audio_storage_path,created_at,ended_at` +
    `&order=created_at.desc&limit=100`;

  const res = await fetch(url, {
    method: 'GET',
    headers: supabaseHeaders(env),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Supabase listSessions failed (${res.status}): ${errText}`);
  }

  const rows = (await res.json()) as PersistedSessionRow[];
  return Array.isArray(rows) ? rows : [];
}
