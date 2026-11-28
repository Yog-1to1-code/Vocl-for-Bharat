import fallbackProblems from '../../../shared/problems.json';
import type {
  ApproachEvaluation,
  AutopsyScorecard,
  ClientTelemetry,
  Problem,
  StartSessionResponse,
  TranscriptTurn,
} from '../types';

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8787'
).replace(/\/+$/, '');

export const APK_RELEASE_URL =
  import.meta.env.VITE_APK_RELEASE_URL ||
  'https://github.com/your-org/vocl-build-for-bharat/releases/latest';

export function getJudgeCode(): string | undefined {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('judge')?.trim();
    if (fromQuery) {
      sessionStorage.setItem('vocl_judge_code', fromQuery);
      return fromQuery;
    }
    return sessionStorage.getItem('vocl_judge_code') || undefined;
  } catch {
    return undefined;
  }
}

export async function fetchProblems(): Promise<Problem[]> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/problems`);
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
  const judgeCode = getJudgeCode();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (judgeCode) {
    headers['X-Judge-Code'] = judgeCode;
  }

  const res = await fetch(`${API_BASE_URL}/api/session/start`, {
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
    throw new Error(errBody.error || `Failed to start session (${res.status})`);
  }

  return (await res.json()) as StartSessionResponse;
}

export async function relayToolCall(params: {
  sessionId: string;
  problemId: string;
  toolName: string;
  args: Record<string, unknown>;
}): Promise<ApproachEvaluation> {
  const res = await fetch(`${API_BASE_URL}/api/tool`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Tool evaluation failed (${res.status})`);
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
  const res = await fetch(`${API_BASE_URL}/api/session/end`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Grading failed (${res.status})`);
  }

  return (await res.json()) as AutopsyScorecard;
}
