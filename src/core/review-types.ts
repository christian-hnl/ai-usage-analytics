export interface ReviewEstimate {
  prompts: number;
  inputTokens: number;
  costUsd: number;
  model: string;
}

export type ReviewVia = 'api' | 'local' | 'server';

export interface PromptReview {
  createdAt: number;
  /** Weg des Reviews; ohne Angabe: API-Key */
  via?: ReviewVia;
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
  /** Gewählter Weg */
  via: ReviewVia;
  /** Kann mit dem gewählten Weg gestartet werden */
  ready: boolean;
  /** Status des gewählten Wegs, z. B. „Claude Code ist angemeldet“ */
  hint: string | null;
  estimate: ReviewEstimate | null;
  /** Die Prompts, die gesendet würden (zur Ansicht vor dem Senden) */
  preview: string[];
  last: PromptReview | null;
  running: boolean;
  error: string | null;
}
