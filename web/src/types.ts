export type ProblemCategory = 'DSA' | 'System Design' | 'DevOps' | 'CS Fundamentals';
export type ProblemDifficulty = 'Easy' | 'Medium' | 'Hard';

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

export interface ToolFunctionDeclaration {
  name: string;
  description: string;
  behavior?: 'NON_BLOCKING' | 'BLOCKING';
  parameters: Record<string, unknown>;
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

export interface ApproachEvaluation {
  isOptimal: boolean;
  detectedComplexity: string;
  flaw: string;
  socraticNudge: string;
}

export interface TranscriptTurn {
  role: 'user' | 'model';
  text: string;
  timestampMs: number;
}

export interface AutopsyScorecard {
  overallScore: number;
  correctnessScore?: number;
  complexityScore?: number;
  edgeCasesScore?: number;
  communicationScore?: number;
  isOptimal?: boolean;
  userComplexity: string;
  optimalComplexity: string;
  missedEdgeCases: string[];
  logicIssues: string[];
  hintsUsed: number;
  communicationFeedback: string;
  summary: string;
}

export type LiveSessionState =
  | 'connecting'
  | 'reconnecting'
  | 'listening'
  | 'speaking'
  | 'analyzing'
  | 'paused'
  | 'error';

export interface ClientTelemetry {
  connectLatencyMs: number;
  bargeInCount: number;
  toolCallCount: number;
  hintsTriggered: number;
  audioChunksSent: number;
  audioChunksReceived: number;
}
