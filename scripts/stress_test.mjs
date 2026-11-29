#!/usr/bin/env node
/**
 * Controlled 4-stage concurrency & load stress test against the live Vocl Worker.
 * Zero hardcoded secrets — pass optional API_BASE_URL or JUDGE_CODE via env vars.
 *
 * Stages:
 *   1. Edge Catalog Load:        50 concurrent GET  /api/problems
 *   2. Session Start Concurrency: 15 concurrent POST /api/session/start
 *   3. Tool Call Concurrency:     10 concurrent POST /api/tool
 *   4. Grading Concurrency:        5 concurrent gzipped POST /api/session/end
 */

import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { performance } from 'node:perf_hooks';

const API_BASE_URL = (
  process.env.API_BASE_URL || 'https://vocl-for-bharat.aiprojecttester.workers.dev'
).replace(/\/+$/, '');
const JUDGE_CODE = (process.env.JUDGE_CODE || '').trim();
const REQUEST_TIMEOUT_MS = Number(process.env.STRESS_TIMEOUT_MS || 30000);
const TEST_PROBLEM_ID = 'dsa-lru-cache';

const SAMPLE_TRANSCRIPT = [
  {
    role: 'model',
    text: 'Welcome to Vocl. Today we are designing an LRU Cache with O(1) get and put. Walk me through your high-level approach.',
    timestampMs: Date.now() - 90000,
  },
  {
    role: 'user',
    text: 'I would combine a HashMap mapping key to doubly linked list node pointers with a doubly linked list ordered by recency. Dummy head and tail sentinels avoid null pointer checks. On get, if present, detach the node and move it to the front in O(1). On put, if updating an existing key, update its value and move to front without evicting. If inserting a new key at capacity, remove tail.prev from the list and also delete its key from the HashMap using the key stored inside the node.',
    timestampMs: Date.now() - 45000,
  },
  {
    role: 'model',
    text: 'Great breakdown. What about capacity equal to 1 or calling get on a missing key?',
    timestampMs: Date.now() - 25000,
  },
  {
    role: 'user',
    text: 'If capacity is 1, the dummy head and tail sentinels handle inserting and evicting the single node cleanly without special cases. Calling get on a missing key returns -1 immediately without touching the list. Both get and put are O(1) average time and O(capacity) space.',
    timestampMs: Date.now() - 10000,
  },
];

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

async function timedFetch(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const t0 = performance.now();

  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const rawText = await res.text();
    const latencyMs = performance.now() - t0;

    let json = null;
    try {
      json = JSON.parse(rawText);
    } catch {
      json = null;
    }

    return {
      ok: res.ok,
      status: res.status,
      latencyMs,
      bodyText: rawText,
      json,
      cacheHeader: res.headers.get('cf-cache-status') || '',
      timedOut: false,
      networkError: null,
    };
  } catch (err) {
    const latencyMs = performance.now() - t0;
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      latencyMs,
      bodyText: '',
      json: null,
      cacheHeader: '',
      timedOut: isAbort,
      networkError: isAbort ? `Timeout after ${REQUEST_TIMEOUT_MS}ms` : String(err?.message || err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function summarizeStage(name, concurrency, results, wallMs) {
  const latencies = results.map((r) => r.latencyMs).sort((a, b) => a - b);
  const counts = {
    s200: 0,
    s429: 0,
    s4xx: 0,
    s5xx: 0,
    timeout: 0,
    other: 0,
  };
  const cacheHits = {};
  const errorMap = new Map();

  for (const r of results) {
    if (r.cacheHeader) {
      cacheHits[r.cacheHeader] = (cacheHits[r.cacheHeader] || 0) + 1;
    }
    if (r.timedOut) {
      counts.timeout += 1;
      const key = `TIMEOUT: ${r.networkError}`;
      errorMap.set(key, (errorMap.get(key) || 0) + 1);
    } else if (r.status === 200) {
      counts.s200 += 1;
    } else if (r.status === 429) {
      counts.s429 += 1;
      const key = `HTTP 429: ${r.bodyText.slice(0, 240)}`;
      errorMap.set(key, (errorMap.get(key) || 0) + 1);
    } else if (r.status >= 500) {
      counts.s5xx += 1;
      const key = `HTTP ${r.status}: ${r.bodyText.slice(0, 240)}`;
      errorMap.set(key, (errorMap.get(key) || 0) + 1);
    } else if (r.status >= 400) {
      counts.s4xx += 1;
      const key = `HTTP ${r.status}: ${r.bodyText.slice(0, 240)}`;
      errorMap.set(key, (errorMap.get(key) || 0) + 1);
    } else {
      counts.other += 1;
      const key = `NET_ERR: ${r.networkError || r.bodyText.slice(0, 240)}`;
      errorMap.set(key, (errorMap.get(key) || 0) + 1);
    }
  }

  return {
    name,
    concurrency,
    wallMs: Math.round(wallMs),
    counts,
    cacheHits,
    min: Math.round(latencies[0] ?? 0),
    p50: percentile(latencies, 50),
    p95: percentile(latencies, 95),
    p99: percentile(latencies, 99),
    max: Math.round(latencies[latencies.length - 1] ?? 0),
    errors: Array.from(errorMap.entries()).map(([msg, count]) => ({ msg, count })),
  };
}

async function runStage(name, concurrency, taskFn) {
  const t0 = performance.now();
  const tasks = Array.from({ length: concurrency }, (_, i) => taskFn(i));
  const results = await Promise.all(tasks);
  const wallMs = performance.now() - t0;
  return {
    summary: summarizeStage(name, concurrency, results, wallMs),
    results,
  };
}

async function main() {
  console.log(`Target Worker: ${API_BASE_URL}`);
  console.log(`Timestamp: ${new Date().toISOString()}`);
  console.log('');

  // Stage 1: 50 concurrent GET /api/problems
  const stage1 = await runStage('1. GET /api/problems', 50, () =>
    timedFetch(`${API_BASE_URL}/api/problems`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
  );

  // Stage 2: 15 concurrent POST /api/session/start
  const stage2 = await runStage('2. POST /api/session/start', 15, () => {
    const headers = { 'Content-Type': 'application/json' };
    if (JUDGE_CODE) headers['X-Judge-Code'] = JUDGE_CODE;
    return timedFetch(`${API_BASE_URL}/api/session/start`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        problemId: TEST_PROBLEM_ID,
        platform: 'web',
        ...(JUDGE_CODE ? { judgeCode: JUDGE_CODE } : {}),
      }),
    });
  });

  const mintedSessionIds = stage2.results
    .filter((r) => r.status === 200 && r.json?.sessionId)
    .map((r) => r.json.sessionId);

  const getSessionId = (idx) => mintedSessionIds[idx] || crypto.randomUUID();

  // Stage 3: 10 concurrent POST /api/tool
  const stage3 = await runStage('3. POST /api/tool', 10, (idx) =>
    timedFetch(`${API_BASE_URL}/api/tool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: getSessionId(idx),
        problemId: TEST_PROBLEM_ID,
        toolName: 'evaluate_approach',
        args: {
          candidateSummary:
            'Use a HashMap from key to doubly linked list node with dummy head and tail sentinels. Move accessed nodes to front on get and evict tail.prev on capacity overflow.',
          claimedTimeComplexity: 'O(1)',
          claimedSpaceComplexity: 'O(capacity)',
          mentionedEdgeCases: ['capacity = 1', 'updating existing key without eviction'],
          hintRequested: false,
        },
      }),
    })
  );

  // Stage 4: 5 concurrent gzipped POST /api/session/end
  const stage4 = await runStage('4. POST /api/session/end (gzip)', 5, (idx) => {
    const bodyObj = {
      sessionId: getSessionId(idx),
      problemId: TEST_PROBLEM_ID,
      durationSec: 115,
      transcript: SAMPLE_TRANSCRIPT,
      audioUploaded: false,
      clientTelemetry: {
        connectLatencyMs: 320,
        bargeInCount: 1,
        toolCallCount: 1,
        hintsTriggered: 0,
        audioChunksSent: 420,
        audioChunksReceived: 210,
      },
    };
    const compressed = zlib.gzipSync(Buffer.from(JSON.stringify(bodyObj), 'utf8'));
    return timedFetch(`${API_BASE_URL}/api/session/end`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
      },
      body: compressed,
    });
  });

  const summaries = [stage1.summary, stage2.summary, stage3.summary, stage4.summary];

  console.log('### Vocl Worker Concurrency Stress Test Report');
  console.log('');
  console.log(
    '| Stage | Concurrency | Status (200 / 429 / 4xx / 5xx / TO) | Min | p50 | p95 | p99 | Max | Wall |'
  );
  console.log(
    '|---|---:|---|---:|---:|---:|---:|---:|---:|'
  );
  for (const s of summaries) {
    const statusCell = `${s.counts.s200} / ${s.counts.s429} / ${s.counts.s4xx} / ${s.counts.s5xx} / ${s.counts.timeout}`;
    console.log(
      `| ${s.name} | ${s.concurrency} | ${statusCell} | ${s.min}ms | ${s.p50}ms | ${s.p95}ms | ${s.p99}ms | ${s.max}ms | ${s.wallMs}ms |`
    );
  }

  if (Object.keys(stage1.summary.cacheHits).length > 0) {
    console.log('');
    console.log(`**Stage 1 Cloudflare Cache Status:** \`${JSON.stringify(stage1.summary.cacheHits)}\``);
  }

  // Check if any Stage 4 responses fell back to fallback scorecard (overallScore === 0 or grading error)
  const stage4Scores = stage4.results
    .filter((r) => r.status === 200 && r.json)
    .map((r) => r.json.overallScore);
  if (stage4Scores.length > 0) {
    console.log(`**Stage 4 Graded Scores Returned:** \`[${stage4Scores.join(', ')}]\``);
  }

  const anyErrors = summaries.some((s) => s.errors.length > 0);
  console.log('');
  if (!anyErrors) {
    console.log('**Errors Observed:** None (100% HTTP 200 across all 80 concurrent requests).');
  } else {
    console.log('**Errors Observed:**');
    for (const s of summaries) {
      for (const e of s.errors) {
        console.log(`- **${s.name}** (×${e.count}): \`${e.msg}\``);
      }
    }
  }
}

main().catch((err) => {
  console.error('stress_test failed:', err);
  process.exit(1);
});
