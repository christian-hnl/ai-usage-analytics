import { previousRange } from './range';
import type { RangeSel, ResolvedRange, SessionRow, Stats, UsageEntry, UsageEvent } from './types';
import { PromptFlag } from './types';
import { granularityFor } from './range';
import { bucketize, dayKey } from './aggregate';

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function summary(entries: UsageEntry[], events: UsageEvent[], start: number, end: number) {
  let cost = 0;
  let tokens = 0;
  const sessionsSet = new Set<string>();
  const days = new Set<string>();
  for (const e of entries) {
    if (e.ts < start || e.ts >= end) continue;
    cost += e.cost;
    tokens += e.input + e.output + e.cacheRead + e.cacheWrite;
    sessionsSet.add(e.sessionId);
    days.add(dayKey(e.ts));
  }
  let prompts = 0;
  for (const ev of events) if (ev.kind === 'prompt' && ev.ts >= start && ev.ts < end) prompts++;
  return { cost, tokens, prompts, sessions: sessionsSet.size, activeDays: days.size };
}

const LENGTH_BUCKETS: [number, number, string][] = [
  [0, 2, '1–2'],
  [3, 5, '3–5'],
  [6, 10, '6–10'],
  [11, 20, '11–20'],
  [21, 50, '21–50'],
  [51, Infinity, 'über 50'],
];

/** Statistiken für den gewählten Zeitraum inkl. Vergleich mit dem Vorzeitraum. */
export function computeStats(
  all: UsageEntry[],
  allEvents: UsageEvent[],
  sel: RangeSel,
  range: ResolvedRange,
  _now: number,
  sess: SessionRow[],
  firstTs: number | null,
): Stats {
  const inRange = all.filter((e) => e.ts >= range.start && e.ts < range.end);
  const ev = allEvents.filter((e) => e.ts >= range.start && e.ts < range.end);
  const cur = summary(all, allEvents, range.start, range.end);
  const prevR = previousRange(sel, range);
  const prev = prevR ? summary(all, allEvents, prevR.start, prevR.end) : null;
  const g = granularityFor(range.days);

  const heatmap = Array.from({ length: 7 }, () => new Array(24).fill(0));
  for (const e of inRange) {
    const d = new Date(e.ts);
    heatmap[(d.getDay() + 6) % 7][d.getHours()] += e.cost;
  }

  const tools = new Map<string, { calls: number; errors: number }>();
  const commands = new Map<string, number>();
  let toolErrors = 0;
  const prompts: number[] = [];
  let withFileRef = 0;
  let corrections = 0;
  let interrupts = 0;
  const compacts = { auto: 0, manual: 0 };
  for (const e of ev) {
    switch (e.kind) {
      case 'toolCall': {
        const t = tools.get(e.name ?? '?') ?? { calls: 0, errors: 0 };
        t.calls++;
        tools.set(e.name ?? '?', t);
        break;
      }
      case 'toolError': {
        toolErrors++;
        const t = tools.get(e.name ?? '?') ?? { calls: 0, errors: 0 };
        t.errors++;
        tools.set(e.name ?? '?', t);
        break;
      }
      case 'command':
        commands.set(e.name ?? '?', (commands.get(e.name ?? '?') ?? 0) + 1);
        break;
      case 'prompt':
        prompts.push(e.len ?? 0);
        if ((e.flags ?? 0) & PromptFlag.FileRef) withFileRef++;
        if ((e.flags ?? 0) & PromptFlag.Correction) corrections++;
        break;
      case 'interrupt':
        interrupts++;
        break;
      case 'compact':
        compacts[e.trigger === 'manual' ? 'manual' : 'auto']++;
        break;
    }
  }
  const toolList = [...tools.entries()]
    .map(([name, v]) => ({ name: name === '?' ? 'Unbekannt' : name, ...v }))
    .sort((a, b) => b.calls - a.calls);
  void toolErrors;
  const sessionLengths = LENGTH_BUCKETS.map(([lo, hi, label]) => ({
    label,
    count: sess.filter((s) => s.prompts >= lo && s.prompts <= hi && (lo > 0 || s.prompts > 0 || s.messages > 0)).length,
  }));

  const sideCost = inRange.filter((e) => e.sidechain).reduce((a, e) => a + e.cost, 0);
  const totalCost = cur.cost;

  return {
    granularity: g,
    buckets: bucketize(inRange, range.start, range.end, g),
    previous: prev ? { cost: prev.cost, tokens: prev.tokens, prompts: prev.prompts, sessions: prev.sessions } : null,
    current: { cost: cur.cost, tokens: cur.tokens, prompts: cur.prompts, sessions: cur.sessions, activeDays: cur.activeDays, days: range.days },
    heatmap,
    tools: toolList.slice(0, 12),
    sessionLengths,
    prompts: {
      count: prompts.length,
      avgLen: prompts.length ? prompts.reduce((a, b) => a + b, 0) / prompts.length : 0,
      medianLen: median(prompts),
      withFileRef,
      corrections,
      interrupts,
    },
    commands: [...commands.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 10),
    compacts,
    subagentShare: totalCost ? sideCost / totalCost : 0,
    firstTs,
  };
}

/** Gesamtzahl der Tool-Fehler im Zeitraum (nicht pro Tool zuordenbar). */
export function toolErrorCount(events: UsageEvent[]): number {
  return events.filter((e) => e.kind === 'toolError').length;
}
