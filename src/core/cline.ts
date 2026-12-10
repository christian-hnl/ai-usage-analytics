import { costFor, knownModel } from './pricing';
import type { UsageEntry, UsageEvent } from './types';

/**
 * Cline und seine Ableger (Roo Code, Kilo Code) speichern jede Aufgabe als Ordner mit `ui_messages.json`.
 * Jede API-Anfrage steht dort als `say: "api_req_started"` mit JSON in `text`:
 * `{ tokensIn, tokensOut, cacheWrites, cacheReads, cost }`. Das Modell steht in
 * `api_conversation_history.json` als `<model>…</model>` oder in `task_metadata.json`.
 */
export const CLINE_TOOLS = {
  'saoudrizwan.claude-dev': 'Cline',
  'rooveterinaryinc.roo-cline': 'Roo Code',
  'kilocode.kilo-code': 'Kilo Code',
} as const;

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** Sucht das Modell in der Gesprächshistorie (nur der Tag wird gelesen, nichts gespeichert). */
export function clineModel(history: string | null, metadata: string | null): string | null {
  if (metadata) {
    try {
      const m = JSON.parse(metadata) as { model_usage?: { model_id?: string }[] };
      const id = m.model_usage?.at(-1)?.model_id;
      if (typeof id === 'string' && id) return id.slice(0, 80);
    } catch {
      /* weiter */
    }
  }
  const tag = history?.match(/<model>([^<]{1,80})<\/model>/);
  return tag ? tag[1]!.trim() : null;
}

export function parseClineTask(ui: string, opts: { tool: string; taskId: string; model: string | null }): { entries: UsageEntry[]; events: UsageEvent[] } {
  let list: unknown;
  try {
    list = JSON.parse(ui);
  } catch {
    return { entries: [], events: [] };
  }
  if (!Array.isArray(list)) return { entries: [], events: [] };
  const model = (opts.model ?? `${opts.tool.toLowerCase().replace(/\s+/g, '-')}-auto`).replace(/^[a-z-]+\//, ''); // "anthropic/claude-…" → "claude-…"
  const session = `${opts.tool}-${opts.taskId}`.slice(0, 120);
  const project = opts.tool;
  const entries: UsageEntry[] = [];
  const events: UsageEvent[] = [];
  for (const m of list as Record<string, unknown>[]) {
    if (!m || typeof m !== 'object') continue;
    const ts = num(m.ts);
    if (!ts) continue;
    if ((m.type === 'ask' && m.ask === 'followup') || (m.type === 'say' && (m.say === 'user_feedback' || m.say === 'task'))) {
      events.push({ ts, sessionId: session, project, kind: 'prompt', len: typeof m.text === 'string' ? m.text.length : 0, account: opts.tool });
      continue;
    }
    if (m.type !== 'say' || m.say !== 'api_req_started' || typeof m.text !== 'string') continue;
    let u: Record<string, unknown>;
    try {
      u = JSON.parse(m.text) as Record<string, unknown>;
    } catch {
      continue;
    }
    const input = num(u.tokensIn);
    const output = num(u.tokensOut);
    const cacheWrite = num(u.cacheWrites);
    const cacheRead = num(u.cacheReads);
    if (!input && !output && !cacheWrite && !cacheRead) continue;
    // Cline meldet selbst Kosten (je nach Anbieter echte Abrechnung). Die nehmen wir, wenn vorhanden.
    const own = typeof u.cost === 'number' && Number.isFinite(u.cost) && u.cost >= 0 && u.cost < 1000 ? u.cost : null;
    const cost = own ?? (knownModel(model) ? costFor(model, { input, output, cacheWrite5m: cacheWrite, cacheWrite1h: 0, cacheRead }, ts) : 0);
    entries.push({ ts, model, project, sessionId: session, input, output, cacheWrite, cacheRead, cost, account: opts.tool });
  }
  return { entries, events };
}
