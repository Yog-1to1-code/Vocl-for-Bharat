import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Cpu,
  FileText,
  Lightbulb,
  MessageSquare,
  Mic,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  AutopsyScorecard as ScorecardData,
  Problem,
  TranscriptTurn,
} from '../types';

interface AutopsyScorecardProps {
  problem: Problem;
  scorecard: ScorecardData;
  durationSec: number;
  transcript?: TranscriptTurn[];
  audioUploaded?: boolean;
  onBackToDrills: () => void;
  onRetryDrill: () => void;
  onNextDrill: () => void;
}

function getScoreMeta(score: number): {
  color: string;
  toneClass: string;
  verdict: string;
} {
  if (score >= 7) {
    return {
      color: '#28D763',
      toneClass: 'tone-good',
      verdict: 'Strong Signal',
    };
  }
  if (score >= 4) {
    return {
      color: '#FF9F0A',
      toneClass: 'tone-warn',
      verdict: 'Borderline',
    };
  }
  return {
    color: '#FF453A',
    toneClass: 'tone-bad',
    verdict: 'Needs Fundamentals',
  };
}

function formatDuration(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export function AutopsyScorecard({
  problem,
  scorecard,
  durationSec,
  transcript = [],
  audioUploaded = false,
  onBackToDrills,
  onRetryDrill,
  onNextDrill,
}: AutopsyScorecardProps) {
  const [transcriptOpen, setTranscriptOpen] = useState(false);

  const score = Math.max(0, Math.min(10, scorecard.overallScore));
  const { color, toneClass, verdict } = getScoreMeta(score);

  const radius = 62;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - score / 10);

  return (
    <div className="autopsy-page">
      {/* Top Sticky Review Header */}
      <header className="autopsy-sticky-bar">
        <div className="autopsy-sticky-inner">
          <div className="autopsy-bar-left">
            <button
              type="button"
              className="icon-back-btn"
              onClick={onBackToDrills}
              aria-label="Back to Drills"
            >
              <ChevronLeft size={20} />
            </button>
            <div className="autopsy-bar-titles">
              <h1 className="autopsy-bar-heading">{problem.title}</h1>
              <div className="autopsy-meta-pills mono">
                <span className="tag-chip">{problem.category}</span>
                <span
                  className={`diff-badge-xs diff-pill-${problem.difficulty.toLowerCase()}`}
                >
                  {problem.difficulty.toUpperCase()}
                </span>
                <span className="meta-inline">
                  <Clock size={12} /> {formatDuration(durationSec)}
                </span>
                <span className="meta-inline">
                  <Lightbulb size={12} /> {scorecard.hintsUsed} hint
                  {scorecard.hintsUsed === 1 ? '' : 's'}
                </span>
              </div>
            </div>
          </div>

          <div className="autopsy-bar-actions">
            <button
              type="button"
              className="secondary-pill-btn"
              onClick={onRetryDrill}
            >
              <RotateCcw size={15} />
              Retry Drill
            </button>
            <button
              type="button"
              className="white-pill-btn"
              onClick={onNextDrill}
            >
              Next Drill
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </header>

      {/* 2-Column Executive Review Dashboard */}
      <div className="autopsy-dashboard">
        {/* Left Sticky Column (~36%) */}
        <aside className="autopsy-left-col">
          <section className="vocl-card score-hero-card">
            <div className="autopsy-brand-pill mono">
              <img src="/vocl-mark.svg" alt="Vocl" className="mini-mark" />
              AUTOPSY VERDICT
            </div>

            <div className="svg-ring-wrap">
              <svg
                className="score-ring-svg"
                viewBox="0 0 156 156"
                aria-label={`Overall score ${score} out of 10`}
              >
                <circle
                  cx="78"
                  cy="78"
                  r={radius}
                  fill="none"
                  stroke="#1C1C21"
                  strokeWidth="10"
                />
                <circle
                  cx="78"
                  cy="78"
                  r={radius}
                  fill="none"
                  stroke={color}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  transform="rotate(-90 78 78)"
                />
              </svg>
              <div className="svg-ring-center mono">
                <span className={`ring-score-num ${toneClass}`}>{score}</span>
                <span className="ring-score-denom">/10</span>
              </div>
            </div>

            <div className={`verdict-badge mono ${toneClass}`}>{verdict}</div>

            <p className="autopsy-summary-copy">{scorecard.summary}</p>

            <div className="hero-mini-metrics">
              <div className="hero-mini-cell">
                <span className="metric-label mono">DURATION</span>
                <span className="hero-mini-val mono">
                  {formatDuration(durationSec)}
                </span>
              </div>
              <div className="hero-mini-cell">
                <span className="metric-label mono">HINTS</span>
                <span className="hero-mini-val mono">{scorecard.hintsUsed}</span>
              </div>
              <div className="hero-mini-cell">
                <span className="metric-label mono">AUDIO</span>
                <span
                  className={`hero-mini-val mono ${
                    audioUploaded ? 'tone-good' : 'muted-val'
                  }`}
                >
                  <Mic size={12} /> {audioUploaded ? 'Saved' : 'Local'}
                </span>
              </div>
            </div>
          </section>
        </aside>

        {/* Right Bento Stack (~64%) */}
        <main className="autopsy-right-col">
          {/* Complexity Diff Card */}
          <section className="vocl-card">
            <div className="card-heading mono">
              <Cpu size={15} />
              COMPLEXITY DIFF
            </div>
            <div className="complexity-diff-grid">
              <div className="diff-pane">
                <span className="diff-pane-label mono">YOUR COMPLEXITY</span>
                <p className="diff-pane-val mono">{scorecard.userComplexity}</p>
              </div>
              <div className="diff-pane diff-pane-optimal">
                <span className="diff-pane-label mono">
                  <CheckCircle2 size={13} /> OPTIMAL TARGET
                </span>
                <p className="diff-pane-val mono">
                  {scorecard.optimalComplexity}
                </p>
              </div>
            </div>
          </section>

          {/* Missed Edge Cases Card */}
          <section className="vocl-card">
            <div className="card-heading mono">
              <AlertTriangle size={15} />
              MISSED EDGE CASES
            </div>
            {scorecard.missedEdgeCases.length === 0 ? (
              <p className="clean-pass">
                All key edge cases covered cleanly.
              </p>
            ) : (
              <div className="edge-tag-list">
                {scorecard.missedEdgeCases.map((item) => (
                  <span key={item} className="edge-tag">
                    {item}
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Logic Issues & Gaps Card */}
          <section className="vocl-card">
            <div className="card-heading mono">
              <Sparkles size={15} />
              LOGIC ISSUES &amp; GAPS
            </div>
            {scorecard.logicIssues.length === 0 ? (
              <p className="clean-pass">No major logical flaws detected.</p>
            ) : (
              <ol className="numbered-issues">
                {scorecard.logicIssues.map((issue, idx) => (
                  <li key={issue} className="numbered-issue-item">
                    <span className="issue-index mono">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="issue-body">{issue}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Communication & Delivery Card */}
          <section className="vocl-card">
            <div className="card-heading mono">
              <MessageSquare size={15} />
              COMMUNICATION &amp; DELIVERY
            </div>
            <p className="feedback-copy">{scorecard.communicationFeedback}</p>
          </section>

          {/* Collapsible Full Session Transcript */}
          <section className="vocl-card accordion-card">
            <button
              type="button"
              className="accordion-trigger"
              onClick={() => setTranscriptOpen((prev) => !prev)}
              aria-expanded={transcriptOpen}
            >
              <span className="card-heading mono">
                <FileText size={15} />
                REVIEW FULL TRANSCRIPT ({transcript.length} TURN
                {transcript.length === 1 ? '' : 'S'})
              </span>
              {transcriptOpen ? (
                <ChevronUp size={18} className="muted-icon" />
              ) : (
                <ChevronDown size={18} className="muted-icon" />
              )}
            </button>

            {transcriptOpen && (
              <div className="accordion-body">
                <div className="divider-line" />
                {transcript.length === 0 ? (
                  <p className="profile-helper">
                    No transcript turns were captured for this session.
                  </p>
                ) : (
                  <div className="transcript-thread">
                    {transcript.map((turn, idx) => (
                      <div
                        key={`${turn.role}-${idx}`}
                        className={`transcript-turn ${
                          turn.role === 'user' ? 'turn-user' : 'turn-model'
                        }`}
                      >
                        <span className="turn-speaker mono">
                          {turn.role === 'user' ? 'YOU' : 'VOCL'}
                        </span>
                        <p className="turn-text">{turn.text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </main>
      </div>

      {/* Mobile Bottom Full-Width Actions */}
      <div className="autopsy-mobile-actions">
        <button
          type="button"
          className="secondary-pill-btn"
          onClick={onRetryDrill}
        >
          <RotateCcw size={16} />
          Retry Drill
        </button>
        <button
          type="button"
          className="white-pill-btn"
          onClick={onNextDrill}
        >
          Next Drill
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
