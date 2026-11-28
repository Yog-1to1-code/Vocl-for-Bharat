import { Loader2 } from 'lucide-react';

interface GradingScreenProps {
  error: string | null;
  onReturnToGrades: () => void;
}

export function GradingScreen({
  error,
  onReturnToGrades,
}: GradingScreenProps) {
  return (
    <div className="grading-canvas">
      <div className="grading-minimal">
        {!error ? (
          <>
            <Loader2
              size={28}
              className="spin grading-minimal-spinner"
              aria-hidden="true"
            />
            <p className="grading-minimal-text">Grading your drill...</p>
          </>
        ) : (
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
