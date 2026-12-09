import type { Granularity, RangeSel, ResolvedRange } from './types';

const DAY = 86_400_000;

export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function addDays(ts: number, n: number): number {
  const d = new Date(ts);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

function parseDate(s: string | undefined): number | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(y, m - 1, d).getTime();
  return Number.isNaN(t) ? null : t;
}

export const PRESET_LABELS: Record<RangeSel['preset'], string> = {
  today: 'Heute',
  '7d': '7 Tage',
  '30d': '30 Tage',
  '90d': '90 Tage',
  year: 'Dieses Jahr',
  all: 'Seit Beginn',
  custom: 'Eigener Zeitraum',
};

/** Übersetzt eine Zeitraum-Auswahl in Start/Ende (Ende exklusiv, lokale Zeit). */
export function resolveRange(sel: RangeSel, now: number, firstTs: number | null): ResolvedRange {
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  let start = today;
  let end = tomorrow;
  switch (sel.preset) {
    case 'today':
      break;
    case '7d':
      start = addDays(today, -6);
      break;
    case '30d':
      start = addDays(today, -29);
      break;
    case '90d':
      start = addDays(today, -89);
      break;
    case 'year':
      start = new Date(new Date(now).getFullYear(), 0, 1).getTime();
      break;
    case 'all':
      start = firstTs ? startOfDay(firstTs) : addDays(today, -29);
      break;
    case 'custom': {
      const f = parseDate(sel.from);
      const t = parseDate(sel.to);
      if (f !== null && t !== null) {
        start = Math.min(f, t);
        end = addDays(Math.max(f, t), 1);
      } else start = addDays(today, -29);
      break;
    }
  }
  const days = Math.max(1, Math.round((end - start) / DAY));
  return { start, end, days, label: labelFor(sel, start, end) };
}

function labelFor(sel: RangeSel, start: number, end: number): string {
  if (sel.preset !== 'custom') return PRESET_LABELS[sel.preset];
  const f = (t: number) => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
  return `${f(start)} – ${f(end - 1)}`;
}

/** Vorheriger, gleich langer Zeitraum (für Vergleiche). Bei "Seit Beginn" keiner. */
export function previousRange(sel: RangeSel, r: ResolvedRange): ResolvedRange | null {
  if (sel.preset === 'all') return null;
  const len = r.end - r.start;
  return { start: r.start - len, end: r.start, days: r.days, label: 'Vorzeitraum' };
}

export function granularityFor(days: number): Granularity {
  if (days <= 62) return 'day';
  if (days <= 400) return 'week';
  return 'month';
}

/** Beginn des Abschnitts (Tag, Woche ab Montag, Monat), in dem ts liegt. */
export function bucketStart(ts: number, g: Granularity): number {
  const d = new Date(startOfDay(ts));
  if (g === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (g === 'month') d.setDate(1);
  return d.getTime();
}

export function nextBucket(ts: number, g: Granularity): number {
  const d = new Date(ts);
  if (g === 'day') d.setDate(d.getDate() + 1);
  if (g === 'week') d.setDate(d.getDate() + 7);
  if (g === 'month') d.setMonth(d.getMonth() + 1);
  return d.getTime();
}
