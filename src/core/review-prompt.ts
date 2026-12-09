import { z } from 'zod';

/** Gemeinsam für alle Wege des KI-Reviews (API-Key, Claude Code lokal, eigener Server). */
export const REVIEW_MODEL = 'claude-opus-5-5';
export const MAX_PROMPTS = 30;
export const MAX_CHARS = 1200;

export const ReviewSchema = z.object({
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

export type ReviewOutput = z.infer<typeof ReviewSchema>;

/** Dasselbe Schema als JSON Schema (für `claude -p --json-schema`). */
export const REVIEW_JSON_SCHEMA = (() => {
  // Claude Code kennt den $schema-Verweis auf draft 2020-12 nicht
  const { $schema: _drop, ...rest } = z.toJSONSchema(ReviewSchema) as Record<string, unknown>;
  return rest;
})();

export const SYSTEM = `Du bewertest, wie gut jemand Claude Code (einen KI-Coding-Assistenten im Terminal) anweist.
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

export function buildUserMessage(prompts: string[]): string {
  return prompts.map((p, i) => `<prompt nr="${i + 1}">\n${p}\n</prompt>`).join('\n\n');
}


/** Prüft und begrenzt eine Antwort, egal woher sie kommt. */
export function cleanOutput(raw: unknown): ReviewOutput | null {
  const r = ReviewSchema.safeParse(raw);
  if (!r.success) return null;
  const o = r.data;
  return { ...o, score: Math.max(0, Math.min(100, Math.round(o.score))) };
}

/** Eingehende Prompts (z. B. auf dem Server) noch einmal begrenzen und schwärzen. */
export function limitPrompts(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, MAX_PROMPTS)
    .map((p) => redact(p.length > MAX_CHARS ? `${p.slice(0, MAX_CHARS)} […]` : p));
}
