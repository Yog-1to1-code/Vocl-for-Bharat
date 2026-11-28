import { useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Loader2,
  Mic,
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

function extractShortTarget(optimalComplexity: string): {
  target: string;
  space: string;
} {
  const parts = optimalComplexity.split(',');
  const timePart = parts[0]?.replace(/\btime\b/i, '').trim() || 'Optimal';
  const spacePart = parts[1]?.replace(/\bspace\b/i, '').trim() || 'Minimal';
  return {
    target: timePart.length > 16 ? timePart.slice(0, 16) : timePart,
    space: spacePart.length > 14 ? spacePart.slice(0, 14) : spacePart,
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
  const { target, space } = extractShortTarget(problem.optimalComplexity);
  const inputMetric = problem.constraints[0]?.slice(0, 18) || 'Standard';

  return (
    <div className="page-shell brief-shell">
      <header className="brief-topbar">
        <button
          type="button"
          className="icon-back-btn"
          onClick={onBack}
          disabled={starting}
          aria-label="Back to drills"
        >
          <ChevronLeft size={20} />
        </button>
        <span className="brief-topbar-title">{problem.title}</span>
        <span className="brief-topbar-time mono">{problem.estimatedMinutes} min</span>
      </header>

      <article className="brief-content">
        <div className="brief-headline-row">
          <h1 className="brief-title">{problem.title}</h1>
          <span
            className={`diff-badge mono diff-pill-${problem.difficulty.toLowerCase()}`}
          >
            {problem.difficulty.toUpperCase()}
          </span>
        </div>

        <p className="brief-prompt">{problem.prompt}</p>

        <div className="metric-strip">
          <div className="metric-box">
            <span className="metric-label mono">INPUT</span>
            <span className="metric-val mono">{inputMetric}</span>
          </div>
          <div className="metric-box metric-box-green">
            <span className="metric-label mono">TARGET</span>
            <span className="metric-val mono">{target}</span>
          </div>
          <div className="metric-box">
            <span className="metric-label mono">SPACE</span>
            <span className="metric-val mono">{space}</span>
          </div>
        </div>

        <section className="vocl-card">
          <div className="vocl-card-head">
            <span className="section-label mono">CONSTRAINTS TO DEFEND</span>
            <span className="cat-green mono">● {problem.category.toUpperCase()}</span>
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
            <span className="section-label mono">HINTS &amp; OBJECTIVES</span>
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
                <li>Defend worst-case time &amp; space against input constraints.</li>
                <li>Speak naturally in English or Hinglish; barge in anytime.</li>
              </ul>
            </div>
          )}
        </section>

        {error && <div className="error-banner">{error}</div>}

        <div className="brief-cta-dock">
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
      </article>
    </div>
  );
}
