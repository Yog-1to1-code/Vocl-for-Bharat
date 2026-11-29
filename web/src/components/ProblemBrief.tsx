import { useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Loader2,
  Mic,
  Radio,
  ShieldAlert,
} from 'lucide-react';
import type { Problem } from '../types';

interface ProblemBriefProps {
  problem: Problem;
  starting: boolean;
  error: string | null;
  onBack: () => void;
  onStart: () => void;
}

function formatInputMetric(problem: Problem): string {
  const first = problem.constraints[0] || '';
  if (!first) return 'Standard';

  const boundMatch = first.match(
    /<=\s*([0-9]+\s*\*?\s*10\^[0-9]+|[0-9,]+[KMB]?)/i
  );
  if (boundMatch && problem.category === 'DSA') {
    return `N <= ${boundMatch[1].replace(/\s+/g, '')}`;
  }

  const scaleMatch = first.match(
    /([0-9,.]+\s*[KMB]?\s*(?:TPS|RPS|users|riders|writes|rows|connections|ms|sec))/i
  );
  if (scaleMatch) {
    return scaleMatch[1].replace(/\s+/g, ' ').trim();
  }

  if (first.length <= 28) return first;
  return first.split(',')[0].split('—')[0].trim().slice(0, 32);
}

function formatTargetAndSpace(problem: Problem): {
  target: string;
  space: string;
} {
  const raw = problem.optimalComplexity || '';
  const primary = raw.split(';')[0].replace(/\([^)]*\)/g, '').trim();

  const bigOs = raw.match(/O\([^;]+?\)(?=\s*(?:time|space|,|;|$))/gi);
  if (bigOs && bigOs.length >= 2) {
    return { target: bigOs[0].trim(), space: bigOs[1].trim() };
  }
  if (bigOs && bigOs.length === 1) {
    return {
      target: bigOs[0].trim(),
      space: raw.toLowerCase().includes('o(1)') ? 'O(1)' : 'O(N)',
    };
  }

  const plusParts = primary
    .split(/\+|->/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (plusParts.length >= 2) {
    return { target: plusParts[0], space: plusParts[1] };
  }

  return {
    target: primary || 'Optimal',
    space: problem.category === 'DSA' ? 'Minimal' : 'Trade-offs',
  };
}

export function ProblemBrief({
  problem,
  starting,
  error,
  onBack,
  onStart,
}: ProblemBriefProps) {
  const [hintsOpen, setHintsOpen] = useState(false);
  const inputMetric = formatInputMetric(problem);
  const { target, space } = formatTargetAndSpace(problem);

  return (
    <div className="workspace-container brief-workspace">
      <header className="brief-topbar">
        <button
          type="button"
          className="back-link-btn"
          onClick={onBack}
          disabled={starting}
        >
          <ChevronLeft size={18} />
          Back to Drills
        </button>
        <span className="brief-topbar-time">
          <Clock size={13} /> ~{problem.estimatedMinutes} min
        </span>
      </header>

      <div className="brief-split-grid">
        {/* Left Column (60%): Statement, Constraints, Hints */}
        <article className="brief-left-col">
          <div className="brief-headline-row">
            <div>
              <div className="brief-eyebrow-row">
                <span className="cat-green">● {problem.category.toUpperCase()}</span>
                {problem.leetcodeNumber !== undefined && (
                  <span className="lc-brief-tag mono">
                    LC #{problem.leetcodeNumber}
                  </span>
                )}
              </div>
              <h1 className="brief-title">{problem.title}</h1>
            </div>
            <span
              className={`diff-badge diff-pill-${problem.difficulty.toLowerCase()}`}
            >
              {problem.difficulty}
            </span>
          </div>

          <p className="brief-prompt">{problem.prompt}</p>

          <section className="vocl-card">
            <div className="vocl-card-head">
              <span className="section-label">CONSTRAINTS TO DEFEND</span>
              <span className="time-meta">
                {problem.constraints.length} items
              </span>
            </div>
            <div className="inner-code-box mono">
              {problem.constraints.map((c) => (
                <div key={c}>• {c}</div>
              ))}
            </div>
            <div className="optimal-ref mono">
              Optimal Reference: {problem.optimalComplexity}
            </div>
          </section>

          <section className="vocl-card accordion-card">
            <button
              type="button"
              className="accordion-trigger"
              onClick={() => setHintsOpen((prev) => !prev)}
              aria-expanded={hintsOpen}
            >
              <span className="section-label">HINTS &amp; OBJECTIVES</span>
              {hintsOpen ? (
                <ChevronUp size={18} className="muted-icon" />
              ) : (
                <ChevronDown size={18} className="muted-icon" />
              )}
            </button>
            {hintsOpen && (
              <div className="accordion-body">
                <div className="divider-line" />
                <ul className="objective-list">
                  <li>State your brute-force baseline before optimizing.</li>
                  <li>
                    Defend worst-case time &amp; space against input
                    constraints.
                  </li>
                  <li>
                    Speak naturally in English or Hinglish; interrupt anytime.
                  </li>
                </ul>
              </div>
            )}
          </section>
        </article>

        {/* Right Sticky Column (40%): Specs, Mic Ready, Start CTA */}
        <aside className="brief-right-col">
          <div className="vocl-card brief-launch-card">
            <span className="section-label">SESSION SPECS</span>

            <div className="brief-spec-stack">
              <div className="spec-row-card">
                <span className="metric-label">INPUT SCALE</span>
                <span className="spec-val mono">{inputMetric}</span>
              </div>
              <div className="spec-row-card spec-row-green">
                <span className="metric-label">TARGET COMPLEXITY</span>
                <span className="spec-val mono">{target}</span>
              </div>
              <div className="spec-row-card">
                <span className="metric-label">SPACE / FOCUS</span>
                <span className="spec-val mono">{space}</span>
              </div>
            </div>

            <div className="mic-ready-pill">
              <Radio size={15} className="tone-good" />
              <div>
                <strong>Voice-First Socratic Mode</strong>
                <span>English &amp; Hinglish · Instant barge-in enabled</span>
              </div>
            </div>

            {error && <div className="error-banner">{error}</div>}

            <button
              type="button"
              className="white-pill-cta"
              onClick={onStart}
              disabled={starting}
            >
              {starting ? (
                <>
                  <Loader2 size={20} className="spin" />
                  Connecting Live Voice...
                </>
              ) : (
                <>
                  <Mic size={20} />
                  Start Audio Session
                </>
              )}
            </button>

            <p className="disclosure-note">
              <ShieldAlert size={13} />
              Hackathon demo sessions are logged for evaluation analytics
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
