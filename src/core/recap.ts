import { dayKey } from './aggregate';
import type { UsageEntry, UsageEvent } from './types';

/** Pausen bis zu dieser Länge zählen als durchgehend aktiv (Faustregel der App). */
export const IDLE_GAP = 5 * 60_000;
/** Ein einzelner Moment ohne Nachbarn zählt mit dieser Dauer. */
const SINGLE = 60_000;
/** Faustregeln für anschauliche Vergleiche */
export const TOKENS_PER_NOVEL = 120_000;
export const TOKENS_PER_PAGE = 500;

export interface ProviderRecap {
  name: string;
  prompts: number;
  sessions: number;
  activeMs: number;
  aiMs: number;
  cost: number;
  tokens: number;
}

export interface Recap {
  prompts: number;
  /** Zeichen aller Prompts (nur gezählt, nie gespeichert) */
  promptChars: number;
  sessions: number;
  /** Deine aktive Zeit, geschätzt aus Lücken zwischen Ereignissen */
  activeMs: number;
  /** Zeit, in der die KI an deinen Anfragen gearbeitet hat, geschätzt */
  aiMs: number;
  activeDays: number;
  longestSession: { ms: number; project: string; start: number } | null;
  biggestDay: { date: string; cost: number; tokens: number } | null;
  streak: { longest: number; current: number };
  topModel: { model: string; share: number } | null;
  topTool: { name: string; calls: number } | null;
  topHour: number | null;
  /** 0 = Montag */
  topWeekday: number | null;
  tokens: { total: number; read: number; written: number };
  byProvider: ProviderRecap[];
}

/** Weitere Coding-Tools mit eigenem Kontonamen. */
const TOOL_ACCOUNTS = ['Cline', 'Roo Code', 'Kilo Code', 'OpenCode'];

/** Anbieter aus dem Kontonamen: Werkzeuge haben feste Namen, alles andere ist Claude Code bzw. eine API-Organisation. */
export function providerOf(account: string | undefined): string {
  if (account === 'Codex' || account === 'Gemini CLI' || account === 'Cursor' || account === 'claude.ai' || account === 'ChatGPT' || account === 'Gemini' || TOOL_ACCOUNTS.includes(account ?? '')) return account!;
  return 'Claude Code';
}

/** Summe der aktiven Zeit aus sortierten Zeitpunkten. */
export function activeTime(sorted: number[]): number {
  let ms = 0;
  for (let i = 0; i < sorted.length; i++) {
    const gap = i ? sorted[i]! - sorted[i - 1]! : Infinity;
    ms += gap <= IDLE_GAP ? gap : SINGLE;
  }
  return ms;
}

/**
 * Je Prompt: Zeit vom Prompt über die Antworten bis zur letzten vor dem nächsten Prompt derselben Session.
 * Pausen über IDLE_GAP zählen nicht (dann wartet die KI meist auf dich), so bleibt sie unter deiner aktiven Zeit.
 */
export function aiTime(entries: UsageEntry[], events: UsageEvent[]): number {
  const bySession = new Map<string, { p: number[]; e: number[] }>();
  const get = (id: string) => {
    let s = bySession.get(id);
    if (!s) bySession.set(id, (s = { p: [], e: [] }));
    return s;
  };
  for (const ev of events) if (ev.kind === 'prompt') get(ev.sessionId).p.push(ev.ts);
  for (const e of entries) if (bySession.has(e.sessionId)) get(e.sessionId).e.push(e.ts);
  let ms = 0;
  for (const { p, e } of bySession.values()) {
    if (!e.length) continue;
    p.sort((a, b) => a - b);
    e.sort((a, b) => a - b);
    let j = 0;
    for (let i = 0; i < p.length; i++) {
      const start = p[i]!;
      const next = p[i + 1] ?? Infinity;
      while (j < e.length && e[j]! < start) j++;
      let prev = start;
      while (j < e.length && e[j]! < next) {
        const gap = e[j]! - prev;
        if (gap <= IDLE_GAP) ms += gap;
        prev = e[j++]!;
      }
    }
  }
  return ms;
}

function streaks(days: Set<string>, rangeEnd: number, now: number): { longest: number; current: number } {
  const sorted = [...days].sort();
  let longest = 0;
  let run = 0;
  let prev: number | null = null;
  for (const d of sorted) {
    const t = Date.parse(`${d}T12:00:00`);
    run = prev !== null && Math.round((t - prev) / 86_400_000) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = t;
  }
  // Aktuelle Serie nur, wenn der Zeitraum bis heute reicht
  let current = 0;
  if (rangeEnd >= now - 60_000) {
    const day = new Date(now);
    if (!days.has(dayKey(day.getTime()))) day.setDate(day.getDate() - 1); // heute noch nichts: ab gestern zählen
    while (days.has(dayKey(day.getTime()))) {
      current++;
      day.setDate(day.getDate() - 1);
    }
  }
  return { longest, current };
}

function topOf<K>(m: Map<K, number>): [K, number] | null {
  let best: [K, number] | null = null;
  for (const [k, v] of m) if (!best || v > best[1]) best = [k, v];
  return best;
}

/** Rückblick über den Zeitraum. Erwartet nur Einträge und Ereignisse im Zeitraum. */
export function buildRecap(entries: UsageEntry[], events: UsageEvent[], rangeEnd: number, now: number): Recap {
  const times = [...entries.map((e) => e.ts), ...events.map((e) => e.ts)].sort((a, b) => a - b);
  const prompts = events.filter((e) => e.kind === 'prompt');
  const days = new Set(times.map((t) => dayKey(t)));

  // Sessions: Dauer von erster bis letzter Aktivität
  const span = new Map<string, { a: number; b: number; project: string }>();
  for (const x of [...entries, ...events]) {
    const s = span.get(x.sessionId);
    if (!s) span.set(x.sessionId, { a: x.ts, b: x.ts, project: x.project });
    else {
      s.a = Math.min(s.a, x.ts);
      s.b = Math.max(s.b, x.ts);
    }
  }
  let longestSession: Recap['longestSession'] = null;
  for (const s of span.values()) if (s.b - s.a > (longestSession?.ms ?? 0)) longestSession = { ms: s.b - s.a, project: s.project, start: s.a };

  const perDay = new Map<string, { cost: number; tokens: number }>();
  const perModel = new Map<string, number>();
  const hour = new Map<number, number>();
  const weekday = new Map<number, number>();
  let read = 0;
  let written = 0;
  let totalCost = 0;
  for (const e of entries) {
    const tok = e.input + e.output + e.cacheRead + e.cacheWrite;
    const d = perDay.get(dayKey(e.ts)) ?? { cost: 0, tokens: 0 };
    d.cost += e.cost;
    d.tokens += tok;
    perDay.set(dayKey(e.ts), d);
    perModel.set(e.model, (perModel.get(e.model) ?? 0) + e.cost);
    totalCost += e.cost;
    read += e.input + e.cacheRead + e.cacheWrite;
    written += e.output;
  }
  for (const t of times) {
    const dt = new Date(t);
    hour.set(dt.getHours(), (hour.get(dt.getHours()) ?? 0) + 1);
    const wd = (dt.getDay() + 6) % 7;
    weekday.set(wd, (weekday.get(wd) ?? 0) + 1);
  }
  const tools = new Map<string, number>();
  for (const ev of events) if (ev.kind === 'toolCall' && ev.name) tools.set(ev.name, (tools.get(ev.name) ?? 0) + 1);

  let biggestDay: Recap['biggestDay'] = null;
  for (const [date, v] of perDay) if (!biggestDay || v.cost > biggestDay.cost) biggestDay = { date, ...v };
  const tm = topOf(perModel);
  const tt = topOf(tools);

  // Je Anbieter
  const groups = new Map<string, { e: UsageEntry[]; v: UsageEvent[] }>();
  const grp = (n: string) => {
    let g = groups.get(n);
    if (!g) groups.set(n, (g = { e: [], v: [] }));
    return g;
  };
  for (const e of entries) grp(providerOf(e.account)).e.push(e);
  for (const v of events) grp(providerOf(v.account)).v.push(v);
  const byProvider: ProviderRecap[] = [...groups].map(([name, g]) => ({
    name,
    prompts: g.v.filter((v) => v.kind === 'prompt').length,
    sessions: new Set([...g.e, ...g.v].map((x) => x.sessionId)).size,
    activeMs: activeTime([...g.e.map((e) => e.ts), ...g.v.map((v) => v.ts)].sort((a, b) => a - b)),
    aiMs: aiTime(g.e, g.v),
    cost: g.e.reduce((s, e) => s + e.cost, 0),
    tokens: g.e.reduce((s, e) => s + e.input + e.output + e.cacheRead + e.cacheWrite, 0),
  })).sort((a, b) => b.cost - a.cost || b.prompts - a.prompts);

  const th = topOf(hour);
  const tw = topOf(weekday);
  return {
    prompts: prompts.length,
    promptChars: prompts.reduce((s, p) => s + (p.len ?? 0), 0),
    sessions: span.size,
    activeMs: activeTime(times),
    aiMs: aiTime(entries, events),
    activeDays: days.size,
    longestSession,
    biggestDay,
    streak: streaks(days, rangeEnd, now),
    topModel: tm && totalCost > 0 ? { model: tm[0], share: tm[1] / totalCost } : null,
    topTool: tt ? { name: tt[0], calls: tt[1] } : null,
    topHour: th ? th[0] : null,
    topWeekday: tw ? tw[0] : null,
    tokens: { total: read + written, read, written },
    byProvider,
  };
}
