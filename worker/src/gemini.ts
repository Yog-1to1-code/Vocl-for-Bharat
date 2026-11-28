import { buildAutopsyPrompt, buildEvaluateApproachPrompt } from './prompts';
import type {
  ApproachEvaluation,
  AutopsyScorecard,
  Env,
  EvaluateApproachArgs,
  Problem,
  TranscriptTurn,
} from './types';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const GEMINI_AUTH_API_BASE = 'https://generativelanguage.googleapis.com/v1alpha';
const GEMINI_LIVE_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained';

export function getLiveModel(env: Env): string {
  return env.GEMINI_LIVE_MODEL?.trim() || 'gemini-3.8-live';
}

export function getEvalModel(env: Env): string {
  return env.GEMINI_EVAL_MODEL?.trim() || 'gemini-3.5-flash-lite';
}

export function getToolModel(env: Env): string {
  return env.GEMINI_TOOL_MODEL?.trim() || getEvalModel(env);
}

export function buildLiveWsUrl(ephemeralToken: string): string {
  return `${GEMINI_LIVE_WS_BASE}?access_token=${encodeURIComponent(ephemeralToken)}`;
}

interface AuthTokenApiResponse {
  name?: string;
  error?: { message?: string; code?: number };
}

/**
 * Mints a single-use Gemini Live Ephemeral Token via v1alpha auth_tokens REST endpoint.
 * - uses: 1
 * - newSessionExpireTime: +2 minutes
 * - expireTime: +20 minutes
 */
export async function mintEphemeralToken(env: Env): Promise<string> {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('Missing GEMINI_API_KEY secret in Worker environment');
  }

  const now = Date.now();
  const newSessionExpireTime = new Date(now + 2 * 60 * 1000).toISOString();
  const expireTime = new Date(now + 20 * 60 * 1000).toISOString();

  const res = await fetch(
    `${GEMINI_AUTH_API_BASE}/auth_tokens?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        uses: 1,
        expireTime,
        newSessionExpireTime,
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`HTTP ${res.status}: ${errText}`);
  }

  const data = (await res.json()) as AuthTokenApiResponse;
  if (!data.name) {
    throw new Error('Gemini ephemeral token response missing `name` token field');
  }

  return data.name;
}

interface GenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
}

interface StructuredJsonOptions {
  maxOutputTokens: number;
  timeoutMs: number;
  temperature?: number;
  thinkingLevel?: 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
  retries?: number;
}

class UpstreamHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function parseJsonResponse<T>(rawText: string): T {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Fallback for models (e.g. Gemma) that wrap JSON in brief prose
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error('Model returned non-JSON output');
  }
}

async function generateStructuredJson<T>(
  env: Env,
  model: string,
  prompt: string,
  responseSchema: Record<string, unknown>,
  options: StructuredJsonOptions
): Promise<T> {
  const apiKey = env.GEMINI_API_KEY?.trim() || '';
  const lowerModel = model.toLowerCase();
  const isGemma = lowerModel.startsWith('gemma');
  const isGemini3 = lowerModel.startsWith('gemini-3');
  const isGemini25 = lowerModel.startsWith('gemini-2.5');

  const finalPrompt = isGemma
    ? [
        'STRICT OUTPUT REQUIREMENT: Return ONLY valid raw JSON with no markdown fences, no backticks, and no extra commentary.',
        '',
        prompt,
      ].join('\n')
    : prompt;

  const generationConfig: Record<string, unknown> = {
    temperature: options.temperature ?? 0.2,
    maxOutputTokens: options.maxOutputTokens,
  };

  if (!isGemma) {
    generationConfig.responseMimeType = 'application/json';
    generationConfig.responseSchema = responseSchema;
    if (isGemini3) {
      generationConfig.thinkingConfig = {
        thinkingLevel: options.thinkingLevel ?? 'LOW',
      };
    } else if (isGemini25) {
      generationConfig.thinkingConfig = {
        thinkingBudget: 0,
      };
    }
  }

  const maxAttempts = 1 + Math.max(0, options.retries ?? 0);
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);

    try {
      const res = await fetch(
        `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: finalPrompt }] }],
            generationConfig,
          }),
        }
      );

      if (!res.ok) {
        const errText = await res.text();
        throw new UpstreamHttpError(
          res.status,
          `Gemini eval HTTP ${res.status}: ${errText}`
        );
      }

      const data = (await res.json()) as GenerateContentResponse;
      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        throw new Error('Gemini eval call returned empty content');
      }

      return parseJsonResponse<T>(rawText);
    } catch (err) {
      lastError = err;
      const isRetryableHttp =
        err instanceof UpstreamHttpError &&
        (err.status === 429 || err.status >= 500);
      const isNetworkOrAbort = !(err instanceof UpstreamHttpError);

      if (attempt < maxAttempts && (isRetryableHttp || isNetworkOrAbort)) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Gemini structured JSON call failed');
}

export async function evaluateApproach(
  env: Env,
  problem: Problem,
  args: EvaluateApproachArgs
): Promise<ApproachEvaluation> {
  const prompt = buildEvaluateApproachPrompt(problem, args);

  const schema = {
    type: 'OBJECT',
    properties: {
      isOptimal: { type: 'BOOLEAN' },
      detectedComplexity: { type: 'STRING' },
      flaw: { type: 'STRING' },
      socraticNudge: { type: 'STRING' },
    },
    required: ['isOptimal', 'detectedComplexity', 'flaw', 'socraticNudge'],
  };

  try {
    const result = await generateStructuredJson<ApproachEvaluation>(
      env,
      getToolModel(env),
      prompt,
      schema,
      {
        maxOutputTokens: 100,
        temperature: 0.1,
        thinkingLevel: 'MINIMAL',
        timeoutMs: 8000,
        retries: 0,
      }
    );
    return {
      isOptimal: Boolean(result.isOptimal),
      detectedComplexity: result.detectedComplexity || 'Unknown',
      flaw: result.flaw || 'None noted',
      socraticNudge:
        result.socraticNudge ||
        problem.socraticHints[0] ||
        'How does this scale with the upper input constraint?',
    };
  } catch (err) {
    console.error('evaluateApproach fallback triggered:', err);
    return {
      isOptimal: false,
      detectedComplexity: args.claimedTimeComplexity || 'Unverified',
      flaw: 'Evaluator temporarily unavailable; probe constraints and edge cases.',
      socraticNudge:
        problem.socraticHints[0] ||
        'Walk me through your time complexity against the maximum input size.',
    };
  }
}

export interface AutopsyGradingResult {
  scorecard: AutopsyScorecard;
  gradingError?: string;
}

export async function generateAutopsyScorecard(
  env: Env,
  problem: Problem,
  transcript: TranscriptTurn[],
  durationSec: number
): Promise<AutopsyGradingResult> {
  if (!transcript || transcript.length === 0) {
    return {
      scorecard: {
        overallScore: 0,
        userComplexity: 'Not established',
        optimalComplexity: problem.optimalComplexity,
        missedEdgeCases: problem.expectedEdgeCases.slice(0, 3),
        logicIssues: ['Session ended before an approach was articulated.'],
        hintsUsed: 0,
        communicationFeedback:
          'Try speaking through your initial brute-force idea first, then refine complexity.',
        summary:
          'No spoken solution was captured in this drill. Restart the session and talk through your data structures and constraints step by step.',
      },
    };
  }

  const prompt = buildAutopsyPrompt(problem, transcript, durationSec);

  const schema = {
    type: 'OBJECT',
    properties: {
      overallScore: { type: 'NUMBER' },
      userComplexity: { type: 'STRING' },
      optimalComplexity: { type: 'STRING' },
      missedEdgeCases: { type: 'ARRAY', items: { type: 'STRING' } },
      logicIssues: { type: 'ARRAY', items: { type: 'STRING' } },
      hintsUsed: { type: 'INTEGER' },
      communicationFeedback: { type: 'STRING' },
      summary: { type: 'STRING' },
    },
    required: [
      'overallScore',
      'userComplexity',
      'optimalComplexity',
      'missedEdgeCases',
      'logicIssues',
      'hintsUsed',
      'communicationFeedback',
      'summary',
    ],
  };

  try {
    const raw = await generateStructuredJson<AutopsyScorecard>(
      env,
      getEvalModel(env),
      prompt,
      schema,
      {
        maxOutputTokens: 450,
        temperature: 0.2,
        thinkingLevel: 'LOW',
        timeoutMs: 25000,
        retries: 1,
      }
    );
    const clampedScore = Math.max(
      0,
      Math.min(10, Math.round((Number(raw.overallScore) || 0) * 2) / 2)
    );

    return {
      scorecard: {
        overallScore: clampedScore,
        userComplexity: raw.userComplexity || 'Not stated',
        optimalComplexity: raw.optimalComplexity || problem.optimalComplexity,
        missedEdgeCases: Array.isArray(raw.missedEdgeCases)
          ? raw.missedEdgeCases.slice(0, 6)
          : [],
        logicIssues: Array.isArray(raw.logicIssues)
          ? raw.logicIssues.slice(0, 6)
          : [],
        hintsUsed: Math.max(0, Math.floor(Number(raw.hintsUsed) || 0)),
        communicationFeedback:
          raw.communicationFeedback ||
          'Keep articulating your invariants and complexity clearly before diving into details.',
        summary:
          raw.summary ||
          `Completed ${problem.title} drill in ${durationSec}s. Review the optimal complexity and edge cases above.`,
      },
    };
  } catch (err) {
    const rawErr = err instanceof Error ? err.message : String(err);
    const apiKey = env.GEMINI_API_KEY?.trim();
    const safeErr =
      apiKey && apiKey.length > 6
        ? rawErr.split(apiKey).join('[REDACTED]')
        : rawErr;
    console.error('generateAutopsyScorecard fallback triggered:', safeErr);
    return {
      gradingError: safeErr,
      scorecard: {
        overallScore: 5,
        userComplexity: 'Unable to grade automatically',
        optimalComplexity: problem.optimalComplexity,
        missedEdgeCases: problem.expectedEdgeCases.slice(0, 3),
        logicIssues: ['Automated grading service encountered a transient error.'],
        hintsUsed: 0,
        communicationFeedback:
          'Your transcript was saved; retry or review the optimal solution below.',
        summary: `Session recorded for ${problem.title} (${durationSec}s), but automated scoring timed out.`,
      },
    };
  }
}
