import { ChevronRight, Clock } from 'lucide-react';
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
  if (score >= 7) return 'tone-good';
  if (score >= 4) return 'tone-warn';
  return 'tone-bad';
}

function barFillClass(score: number): string {
  if (score >= 7) return 'bar-good';
  if (score >= 4) return 'bar-warn';
  return 'bar-bad';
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

  const totalMin =
    Math.round(
      (sessions.reduce((acc, s) => acc + s.durationSec, 0) / 60) * 10
    ) / 10;

  // Chronological last 10 sessions for the minimal score trend sparkline
  const trendSessions = [...sessions].slice(0, 10).reverse();

  return (
    <div className="workspace-container">
      <header className="view-hero-header">
        <div>
          <h1 className="view-title">Grades</h1>
          <p className="view-subtitle">Less guessing. More evidence.</p>
        </div>
        <span className="pill-badge">
          {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}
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
          <section className="kpi-grid">
            <div className="kpi-card">
              <span className="section-label">TOTAL DRILLS</span>
              <span className="kpi-value">{sessions.length}</span>
            </div>
            <div className="kpi-card">
              <span className="section-label">AVERAGE SCORE</span>
              <span className={`kpi-value ${scoreColorClass(avgScore)}`}>
                {avgScore}/10
              </span>
            </div>
            <div className="kpi-card">
              <span className="section-label">PRACTICE TIME</span>
              <span className="kpi-value">{totalMin} min</span>
            </div>
          </section>

          {trendSessions.length >= 2 && (
            <section className="vocl-card trend-card" aria-label="Score trend">
              <div className="vocl-card-head">
                <span className="section-label">RECENT SCORE TREND</span>
                <span className="time-meta">
                  Last {trendSessions.length} sessions
                </span>
              </div>
              <div className="trend-bars">
                {trendSessions.map((item, idx) => {
                  const pct = Math.max(
                    12,
                    Math.round((item.scorecard.overallScore / 10) * 100)
                  );
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="trend-col"
                      onClick={() => onOpenSession(item)}
                      title={`${item.problem.title} — ${item.scorecard.overallScore}/10 (${formatDate(item.completedAt)})`}
                    >
                      <span className="trend-score mono">
                        {item.scorecard.overallScore}
                      </span>
                      <div className="trend-bar-track">
                        <div
                          className={`trend-bar-fill ${barFillClass(
                            item.scorecard.overallScore
                          )}`}
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                      <span className="trend-label mono">#{idx + 1}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <section className="grades-table-card">
            <div className="grades-table-header">
              <span>DRILL</span>
              <span>APPROACH</span>
              <span>DURATION</span>
              <span>SCORE</span>
              <span />
            </div>

            {sessions.map((record) => (
              <button
                key={record.id}
                type="button"
                className="grades-table-row"
                onClick={() => onOpenSession(record)}
              >
                <div className="grades-col-title">
                  <span className="drill-title">{record.problem.title}</span>
                  <div className="drill-meta-strip">
                    <span className="tag-chip">{record.problem.category}</span>
                    <span className="sub-tag">
                      {formatDate(record.completedAt)}
                    </span>
                  </div>
                </div>

                <div
                  className="grades-col-complexity mono"
                  title={`${record.scorecard.userComplexity} · Target: ${record.scorecard.optimalComplexity}`}
                >
                  <span className="complexity-single-line">
                    {record.scorecard.userComplexity}
                  </span>
                </div>

                <div className="grades-col-duration">
                  <Clock size={12} /> {formatDuration(record.durationSec)}
                </div>

                <div className="grades-col-score">
                  <span
                    className={`grade-score-pill mono ${scoreColorClass(
                      record.scorecard.overallScore
                    )}`}
                  >
                    {record.scorecard.overallScore}/10
                  </span>
                </div>

                <ChevronRight
                  size={17}
                  className="muted-icon grades-col-arrow"
                />
              </button>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
