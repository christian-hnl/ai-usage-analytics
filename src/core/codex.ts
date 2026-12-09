import { costFor } from './pricing';
import type { UsageEntry, UsageEvent } from './types';

/** Kontoname, unter dem Codex-Einträge erscheinen (auch im Filter). */
export const CODEX_ACCOUNT = 'Codex';

interface TokenUsage {
  input_tokens?: number;
  cached_input_tokens?: number;
  cache_write_input_tokens?: number;
  output_tokens?: number;
  reasoning_output_tokens?: number;
  total_tokens?: number;
}

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

function baseName(p: string): string {
  const parts = p.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

/**
 * Liest eine Codex-Sitzung (`~/.codex/sessions/JJJJ/MM/TT/rollout-*.jsonl`).
 * Jede Antwort schreibt ein `token_count`-Ereignis mit `last_token_usage` (diese Antwort) und
 * `total_token_usage` (Summe der Sitzung). Gezählt wird `last_token_usage`; ein Ereignis, dessen Summe
 * sich nicht verändert hat, ist eine Wiederholung und zählt nicht. OpenAI rechnet gecachte Tokens in
 * `input_tokens` mit ein, sie werden deshalb abgezogen und als Cache-Lesen geführt.
 * Prompt-Texte werden nicht gelesen.
 */
export function parseCodex(text: string, fallbackSession = ''): { entries: UsageEntry[]; events: UsageEvent[] } {
  const out: UsageEntry[] = [];
  const events: UsageEvent[] = [];
  let session = fallbackSession;
  let project = 'Codex';
  let model = 'gpt-5';
  let lastTotal: number | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || !/"(session_meta|turn_context|token_count|user_message|function_call|custom_tool_call)"/.test(line)) continue;
    let rec: { timestamp?: string; type?: string; payload?: Record<string, unknown> };
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    const p = rec.payload;
    if (!p || typeof p !== 'object') continue;
    if (rec.type === 'session_meta') {
      // Abzweigungen (fork) teilen die session_id der Hauptsitzung, kopierte Ereignisse bekommen so dieselbe ID.
      const id = (typeof p.session_id === 'string' && p.session_id) || (typeof p.id === 'string' && p.id);
      if (id) session = id;
      if (typeof p.cwd === 'string' && p.cwd) project = baseName(p.cwd);
      continue;
    }
    if (rec.type === 'turn_context') {
      if (typeof p.model === 'string' && p.model) model = p.model;
      continue;
    }
    const at = rec.timestamp ? Date.parse(rec.timestamp) : NaN;
    // Prompts und Tool-Aufrufe nur zählen (Länge bzw. Name), der Text wird nicht gespeichert
    if (rec.type === 'event_msg' && p.type === 'user_message' && Number.isFinite(at)) {
      events.push({ ts: at, sessionId: session, project, kind: 'prompt', len: typeof p.message === 'string' ? p.message.length : 0, account: CODEX_ACCOUNT });
      continue;
    }
    if (rec.type === 'response_item' && (p.type === 'function_call' || p.type === 'custom_tool_call') && Number.isFinite(at)) {
      events.push({ ts: at, sessionId: session, project, kind: 'toolCall', name: typeof p.name === 'string' ? p.name.slice(0, 60) : 'tool', account: CODEX_ACCOUNT });
      continue;
    }
    if (rec.type !== 'event_msg' || p.type !== 'token_count') continue;
    const info = p.info as { last_token_usage?: TokenUsage; total_token_usage?: TokenUsage } | null | undefined;
    const last = info?.last_token_usage;
    if (!last) continue;
    const total = info?.total_token_usage?.total_tokens;
    if (typeof total === 'number') {
      if (lastTotal !== null && total === lastTotal) continue;
      lastTotal = total;
    }
    const cached = n(last.cached_input_tokens);
    const input = Math.max(0, n(last.input_tokens) - cached);
    const output = n(last.output_tokens);
    const cacheWrite = n(last.cache_write_input_tokens);
    if (!input && !output && !cached && !cacheWrite) continue;
    const ts = rec.timestamp ? Date.parse(rec.timestamp) : NaN;
    if (!Number.isFinite(ts)) continue;
    out.push({
      ts, model, project, sessionId: session, input, output, cacheWrite, cacheRead: cached,
      cost: costFor(model, { input, output, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: cached }, ts), // OpenAI berechnet Cache-Schreiben nicht extra
      account: CODEX_ACCOUNT,
    });
  }
  return { entries: out, events };
}
