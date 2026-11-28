import { useEffect, useState } from 'react';
import {
  Lightbulb,
  Loader2,
  Mic,
  MicOff,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
} from 'lucide-react';
import type { LiveSessionState, Problem } from '../types';

interface PocketCallScreenProps {
  problem: Problem;
  sessionState: LiveSessionState;
  amplitude: number;
  muted: boolean;
  paused: boolean;
  ending: boolean;
  error: string | null;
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
  connecting: { label: 'CONNECTING', colorClass: 'state-connecting' },
  listening: { label: 'LISTENING', colorClass: 'state-listening' },
  speaking: { label: 'AI SPEAKING', colorClass: 'state-speaking' },
  analyzing: { label: 'ANALYZING APPROACH', colorClass: 'state-analyzing' },
  paused: { label: 'PAUSED', colorClass: 'state-paused' },
  error: { label: 'CONNECTION ISSUE', colorClass: 'state-error' },
};

export function PocketCallScreen({
  problem,
  sessionState,
  amplitude,
  muted,
  paused,
  ending,
  error,
  onToggleMute,
  onTogglePause,
  onAskHint,
  onEndAndGrade,
}: PocketCallScreenProps) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [showRefPanel, setShowRefPanel] = useState(false);

  useEffect(() => {
    if (paused || ending) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [paused, ending]);

  const effectiveState: LiveSessionState = paused ? 'paused' : sessionState;
  const meta = STATE_META[effectiveState];
  const clampedAmp = paused ? 0 : Math.max(0, Math.min(1, amplitude));
  const outerScale = 1 + clampedAmp * 0.34;
  const innerScale = 1 + clampedAmp * 0.16;

  return (
    <div className={`pocket-layout ${showRefPanel ? 'has-ref-panel' : ''}`}>
      <div className="pocket-canvas">
        <header className="pocket-header">
          <div className="pocket-header-top">
            <span className="pocket-title">{problem.title}</span>
            <button
              type="button"
              className="ref-toggle-btn mono"
              onClick={() => setShowRefPanel((v) => !v)}
            >
              {showRefPanel ? (
                <PanelRightClose size={14} />
              ) : (
                <PanelRightOpen size={14} />
              )}
              <span>{showRefPanel ? 'HIDE BRIEF' : 'BRIEF'}</span>
            </button>
          </div>

          <div className="pocket-timer mono" aria-live="off">
            {formatTimer(elapsedSec)}
          </div>

          <div className="pocket-substatus mono">
            {paused ? 'SESSION PAUSED' : 'IN CONVERSATION'}
          </div>

          {/* Mobile-only inline brief drawer */}
          {showRefPanel && (
            <div className="inline-brief-card mobile-only-brief">
              <p className="inline-brief-text">{problem.prompt}</p>
              <div className="inline-brief-constraints mono">
                {problem.constraints.map((c) => (
                  <div key={c}>• {c}</div>
                ))}
              </div>
            </div>
          )}
        </header>

        <main className="pocket-center">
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
              <img src="/vocl-mark.svg" alt="Vocl" className="orb-brand-mark" />
            </div>
          </div>

          <div className={`state-caption mono ${meta.colorClass}`}>
            <span className="status-dot" />
            {muted && effectiveState === 'listening' ? 'MUTED' : meta.label}
          </div>

          <p className="pocket-quote">
            {paused
              ? 'Session paused. Tap Resume whenever you are ready.'
              : '“Walk through your approach out loud in English or Hinglish.”'}
          </p>

          {error && <div className="error-banner compact-error">{error}</div>}
        </main>

        <footer className="pocket-bottom-dock">
          <div className="pocket-controls-bar">
            <button
              type="button"
              className={`icon-square-btn ${paused ? 'btn-paused' : ''}`}
              onClick={onTogglePause}
              disabled={ending || sessionState === 'connecting'}
              title={paused ? 'Resume session' : 'Pause session'}
              aria-label={paused ? 'Resume session' : 'Pause session'}
            >
              {paused ? <Play size={20} /> : <Pause size={20} />}
            </button>

            <button
              type="button"
              className={`icon-square-btn ${muted ? 'btn-muted' : ''}`}
              onClick={onToggleMute}
              disabled={ending || paused}
              title={muted ? 'Unmute microphone' : 'Mute microphone'}
              aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {muted ? <MicOff size={20} /> : <Mic size={20} />}
            </button>

            <button
              type="button"
              className="icon-square-btn"
              onClick={onAskHint}
              disabled={ending || paused || sessionState === 'connecting'}
              title="Ask Socratic Hint"
              aria-label="Ask Socratic Hint"
            >
              <Lightbulb size={20} />
            </button>

            <button
              type="button"
              className="end-grade-btn"
              onClick={() => onEndAndGrade(elapsedSec)}
              disabled={ending}
            >
              {ending ? (
                <>
                  <Loader2 size={18} className="spin" />
                  Grading Autopsy...
                </>
              ) : (
                'End & grade'
              )}
            </button>
          </div>
        </footer>
      </div>

      {/* Desktop Optional Right-Side Problem Reference Panel */}
      {showRefPanel && (
        <aside className="pocket-ref-sidebar" aria-label="Problem reference">
          <div className="ref-sidebar-head">
            <span className="section-label mono">PROBLEM REFERENCE</span>
            <span
              className={`diff-badge-xs mono diff-pill-${problem.difficulty.toLowerCase()}`}
            >
              {problem.difficulty.toUpperCase()}
            </span>
          </div>

          <h2 className="ref-sidebar-title">{problem.title}</h2>
          <p className="ref-sidebar-prompt">{problem.prompt}</p>

          <div className="ref-sidebar-section">
            <span className="section-label mono">CONSTRAINTS</span>
            <div className="inner-code-box mono">
              {problem.constraints.map((c) => (
                <div key={c}>• {c}</div>
              ))}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
