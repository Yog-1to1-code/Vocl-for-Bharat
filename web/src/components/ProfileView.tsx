import { LogOut } from 'lucide-react';
import type { AuthUser } from '../lib/supabaseAuth';
import type { QuotaStatus } from '../types';

interface ProfileViewProps {
  quota: QuotaStatus | null;
  authUser: AuthUser | null;
  onSignOut: () => void;
}

export function ProfileView({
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

  return (
    <div className="workspace-container">
      <header className="view-hero-header">
        <div>
          <h1 className="view-title">Profile</h1>
          <p className="view-subtitle">Daily voice quota &amp; account</p>
        </div>
      </header>

      <div className="profile-bento-grid">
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
        </div>

        <div className="profile-col">
          <section className="vocl-card">
            <div className="vocl-card-head">
              <span className="section-label">ACCOUNT</span>
              {!authUser && <span className="time-meta">Local Preview</span>}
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
