import type { LimitWindow, SubscriptionLimits } from './types';

/**
 * Abo-Limits (Pro/Max/Ultra) aus der Statuszeile von Claude Code.
 * Claude Code übergibt seiner Statuszeile offiziell `rate_limits` (dokumentiert unter
 * https://code.claude.com/docs/en/statusline). Die App liest keinen Login und kein Token:
 * Ein kleines Skript in der Statuszeile legt die Werte in einer Datei ab, die App liest nur diese.
 */
export interface StatuslineDump {
  /** Zeitpunkt, zu dem Claude Code die Werte geliefert hat (ms) */
  at: number;
  rate_limits?: unknown;
}

function win(v: unknown, now: number): LimitWindow | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as { used_percentage?: unknown; resets_at?: unknown };
  if (typeof o.used_percentage !== 'number' || !Number.isFinite(o.used_percentage)) return null;
  const reset = typeof o.resets_at === 'number' && Number.isFinite(o.resets_at) ? o.resets_at * 1000 : null;
  // Fenster schon abgelaufen: Claude Code hat seither nichts gemeldet, also neu bei 0 %
  if (reset !== null && reset <= now) return { pct: 0, resetsAt: null };
  return { pct: Math.max(0, Math.min(100, o.used_percentage)), resetsAt: reset };
}

export function parseStatusline(dump: StatuslineDump | null, account: string, now: number): SubscriptionLimits {
  const base = { account, plan: null, fetchedAt: dump?.at ?? now, fiveHour: null, sevenDay: null, sevenDayOpus: null, sevenDaySonnet: null };
  if (!dump) return { ...base, error: 'Noch keine Werte. Sie kommen mit der nächsten Antwort in Claude Code.' };
  const r = (dump.rate_limits ?? {}) as Record<string, unknown>;
  const fiveHour = win(r.five_hour, now);
  const sevenDay = win(r.seven_day, now);
  if (!fiveHour && !sevenDay) return { ...base, error: 'Claude Code meldet keine Abo-Limits (nur bei Pro, Max und Ultra).' };
  return { ...base, fiveHour, sevenDay, error: null };
}

/** Prüft ein hochgeladenes Limits-Objekt (Server). */
export function cleanLimits(raw: unknown): SubscriptionLimits | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.account !== 'string' || o.account.length > 60 || typeof o.fetchedAt !== 'number') return null;
  const w = (v: unknown): LimitWindow | null => {
    if (!v || typeof v !== 'object') return null;
    const x = v as { pct?: unknown; resetsAt?: unknown };
    return typeof x.pct === 'number' ? { pct: Math.max(0, Math.min(100, x.pct)), resetsAt: typeof x.resetsAt === 'number' ? x.resetsAt : null } : null;
  };
  return {
    account: o.account,
    plan: typeof o.plan === 'string' ? o.plan.slice(0, 30) : null,
    fetchedAt: o.fetchedAt,
    fiveHour: w(o.fiveHour),
    sevenDay: w(o.sevenDay),
    sevenDayOpus: w(o.sevenDayOpus),
    sevenDaySonnet: w(o.sevenDaySonnet),
    error: typeof o.error === 'string' ? o.error.slice(0, 200) : null,
  };
}
