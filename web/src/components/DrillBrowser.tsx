import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronRight, Flame, Search } from 'lucide-react';
import type {
  Problem,
  ProblemCategory,
  ProblemDifficulty,
  QuotaStatus,
} from '../types';

interface DrillBrowserProps {
  problems: Problem[];
  loading: boolean;
  streakDays: number;
  completedToday: boolean;
  bestScores: Record<string, number>;
  quota: QuotaStatus | null;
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

// Balanced flagship mix surfaced at the top of the default "All" view
const FEATURED_IDS: readonly string[] = [
  'dsa-longest-palindromic-substring',
  'sd-upi-payment-ledger',
  'sd-irctc-tatkal-queue',
  'dsa-lru-cache',
  'devops-postgres-99-cpu',
];

export function DrillBrowser({
  problems,
  loading,
  streakDays,
  completedToday,
  bestScores,
  quota,
  onSelectProblem,
}: DrillBrowserProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | ProblemCategory>('All');
  const [difficulty, setDifficulty] = useState<'All' | ProblemDifficulty>('All');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Desktop keyboard shortcuts: `/` focuses search, `Esc` clears & blurs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (e.key === '/' && !isInputFocused && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape' && isInputFocused) {
        setQuery('');
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const orderedProblems = useMemo(() => {
    const rank = new Map<string, number>(
      FEATURED_IDS.map((id, idx) => [id, idx])
    );
    return [...problems].sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id)! : 999;
      const rb = rank.has(b.id) ? rank.get(b.id)! : 999;
      return ra - rb;
    });
  }, [problems]);

  const upNextProblem = useMemo(() => {
    if (!orderedProblems.length) return null;
    return (
      orderedProblems.find((p) => bestScores[p.id] === undefined) ??
      orderedProblems[0]
    );
  }, [orderedProblems, bestScores]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base =
      category === 'All' && difficulty === 'All' && !q
        ? orderedProblems
        : problems;

    return base.filter((p) => {
      if (category !== 'All' && p.category !== category) return false;
      if (difficulty !== 'All' && p.difficulty !== difficulty) return false;
      if (!q) return true;
      const numericQ = q.replace(/^(?:lc\s*#?|#)/i, '').trim();
      const matchesLcNumber =
        p.leetcodeNumber !== undefined &&
        numericQ.length > 0 &&
        /^\d+$/.test(numericQ) &&
        String(p.leetcodeNumber) === numericQ;
      const matchesLcPrefix =
        p.leetcodeNumber !== undefined &&
        (`#${p.leetcodeNumber}`.includes(q) || `lc ${p.leetcodeNumber}`.includes(q));
      return (
        matchesLcNumber ||
        matchesLcPrefix ||
        p.title.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [orderedProblems, problems, query, category, difficulty]);

  return (
    <div className="workspace-container drills-workspace">
      <header className="view-hero-header">
        <div>
          <h1 className="view-title">Drills</h1>
          <p className="view-subtitle">
            Choose a topic and think out loud in English or Hinglish.
          </p>
        </div>

        <div className="drill-meta-strip">
          {quota && (
            <span className="pill-badge mono">
              {quota.isUnlimited
                ? 'Unlimited'
                : quota.remainingSeconds !== null && quota.remainingSeconds <= 0
                  ? '0m left today'
                  : `${Math.ceil((quota.remainingSeconds ?? 900) / 60)}m left today`}
            </span>
          )}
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
            <span>
              {streakDays} {streakDays === 1 ? 'day' : 'days'} streak
            </span>
          </div>
        </div>
      </header>

      {/* Quiet Single-Row Up Next Spotlight */}
      {!loading && upNextProblem && (
        <section className="upnext-card" aria-label="Recommended next drill">
          <div className="upnext-left">
            <span className="upnext-eyebrow">UP NEXT</span>
            <div className="upnext-title-row">
              <strong className="upnext-title">{upNextProblem.title}</strong>
              <span className="upnext-meta">
                {upNextProblem.category} · {upNextProblem.difficulty} ·{' '}
                {upNextProblem.estimatedMinutes}m
              </span>
            </div>
          </div>
          <button
            type="button"
            className="white-pill-btn"
            onClick={() => onSelectProblem(upNextProblem)}
          >
            Start
            <ArrowRight size={15} />
          </button>
        </section>
      )}

      {/* Clean Filter Bar */}
      <section className="drills-toolbar" aria-label="Filter drills">
        <div className="toolbar-top-row">
          <div className="search-box toolbar-search">
            <Search size={16} className="search-icon" />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search drills, #146, topics, or tags…"
              aria-label="Search interview drills"
            />
            {!query && <kbd className="search-kbd">/</kbd>}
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
          {filtered.map((problem) => {
            const best = bestScores[problem.id];
            return (
              <button
                key={problem.id}
                type="button"
                className="focused-drill-row"
                onClick={() => onSelectProblem(problem)}
              >
                <div className="focused-row-left">
                  <span className="focused-row-title">
                    {problem.leetcodeNumber !== undefined && (
                      <span className="lc-num-label mono">
                        #{problem.leetcodeNumber}
                      </span>
                    )}
                    {problem.title}
                  </span>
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
                  {best !== undefined && (
                    <span className="best-score-pill mono">{best}/10</span>
                  )}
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
            );
          })}
        </main>
      )}
    </div>
  );
}
