import { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  RotateCcw,
} from 'lucide-react';
import { extractAxisScore, getScoreColor } from '../lib/scoreColor';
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
  isPersonalBest?: boolean;
  onBackToDrills: () => void;
  onRetryDrill: () => void;
  onNextDrill: () => void;
}

function getScoreMeta(score: number): {
  color: string;
  verdict: string;
} {
  const color = getScoreColor(score);
  if (score >= 7.5) {
    return { color, verdict: 'Strong Signal' };
  }
  if (score >= 6.0) {
    return { color, verdict: 'Good Progress' };
  }
  if (score >= 4.0) {
    return { color, verdict: 'Needs Work' };
  }
  return { color, verdict: 'Needs Fundamentals' };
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
  isPersonalBest = false,
  onBackToDrills,
  onRetryDrill,
  onNextDrill,
}: AutopsyScorecardProps) {
  const [transcriptOpen, setTranscriptOpen] = useState(false);

  const score = Math.max(0, Math.min(10, scorecard.overallScore));
  const { color, verdict } = getScoreMeta(score);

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
              aria-label="Back to Grades"
            >
              <ChevronLeft size={20} />
            </button>
            <div className="autopsy-bar-titles">
              <h1 className="autopsy-bar-heading">{problem.title}</h1>
              <div className="autopsy-meta-pills">
                <span className="tag-chip">{problem.category}</span>
                <span
                  className={`diff-badge-xs diff-pill-${problem.difficulty.toLowerCase()}`}
                >
                  {problem.difficulty}
                </span>
                <span className="meta-inline">{formatDuration(durationSec)}</span>
                <span className="meta-inline">
                  {scorecard.hintsUsed} hint{scorecard.hintsUsed === 1 ? '' : 's'}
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
            <span className="section-label">AUTOPSY VERDICT</span>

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
                <span className="ring-score-num" style={{ color }}>
                  {score}
                </span>
                <span className="ring-score-denom">/10</span>
              </div>
            </div>

            <div className="verdict-row">
              <div className="verdict-badge" style={{ color, borderColor: color }}>
                {verdict}
              </div>
              {scorecard.isOptimal && (
                <span className="personal-best-pill">Optimal</span>
              )}
              {isPersonalBest && (
                <span className="personal-best-pill">New Personal Best</span>
              )}
            </div>

            <p className="autopsy-summary-copy">{scorecard.summary}</p>

            <div className="hero-mini-metrics">
              <div className="hero-mini-cell">
                <span className="metric-label">DURATION</span>
                <span className="hero-mini-val">
                  {formatDuration(durationSec)}
                </span>
              </div>
              <div className="hero-mini-cell">
                <span className="metric-label">HINTS</span>
                <span className="hero-mini-val">{scorecard.hintsUsed}</span>
              </div>
              <div className="hero-mini-cell">
                <span className="metric-label">RECORDING</span>
                <span
                  className={`hero-mini-val ${
                    audioUploaded ? 'tone-good' : 'muted-val'
                  }`}
                >
                  {audioUploaded ? 'Saved' : 'Local'}
                </span>
              </div>
            </div>
          </section>
        </aside>

        {/* Right Bento Stack (~64%) */}
        <main className="autopsy-right-col">
          {/* 4-Dimension Production Rubric Breakdown */}
          <section className="vocl-card">
            <h2 className="card-heading">RUBRIC BREAKDOWN</h2>
            <div className="rubric-grid">
              {[
                {
                  label: 'Problem & Approach',
                  val:
                    extractAxisScore(
                      scorecard,
                      'correctnessScore',
                      'correctness_score'
                    ) ?? score,
                },
                {
                  label: 'Complexity Rigor',
                  val:
                    extractAxisScore(
                      scorecard,
                      'complexityScore',
                      'complexity_score'
                    ) ?? score,
                },
                {
                  label: 'Edge-Case Coverage',
                  val:
                    extractAxisScore(
                      scorecard,
                      'edgeCasesScore',
                      'edge_cases_score'
                    ) ?? score,
                },
                {
                  label: 'Communication',
                  val:
                    extractAxisScore(
                      scorecard,
                      'communicationScore',
                      'communication_score'
                    ) ?? score,
                },
              ].map((dim) => {
                const dimMeta = getScoreMeta(dim.val);
                return (
                  <div key={dim.label} className="rubric-cell">
                    <div className="rubric-cell-head">
                      <span className="rubric-label">{dim.label}</span>
                      <span
                        className="rubric-score mono"
                        style={{ color: dimMeta.color }}
                      >
                        {dim.val.toFixed(1)}/10
                      </span>
                    </div>
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{
                          width: `${Math.max(0, Math.min(100, dim.val * 10))}%`,
                          backgroundColor: dimMeta.color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Complexity Diff Card */}
          <section className="vocl-card">
            <h2 className="card-heading">COMPLEXITY DIFF</h2>
            <div className="complexity-diff-grid">
              <div className="diff-pane">
                <span className="diff-pane-label">YOUR COMPLEXITY</span>
                <p
                  className="diff-pane-val mono"
                  style={{
                    color: scorecard.isOptimal
                      ? '#30D158'
                      : score < 4.0
                        ? '#FF4245'
                        : '#FF9230',
                  }}
                >
                  {scorecard.userComplexity}
                </p>
              </div>
              <div className="diff-pane diff-pane-optimal">
                <span className="diff-pane-label">OPTIMAL TARGET</span>
                <p className="diff-pane-val mono">
                  {scorecard.optimalComplexity || problem.optimalComplexity}
                </p>
              </div>
            </div>
          </section>

          {/* Missed Edge Cases Card */}
          <section className="vocl-card">
            <h2 className="card-heading">MISSED EDGE CASES</h2>
            {scorecard.missedEdgeCases.length === 0 ? (
              <p className="clean-pass">All key edge cases covered cleanly.</p>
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
            <h2 className="card-heading">LOGIC ISSUES &amp; GAPS</h2>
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
            <h2 className="card-heading">COMMUNICATION &amp; DELIVERY</h2>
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
              <span className="card-heading">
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
