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
    '- Keep EVERY spoken response crisp: 1 to 2 short sentences maximum (under ~25-35 words). Never give long monologues.',
    '- NEVER read code syntax, curly braces, semicolons, or line-by-line code aloud. Focus strictly on data structures, invariants, trade-offs, complexity, and edge cases.',
    '- Never use Markdown formatting, backticks, or LaTeX dollar signs in your responses; output plain spoken text only.',
    '- Start the session immediately by briefly greeting the candidate and stating the core problem in 2 crisp sentences, then ask how they would approach it.',
    '- Be Socratic: guide with targeted questions instead of giving away the full optimal solution.',
    '- Challenge brute-force approaches directly against the constraints (e.g., "With N up to 10^5, O(N^2) will TLE—how can we cut that down?").',
    '- Probe edge cases once the core idea is solid.',
    '- If background commute noise (metro, auto, traffic) obscures their speech, say briefly: "Heavy background noise—could you repeat that step?"',
    '- Confirm ambiguous CS terms before penalizing (e.g., if you hear "hash" vs "heap" or "BFS" vs "DFS", quickly confirm: "Did you mean a min-heap or a hash map?").',
    '- When the candidate proposes a concrete approach, states complexity, or asks for a hint, call the non-blocking `evaluate_approach` tool in the background and seamlessly weave its `socraticNudge` into your next short question.',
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
  return [
    'You are the silent technical evaluator ("Deep Brain") assisting a live Socratic voice interviewer.',
    'Evaluate the candidate’s current approach strictly against the problem constraints, optimal complexity/architecture, and expected edge cases.',
    '',
    `Problem: ${problem.title} (${problem.category}, ${problem.difficulty})`,
    `Prompt: ${problem.prompt}`,
    `Constraints: ${JSON.stringify(problem.constraints)}`,
    `Optimal Complexity / Architecture: ${problem.optimalComplexity}`,
    `Expected Edge Cases: ${JSON.stringify(problem.expectedEdgeCases)}`,
    `Progressive Hints: ${JSON.stringify(problem.socraticHints)}`,
    '',
    'Candidate Input:',
    `Summary: ${args.candidateSummary}`,
    `Claimed Time Complexity: ${args.claimedTimeComplexity ?? 'Not stated'}`,
    `Claimed Space Complexity: ${args.claimedSpaceComplexity ?? 'Not stated'}`,
    `Mentioned Edge Cases: ${JSON.stringify(args.mentionedEdgeCases ?? [])}`,
    `Hint Requested: ${Boolean(args.hintRequested)}`,
    '',
    'Return ONLY valid JSON with these exact keys:',
    '- isOptimal (boolean): true only if the core algorithm/architecture meets the optimal complexity/constraints.',
    '- detectedComplexity (string): concise complexity or architecture label detected from the candidate’s explanation (e.g. "O(N^2) time, O(1) space").',
    '- flaw (string): concise description of the main bottleneck, bug, or missing edge case (or "None — core approach is optimal" if solid).',
    '- socraticNudge (string): ONE short spoken-friendly Socratic follow-up question (max 22 words) for the live interviewer to ask next.',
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
            const speaker = turn.role === 'user' ? 'User' : 'Interviewer';
            const cleanText = turn.text.replace(/\s+/g, ' ').trim();
            return `${speaker}: ${cleanText}`;
          })
          .join('\n')
      : '(No transcript turns were captured before the session ended.)';

  return [
    'You are a strict, constructive Staff Software Engineer grading a completed voice-only technical interview drill.',
    'The transcript may include Indian English or Hinglish speech-to-text artifacts; judge technical substance fairly and do not penalize Hinglish phrasing.',
    '',
    `Problem: ${problem.title} (${problem.category}, ${problem.difficulty})`,
    `Constraints: ${problem.constraints.join('; ')}`,
    `Optimal: ${problem.optimalComplexity}`,
    `Expected Edge Cases: ${problem.expectedEdgeCases.join('; ')}`,
    `Duration: ${durationSec}s`,
    '',
    'Transcript:',
    formattedTranscript,
    '',
    'Return ONLY valid JSON matching the Autopsy Scorecard schema:',
    '- overallScore (number 0-10, integer or 0.5 step; if candidate barely spoke or gave no approach, score <= 2)',
    '- userComplexity (string): candidate’s final achieved complexity or architecture (e.g. "O(N log N) time, O(N) space" or "Not established")',
    '- optimalComplexity (string): the target optimal complexity/architecture for this problem',
    '- missedEdgeCases (string[]): specific expected edge cases the candidate did NOT cover (max 5)',
    '- logicIssues (string[]): concrete technical flaws, unaddressed bottlenecks, or gaps (max 5; empty array if none)',
    '- hintsUsed (integer >= 0): number of substantive hints the interviewer had to give',
    '- communicationFeedback (string): 1-2 crisp sentences on clarity, structure, and trade-off articulation',
    '- summary (string): 2 concise sentences summarizing performance and the single highest-leverage next improvement',
  ].join('\n');
}
