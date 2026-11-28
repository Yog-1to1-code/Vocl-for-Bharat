import { useMemo, useState } from 'react';
import { Check, KeyRound, Trash2 } from 'lucide-react';
import type { SavedSessionRecord } from '../lib/storage';
import type { ProblemCategory } from '../types';

interface ProfileViewProps {
  sessions: SavedSessionRecord[];
  judgeCode: string;
  onSaveJudgeCode: (code: string) => void;
  onClearHistory: () => void;
}

const TRACKS: ProblemCategory[] = [
  'DSA',
  'System Design',
  'DevOps',
  'CS Fundamentals',
];

export function ProfileView({
  sessions,
  judgeCode,
  onSaveJudgeCode,
  onClearHistory,
}: ProfileViewProps) {
  const [codeInput, setCodeInput] = useState(judgeCode);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const stats = useMemo(() => {
    const count = sessions.length;
    const totalSec = sessions.reduce((acc, s) => acc + s.durationSec, 0);
    const totalMin = Math.round((totalSec / 60) * 10) / 10;
    const avgScore =
      count > 0
        ? Math.round(
            (sessions.reduce((acc, s) => acc + s.scorecard.overallScore, 0) /
              count) *
              10
          ) / 10
        : 0;

    const byCategory = TRACKS.map((cat) => {
      const catSessions = sessions.filter((s) => s.problem.category === cat);
      const catAvg =
        catSessions.length > 0
          ? Math.round(
              (catSessions.reduce(
                (acc, s) => acc + s.scorecard.overallScore,
                0
              ) /
                catSessions.length) *
                10
            ) / 10
          : 0;
      return {
        category: cat,
        count: catSessions.length,
        avg: catAvg,
        pct: count > 0 ? Math.round((catSessions.length / count) * 100) : 0,
      };
    });

    return { count, totalMin, avgScore, byCategory };
  }, [sessions]);

  const handleSaveCode = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveJudgeCode(codeInput);
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 1800);
  };

  return (
    <div className="workspace-container">
      <header className="view-hero-header">
        <div>
          <h1 className="view-title">Profile</h1>
          <p className="view-subtitle">
            Local practice analytics &amp; evaluator controls
          </p>
        </div>
      </header>

      <div className="profile-bento-grid">
        {/* Left Column: Practice Stats + Category Breakdown */}
        <div className="profile-col">
          <section className="kpi-grid">
            <div className="kpi-card">
              <span className="metric-label mono">DRILLS</span>
              <span className="kpi-value mono">{stats.count}</span>
            </div>
            <div className="kpi-card kpi-card-green">
              <span className="metric-label mono">AVG SCORE</span>
              <span className="kpi-value mono">
                {stats.count > 0 ? `${stats.avgScore}/10` : '—'}
              </span>
            </div>
            <div className="kpi-card">
              <span className="metric-label mono">PRACTICE</span>
              <span className="kpi-value mono">{stats.totalMin}m</span>
            </div>
          </section>

          <section className="vocl-card">
            <div className="vocl-card-head">
              <span className="section-label mono">CATEGORY BREAKDOWN</span>
              <span className="cat-green mono">{stats.count} TOTAL</span>
            </div>

            <div className="breakdown-list">
              {stats.byCategory.map((item) => (
                <div key={item.category} className="breakdown-row">
                  <div className="breakdown-meta">
                    <span>{item.category}</span>
                    <span className="mono breakdown-num">
                      {item.count} drill{item.count === 1 ? '' : 's'}
                      {item.count > 0 ? ` · ${item.avg}/10` : ''}
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${item.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right Column: Judge Access Code & Local Data Controls */}
        <div className="profile-col">
          <section className="vocl-card">
            <div className="vocl-card-head">
              <span className="section-label mono">JUDGE ACCESS CODE</span>
              {judgeCode ? (
                <span className="cat-green mono">● ACTIVE</span>
              ) : (
                <span className="time-meta mono">OPTIONAL</span>
              )}
            </div>

            <p className="profile-helper">
              Evaluators on shared Wi-Fi can enter the hackathon judge code to
              bypass per-IP rate limits automatically on every drill.
            </p>

            <form className="judge-form" onSubmit={handleSaveCode}>
              <div className="search-box judge-input-wrap">
                <KeyRound size={16} className="search-icon" />
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="e.g. SCALER2026"
                  aria-label="Judge Access Code"
                  autoComplete="off"
                />
              </div>
              <button type="submit" className="save-code-btn">
                {savedFeedback ? (
                  <>
                    <Check size={15} />
                    Saved
                  </>
                ) : (
                  'Save'
                )}
              </button>
            </form>
          </section>

          <section className="vocl-card">
            <div className="vocl-card-head">
              <span className="section-label mono">LOCAL DATA</span>
            </div>
            <p className="profile-helper">
              Completed Autopsy Scorecards and transcripts are cached locally in
              this browser so you can review them anytime in the Grades tab.
            </p>

            {!confirmClear ? (
              <button
                type="button"
                className="danger-outline-btn"
                disabled={sessions.length === 0}
                onClick={() => setConfirmClear(true)}
              >
                <Trash2 size={16} />
                Clear Local History
              </button>
            ) : (
              <div className="confirm-row">
                <button
                  type="button"
                  className="end-grade-btn compact-danger"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                  }}
                >
                  Confirm Clear ({sessions.length})
                </button>
                <button
                  type="button"
                  className="filter-pill"
                  onClick={() => setConfirmClear(false)}
                >
                  Cancel
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
