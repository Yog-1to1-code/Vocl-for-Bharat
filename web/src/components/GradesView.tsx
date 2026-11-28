import { ChevronRight, Clock, Award } from 'lucide-react';
import type { SavedSessionRecord } from '../lib/storage';

interface GradesViewProps {
  sessions: SavedSessionRecord[];
  onOpenSession: (record: SavedSessionRecord) => void;
  onGoToDrills: () => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function scoreColorClass(score: number): string {
  if (score >= 7.5) return 'tone-good';
  if (score >= 4.5) return 'tone-warn';
  return 'tone-bad';
}

export function GradesView({
  sessions,
  onOpenSession,
  onGoToDrills,
}: GradesViewProps) {
  const avgScore =
    sessions.length > 0
      ? Math.round(
          (sessions.reduce((acc, s) => acc + s.scorecard.overallScore, 0) /
            sessions.length) *
            10
        ) / 10
      : 0;

  const bestScore =
    sessions.length > 0
      ? Math.max(...sessions.map((s) => s.scorecard.overallScore))
      : 0;

  return (
    <div className="page-shell">
      <header className="view-hero-header">
        <div>
          <h1 className="view-title">Your grades</h1>
          <p className="view-subtitle">Less guessing. More evidence.</p>
        </div>
        <span className="pill-badge mono">
          <Award size={13} />
          {sessions.length} GRADED
        </span>
      </header>

      {sessions.length === 0 ? (
        <section className="empty-state grades-empty">
          <h2 className="empty-title">No graded sessions yet</h2>
          <p className="empty-copy">
            Complete a voice drill to unlock your Big-O autopsy, missed edge
            cases, and Socratic coaching report.
          </p>
          <button
            type="button"
            className="white-pill-cta compact-cta"
            onClick={onGoToDrills}
          >
            Browse Drills
          </button>
        </section>
      ) : (
        <>
          <section className="stats-strip">
            <div className="metric-box">
              <span className="metric-label mono">AVG SCORE</span>
              <span className={`metric-val mono ${scoreColorClass(avgScore)}`}>
                {avgScore}/10
              </span>
            </div>
            <div className="metric-box metric-box-green">
              <span className="metric-label mono">BEST</span>
              <span className="metric-val mono">{bestScore}/10</span>
            </div>
            <div className="metric-box">
              <span className="metric-label mono">COMPLETED</span>
              <span className="metric-val mono">{sessions.length}</span>
            </div>
          </section>

          <section className="drill-list-card">
            {sessions.map((record) => (
              <button
                key={record.id}
                type="button"
                className="grade-row"
                onClick={() => onOpenSession(record)}
              >
                <div className="grade-row-main">
                  <div className="grade-row-top">
                    <h2 className="drill-title">{record.problem.title}</h2>
                    <span
                      className={`grade-score-pill mono ${scoreColorClass(
                        record.scorecard.overallScore
                      )}`}
                    >
                      {record.scorecard.overallScore}/10
                    </span>
                  </div>

                  <div className="drill-meta-strip">
                    <span className="tag-chip">{record.problem.category}</span>
                    <span className="time-meta mono">
                      <Clock size={11} /> {formatDuration(record.durationSec)}
                    </span>
                    <span className="sub-tag mono">
                      {formatDate(record.completedAt)}
                    </span>
                  </div>

                  <div className="grade-complexity-line mono">
                    <span>Yours: {record.scorecard.userComplexity}</span>
                    <span className="sep">·</span>
                    <span className="opt-text">
                      Target: {record.scorecard.optimalComplexity}
                    </span>
                  </div>
                </div>

                <ChevronRight size={18} className="muted-icon" />
              </button>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
