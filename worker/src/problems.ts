import rawProblems from '../../shared/problems.json';
import type { Problem } from './types';

export const PROBLEMS: readonly Problem[] = rawProblems as Problem[];

const PROBLEM_MAP = new Map<string, Problem>(
  PROBLEMS.map((problem) => [problem.id, problem])
);

export function getProblemById(problemId: string): Problem | undefined {
  return PROBLEM_MAP.get(problemId);
}
