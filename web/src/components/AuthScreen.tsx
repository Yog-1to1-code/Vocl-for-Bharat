import { useState } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import {
  isSupabaseConfigured,
  signInWithPassword,
  signUpWithPassword,
  startGoogleOAuth,
  type AuthUser,
} from '../lib/supabaseAuth';
import { trackEvent } from '../lib/analytics';

interface AuthScreenProps {
  onSuccess: (user: AuthUser) => void;
}

export function AuthScreen({ onSuccess }: AuthScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loadingMode, setLoadingMode] = useState<'signin' | 'signup' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const configured = isSupabaseConfigured();

  const handleGoogle = () => {
    setError(null);
    setInfo(null);
    try {
      startGoogleOAuth();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to start Google Sign-In.'
      );
    }
  };

  const handleSubmit = async (mode: 'signin' | 'signup') => {
    setError(null);
    setInfo(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoadingMode(mode);
    try {
      if (mode === 'signup') {
        const res = await signUpWithPassword(trimmedEmail, password);
        if (res.emailConfirmationRequired) {
          trackEvent('signup_success', { email: trimmedEmail, email_confirmation_required: true });
          setInfo(
            'Account created! Check your email to confirm, then tap Sign In.'
          );
        } else if (res.user) {
          trackEvent('signup_success', { email: trimmedEmail });
          onSuccess(res.user);
        }
      } else {
        const user = await signInWithPassword(trimmedEmail, password);
        trackEvent('login_success', { email: trimmedEmail });
        onSuccess(user);
      }
    } catch (err) {
      trackEvent('login_failed', {
        email: trimmedEmail,
        mode,
        error_message: err instanceof Error ? err.message : 'Authentication failed.',
      });
      setError(
        err instanceof Error ? err.message : 'Authentication failed.'
      );
    } finally {
      setLoadingMode(null);
    }
  };

  const busy = loadingMode !== null;

  return (
    <main className="auth-screen" aria-labelledby="auth-screen-title">
      <div className="auth-card">
        <div className="auth-screen-head">
          <div className="auth-brand-lockup">
            <img
              src="/vocl-mark.svg"
              alt="Vocl"
              className="brand-mark-clean"
            />
            <span className="nav-brand-name">Vocl</span>
          </div>
          <span className="auth-badge mono">POCKET VOICE DRILLS</span>
        </div>

        <div className="auth-copy">
          <h1 id="auth-screen-title" className="auth-title">
            Sign in to Vocl
          </h1>
          <p className="auth-subtitle">
            Practice DSA, System Design, and Behavioral interviews hands-free.
          </p>
        </div>

        {!configured && (
          <div className="error-banner">
            Supabase Auth is not configured on this build. Set{' '}
            <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code> to sign in.
          </div>
        )}

        <button
          type="button"
          className="white-pill-cta auth-google-btn"
          onClick={handleGoogle}
          disabled={busy || !configured}
        >
          Continue with Google
        </button>

        <div className="auth-or-divider">
          <span />
          <em className="mono">OR</em>
          <span />
        </div>

        <form
          className="auth-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit('signin');
          }}
        >
          <label className="auth-field">
            <span className="auth-field-label">Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              disabled={busy}
            />
          </label>

          <label className="auth-field">
            <span className="auth-field-label">Password</span>
            <div className="auth-password-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                autoComplete="current-password"
                disabled={busy}
              />
              <button
                type="button"
                className="auth-eye-btn"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>

          {error && <div className="error-banner">{error}</div>}
          {info && <div className="auth-info-banner">{info}</div>}

          {/* Left = Sign Up (outlined), Right = Sign In (primary #28D763) */}
          <div className="auth-btn-pair">
            <button
              type="button"
              className="auth-btn-signup"
              disabled={busy || !configured}
              onClick={() => void handleSubmit('signup')}
            >
              {loadingMode === 'signup' ? (
                <Loader2 size={16} className="spin" />
              ) : (
                'Sign Up'
              )}
            </button>
            <button
              type="submit"
              className="auth-btn-signin"
              disabled={busy || !configured}
            >
              {loadingMode === 'signin' ? (
                <Loader2 size={16} className="spin" />
              ) : (
                'Sign In'
              )}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
