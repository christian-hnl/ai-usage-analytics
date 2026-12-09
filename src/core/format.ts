import type { Settings } from './types';

type Money = Pick<Settings, 'currency' | 'eurRate'>;

export function formatMoney(usd: number, s: Money, digits?: number): string {
  const v = s.currency === 'EUR' ? usd * s.eurRate : usd;
  const d = digits ?? (Math.abs(v) >= 1000 ? 0 : 2);
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: s.currency, minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
}

export function formatTokens(n: number): string {
  if (n >= 1e9) return `${trim(n / 1e9)} Mrd.`;
  if (n >= 1e6) return `${trim(n / 1e6)} Mio.`;
  if (n >= 1e3) return `${trim(n / 1e3)}k`;
  return String(Math.round(n));
}

const trim = (v: number) => (v >= 100 ? Math.round(v).toString() : v.toFixed(1).replace(/\.0$/, '').replace('.', ','));

export function formatPct(v: number): string {
  return `${Math.round(v * 100)} %`;
}

export function formatDuration(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} Min.`;
  return m ? `${h} Std. ${m} Min.` : `${h} Std.`;
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

export function formatDate(ts: number | string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }): string {
  const d = typeof ts === 'string' ? new Date(`${ts}T12:00:00`) : new Date(ts);
  return d.toLocaleDateString('de-DE', opts);
}

export function relativeTime(ts: number, now = Date.now()): string {
  const diff = now - ts;
  if (diff < 60_000) return 'gerade eben';
  if (diff < 3_600_000) return `vor ${Math.round(diff / 60_000)} Min.`;
  if (diff < 86_400_000) return `vor ${Math.round(diff / 3_600_000)} Std.`;
  const days = Math.round(diff / 86_400_000);
  return days === 1 ? 'gestern' : `vor ${days} Tagen`;
}

/** Setzt {amount} in Tipp-Texten in der gewählten Währung ein. */
export function fillAmount(text: string, amount: number | undefined, s: Money): string {
  return amount === undefined ? text : text.replace('{amount}', formatMoney(amount, s));
}
