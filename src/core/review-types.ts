export interface ReviewEstimate {
  prompts: number;
  inputTokens: number;
  costUsd: number;
  model: string;
}

export interface PromptReview {
  createdAt: number;
  model: string;
  prompts: number;
  costUsd: number;
  summary: string;
  score: number;
  strengths: string[];
  improvements: { title: string; problem: string; before: string; after: string }[];
  habits: string[];
}

export interface ReviewState {
  keyConfigured: boolean;
  estimate: ReviewEstimate | null;
  /** Die Prompts, die gesendet würden (zur Ansicht vor dem Senden) */
  preview: string[];
  last: PromptReview | null;
  running: boolean;
  error: string | null;
}
