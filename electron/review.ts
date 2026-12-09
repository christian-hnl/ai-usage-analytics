import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { costFor } from '../src/core/pricing';
import type { PromptReview, ReviewEstimate } from '../src/core/review-types';
import { buildUserMessage, cleanOutput, REVIEW_MODEL, ReviewSchema, SYSTEM } from '../src/core/review-prompt';

export { redact, sample } from '../src/core/review-prompt';
export { REVIEW_MODEL };


export function estimate(prompts: string[]): ReviewEstimate {
  const chars = SYSTEM.length + buildUserMessage(prompts).length;
  const inputTokens = Math.ceil(chars / 3.2);
  const outputTokens = 3_000; // inkl. Nachdenken, grob
  return {
    prompts: prompts.length,
    inputTokens,
    costUsd: costFor(REVIEW_MODEL, { input: inputTokens, output: outputTokens, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 }),
    model: REVIEW_MODEL,
  };
}

export async function runReview(apiKey: string, prompts: string[]): Promise<PromptReview> {
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 120_000 });
  const response = await client.beta.messages.parse({
    model: REVIEW_MODEL,
    max_tokens: 16_000,
    // Lehnt das Modell ab, beantwortet die API die Anfrage mit einem Ersatzmodell.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort: 'medium', format: betaZodOutputFormat(ReviewSchema) },
    messages: [{ role: 'user', content: buildUserMessage(prompts) }],
  });
  if (response.stop_reason === 'refusal') throw new Error('Claude hat die Bewertung abgelehnt.');
  if (response.stop_reason === 'max_tokens') throw new Error('Die Antwort war zu lang und wurde abgeschnitten.');
  const out = response.parsed_output;
  if (!out) throw new Error('Die Antwort hatte nicht das erwartete Format.');
  const u = response.usage;
  const cost = costFor(response.model, {
    input: u.input_tokens,
    output: u.output_tokens,
    cacheRead: u.cache_read_input_tokens ?? 0,
    cacheWrite5m: u.cache_creation_input_tokens ?? 0,
    cacheWrite1h: 0,
  });
  return {
    createdAt: Date.now(),
    model: response.model,
    prompts: prompts.length,
    costUsd: cost,
    summary: out.summary,
    score: Math.max(0, Math.min(100, Math.round(out.score))),
    strengths: out.strengths,
    improvements: out.improvements,
    habits: out.habits,
  };
}

export async function testApiKey(apiKey: string): Promise<string | null> {
  if (!apiKey.startsWith('sk-ant-')) return 'Das sieht nicht wie ein Anthropic-Key aus (sk-ant-…).';
  if (apiKey.startsWith('sk-ant-admin')) return 'Das ist ein Admin-Key. Für das KI-Review brauchst du einen normalen API-Key (sk-ant-api…).';
  try {
    const client = new Anthropic({ apiKey, maxRetries: 0, timeout: 15_000 });
    await client.models.retrieve(REVIEW_MODEL);
    return null;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return 'Key wurde abgelehnt.';
    if (err instanceof Anthropic.PermissionDeniedError) return 'Dem Key fehlt die Berechtigung.';
    if (err instanceof Anthropic.APIConnectionError) return 'Keine Verbindung zu api.anthropic.com.';
    if (err instanceof Anthropic.APIError) return `API-Fehler ${err.status ?? ''}: ${err.message}`;
    return String(err);
  }
}
