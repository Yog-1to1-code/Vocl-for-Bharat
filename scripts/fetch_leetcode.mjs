#!/usr/bin/env node
/**
 * Fetches the full public LeetCode problem catalog via LeetCode's public GraphQL
 * API (with REST fallback) and saves a normalized offline dataset to:
 *   data/leetcode_all_problems.json
 *
 * Offline source dataset ONLY — do NOT import into worker/, web/, or android/.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, 'data', 'leetcode_all_problems.json');

const GRAPHQL_URL = 'https://leetcode.com/graphql';
const REST_ALL_URL = 'https://leetcode.com/api/problems/all/';

const COMMON_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json',
  Referer: 'https://leetcode.com/problemset/',
};

const PROBLEMSET_QUERY = `
  query problemsetQuestionList($categorySlug: String, $limit: Int, $skip: Int, $filters: QuestionListFilterInput) {
    problemsetQuestionList: questionList(
      categorySlug: $categorySlug
      limit: $limit
      skip: $skip
      filters: $filters
    ) {
      total: totalNum
      questions: data {
        frontendId: questionFrontendId
        title
        titleSlug
        difficulty
        paidOnly: isPaidOnly
        acRate
        topicTags {
          name
        }
      }
    }
  }
`;

const DIFFICULTY_MAP = {
  1: 'Easy',
  2: 'Medium',
  3: 'Hard',
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchGraphQLPage(skip, limit) {
  const res = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: {
      ...COMMON_HEADERS,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: PROBLEMSET_QUERY,
      variables: {
        categorySlug: '',
        skip,
        limit,
        filters: {},
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`GraphQL HTTP ${res.status}: ${await res.text().catch(() => '')}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`GraphQL error: ${JSON.stringify(json.errors[0])}`);
  }
  const list = json?.data?.problemsetQuestionList;
  if (!list || !Array.isArray(list.questions)) {
    throw new Error('Unexpected GraphQL payload shape');
  }
  return list;
}

async function fetchAllViaGraphQL() {
  const pageSize = 500;
  let skip = 0;
  let total = Infinity;
  const collected = [];

  while (skip < total) {
    let page;
    let attempt = 0;
    while (attempt < 3) {
      try {
        page = await fetchGraphQLPage(skip, pageSize);
        break;
      } catch (err) {
        attempt += 1;
        if (attempt >= 3) throw err;
        await sleep(600 * attempt);
      }
    }

    total = page.total;
    if (page.questions.length === 0) break;

    for (const q of page.questions) {
      collected.push({
        frontendId: String(q.frontendId ?? '').trim(),
        title: String(q.title ?? '').trim(),
        titleSlug: String(q.titleSlug ?? '').trim(),
        difficulty: String(q.difficulty ?? 'Medium').trim(),
        paidOnly: Boolean(q.paidOnly),
        acRate: typeof q.acRate === 'number' ? Number(q.acRate.toFixed(2)) : 0,
        topicTags: Array.isArray(q.topicTags)
          ? q.topicTags.map((t) => String(t.name ?? '').trim()).filter(Boolean)
          : [],
      });
    }

    skip += page.questions.length;
    console.log(`Fetched ${collected.length} / ${total} problems via GraphQL...`);
    if (skip < total) {
      await sleep(200);
    }
  }

  return collected;
}

async function fetchAllViaRest() {
  const res = await fetch(REST_ALL_URL, { headers: COMMON_HEADERS });
  if (!res.ok) {
    throw new Error(`REST HTTP ${res.status}`);
  }
  const json = await res.json();
  const pairs = Array.isArray(json?.stat_status_pairs) ? json.stat_status_pairs : [];

  return pairs.map((item) => {
    const stat = item.stat || {};
    const totalAcs = Number(stat.total_acs || 0);
    const totalSub = Number(stat.total_submitted || 0);
    const acRate = totalSub > 0 ? Number(((totalAcs / totalSub) * 100).toFixed(2)) : 0;

    return {
      frontendId: String(stat.frontend_question_id ?? '').trim(),
      title: String(stat.question__title ?? '').trim(),
      titleSlug: String(stat.question__title_slug ?? '').trim(),
      difficulty: DIFFICULTY_MAP[item.difficulty?.level] || 'Medium',
      paidOnly: Boolean(item.paid_only),
      acRate,
      topicTags: [],
    };
  });
}

async function main() {
  const bySlug = new Map();

  // Primary: GraphQL (includes topicTags + exact acRate)
  try {
    const gqlProblems = await fetchAllViaGraphQL();
    for (const p of gqlProblems) {
      if (p.titleSlug) bySlug.set(p.titleSlug, p);
    }
    console.log(`GraphQL fetch complete: ${bySlug.size} problems.`);
  } catch (err) {
    console.warn(`GraphQL fetch warning (${err.message}); falling back to REST API.`);
  }

  // Secondary/Cross-check: REST /api/problems/all/ fills in anything GraphQL missed
  try {
    const restProblems = await fetchAllViaRest();
    let added = 0;
    for (const p of restProblems) {
      if (p.titleSlug && !bySlug.has(p.titleSlug)) {
        bySlug.set(p.titleSlug, p);
        added += 1;
      }
    }
    console.log(`REST cross-check complete: ${restProblems.length} total, ${added} new merged.`);
  } catch (err) {
    if (bySlug.size === 0) {
      throw new Error(`Both GraphQL and REST LeetCode fetches failed: ${err.message}`);
    }
    console.warn(`REST cross-check skipped: ${err.message}`);
  }

  const allProblems = Array.from(bySlug.values()).sort((a, b) => {
    const na = Number(a.frontendId);
    const nb = Number(b.frontendId);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.frontendId.localeCompare(b.frontendId);
  });

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(allProblems, null, 2) + '\n', 'utf8');

  const freeCount = allProblems.filter((p) => !p.paidOnly).length;
  const withTags = allProblems.filter((p) => p.topicTags.length > 0).length;
  console.log(
    `Saved ${allProblems.length} LeetCode problems (${freeCount} free, ${withTags} with topicTags) -> ${OUTPUT_PATH}`
  );
}

main().catch((err) => {
  console.error('fetch_leetcode failed:', err);
  process.exit(1);
});
