import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  MessageSquare,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { AutopsyScorecard as ScorecardData, Problem } from '../types';

interface AutopsyScorecardProps {
  problem: Problem;
  scorecard: ScorecardData;
  durationSec: number;
  onTryAnother: () => void;
}

function scoreTone(score: number): string {
  if (score >= 7.5) return 'tone-good';
  if (score >= 4.5) return 'tone-warn';
  return 'tone-bad';
}

export function AutopsyScorecard({
  problem,
  scorecard,
  durationSec,
  onTryAnother,
}: AutopsyScorecardProps) {
  const mins = Math.floor(durationSec / 60);
  const secs = durationSec % 60;

  return (
    <div className="page-shell autopsy-shell">
      <header className="autopsy-hero">
        <div className="autopsy-brand-pill mono">
          <img src="/vocl-mark.svg" alt="Vocl" className="mini-mark" />
          AUTOPSY SCORECARD
        </div>

        <h1 className="autopsy-title">{problem.title}</h1>
        <p className="autopsy-meta mono">
          {problem.category} · {problem.difficulty} · {mins}m {secs}s ·{' '}
          {scorecard.hintsUsed} hint{scorecard.hintsUsed === 1 ? '' : 's'}
        </p>

        <div className={`score-badge mono ${scoreTone(scorecard.overallScore)}`}>
          <span className="score-value">{scorecard.overallScore}</span>
          <span className="score-denom">/10</span>
        </div>

        <p className="autopsy-summary">{scorecard.summary}</p>
      </header>

      <section className="complexity-grid" aria-label="Complexity comparison">
        <div className="vocl-card">
          <div className="card-heading mono">
            <Cpu size={15} />
            YOUR COMPLEXITY
          </div>
          <p className="complexity-text mono">{scorecard.userComplexity}</p>
        </div>

        <div className="vocl-card surface-optimal">
          <div className="card-heading mono">
            <CheckCircle2 size={15} />
            OPTIMAL TARGET
          </div>
          <p className="complexity-text mono">{scorecard.optimalComplexity}</p>
        </div>
      </section>

      <section className="vocl-card">
        <div className="card-heading mono">
          <AlertTriangle size={15} />
          MISSED EDGE CASES
        </div>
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

      <section className="vocl-card">
        <div className="card-heading mono">
          <Sparkles size={15} />
          LOGIC ISSUES &amp; GAPS
        </div>
        {scorecard.logicIssues.length === 0 ? (
          <p className="clean-pass">No major logical flaws detected.</p>
        ) : (
          <ul className="issue-list">
            {scorecard.logicIssues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="vocl-card">
        <div className="card-heading mono">
          <MessageSquare size={15} />
          COMMUNICATION FEEDBACK
        </div>
        <p className="feedback-copy">{scorecard.communicationFeedback}</p>
      </section>

      <button type="button" className="white-pill-cta" onClick={onTryAnother}>
        <RotateCcw size={18} />
        Try Another Drill
      </button>
    </div>
  );
}
