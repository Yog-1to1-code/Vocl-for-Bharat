export type ProblemCategory = 'DSA' | 'System Design' | 'DevOps' | 'CS Fundamentals';
export type ProblemDifficulty = 'Easy' | 'Medium' | 'Hard';
export type ClientPlatform = 'web' | 'android';

export interface Problem {
  id: string;
  title: string;
  leetcodeNumber?: number;
  category: ProblemCategory;
  difficulty: ProblemDifficulty;
  estimatedMinutes: number;
  tags: string[];
  prompt: string;
  constraints: string[];
  optimalComplexity: string;
  expectedEdgeCases: string[];
  socraticHints: string[];
}

export interface Env {
  GEMINI_API_KEY: string;
  GEMINI_LIVE_MODEL?: string;
  GEMINI_TOOL_MODEL?: string;
  GEMINI_EVAL_MODEL?: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  JUDGE_BYPASS_CODE?: string;
  RATE_LIMIT_MAX_PER_HOUR?: string;
  CORS_ORIGIN?: string;
  ADMIN_PASSWORD?: string;
  ADMIN_TOKEN_SECRET?: string;
}

export interface AnalyticsEventRow {
  user_id: string | null;
  user_email: string | null;
  device_id: string;
  tab_session_id: string;
  event_name: string;
  page_path: string | null;
  metadata: Record<string, unknown>;
  device_info: Record<string, unknown>;
  geo_info: Record<string, unknown>;
}

export interface StartSessionRequest {
  problemId: string;
  platform: ClientPlatform;
  judgeCode?: string;
}

export interface ToolFunctionDeclaration {
  name: string;
  description: string;
  behavior?: 'NON_BLOCKING' | 'BLOCKING';
  parameters: {
    type: 'OBJECT';
    properties: Record<
      string,
      {
        type: 'STRING' | 'NUMBER' | 'BOOLEAN' | 'ARRAY';
        description: string;
        items?: { type: 'STRING' };
      }
    >;
    required: string[];
  };
}

export interface QuotaStatus {
  isUnlimited: boolean;
  usedSeconds: number;
  remainingSeconds: number | null;
  dailyLimitSeconds: number;
}

export interface StartSessionResponse {
  sessionId: string;
  problem: Problem;
  ephemeralToken: string;
  liveModel: string;
  wsUrl: string;
  systemInstruction: string;
  toolDeclarations: ToolFunctionDeclaration[];
  uploadUrl: string;
  uploadToken: string;
  audioPath: string;
  quota?: QuotaStatus;
}

export interface EvaluateApproachArgs {
  candidateSummary: string;
  claimedTimeComplexity?: string;
  claimedSpaceComplexity?: string;
  mentionedEdgeCases?: string[];
  hintRequested?: boolean;
}

export interface ToolRequest {
  sessionId: string;
  problemId: string;
  toolName: string;
  args: EvaluateApproachArgs & Record<string, unknown>;
}

export interface ApproachEvaluation {
  isOptimal: boolean;
  detectedComplexity: string;
  flaw: string;
  socraticNudge: string;
}

export interface TranscriptTurn {
  role: 'user' | 'model';
  text: string;
  timestampMs?: number;
}

export interface EndSessionRequest {
  sessionId: string;
  problemId: string;
  durationSec: number;
  transcript: TranscriptTurn[];
  audioUploaded?: boolean;
  clientTelemetry?: Record<string, unknown>;
}

export interface AutopsyScorecard {
  overallScore: number;
  correctnessScore: number;
  complexityScore: number;
  edgeCasesScore: number;
  communicationScore: number;
  isOptimal: boolean;
  userComplexity: string;
  optimalComplexity: string;
  missedEdgeCases: string[];
  logicIssues: string[];
  hintsUsed: number;
  communicationFeedback: string;
  summary: string;
}
