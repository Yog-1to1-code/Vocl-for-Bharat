import { useMemo, useState } from 'react';
import { ChevronRight, Clock } from 'lucide-react';
import type { SavedSessionRecord } from '../lib/storage';

interface GradesViewProps {
  sessions: SavedSessionRecord[];
  onOpenSession: (record: SavedSessionRecord) => void;
  onGoToDrills: () => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return '';
  }
}

function scoreColorClass(score: number): string {
  if (score >= 7.5) return 'tone-good';
  if (score >= 5) return 'tone-warn';
  return 'tone-bad';
}

function scoreStrokeColor(score: number): string {
  if (score >= 7.5) return '#30D158';
  if (score >= 6.0) return '#FFD600';
  if (score >= 4.0) return '#FF9230';
  return '#FF4245';
}

function extractAxisScore(
  scorecard: SavedSessionRecord['scorecard'],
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

interface ChartPoint {
  record: SavedSessionRecord;
  x: number;
  y: number;
  score: number;
}

export function GradesView({
  sessions,
  onOpenSession,
  onGoToDrills,
}: GradesViewProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const avgScore = useMemo(() => {
    if (sessions.length === 0) return 0;
    const sum = sessions.reduce((acc, s) => acc + s.scorecard.overallScore, 0);
    return Math.round((sum / sessions.length) * 10) / 10;
  }, [sessions]);

  const bestScore = useMemo(() => {
    if (sessions.length === 0) return 0;
    return Math.max(...sessions.map((s) => s.scorecard.overallScore));
  }, [sessions]);

  const totalMin = useMemo(
    () =>
      Math.round(
        (sessions.reduce((acc, s) => acc + s.durationSec, 0) / 60) * 10
      ) / 10,
    [sessions]
  );

  // Chronological last 12 sessions for the SVG Line + Gradient Area Chart
  const trendSessions = useMemo(
    () => [...sessions].slice(0, 12).reverse(),
    [sessions]
  );

  const rubricAverages = useMemo(() => {
    const dims: Array<{
      camelKey:
        | 'correctnessScore'
        | 'complexityScore'
        | 'edgeCasesScore'
        | 'communicationScore';
      snakeKey: string;
      label: string;
    }> = [
      {
        camelKey: 'correctnessScore',
        snakeKey: 'correctness_score',
        label: 'Problem & Approach',
      },
      {
        camelKey: 'complexityScore',
        snakeKey: 'complexity_score',
        label: 'Complexity Rigor',
      },
      {
        camelKey: 'edgeCasesScore',
        snakeKey: 'edge_cases_score',
        label: 'Edge-Case Coverage',
      },
      {
        camelKey: 'communicationScore',
        snakeKey: 'communication_score',
        label: 'Communication',
      },
    ];

    return dims.map((dim) => {
      const valid = sessions
        .map((s) => extractAxisScore(s.scorecard, dim.camelKey, dim.snakeKey))
        .filter((v): v is number => v !== null);
      const avg =
        valid.length > 0
          ? Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 10) /
            10
          : 0;
      return {
        label: dim.label,
        avg,
        pct: Math.max(0, Math.min(100, Math.round((avg / 10) * 100))),
      };
    });
  }, [sessions]);

  // SVG chart geometry
  const chartW = 640;
  const chartH = 220;
  const padL = 36;
  const padR = 18;
  const padT = 18;
  const padB = 30;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const points: ChartPoint[] = useMemo(() => {
    const n = trendSessions.length;
    if (n === 0) return [];
    return trendSessions.map((record, i) => {
      const score = Math.max(0, Math.min(10, record.scorecard.overallScore));
      const x = n === 1 ? padL + plotW / 2 : padL + (i / (n - 1)) * plotW;
      const y = padT + (1 - score / 10) * plotH;
      return { record, x, y, score };
    });
  }, [trendSessions, plotW, plotH]);

  const linePath = useMemo(() => {
    if (points.length === 0) return '';
    if (points.length === 1) return '';
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[Math.max(0, i - 1)];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[Math.min(points.length - 1, i + 2)];
      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = Math.max(padT, Math.min(padT + plotH, p1.y + (p2.y - p0.y) / 6));
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = Math.max(padT, Math.min(padT + plotH, p2.y - (p3.y - p1.y) / 6));
      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
  }, [points, plotH]);

  const areaPath = useMemo(() => {
    if (points.length < 2) return '';
    const bottomY = padT + plotH;
    const first = points[0];
    const last = points[points.length - 1];
    return `${linePath} L ${last.x.toFixed(1)} ${bottomY} L ${first.x.toFixed(1)} ${bottomY} Z`;
  }, [linePath, points, plotH]);

  const avgY = padT + (1 - Math.max(0, Math.min(10, avgScore)) / 10) * plotH;
  const activePoint = hoveredIdx !== null ? points[hoveredIdx] ?? null : null;

  return (
    <div className="workspace-container">
      <header className="view-hero-header">
        <div>
          <h1 className="view-title">Grades</h1>
          <p className="view-subtitle">Less guessing. More evidence.</p>
        </div>
        <span className="pill-badge">
          {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}
        </span>
      </header>

      {sessions.length === 0 ? (
        <section className="empty-state grades-empty">
          <h2 className="empty-title">No graded sessions yet</h2>
          <p className="empty-copy">
            Complete a voice drill to unlock your Big-O autopsy, missed edge
            cases, and Socratic coaching report.
          </p>
          <button
            type="button"
            className="white-pill-cta compact-cta"
            onClick={onGoToDrills}
          >
            Browse Drills
          </button>
        </section>
      ) : (
        <>
          <section className="kpi-grid kpi-grid-4">
            <div className="kpi-card">
              <span className="section-label">TOTAL DRILLS</span>
              <span className="kpi-value">{sessions.length}</span>
            </div>
            <div className="kpi-card">
              <span className="section-label">AVERAGE SCORE</span>
              <span className={`kpi-value ${scoreColorClass(avgScore)}`}>
                {avgScore}/10
              </span>
            </div>
            <div className="kpi-card">
              <span className="section-label">BEST SCORE</span>
              <span className={`kpi-value ${scoreColorClass(bestScore)}`}>
                {bestScore}/10
              </span>
            </div>
            <div className="kpi-card">
              <span className="section-label">PRACTICE TIME</span>
              <span className="kpi-value">{totalMin} min</span>
            </div>
          </section>

          <section className="grades-analytics-row">
            {/* Left (~65%): SVG Line + Gradient Area Chart */}
            <div className="vocl-card score-chart-card">
              <div className="vocl-card-head">
                <span className="section-label">SCORE PROGRESSION</span>
                <span className="time-meta">
                  Last {trendSessions.length}{' '}
                  {trendSessions.length === 1 ? 'session' : 'sessions'}
                </span>
              </div>

              <div className="score-chart-wrap">
                <svg
                  className="score-chart-svg"
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  role="img"
                  aria-label="Score progression line chart"
                >
                  <defs>
                    <linearGradient
                      id="voclScoreArea"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor="#28D763"
                        stopOpacity="0.28"
                      />
                      <stop
                        offset="100%"
                        stopColor="#28D763"
                        stopOpacity="0.0"
                      />
                    </linearGradient>
                  </defs>

                  {/* Y-axis gridlines (10, 5, 0) */}
                  {[10, 5, 0].map((tick) => {
                    const y = padT + (1 - tick / 10) * plotH;
                    return (
                      <g key={tick}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={chartW - padR}
                          y2={y}
                          stroke="rgba(255,255,255,0.06)"
                          strokeWidth="1"
                        />
                        <text
                          x={padL - 10}
                          y={y + 4}
                          textAnchor="end"
                          className="score-chart-axis"
                        >
                          {tick}
                        </text>
                      </g>
                    );
                  })}

                  {/* Dashed Average reference line */}
                  <line
                    x1={padL}
                    y1={avgY}
                    x2={chartW - padR}
                    y2={avgY}
                    stroke="rgba(255,255,255,0.22)"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                  <text
                    x={chartW - padR}
                    y={Math.max(padT + 10, avgY - 6)}
                    textAnchor="end"
                    className="score-chart-avg-label"
                  >
                    Avg {avgScore}
                  </text>

                  {/* Gradient Area Fill */}
                  {areaPath && (
                    <path d={areaPath} fill="url(#voclScoreArea)" />
                  )}

                  {/* Trend Line */}
                  {points.length >= 2 && (
                    <path
                      d={linePath}
                      fill="none"
                      stroke="#28D763"
                      strokeWidth="2.25"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* X-axis sparse date labels */}
                  {points.map((p, idx) => {
                    const showLabel =
                      points.length <= 6 ||
                      idx === 0 ||
                      idx === points.length - 1 ||
                      idx % Math.ceil(points.length / 4) === 0;
                    if (!showLabel) return null;
                    return (
                      <text
                        key={`xl-${p.record.id}`}
                        x={p.x}
                        y={chartH - 6}
                        textAnchor="middle"
                        className="score-chart-axis"
                      >
                        {formatShortDate(p.record.completedAt)}
                      </text>
                    );
                  })}

                  {/* Subtle single-session marker if only 1 session exists */}
                  {points.length === 1 && (
                    <circle
                      cx={points[0].x}
                      cy={points[0].y}
                      r={4.5}
                      fill={scoreStrokeColor(points[0].score)}
                      stroke="#111114"
                      strokeWidth="2"
                    />
                  )}

                  {/* Active hover crosshair & single highlight dot */}
                  {activePoint && (
                    <g pointerEvents="none">
                      <line
                        x1={activePoint.x}
                        y1={padT}
                        x2={activePoint.x}
                        y2={padT + plotH}
                        stroke="rgba(255,255,255,0.16)"
                        strokeWidth="1"
                      />
                      <circle
                        cx={activePoint.x}
                        cy={activePoint.y}
                        r={9}
                        fill={scoreStrokeColor(activePoint.score)}
                        opacity="0.2"
                      />
                      <circle
                        cx={activePoint.x}
                        cy={activePoint.y}
                        r={5}
                        fill={scoreStrokeColor(activePoint.score)}
                        stroke="#111114"
                        strokeWidth="2"
                      />
                    </g>
                  )}

                  {/* Invisible vertical hover columns for Apple Stocks-style scrubbing */}
                  {points.map((p, idx) => {
                    const prevX = idx === 0 ? padL : (points[idx - 1].x + p.x) / 2;
                    const nextX =
                      idx === points.length - 1
                        ? chartW - padR
                        : (p.x + points[idx + 1].x) / 2;
                    return (
                      <rect
                        key={p.record.id}
                        x={prevX}
                        y={padT}
                        width={Math.max(12, nextX - prevX)}
                        height={plotH}
                        fill="transparent"
                        className="score-chart-point"
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        onClick={() => onOpenSession(p.record)}
                      />
                    );
                  })}
                </svg>

                {activePoint && (
                  <div
                    className="score-chart-tooltip"
                    style={{
                      left: `${(activePoint.x / chartW) * 100}%`,
                      top: `${Math.max(8, (activePoint.y / chartH) * 100 - 8)}%`,
                    }}
                  >
                    <div className="score-tooltip-title">
                      {activePoint.record.problem.title}
                    </div>
                    <div className="score-tooltip-meta mono">
                      <span>{formatShortDate(activePoint.record.completedAt)}</span>
                      <span>·</span>
                      <span className={scoreColorClass(activePoint.score)}>
                        {activePoint.score}/10
                      </span>
                      <span>·</span>
                      <span>{formatDuration(activePoint.record.durationSec)}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right (~35%): 4-Dimension Rubric Breakdown */}
            <div className="vocl-card rubric-card">
              <div className="vocl-card-head">
                <span className="section-label">WHERE YOU STAND</span>
                <span className="time-meta">4-axis avg</span>
              </div>

              <div className="rubric-list">
                {rubricAverages.map((item) => {
                  const barColor = scoreStrokeColor(item.avg);
                  return (
                    <div key={item.label} className="rubric-row">
                      <div className="rubric-meta">
                        <span className="rubric-label">{item.label}</span>
                        <span
                          className="rubric-score mono"
                          style={{ color: barColor }}
                        >
                          {item.avg.toFixed(1)} / 10
                        </span>
                      </div>
                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{
                            width: `${item.pct}%`,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="grades-table-card">
            <div className="grades-table-header">
              <span>DRILL</span>
              <span>APPROACH</span>
              <span>DURATION</span>
              <span>SCORE</span>
              <span />
            </div>

            {sessions.map((record) => (
              <button
                key={record.id}
                type="button"
                className="grades-table-row"
                onClick={() => onOpenSession(record)}
              >
                <div className="grades-col-title">
                  <span className="drill-title">{record.problem.title}</span>
                  <div className="drill-meta-strip">
                    <span className="tag-chip">{record.problem.category}</span>
                    <span className="sub-tag">
                      {formatDate(record.completedAt)}
                    </span>
                  </div>
                </div>

                <div
                  className="grades-col-complexity mono"
                  title={`${record.scorecard.userComplexity} · Target: ${record.scorecard.optimalComplexity}`}
                >
                  <span className="complexity-single-line">
                    {record.scorecard.userComplexity}
                  </span>
                </div>

                <div className="grades-col-duration">
                  <Clock size={12} /> {formatDuration(record.durationSec)}
                </div>

                <div className="grades-col-score">
                  <span
                    className={`grade-score-pill mono ${scoreColorClass(
                      record.scorecard.overallScore
                    )}`}
                  >
                    {record.scorecard.overallScore}/10
                  </span>
                </div>

                <ChevronRight
                  size={17}
                  className="muted-icon grades-col-arrow"
                />
              </button>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
