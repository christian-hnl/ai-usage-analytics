import { fxLookup, latestRate, type FxTable } from './fx';
import { analyze } from './analysis';
import { familyOf } from './pricing';
import { buildRecap } from './recap';
import { bucketStart, granularityFor, nextBucket, resolveRange, startOfDay } from './range';
import { computeStats } from './stats';
import type {
  ApiSnapshot, Block, DayBucket, Granularity, GroupRow, ModelFamily, RangeSel, SessionRow, Snapshot, TokenTotals, UsageEntry, UsageEvent,
} from './types';

const HOUR = 3_600_000;
const BLOCK_MS = 5 * HOUR;

export function emptyTotals(): TokenTotals {
  return { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, total: 0, cost: 0, messages: 0 };
}

export function addTo(t: TokenTotals, e: UsageEntry): void {
  t.input += e.input;
  t.output += e.output;
  t.cacheWrite += e.cacheWrite;
  t.cacheRead += e.cacheRead;
  t.total += e.input + e.output + e.cacheWrite + e.cacheRead;
  t.cost += e.cost;
  t.messages += 1;
}

export function totalsOf(entries: UsageEntry[]): TokenTotals {
  const t = emptyTotals();
  for (const e of entries) addTo(t, e);
  return t;
}

export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const pad = (n: number) => String(n).padStart(2, '0');

const emptyFamilies = (): Record<ModelFamily, number> => ({ opus: 0, sonnet: 0, haiku: 0, fable: 0, gpt: 0, gemini: 0, other: 0 });

/** Teilt [start, end) in Tage, Wochen oder Monate und summiert Kosten und Tokens. */
export function bucketize(entries: UsageEntry[], start: number, end: number, g: Granularity): DayBucket[] {
  const out: DayBucket[] = [];
  const index = new Map<number, DayBucket>();
  for (let t = bucketStart(start, g); t < end; t = nextBucket(t, g)) {
    const b: DayBucket = {
      date: dayKey(t), unit: g, cost: 0, tokens: 0, byFamily: emptyFamilies(),
      byType: { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 },
    };
    index.set(t, b);
    out.push(b);
  }
  for (const e of entries) {
    if (e.ts < start || e.ts >= end) continue;
    const b = index.get(bucketStart(e.ts, g));
    if (!b) continue;
    b.cost += e.cost;
    b.tokens += e.input + e.output + e.cacheWrite + e.cacheRead;
    b.byFamily[familyOf(e.model)] += e.cost;
    b.byType!.input += e.input;
    b.byType!.output += e.output;
    b.byType!.cacheWrite += e.cacheWrite;
    b.byType!.cacheRead += e.cacheRead;
  }
  return out;
}

/** Kompatibel zu früher: die letzten `days` Tage bis heute. */
export function byDay(entries: UsageEntry[], days: number, now: number): DayBucket[] {
  const end = startOfDay(now) + 24 * HOUR;
  const d = new Date(startOfDay(now));
  d.setDate(d.getDate() - (days - 1));
  return bucketize(entries, d.getTime(), end, 'day');
}

export function groupBy(entries: UsageEntry[], keyFn: (e: UsageEntry) => string): GroupRow[] {
  const map = new Map<string, GroupRow>();
  for (const e of entries) {
    const key = keyFn(e);
    let row = map.get(key);
    if (!row) {
      row = { key, lastActive: 0, ...emptyTotals() };
      map.set(key, row);
    }
    addTo(row, e);
    row.lastActive = Math.max(row.lastActive, e.ts);
  }
  return [...map.values()].sort((a, b) => b.cost - a.cost);
}

export function sessions(entries: UsageEntry[], events: UsageEvent[] = []): SessionRow[] {
  const map = new Map<string, { row: SessionRow; models: Map<string, number> }>();
  for (const e of entries) {
    let s = map.get(e.sessionId);
    if (!s) {
      s = {
        row: { sessionId: e.sessionId, project: e.project, start: e.ts, end: e.ts, mainModel: e.model, avgContext: 0, prompts: 0, ...emptyTotals() },
        models: new Map(),
      };
      map.set(e.sessionId, s);
    }
    addTo(s.row, e);
    s.row.start = Math.min(s.row.start, e.ts);
    s.row.end = Math.max(s.row.end, e.ts);
    s.models.set(e.model, (s.models.get(e.model) ?? 0) + e.cost);
  }
  for (const ev of events) {
    if (ev.kind !== 'prompt') continue;
    const s = map.get(ev.sessionId);
    if (s) s.row.prompts += 1;
  }
  return [...map.values()]
    .map(({ row, models }) => {
      row.mainModel = [...models.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? row.mainModel;
      row.avgContext = row.messages ? (row.input + row.cacheRead + row.cacheWrite) / row.messages : 0;
      return row;
    })
    .sort((a, b) => b.end - a.end);
}

/**
 * 5-Stunden-Blöcke wie bei den Nutzungslimits von Claude Pro/Max:
 * Ein Block beginnt mit der ersten Nachricht (auf die volle Stunde abgerundet)
 * und dauert 5 Stunden.
 */
export function blocks(entries: UsageEntry[], now: number): Block[] {
  const sorted = [...entries].sort((a, b) => a.ts - b.ts);
  const out: Block[] = [];
  let cur: Block | null = null;
  for (const e of sorted) {
    if (!cur || e.ts >= cur.end) {
      const start = Math.floor(e.ts / HOUR) * HOUR;
      cur = { start, end: start + BLOCK_MS, lastActivity: e.ts, active: false, totals: emptyTotals(), burnRate: 0, projectedCost: 0 };
      out.push(cur);
    }
    addTo(cur.totals, e);
    cur.lastActivity = e.ts;
  }
  const last = out[out.length - 1];
  if (last && now < last.end) {
    last.active = true;
    const elapsedH = Math.max((now - last.start) / HOUR, 0.25);
    last.burnRate = last.totals.cost / elapsedH;
    last.projectedCost = last.totals.cost + last.burnRate * ((last.end - now) / HOUR);
  }
  return out;
}

export function firstTimestamp(entries: UsageEntry[]): number | null {
  let min = Infinity;
  for (const e of entries) if (e.ts < min) min = e.ts;
  return Number.isFinite(min) ? min : null;
}

/** Anzeige-Währung: in Euro rechnet jeder Eintrag mit dem Kurs seines Tages. */
export interface MoneyOptions {
  currency: 'USD' | 'EUR';
  fx?: FxTable | null;
  /** Kurs, falls (noch) keine Tageskurse vorliegen */
  fallbackRate: number;
}

/** Rechnet die Kosten in die Anzeige-Währung um (Tageskurs zum Zeitpunkt der Nutzung). */
export function convertEntries(entries: UsageEntry[], money?: MoneyOptions): UsageEntry[] {
  if (!money || money.currency === 'USD') return entries;
  const rate = fxLookup(money.fx, money.fallbackRate);
  return entries.map((e) => ({ ...e, cost: e.cost * rate(e.ts) }));
}

/** Wie viele Einheiten der Anzeige-Währung ein US-Dollar heute ist (für Vergleichswerte in USD). */
export function unitPerUsd(money?: MoneyOptions): number {
  return !money || money.currency === 'USD' ? 1 : latestRate(money.fx, money.fallbackRate);
}

export function buildSnapshot(
  allUsd: UsageEntry[],
  allEvents: UsageEvent[],
  sel: RangeSel,
  now: number,
  sources: string[],
  money?: MoneyOptions,
): Snapshot {
  const all = convertEntries(allUsd, money);
  const todayStart = startOfDay(now);
  const yStart = todayStart - 24 * HOUR;
  const firstTs = firstTimestamp(all);
  const range = resolveRange(sel, now, firstTs);
  const inRange = all.filter((e) => e.ts >= range.start && e.ts < range.end);
  const evInRange = allEvents.filter((e) => e.ts >= range.start && e.ts < range.end);
  const sess = sessions(inRange, evInRange);
  const allBlocks = blocks(all, now);
  const last = allBlocks[allBlocks.length - 1];
  const g = granularityFor(range.days);
  return {
    generatedAt: now,
    range,
    sources,
    hasData: all.length > 0,
    today: totalsOf(all.filter((e) => e.ts >= todayStart)),
    yesterday: totalsOf(all.filter((e) => e.ts >= yStart && e.ts < todayStart)),
    totals: totalsOf(inRange),
    last14: byDay(all, 14, now),
    days: bucketize(inRange, range.start, range.end, g),
    models: groupBy(inRange, (e) => e.model),
    projects: groupBy(inRange, (e) => e.project),
    sessions: sess.slice(0, 300),
    currentBlock: last?.active ? last : null,
    maxBlockCost: allBlocks.reduce((m, b) => (b.active ? m : Math.max(m, b.totals.cost)), 0),
    efficiency: analyze(inRange, evInRange, sess, unitPerUsd(money)),
    stats: computeStats(all, allEvents, sel, range, now, sess, firstTs),
    recap: buildRecap(inRange, evInRange, range.end, now),
  };
}

export function buildApiSnapshot(
  entriesUsd: UsageEntry[],
  sel: RangeSel,
  now: number,
  money?: MoneyOptions,
): Omit<ApiSnapshot, 'configured' | 'fetchedAt' | 'error' | 'loading'> {
  const entries = convertEntries(entriesUsd, money);
  const range = resolveRange(sel, now, firstTimestamp(entries));
  const inRange = entries.filter((e) => e.ts >= range.start && e.ts < range.end);
  const t = totalsOf(inRange);
  // Bei der API sind die Einträge Tageswerte, nicht einzelne Antworten.
  t.messages = 0;
  const prompt = t.input + t.cacheRead + t.cacheWrite;
  return {
    range: t,
    days: bucketize(inRange, range.start, range.end, granularityFor(range.days)),
    models: groupBy(inRange, (e) => e.model).map((r) => ({ ...r, messages: 0 })),
    cacheHitRate: prompt ? t.cacheRead / prompt : 0,
  };
}

export function emptyApiSnapshot(sel: RangeSel, now: number): ApiSnapshot {
  return { configured: false, fetchedAt: null, error: null, loading: false, ...buildApiSnapshot([], sel, now) };
}
