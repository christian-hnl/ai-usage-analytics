import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { costFor } from '../src/core/pricing';
import type { PromptReview, ReviewEstimate } from '../src/core/review-types';

export const REVIEW_MODEL = 'claude-opus-5-5';
const MAX_PROMPTS = 30;
const MAX_CHARS = 1200;

const ReviewSchema = z.object({
  summary: z.string(),
  score: z.number(),
  strengths: z.array(z.string()),
  improvements: z.array(
    z.object({
      title: z.string(),
      problem: z.string(),
      before: z.string(),
      after: z.string(),
    }),
  ),
  habits: z.array(z.string()),
});

const SYSTEM = `Du bewertest, wie gut jemand Claude Code (einen KI-Coding-Assistenten im Terminal) anweist.
Du bekommst eine Stichprobe echter Prompts dieser Person, neueste zuerst, jeweils gekürzt.

Bewerte nach den Empfehlungen von Anthropic für Claude Code:
- Konkret statt vage: Datei, Symptom und "fertig"-Kriterium nennen.
- Vorhandenes Material direkt mitgeben (@datei, Screenshot, Log) statt es zu beschreiben.
- Claude eine Prüfmöglichkeit geben (Test, erwartete Ausgabe).
- Bei unklarem Ziel erst brainstormen oder sich interviewen lassen, dann in frischer Session bauen.
- Nach zwei erfolglosen Korrekturen /clear und ein besserer Prompt statt einer dritten Korrektur.
- Umfang sagen, wenn mehr als das Minimum gewünscht ist ("be ambitious").
- Kurze Bestätigungen wie "ja" oder "weiter" sind in Ordnung und kein Problem.

Antworte auf Deutsch, freundlich, ehrlich und konkret. Keine Schmeichelei.
- summary: 2–3 Sätze Gesamteindruck.
- score: 0–100, wie nah die Prompts an den Empfehlungen sind.
- strengths: 2–4 Dinge, die schon gut laufen.
- improvements: die 3–5 wirkungsvollsten Verbesserungen. "before" ist ein echter, gekürzter Prompt aus der Stichprobe (keine Geheimnisse übernehmen), "after" eine bessere Fassung.
- habits: 2–3 kleine Gewohnheiten für die nächste Woche.`;

/** Entfernt offensichtliche Geheimnisse, bevor etwas das Gerät verlässt. */
export function redact(text: string): string {
  return text
    .replace(/sk-ant-[A-Za-z0-9_-]{8,}/g, '[KEY]')
    .replace(/\b(sk|pk|rk)_(live|test)_[A-Za-z0-9]{8,}/g, '[KEY]')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}/g, '[TOKEN]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[AWS-KEY]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '[JWT]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[E-MAIL]')
    .replace(/(password|passwort|secret|token|api[_-]?key)\s*[:=]\s*\S+/gi, '$1=[ENTFERNT]');
}

/** Wählt eine Stichprobe: neueste zuerst, ohne Mini-Bestätigungen und Duplikate. */
export function sample(prompts: { ts: number; text: string }[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of prompts) {
    const t = p.text.trim();
    if (t.length < 12 || seen.has(t)) continue;
    seen.add(t);
    out.push(redact(t.length > MAX_CHARS ? `${t.slice(0, MAX_CHARS)} […]` : t));
    if (out.length >= MAX_PROMPTS) break;
  }
  return out;
}

function buildUserMessage(prompts: string[]): string {
  return prompts.map((p, i) => `<prompt nr="${i + 1}">\n${p}\n</prompt>`).join('\n\n');
}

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
