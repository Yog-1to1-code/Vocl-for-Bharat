import fallbackProblems from '../../../shared/problems.json';
import { getAccessToken, refreshSessionIfNeeded } from './supabaseAuth';
import type {
  ApproachEvaluation,
  AutopsyScorecard,
  ClientTelemetry,
  Problem,
  QuotaStatus,
  StartSessionResponse,
  TranscriptTurn,
} from '../types';
import type { SavedSessionRecord } from './storage';

async function getAuthHeaders(
  extra?: Record<string, string>
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  const token = (await refreshSessionIfNeeded()) || getAccessToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function fetchQuota(): Promise<QuotaStatus | null> {
  try {
    const res = await apiFetch('/api/quota', {
      method: 'GET',
      headers: await getAuthHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as QuotaStatus;
  } catch {
    return null;
  }
}

export async function fetchUserSessions(): Promise<SavedSessionRecord[]> {
  try {
    const res = await apiFetch('/api/sessions', {
      method: 'GET',
      headers: await getAuthHeaders(),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as
      | { sessions?: SavedSessionRecord[] }
      | SavedSessionRecord[];
    if (Array.isArray(data)) return data;
    return Array.isArray(data?.sessions) ? data.sessions : [];
  } catch {
    return [];
  }
}

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  import.meta.env.VITE_API_BASE ||
  'http://127.0.0.1:8787'
)
  .trim()
  .replace(/\/+$/, '');

export const APK_RELEASE_URL = (
  import.meta.env.VITE_APK_RELEASE_URL ||
  'https://github.com/Yog-1to1-code/Vocl-for-Bharat/releases/latest'
).trim();

function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

async function apiFetch(
  path: string,
  init?: RequestInit,
  timeoutMs?: number
): Promise<Response> {
  const url = buildApiUrl(path);
  const controller = timeoutMs ? new AbortController() : null;
  const timer =
    controller && timeoutMs
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    return await fetch(url, {
      ...init,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (err) {
    const isLocalhost =
      API_BASE_URL.includes('localhost') || API_BASE_URL.includes('127.0.0.1');
    const isProdPage =
      typeof window !== 'undefined' &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1';

    if (isProdPage && isLocalhost) {
      throw new Error(
        `API URL is still pointing to local dev (${API_BASE_URL}). Set VITE_API_BASE_URL to your deployed Cloudflare Worker URL in Cloudflare Pages settings and redeploy.`
      );
    }

    const detail = err instanceof Error ? err.message : 'Network error';
    throw new Error(
      `Cannot reach Vocl API at ${API_BASE_URL} (${detail}). Verify your Cloudflare Worker is deployed and CORS/secrets are configured.`
    );
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}

export async function fetchProblems(): Promise<Problem[]> {
  try {
    const res = await apiFetch('/api/problems');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as Problem[];
    if (Array.isArray(data) && data.length > 0) {
      return data;
    }
  } catch (err) {
    console.warn('Falling back to bundled problems catalog:', err);
  }
  return fallbackProblems as Problem[];
}

export async function startSession(
  problemId: string
): Promise<StartSessionResponse> {
  const headers = await getAuthHeaders({
    'Content-Type': 'application/json',
  });

  const res = await apiFetch('/api/session/start', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      problemId,
      platform: 'web',
    }),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
    };
    if (res.status === 429 && errBody.error === 'daily_limit_reached') {
      throw new Error(
        errBody.message ||
          "You've used your 10 minutes of free drills today. Your quota resets tomorrow."
      );
    }
    throw new Error(
      errBody.message || errBody.error || `Failed to start session (HTTP ${res.status})`
    );
  }

  return (await res.json()) as StartSessionResponse;
}

export async function relayToolCall(params: {
  sessionId: string;
  problemId: string;
  toolName: string;
  args: Record<string, unknown>;
}): Promise<ApproachEvaluation> {
  const res = await apiFetch(
    '/api/tool',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    9000
  );

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      errBody.error || `Tool evaluation failed (HTTP ${res.status})`
    );
  }

  return (await res.json()) as ApproachEvaluation;
}

export async function endSession(params: {
  sessionId: string;
  problemId: string;
  durationSec: number;
  transcript: TranscriptTurn[];
  audioUploaded: boolean;
  clientTelemetry: ClientTelemetry;
}): Promise<AutopsyScorecard> {
  const maxAttempts = 3; // initial + 2 retries with backoff
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await apiFetch(
        '/api/session/end',
        {
          method: 'POST',
          headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(params),
        },
        32000
      );

      if (res.ok) {
        return (await res.json()) as AutopsyScorecard;
      }

      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      const err = new Error(
        errBody.error || `Grading failed (HTTP ${res.status})`
      );

      if (res.status < 500 && res.status !== 429) {
        throw err;
      }
      lastError = err;
    } catch (err) {
      lastError = err;
    }

    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Grading failed after retries');
}
