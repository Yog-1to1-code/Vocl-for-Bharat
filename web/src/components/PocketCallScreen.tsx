import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Lightbulb,
  Mic,
  MicOff,
  Pause,
  Play,
  X,
} from 'lucide-react';
import type { LiveSessionState, Problem } from '../types';

interface PocketCallScreenProps {
  problem: Problem;
  sessionState: LiveSessionState;
  timerStarted: boolean;
  liveCaption: string;
  amplitude: number;
  muted: boolean;
  paused: boolean;
  ending: boolean;
  error: string | null;
  remainingSeconds?: number | null;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onAskHint: () => void;
  onEndAndGrade: (durationSec: number) => void;
}

function formatTimer(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const STATE_META: Record<
  LiveSessionState,
  { label: string; colorClass: string }
> = {
  connecting: { label: 'Connecting', colorClass: 'state-connecting' },
  reconnecting: { label: 'Reconnecting…', colorClass: 'state-analyzing' },
  listening: { label: 'Listening', colorClass: 'state-listening' },
  speaking: { label: 'Speaking', colorClass: 'state-speaking' },
  analyzing: { label: 'Analyzing', colorClass: 'state-analyzing' },
  paused: { label: 'Paused', colorClass: 'state-paused' },
  error: { label: 'Connection Issue', colorClass: 'state-error' },
};

export function PocketCallScreen({
  problem,
  sessionState,
  timerStarted,
  liveCaption,
  amplitude,
  muted,
  paused,
  ending,
  error,
  remainingSeconds = null,
  onToggleMute,
  onTogglePause,
  onAskHint,
  onEndAndGrade,
}: PocketCallScreenProps) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [showBrief, setShowBrief] = useState(false);
  const [quotaAutoEnding, setQuotaAutoEnding] = useState(false);
  const autoEndFiredRef = useRef(false);
  const captionRef = useRef<HTMLDivElement | null>(null);

  // Start timer ONLY after Gemini connects AND delivers its first audio chunk
  useEffect(() => {
    if (!timerStarted || paused || ending) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerStarted, paused, ending]);

  // Gracefully auto-end and grade when daily free quota hits 0
  useEffect(() => {
    if (
      remainingSeconds === null ||
      ending ||
      autoEndFiredRef.current ||
      !timerStarted
    ) {
      return;
    }
    if (elapsedSec >= remainingSeconds) {
      autoEndFiredRef.current = true;
      setQuotaAutoEnding(true);
      onEndAndGrade(elapsedSec);
    }
  }, [elapsedSec, remainingSeconds, ending, timerStarted, onEndAndGrade]);

  // Smoothly keep the latest streamed caption lines in view
  useEffect(() => {
    const el = captionRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [liveCaption]);

  // Desktop keyboard shortcuts: M (Mute), P (Pause), B (Brief), H (Hint)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;

      const key = e.key.toLowerCase();
      if (key === 'm' && !ending && !paused) {
        e.preventDefault();
        onToggleMute();
      } else if (
        key === 'p' &&
        !ending &&
        sessionState !== 'connecting'
      ) {
        e.preventDefault();
        onTogglePause();
      } else if (key === 'b') {
        e.preventDefault();
        setShowBrief((v) => !v);
      } else if (
        key === 'h' &&
        !ending &&
        !paused &&
        sessionState !== 'connecting' &&
        sessionState !== 'reconnecting'
      ) {
        e.preventDefault();
        onAskHint();
      } else if (key === 'escape' && showBrief) {
        e.preventDefault();
        setShowBrief(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ending, paused, sessionState, showBrief, onToggleMute, onTogglePause, onAskHint]);

  const effectiveState: LiveSessionState = paused ? 'paused' : sessionState;
  const meta = STATE_META[effectiveState];
  const clampedAmp = paused ? 0 : Math.max(0, Math.min(1, amplitude));
  const outerScale = 1 + clampedAmp * 0.34;
  const innerScale = 1 + clampedAmp * 0.16;

  return (
    <div className="hig-call-shell">
      <div className="hig-call-stage">
        {/* Clean Apple HIG Top Bar */}
        <header className="hig-call-topbar">
          <div className="hig-topbar-title-group">
            <h1 className="hig-topbar-title">{problem.title}</h1>
            <span className={`hig-status-pill ${meta.colorClass}`}>
              <span className="status-dot" />
              {muted && effectiveState === 'listening' ? 'Muted' : meta.label}
            </span>
          </div>

          <button
            type="button"
            className={`hig-brief-pill ${showBrief ? 'active' : ''}`}
            onClick={() => setShowBrief((v) => !v)}
            aria-expanded={showBrief}
            title="Toggle Problem Brief (B)"
          >
            <BookOpen size={14} />
            <span>Brief</span>
          </button>
        </header>

        {/* Centered Voice Stage */}
        <main className="hig-orb-stage">
          <div className="hig-timer" aria-live="off">
            {formatTimer(elapsedSec)}
          </div>

          <div className={`ring-stage ${meta.colorClass}`}>
            <div
              className="audio-ring ring-outer"
              style={{ transform: `scale(${outerScale.toFixed(3)})` }}
            />
            <div
              className="audio-ring ring-mid"
              style={{ transform: `scale(${innerScale.toFixed(3)})` }}
            />
            <div className="audio-core">
              <img
                src="/vocl-mark.svg"
                alt="Vocl"
                className="orb-brand-mark"
              />
            </div>
          </div>

          {/* Live Gemini Captions (minimal, centered, 2-3 lines with smooth auto-scroll) */}
          <div className="hig-caption-slot" aria-live="polite">
            {liveCaption ? (
              <div ref={captionRef} className="hig-live-caption">
                {liveCaption}
              </div>
            ) : (
              <p className="hig-stage-caption">
                {paused
                  ? 'Paused · Tap Resume to continue'
                  : effectiveState === 'reconnecting'
                    ? 'Restoring live audio session…'
                    : !timerStarted
                      ? 'Preparing your interviewer…'
                      : 'Speak naturally in English or Hinglish'}
              </p>
            )}
          </div>

          {quotaAutoEnding && (
            <div className="quota-notice-pill">
              Daily 15-minute free limit reached — grading your drill now…
            </div>
          )}

          {!quotaAutoEnding &&
            remainingSeconds !== null &&
            remainingSeconds - elapsedSec <= 60 &&
            remainingSeconds - elapsedSec > 0 && (
              <div className="quota-notice-pill mono">
                {remainingSeconds - elapsedSec}s left in today&apos;s free quota
              </div>
            )}

          {error && <div className="error-banner compact-error">{error}</div>}
        </main>

        {/* Floating Apple Vibrancy Control Capsule */}
        <footer className="hig-dock-wrap">
          <div className="hig-control-capsule">
            <button
              type="button"
              className={`hig-dock-btn ${muted ? 'btn-muted' : ''}`}
              onClick={onToggleMute}
              disabled={ending || paused}
              title={muted ? 'Unmute microphone (M)' : 'Mute microphone (M)'}
              aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {muted ? <MicOff size={19} /> : <Mic size={19} />}
            </button>

            <button
              type="button"
              className={`hig-dock-btn ${paused ? 'btn-paused' : ''}`}
              onClick={onTogglePause}
              disabled={ending || sessionState === 'connecting'}
              title={paused ? 'Resume session (P)' : 'Pause session (P)'}
              aria-label={paused ? 'Resume session' : 'Pause session'}
            >
              {paused ? <Play size={19} /> : <Pause size={19} />}
            </button>

            <button
              type="button"
              className="hig-dock-btn"
              onClick={onAskHint}
              disabled={
                ending ||
                paused ||
                sessionState === 'connecting' ||
                sessionState === 'reconnecting'
              }
              title="Ask Socratic Hint (H)"
              aria-label="Ask Socratic Hint"
            >
              <Lightbulb size={19} />
            </button>

            <div className="hig-dock-divider" aria-hidden="true" />

            <button
              type="button"
              className="hig-end-btn"
              onClick={() => onEndAndGrade(elapsedSec)}
              disabled={ending}
            >
              End &amp; Grade
            </button>
          </div>
        </footer>
      </div>

      {/* Desktop Floating Translucent Glass Brief Card (>= 1024px) */}
      {showBrief && (
        <aside className="hig-floating-brief" aria-label="Problem brief">
          <div className="hig-inspector-head">
            <span className="section-label">PROBLEM BRIEF</span>
            <button
              type="button"
              className="hig-sheet-close"
              onClick={() => setShowBrief(false)}
              aria-label="Close brief"
            >
              <X size={16} />
            </button>
          </div>

          <div className="hig-inspector-meta">
            <span className="tag-chip">{problem.category}</span>
            <span
              className={`diff-badge-xs mono diff-pill-${problem.difficulty.toLowerCase()}`}
            >
              {problem.difficulty.toUpperCase()}
            </span>
          </div>

          <h2 className="hig-inspector-title">{problem.title}</h2>
          <p className="hig-inspector-prompt">{problem.prompt}</p>

          <div className="hig-inspector-section">
            <span className="section-label">CONSTRAINTS</span>
            <div className="inner-code-box mono">
              {problem.constraints.map((c) => (
                <div key={c}>• {c}</div>
              ))}
            </div>
          </div>

          <div className="hig-inspector-section">
            <span className="section-label">TARGET COMPLEXITY</span>
            <div className="hig-target-box mono">
              {problem.optimalComplexity}
            </div>
          </div>
        </aside>
      )}

      {/* Mobile Bottom Sheet with Grabber Handle & Dimmed Backdrop (< 1024px) */}
      {showBrief && (
        <div
          className="hig-mobile-sheet-backdrop"
          onClick={() => setShowBrief(false)}
          role="presentation"
        >
          <section
            className="hig-mobile-sheet"
            onClick={(e) => e.stopPropagation()}
            aria-label="Problem brief"
          >
            <div className="hig-sheet-grabber" />
            <div className="hig-inspector-head">
              <span className="section-label">PROBLEM BRIEF</span>
              <button
                type="button"
                className="hig-sheet-close"
                onClick={() => setShowBrief(false)}
                aria-label="Close brief"
              >
                <X size={16} />
              </button>
            </div>

            <h2 className="hig-inspector-title">{problem.title}</h2>
            <p className="hig-inspector-prompt">{problem.prompt}</p>

            <div className="hig-inspector-section">
              <span className="section-label">CONSTRAINTS</span>
              <div className="inner-code-box mono">
                {problem.constraints.map((c) => (
                  <div key={c}>• {c}</div>
                ))}
              </div>
            </div>

            <div className="hig-inspector-section">
              <span className="section-label">TARGET COMPLEXITY</span>
              <div className="hig-target-box mono">
                {problem.optimalComplexity}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
