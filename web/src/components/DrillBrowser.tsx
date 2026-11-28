import { useMemo, useState } from 'react';
import { ChevronRight, Flame, Search } from 'lucide-react';
import type { Problem, ProblemCategory, ProblemDifficulty } from '../types';

interface DrillBrowserProps {
  problems: Problem[];
  loading: boolean;
  streakDays: number;
  completedToday: boolean;
  onSelectProblem: (problem: Problem) => void;
}

const CATEGORIES: Array<'All' | ProblemCategory> = [
  'All',
  'DSA',
  'System Design',
  'DevOps',
  'CS Fundamentals',
];

const DIFFICULTIES: Array<'All' | ProblemDifficulty> = [
  'All',
  'Easy',
  'Medium',
  'Hard',
];

export function DrillBrowser({
  problems,
  loading,
  streakDays,
  completedToday,
  onSelectProblem,
}: DrillBrowserProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | ProblemCategory>('All');
  const [difficulty, setDifficulty] = useState<'All' | ProblemDifficulty>('All');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return problems.filter((p) => {
      if (category !== 'All' && p.category !== category) return false;
      if (difficulty !== 'All' && p.difficulty !== difficulty) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [problems, query, category, difficulty]);

  return (
    <div className="workspace-container drills-workspace">
      <header className="view-hero-header">
        <div>
          <h1 className="view-title">Drills</h1>
          <p className="view-subtitle">
            Choose a topic and think out loud in English or Hinglish.
          </p>
        </div>

        <div
          className={`streak-pill ${
            streakDays > 0 ? 'streak-active' : 'streak-idle'
          }`}
          title={
            completedToday
              ? 'Daily goal completed!'
              : 'Complete 1 drill today to extend your streak'
          }
        >
          <Flame size={15} className="streak-flame" />
          <span className="streak-count">
            {streakDays} {streakDays === 1 ? 'day' : 'days'} streak
          </span>
        </div>
      </header>

      {/* Clean Filter Bar */}
      <section className="drills-toolbar" aria-label="Filter drills">
        <div className="toolbar-top-row">
          <div className="search-box toolbar-search">
            <Search size={16} className="search-icon" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search drills, topics, or tags…"
              aria-label="Search interview drills"
            />
          </div>

          <div className="difficulty-segmented" aria-label="Difficulty filter">
            {DIFFICULTIES.map((diff) => (
              <button
                key={diff}
                type="button"
                className={`diff-seg-btn ${
                  difficulty === diff ? 'active' : ''
                }`}
                onClick={() => setDifficulty(diff)}
              >
                {diff}
              </button>
            ))}
          </div>
        </div>

        <div className="filter-row" role="tablist" aria-label="Category filter">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={category === cat}
              className={`filter-pill ${category === cat ? 'active' : ''}`}
              onClick={() => setCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      </section>

      {/* Focused, Decluttered Drill List */}
      {loading ? (
        <div className="empty-state">Loading drills…</div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          No drills match your current filters.
        </div>
      ) : (
        <main className="focused-drill-list" aria-label="Available drills">
          {filtered.map((problem) => (
            <button
              key={problem.id}
              type="button"
              className="focused-drill-row"
              onClick={() => onSelectProblem(problem)}
            >
              <div className="focused-row-left">
                <span className="focused-row-title">{problem.title}</span>
                <div className="focused-row-meta">
                  <span className="focused-row-cat">{problem.category}</span>
                  {problem.tags.slice(0, 2).map((tag) => (
                    <span key={tag} className="focused-row-tag">
                      · {tag}
                    </span>
                  ))}
                </div>
              </div>

              <div className="focused-row-right">
                <span
                  className={`focused-diff-label diff-text-${problem.difficulty.toLowerCase()}`}
                >
                  <span
                    className={`focused-diff-dot dot-${problem.difficulty.toLowerCase()}`}
                  />
                  {problem.difficulty}
                </span>
                <span className="focused-row-time">
                  {problem.estimatedMinutes}m
                </span>
                <ChevronRight size={17} className="focused-row-chevron" />
              </div>
            </button>
          ))}
        </main>
      )}
    </div>
  );
}
