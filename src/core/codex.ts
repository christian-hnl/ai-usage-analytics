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
export function parseCodex(text: string, fallbackSession = ''): { entries: UsageEntry[]; events: UsageEvent[]; limits: CodexLimits | null } {
  let limits: CodexLimits | null = null;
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
    // Codex schreibt mit jeder Antwort den Stand der ChatGPT-Planlimits mit (5 Stunden und Woche).
    const rl = readRateLimits(p.rate_limits, Number.isFinite(at) ? at : null);
    if (rl && (!limits || rl.at >= limits.at)) limits = rl;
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
  return { entries: out, events, limits };
}

/** Stand der ChatGPT-Planlimits, wie Codex ihn in seine Sitzungsdatei schreibt. */
export interface CodexLimits {
  at: number;
  plan: string | null;
  fiveHour: { pct: number; resetsAt: number | null } | null;
  sevenDay: { pct: number; resetsAt: number | null } | null;
}

function readWindow(w: unknown, at: number): { pct: number; resetsAt: number | null; minutes: number | null } | null {
  if (!w || typeof w !== 'object') return null;
  const o = w as Record<string, unknown>;
  const pct = Number(o.used_percent);
  if (!Number.isFinite(pct)) return null;
  const minutes = Number(o.window_minutes ?? o.window_duration_mins);
  let resetsAt: number | null = null;
  const ra = Number(o.resets_at);
  const rin = Number(o.resets_in_seconds);
  if (Number.isFinite(ra) && ra > 0) resetsAt = ra < 1e12 ? ra * 1000 : ra;
  else if (Number.isFinite(rin) && rin >= 0) resetsAt = at + rin * 1000;
  return { pct: Math.max(0, Math.min(100, pct)), resetsAt, minutes: Number.isFinite(minutes) ? minutes : null };
}

function readRateLimits(raw: unknown, at: number | null): CodexLimits | null {
  if (!raw || typeof raw !== 'object' || at === null) return null;
  const o = raw as Record<string, unknown>;
  const a = readWindow(o.primary, at);
  const b = readWindow(o.secondary, at);
  if (!a && !b) return null;
  // Zuordnung nach Fensterlänge (300 Min. = 5 Stunden, 10080 Min. = Woche), sonst primary/secondary.
  const isWeek = (w: typeof a) => !!w && w.minutes !== null && w.minutes >= 1440;
  let five = a, week = b;
  if (isWeek(a) && !isWeek(b)) { five = b; week = a; }
  const strip = (w: typeof a) => (w ? { pct: w.pct, resetsAt: w.resetsAt } : null);
  return { at, plan: typeof o.plan_type === 'string' ? o.plan_type : null, fiveHour: strip(five), sevenDay: strip(week) };
}
