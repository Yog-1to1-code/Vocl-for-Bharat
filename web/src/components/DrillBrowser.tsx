import { useMemo, useState } from 'react';
import { ChevronRight, Search, Smartphone } from 'lucide-react';
import { APK_RELEASE_URL } from '../lib/api';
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
    <div className="page-shell">
      <header className="top-header">
        <div className="brand-row">
          <div className="brand-mark">
            <img src="/vocl-mark.svg" alt="Vocl" className="brand-mark-img" />
          </div>
          <div>
            <h1 className="brand-title">Vocl</h1>
            <p className="brand-subtitle">
              Hands-Free Socratic Drills · Indian English &amp; Hinglish
            </p>
          </div>
        </div>
        <span className="pill-badge mono">
          <span className="live-dot" />
          {problems.length} DRILLS
        </span>
      </header>

      <a
        href={APK_RELEASE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="apk-banner"
      >
        <div className="apk-banner-left">
          <span className="apk-icon">
            <Smartphone size={16} />
          </span>
          <span>
            Want locked-screen Pocket Mode?{' '}
            <strong>Download Hackathon Android APK</strong>
          </span>
        </div>
        <ChevronRight size={16} className="muted-icon" />
      </a>

      <section className="controls-stack" aria-label="Filter drills">
        <div className="search-box">
          <Search size={17} className="search-icon" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search DSA, UPI Ledger, K8s OOM, ACID..."
            aria-label="Search interview drills"
          />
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

        <div className="difficulty-row" aria-label="Difficulty filter">
          {DIFFICULTIES.map((diff) => (
            <button
              key={diff}
              type="button"
              className={`diff-pill mono ${difficulty === diff ? 'active' : ''} ${
                diff !== 'All' ? `diff-${diff.toLowerCase()}` : ''
              }`}
              onClick={() => setDifficulty(diff)}
            >
              {diff === 'All' ? 'ANY DIFFICULTY' : diff.toUpperCase()}
            </button>
          ))}
        </div>
      </section>

      {loading ? (
        <div className="empty-state">Loading interview drills...</div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          No drills match your filters. Try clearing the search query.
        </div>
      ) : (
        <main className="drill-list-card">
          {filtered.map((problem) => (
            <button
              key={problem.id}
              type="button"
              className="drill-row"
              onClick={() => onSelectProblem(problem)}
            >
              <div className="drill-row-main">
                <h2 className="drill-title">{problem.title}</h2>
                <div className="drill-meta-strip">
                  <span className="tag-chip">{problem.category}</span>
                  <span className="time-meta mono">{problem.estimatedMinutes}m</span>
                  {problem.tags.slice(0, 2).map((tag) => (
                    <span key={tag} className="sub-tag">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>

              <div className="drill-row-right">
                <span
                  className={`diff-indicator dot-${problem.difficulty.toLowerCase()}`}
                  title={problem.difficulty}
                />
                <ChevronRight size={18} className="muted-icon" />
              </div>
            </button>
          ))}
        </main>
      )}
    </div>
  );
}
