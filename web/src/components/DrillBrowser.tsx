import { useMemo, useState } from 'react';
import { ArrowUpRight, Clock, Search } from 'lucide-react';
import type { Problem, ProblemCategory, ProblemDifficulty } from '../types';

interface DrillBrowserProps {
  problems: Problem[];
  loading: boolean;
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
        p.tags.some((t) => t.toLowerCase().includes(q)) ||
        p.prompt.toLowerCase().includes(q)
      );
    });
  }, [problems, query, category, difficulty]);

  return (
    <div className="workspace-container">
      <header className="view-hero-header">
        <div>
          <h1 className="view-title">Interview drills</h1>
          <p className="view-subtitle">
            Hands-free Socratic voice practice · Indian English &amp; Hinglish
          </p>
        </div>
        <span className="pill-badge mono">
          <span className="live-dot" />
          {filtered.length} / {problems.length} DRILLS
        </span>
      </header>

      <section className="toolbar-card" aria-label="Filter drills">
        <div className="toolbar-top-row">
          <div className="search-box toolbar-search">
            <Search size={17} className="search-icon" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search DSA, UPI Ledger, K8s OOM, ACID..."
              aria-label="Search interview drills"
            />
          </div>

          <div className="difficulty-row" aria-label="Difficulty filter">
            {DIFFICULTIES.map((diff) => (
              <button
                key={diff}
                type="button"
                className={`diff-pill mono ${
                  difficulty === diff ? 'active' : ''
                }`}
                onClick={() => setDifficulty(diff)}
              >
                {diff === 'All' ? 'ALL' : diff.toUpperCase()}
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

      {loading ? (
        <div className="empty-state">Loading interview drills...</div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          No drills match your filters. Try clearing your search query.
        </div>
      ) : (
        <main className="drill-card-grid">
          {filtered.map((problem) => (
            <button
              key={problem.id}
              type="button"
              className="drill-grid-card"
              onClick={() => onSelectProblem(problem)}
            >
              <div className="drill-card-head">
                <span className="tag-chip">{problem.category}</span>
                <span
                  className={`diff-badge-xs mono diff-pill-${problem.difficulty.toLowerCase()}`}
                >
                  {problem.difficulty.toUpperCase()}
                </span>
              </div>

              <h2 className="drill-grid-title">{problem.title}</h2>
              <p className="drill-grid-excerpt">{problem.prompt}</p>

              <div className="drill-grid-footer">
                <div className="drill-grid-tags">
                  {problem.tags.slice(0, 2).map((tag) => (
                    <span key={tag} className="sub-tag-pill">
                      {tag}
                    </span>
                  ))}
                </div>
                <span className="drill-grid-time mono">
                  <Clock size={12} /> {problem.estimatedMinutes}m
                  <ArrowUpRight size={14} className="card-arrow" />
                </span>
              </div>
            </button>
          ))}
        </main>
      )}
    </div>
  );
}
