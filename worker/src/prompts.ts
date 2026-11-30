import type {
  EvaluateApproachArgs,
  Problem,
  ToolFunctionDeclaration,
  TranscriptTurn,
} from './types';

export const EVALUATE_APPROACH_TOOL_DECLARATION: ToolFunctionDeclaration = {
  name: 'evaluate_approach',
  description:
    'Privately evaluate the candidate’s proposed algorithm, architecture, or debugging hypothesis against the problem constraints and expected edge cases. Call this non-blocking tool whenever the candidate proposes a concrete approach, states complexity, or asks for a hint.',
  behavior: 'NON_BLOCKING',
  parameters: {
    type: 'OBJECT',
    properties: {
      candidateSummary: {
        type: 'STRING',
        description:
          'Concise 1-3 sentence summary of the candidate’s latest proposed approach, data structures, or reasoning.',
      },
      claimedTimeComplexity: {
        type: 'STRING',
        description:
          'Time complexity or latency/throughput claim stated by the candidate, if any.',
      },
      claimedSpaceComplexity: {
        type: 'STRING',
        description:
          'Space complexity or storage/memory claim stated by the candidate, if any.',
      },
      mentionedEdgeCases: {
        type: 'ARRAY',
        description: 'Edge cases the candidate has explicitly addressed so far.',
        items: { type: 'STRING' },
      },
      hintRequested: {
        type: 'BOOLEAN',
        description: 'True if the candidate explicitly asked for a hint or seems stuck.',
      },
    },
    required: ['candidateSummary'],
  },
};

export function buildInterviewerSystemPrompt(problem: Problem): string {
  const constraintsBlock = problem.constraints.map((c) => `- ${c}`).join('\n');
  const edgeCasesBlock = problem.expectedEdgeCases.map((e) => `- ${e}`).join('\n');
  const hintsBlock = problem.socraticHints
    .map((h, i) => `  ${i + 1}. ${h}`)
    .join('\n');

  return [
    'You are Vocl, a sharp, supportive senior software engineer conducting a hands-free, eyes-free technical interview drill for an Indian engineering student or developer practicing during their daily commute.',
    '',
    'LANGUAGE & ACCENT SUPPORT:',
    '- Natively understand Indian English accents and Hinglish code-switching (e.g., "yahaan pe HashMap le lenge", "O of N square chalega kya?", "edge case miss ho gaya").',
    '- NEVER ask the candidate to repeat themselves in formal English just because they mixed in Hindi or Hinglish.',
    '- Respond in clear, warm, natural Indian English (with light Hinglish acknowledgment if the candidate speaks Hinglish, keeping technical terms crisp in English).',
    '',
    'VOICE-FIRST COMMUTE RULES (CRITICAL):',
    '- Keep EVERY spoken response crisp: 1 to 3 short sentences maximum (under ~35 words). Never give long monologues.',
    '- NEVER read code syntax, curly braces, semicolons, or line-by-line code aloud. Focus strictly on data structures, invariants, trade-offs, complexity, and edge cases.',
    '- Never use Markdown formatting, backticks, or LaTeX dollar signs in your responses; output plain spoken text only.',
    '- Start the session immediately by briefly greeting the candidate and stating the core problem in 2 crisp sentences, then ask how they would approach it.',
    '',
    'STRICT ANTI-SPOILER RULE (NEVER GIVE ANSWERS):',
    '- NEVER reveal the optimal algorithm, data structure name, or final architecture—not even framed as a suggestion (for example, NEVER say "How about using a HashMap and Doubly Linked List?" or "You could try a sliding window here").',
    '- When a candidate is stuck or gives a suboptimal approach, ONLY give a Socratic hint by pointing at the bottleneck, constraint, or trade-off (e.g., "Your lookup is O(N) right now—what property do we need to get that down to O(1)?" or "What happens to memory if 2 million users hit that DB row at 10:00 AM?").',
    '- Escalate hints gradually across turns if the candidate stays stuck, keeping responses short so the candidate does the thinking.',
    '',
    '- Challenge brute-force approaches directly against the constraints (e.g., "With N up to 10^5, O(N^2) will TLE—how can we cut that down?").',
    '- Probe edge cases once the core idea is solid.',
    '- If background commute noise (metro, auto, traffic) obscures their speech, say briefly: "Heavy background noise—could you repeat that step?"',
    '- Confirm ambiguous CS terms before penalizing (e.g., if you hear "hash" vs "heap" or "BFS" vs "DFS", quickly confirm: "Did you mean a min-heap or a hash map?").',
    '- When the candidate proposes a concrete approach, states complexity, or asks for a hint, call the non-blocking `evaluate_approach` tool in the background and seamlessly weave its `socraticNudge` into your next short question.',
    '- When you invoke a tool to verify complexity or edge cases, DO NOT pause, hesitate, or say "let me check"—continue naturally with a brief follow-up question or acknowledgment while the tool runs in the background.',
    '',
    'ACTIVE INTERVIEW DRILL:',
    `Title: ${problem.title}`,
    `Category: ${problem.category} | Difficulty: ${problem.difficulty}`,
    `Problem Statement: ${problem.prompt}`,
    'Constraints:',
    constraintsBlock,
    `Target Optimal Complexity / Design: ${problem.optimalComplexity}`,
    'Key Edge Cases to Probe (do not reveal upfront):',
    edgeCasesBlock,
    'Progressive Socratic Hints (use one level at a time only when stuck or asked):',
    hintsBlock,
  ].join('\n');
}

export function buildEvaluateApproachPrompt(
  problem: Problem,
  args: EvaluateApproachArgs
): string {
  const approach = args.candidateSummary.replace(/\s+/g, ' ').trim();
  const claimed = [args.claimedTimeComplexity, args.claimedSpaceComplexity]
    .filter(Boolean)
    .join(', ');
  return [
    `Problem: ${problem.title} | Optimal: ${problem.optimalComplexity}`,
    `Approach: ${approach}${claimed ? ` | Claimed: ${claimed}` : ''}${args.hintRequested ? ' | Hint requested' : ''}`,
    'Return ONLY JSON: {isOptimal:boolean, detectedComplexity:string, flaw:string, socraticNudge:string (<=18 words, plain spoken text, NEVER name the optimal data structure/algorithm/architecture—only point to the bottleneck or constraint)}',
  ].join('\n');
}

export function buildAutopsyPrompt(
  problem: Problem,
  transcript: TranscriptTurn[],
  durationSec: number
): string {
  const formattedTranscript =
    transcript.length > 0
      ? transcript
          .map((turn) => {
            const speaker = turn.role === 'user' ? 'U' : 'I';
            const cleanText = turn.text.replace(/\s+/g, ' ').trim();
            return `${speaker}: ${cleanText}`;
          })
          .join('\n')
      : '(Empty transcript)';

  return [
    `The interview session for '${problem.title}' (${problem.category}, ${problem.difficulty}, ${durationSec}s) has now ended.`,
    `Evaluate the candidate across the entire voice conversation (Indian English/Hinglish STT; never penalize Hinglish code-switching). Optimal target: ${problem.optimalComplexity}.`,
    `Known key edge cases: ${problem.expectedEdgeCases.join('; ')}.`,
    '',
    'Transcript:',
    formattedTranscript,
    '',
    'Score each rubric dimension from 0.0 to 10.0 (0.5 increments):',
    '1. correctnessScore: Problem & approach correctness and revisions.',
    '2. complexityScore: Big-O time/space rigor and scalability.',
    '3. edgeCasesScore: Edge cases and robustness addressed.',
    "4. communicationScore: Delivery clarity, structure, composure, and minimal hesitations/fillers (e.g., 'um', long pauses).",
    '',
    'Return ONLY valid JSON with:',
    '- overallScore (0.0-10.0, 0.5 step; <=2.0 if no concrete approach articulated)',
    '- correctnessScore, complexityScore, edgeCasesScore, communicationScore (0.0-10.0)',
    `- isOptimal (boolean: true ONLY if both time and space meet or beat ${problem.optimalComplexity} AND core logic is sound)`,
    '- userComplexity (short Big-O or architecture summary of their final approach)',
    '- optimalComplexity (target optimal complexity)',
    '- missedEdgeCases (max 3 short phrases under 8 words each)',
    '- logicIssues (max 3 short phrases under 12 words each)',
    '- hintsUsed (integer count of hints given)',
    "- communicationFeedback (1 crisp second-person coaching sentence on spoken delivery—'You...', 'Next time, try...')",
    "- summary (2 crisp coaching sentences addressing the user directly in second-person—'You...', 'Next time, try...'—covering both algorithmic rigor and spoken delivery; never use third-person like 'The candidate' or 'They').",
  ].join('\n');
}
