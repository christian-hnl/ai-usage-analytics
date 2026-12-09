import type { LimitWindow, SubscriptionLimits } from './types';

/**
 * Abo-Limits (Pro/Max) über die Schnittstelle, die auch Claude Code für /usage nutzt.
 * INOFFIZIELL: Anthropic dokumentiert sie nicht, sie kann sich jederzeit ändern.
 */
export const LIMITS_URL = 'https://api.anthropic.com/api/oauth/usage';
export const LIMITS_BETA = 'oauth-2025-04-20';

function win(v: unknown): LimitWindow | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as { utilization?: unknown; resets_at?: unknown };
  if (typeof o.utilization !== 'number' || !Number.isFinite(o.utilization)) return null;
  const reset = typeof o.resets_at === 'string' ? Date.parse(o.resets_at) : NaN;
  return { pct: Math.max(0, Math.min(100, o.utilization)), resetsAt: Number.isFinite(reset) ? reset : null };
}

export function parseLimits(json: unknown, account: string, plan: string | null, now: number): SubscriptionLimits {
  const o = (json ?? {}) as Record<string, unknown>;
  return {
    account,
    plan,
    fetchedAt: now,
    fiveHour: win(o.five_hour),
    sevenDay: win(o.seven_day),
    sevenDayOpus: win(o.seven_day_opus),
    sevenDaySonnet: win(o.seven_day_sonnet),
    error: win(o.five_hour) || win(o.seven_day) ? null : 'Antwort ohne Limits (Schnittstelle geändert?)',
  };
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

/** Anzeigename des Abos aus subscriptionType / rateLimitTier. */
export function planLabel(subscriptionType: unknown, tier: unknown): string | null {
  const t = typeof subscriptionType === 'string' ? subscriptionType.toLowerCase() : '';
  const r = typeof tier === 'string' ? tier.toLowerCase() : '';
  if (t === 'max' || r.includes('max')) return r.includes('20x') ? 'Max 20×' : r.includes('5x') ? 'Max 5×' : 'Max';
  if (t === 'pro') return 'Pro';
  if (t === 'team') return 'Team';
  if (t === 'enterprise') return 'Enterprise';
  return t ? t[0]!.toUpperCase() + t.slice(1) : null;
}
