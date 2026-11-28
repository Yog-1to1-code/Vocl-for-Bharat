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

function formatInputMetric(problem: Problem): string {
  const first = problem.constraints[0] || '';
  if (!first) return 'Standard';

  // Extract concise upper bound for DSA constraints like "1 <= s.length <= 10^4" -> "N <= 10^4"
  const boundMatch = first.match(/<=\s*([0-9]+\s*\*?\s*10\^[0-9]+|[0-9,]+[KMB]?)/i);
  if (boundMatch && problem.category === 'DSA') {
    return `N <= ${boundMatch[1].replace(/\s+/g, '')}`;
  }

  // Extract concise scale metric for System Design / DevOps (e.g., "50,000 TPS", "2M concurrent", "100M rows")
  const scaleMatch = first.match(
    /([0-9,.]+\s*[KMB]?\s*(?:TPS|RPS|users|riders|writes|rows|connections|ms|sec))/i
  );
  if (scaleMatch) {
    return scaleMatch[1].replace(/\s+/g, ' ').trim();
  }

  if (first.length <= 24) return first;
  return first.split(',')[0].split('—')[0].trim().slice(0, 26);
}

function formatTargetAndSpace(problem: Problem): {
  target: string;
  space: string;
} {
  const raw = problem.optimalComplexity || '';
  // Remove parenthetical notes and alternative clauses after semicolons
  const primary = raw.split(';')[0].replace(/\([^)]*\)/g, '').trim();

  // Match Big-O expressions like O(N^2), O(N log k), O(log(min(m, n))), O(1)
  const bigOs = raw.match(/O\([^;]+?\)(?=\s*(?:time|space|,|;|$))/gi);
  if (bigOs && bigOs.length >= 2) {
    return {
      target: bigOs[0].trim(),
      space: bigOs[1].trim(),
    };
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
    return {
      target: plusParts[0],
      space: plusParts[1],
    };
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
