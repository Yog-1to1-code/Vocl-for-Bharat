import { Check, Loader2 } from 'lucide-react';
import type { Problem } from '../types';

export type GradingStepIndex = 0 | 1 | 2;

interface GradingScreenProps {
  problem: Problem;
  step: GradingStepIndex;
  error: string | null;
  onRetryGrading?: () => void;
  onReturnToGrades: () => void;
}

const STEPS = [
  'Saving audio',
  'Evaluating approach',
  'Building scorecard',
] as const;

export function GradingScreen({
  problem,
  step,
  error,
  onReturnToGrades,
}: GradingScreenProps) {
  return (
    <div className="grading-canvas">
      <div className="grading-card">
        <div className="grading-spinner-wrap" aria-hidden="true">
          <Loader2 size={28} className="spin grading-spinner" />
        </div>

        <h1 className="grading-title">Grading your response…</h1>
        <p className="grading-problem">{problem.title}</p>

        <ol className="grading-steps">
          {STEPS.map((label, idx) => {
            const done = idx < step;
            const active = idx === step && !error;
            return (
              <li
                key={label}
                className={`grading-step ${done ? 'done' : ''} ${
                  active ? 'active' : ''
                }`}
              >
                <span className="grading-step-dot">
                  {done ? <Check size={12} strokeWidth={2.8} /> : null}
                </span>
                <span>{label}</span>
              </li>
            );
          })}
        </ol>

        {error && (
          <div className="grading-error-box">
            <p className="error-banner">{error}</p>
            <button
              type="button"
              className="secondary-pill-btn"
              onClick={onReturnToGrades}
            >
              Return to Grades
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
