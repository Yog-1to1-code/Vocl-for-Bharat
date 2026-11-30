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

export function mergeSavedSessions(
  cloudSessions: SavedSessionRecord[]
): SavedSessionRecord[] {
  const existing = loadSavedSessions();
  const byId = new Map<string, SavedSessionRecord>();
  for (const item of existing) {
    if (item && item.id) byId.set(item.id, item);
  }
  for (const cloud of cloudSessions) {
    if (!cloud || !cloud.id) continue;
    const prev = byId.get(cloud.id);
    byId.set(cloud.id, {
      ...cloud,
      transcript:
        cloud.transcript && cloud.transcript.length > 0
          ? cloud.transcript
          : prev?.transcript,
    });
  }
  const merged = Array.from(byId.values())
    .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt))
    .slice(0, 100);
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
  return merged;
}

export function clearSavedSessions(): void {
  try {
    localStorage.removeItem(SESSIONS_KEY);
  } catch {
    // Ignore
  }
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes consecutive-day practice streak (Duolingo style: 1+ drill per day).
 */
export function computeDailyStreak(sessions: SavedSessionRecord[]): {
  streakDays: number;
  completedToday: boolean;
} {
  if (!sessions.length) {
    return { streakDays: 0, completedToday: false };
  }

  const daySet = new Set<string>();
  for (const s of sessions) {
    const dt = new Date(s.completedAt);
    if (!Number.isNaN(dt.getTime())) {
      daySet.add(toLocalDateKey(dt));
    }
  }

  const today = new Date();
  const todayKey = toLocalDateKey(today);
  const completedToday = daySet.has(todayKey);

  const cursor = new Date(today);
  if (!completedToday) {
    cursor.setDate(cursor.getDate() - 1);
    if (!daySet.has(toLocalDateKey(cursor))) {
      return { streakDays: 0, completedToday: false };
    }
  }

  let streakDays = 0;
  while (daySet.has(toLocalDateKey(cursor))) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return { streakDays, completedToday };
}
