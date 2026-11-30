import type { AutopsyScorecard } from '../types';

/**
 * Shared 4-tier Apple Dark Mode semantic color helper for all Vocl score readouts.
 * - < 4.0   -> System Red    (#FF4245)
 * - 4.0-5.9 -> System Orange (#FF9230)
 * - 6.0-7.4 -> System Yellow (#FFD600)
 * - >= 7.5  -> System Green  (#30D158)
 */
export function getScoreColor(score: number): string {
  if (score >= 7.5) return '#30D158';
  if (score >= 6.0) return '#FFD600';
  if (score >= 4.0) return '#FF9230';
  return '#FF4245';
}

export function extractAxisScore(
  scorecard: AutopsyScorecard,
  camelKey:
    | 'correctnessScore'
    | 'complexityScore'
    | 'edgeCasesScore'
    | 'communicationScore',
  snakeKey: string
): number | null {
  const raw = scorecard as unknown as Record<string, unknown>;
  const camelVal = raw[camelKey];
  if (typeof camelVal === 'number' && !Number.isNaN(camelVal)) return camelVal;
  const snakeVal = raw[snakeKey];
  if (typeof snakeVal === 'number' && !Number.isNaN(snakeVal)) return snakeVal;
  const overall = raw.overallScore ?? raw.overall_score;
  if (typeof overall === 'number' && !Number.isNaN(overall)) return overall;
  return null;
}
