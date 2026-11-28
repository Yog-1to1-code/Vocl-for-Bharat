import fallbackProblems from '../../../shared/problems.json';
import { getStoredJudgeCode } from './storage';
import type {
  ApproachEvaluation,
  AutopsyScorecard,
  ClientTelemetry,
  Problem,
  StartSessionResponse,
  TranscriptTurn,
} from '../types';

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8787'
)
  .trim()
  .replace(/\/+$/, '');

export const APK_RELEASE_URL =
  (
    import.meta.env.VITE_APK_RELEASE_URL ||
    'https://github.com/your-org/vocl-build-for-bharat/releases/latest'
  ).trim();

function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const url = buildApiUrl(path);
  try {
    return await fetch(url, init);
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
  const judgeCode = getStoredJudgeCode() || undefined;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (judgeCode) {
    headers['X-Judge-Code'] = judgeCode;
  }

  const res = await apiFetch('/api/session/start', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      problemId,
      platform: 'web',
      judgeCode,
    }),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Failed to start session (HTTP ${res.status})`);
  }

  return (await res.json()) as StartSessionResponse;
}

export async function relayToolCall(params: {
  sessionId: string;
  problemId: string;
  toolName: string;
  args: Record<string, unknown>;
}): Promise<ApproachEvaluation> {
  const res = await apiFetch('/api/tool', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Tool evaluation failed (HTTP ${res.status})`);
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
  const res = await apiFetch('/api/session/end', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Grading failed (HTTP ${res.status})`);
  }

  return (await res.json()) as AutopsyScorecard;
}
