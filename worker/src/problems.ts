import rawProblems from '../../shared/problems.json';
import type { Problem } from './types';

const DIFFICULTY_RANK: Record<string, number> = { Easy: 0, Medium: 1, Hard: 2 };

// Always serve the catalog Easy -> Medium -> Hard (title as tie-breaker),
// regardless of entry order in shared/problems.json.
export const PROBLEMS: readonly Problem[] = [...(rawProblems as Problem[])].sort((a, b) => {
  const rankDiff = (DIFFICULTY_RANK[a.difficulty] ?? 3) - (DIFFICULTY_RANK[b.difficulty] ?? 3);
  if (rankDiff !== 0) return rankDiff;
  const titleDiff = a.title.toLowerCase().localeCompare(b.title.toLowerCase());
  return titleDiff !== 0 ? titleDiff : a.id.localeCompare(b.id);
});

const PROBLEM_MAP = new Map<string, Problem>(
  PROBLEMS.map((problem) => [problem.id, problem])
);

export function getProblemById(problemId: string): Problem | undefined {
  return PROBLEM_MAP.get(problemId);
}
