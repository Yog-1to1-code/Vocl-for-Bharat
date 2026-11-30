import { useMemo } from 'react';
import { LogOut } from 'lucide-react';
import type { SavedSessionRecord } from '../lib/storage';
import type { AuthUser } from '../lib/supabaseAuth';
import type { ProblemCategory, QuotaStatus } from '../types';

interface ProfileViewProps {
  sessions: SavedSessionRecord[];
  quota: QuotaStatus | null;
  authUser: AuthUser | null;
  onSignOut: () => void;
}

const TRACKS: ProblemCategory[] = [
  'DSA',
  'System Design',
  'DevOps',
  'CS Fundamentals',
];

export function ProfileView({
  sessions,
  quota,
  authUser,
  onSignOut,
}: ProfileViewProps) {
  const quotaLimit = Math.max(1, quota?.dailyLimitSeconds ?? 600);
  const quotaRemaining = quota?.remainingSeconds ?? 0;
  const quotaPct = quota
    ? quota.isUnlimited
      ? 100
      : Math.max(0, Math.min(100, Math.round((quotaRemaining / quotaLimit) * 100)))
    : 0;
  const isJudgeAccount =
    authUser?.email?.trim().toLowerCase() === 'judges@vocl.live';
  const quotaLabel = !quota
    ? 'Loading…'
    : quota.isUnlimited
      ? isJudgeAccount
        ? 'Unlimited for judges'
        : 'Unlimited'
      : `${Math.ceil(quotaRemaining / 60)} min remaining today`;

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

  return (
    <div className="workspace-container">
      <header className="view-hero-header">
        <div>
          <h1 className="view-title">Profile</h1>
          <p className="view-subtitle">
            Account quota &amp; local practice analytics
          </p>
        </div>
      </header>

      <div className="profile-bento-grid">
        {/* Left Column: Practice Stats + Category Breakdown */}
        <div className="profile-col">
          <section className="vocl-card">
            <div className="vocl-card-head">
              <span className="section-label">DAILY VOICE QUOTA</span>
              <span className="cat-green">{quotaLabel}</span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${quotaPct}%` }} />
            </div>
            <p className="profile-helper">
              {quota?.isUnlimited
                ? isJudgeAccount
                  ? 'Unlimited daily access for judges'
                  : 'Unlimited daily access'
                : `${Math.ceil(quotaRemaining / 60)}m left of ${Math.round(quotaLimit / 60)}m · resets at midnight IST`}
            </p>
          </section>

          <section className="kpi-grid">
            <div className="kpi-card">
              <span className="section-label">DRILLS</span>
              <span className="kpi-value">{stats.count}</span>
            </div>
            <div className="kpi-card">
              <span className="section-label">AVG SCORE</span>
              <span className="kpi-value">
                {stats.count > 0 ? `${stats.avgScore}/10` : '—'}
              </span>
            </div>
            <div className="kpi-card">
              <span className="section-label">PRACTICE</span>
              <span className="kpi-value">{stats.totalMin}m</span>
            </div>
          </section>

          <section className="vocl-card">
            <div className="vocl-card-head">
              <span className="section-label">CATEGORY BREAKDOWN</span>
              <span className="cat-green">{stats.count} total</span>
            </div>

            <div className="breakdown-list">
              {stats.byCategory.map((item) => (
                <div key={item.category} className="breakdown-row">
                  <div className="breakdown-meta">
                    <span>{item.category}</span>
                    <span className="breakdown-num">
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

        {/* Right Column: Account */}
        <div className="profile-col">
          <section className="vocl-card">
            <div className="vocl-card-head">
              <span className="section-label">ACCOUNT</span>
              <span className={authUser ? 'cat-green' : 'time-meta'}>
                {authUser ? '● Signed In' : 'Local Preview'}
              </span>
            </div>
            {authUser ? (
              <div className="account-signed-row">
                <div className="account-email mono">{authUser.email}</div>
                <button
                  type="button"
                  className="secondary-pill-btn"
                  onClick={onSignOut}
                >
                  <LogOut size={15} />
                  Sign Out
                </button>
              </div>
            ) : (
              <div className="account-signed-row">
                <div className="account-email">
                  API keys not set (<code>.env</code> missing)
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
