import type { AutopsyScorecard, Problem, TranscriptTurn } from '../types';

export interface SavedSessionRecord {
  id: string;
  problem: Problem;
  scorecard: AutopsyScorecard;
  durationSec: number;
  completedAt: string;
  transcript?: TranscriptTurn[];
  audioUploaded?: boolean;
}

const SESSIONS_KEY = 'vocl_hackathon_sessions_v1';
const JUDGE_CODE_KEY = 'vocl_judge_code';

export function loadSavedSessions(): SavedSessionRecord[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedSessionRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCompletedSession(
  record: SavedSessionRecord
): SavedSessionRecord[] {
  const existing = loadSavedSessions();
  const next = [record, ...existing.filter((item) => item.id !== record.id)].slice(
    0,
    50
  );
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearSavedSessions(): void {
  try {
    localStorage.removeItem(SESSIONS_KEY);
  } catch {
    // Ignore
  }
}

export function getStoredJudgeCode(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('judge')?.trim();
    if (fromQuery) {
      localStorage.setItem(JUDGE_CODE_KEY, fromQuery);
      return fromQuery;
    }
    return localStorage.getItem(JUDGE_CODE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export function setStoredJudgeCode(code: string): void {
  try {
    const trimmed = code.trim();
    if (trimmed) {
      localStorage.setItem(JUDGE_CODE_KEY, trimmed);
    } else {
      localStorage.removeItem(JUDGE_CODE_KEY);
    }
  } catch {
    // Ignore
  }
}
