import type { ModelFamily } from './types';

/**
 * Preise in USD pro 1 Mio. Tokens (Listenpreise der API, Standard-Stufe).
 * Anthropic: Stand Nov. 2026. OpenAI und Google: Stand Dez. 2026 (developers.openai.com/api/docs/pricing,
 * ai.google.dev/gemini-api/docs/pricing). Bei Gemini Pro gilt der Preis bis 200k Tokens Prompt.
 */
export interface Price {
  input: number;
  output: number;
  /** Cache-Lesen; Standard = 10 % des Input-Preises */
  cacheRead?: number;
}

// Reihenfolge wichtig: spezifischere Muster zuerst.
const TABLE: Array<[RegExp, Price]> = [
  [/(fable|mythos)-5-2/, { input: 8, output: 40, cacheRead: 0.2 }],
  [/(fable|mythos)-5/, { input: 10, output: 50 }],
  [/opus-5-5/, { input: 4, output: 20, cacheRead: 0.2 }],
  [/opus-5/, { input: 5, output: 25 }],
  [/opus-4-[5-9]/, { input: 5, output: 25 }],
  [/opus-4|opus-3|3-opus/, { input: 15, output: 75 }],
  [/sonnet-5-5/, { input: 2, output: 10, cacheRead: 0.1 }],
  [/sonnet-5/, { input: 2, output: 10 }],
  [/sonnet|3-5-sonnet|3-7-sonnet/, { input: 3, output: 15 }],
  [/haiku-5-5/, { input: 0.1, output: 0.5 }],
  [/haiku-4/, { input: 1, output: 5 }],
  [/haiku-3-5|3-5-haiku/, { input: 0.8, output: 4 }],
  [/haiku/, { input: 0.25, output: 1.25 }],
  // OpenAI (Codex nutzt dieselben Modelle). Gecachter Input hat einen eigenen Preis.
  [/gpt-6\.2-astra/, { input: 8, output: 40, cacheRead: 0.4 }],
  [/gpt-6(\.\d)?-astra/, { input: 10, output: 50, cacheRead: 1 }],
  [/gpt-6(\.\d)?-sol/, { input: 2, output: 10, cacheRead: 0.1 }],
  [/gpt-6(\.\d)?-terra/, { input: 1, output: 5, cacheRead: 0.05 }],
  [/gpt-6(\.\d)?-luna/, { input: 0.1, output: 0.5, cacheRead: 0.01 }],
  [/gpt-6-cyber/, { input: 20, output: 100, cacheRead: 2 }],
  [/gpt-5\.6-terra/, { input: 2, output: 12, cacheRead: 0.2 }],
  [/gpt-5\.6-luna/, { input: 0.2, output: 1.2, cacheRead: 0.02 }],
  [/gpt-5\.[56]-pro|gpt-5\.4-pro/, { input: 30, output: 180, cacheRead: 30 }],
  [/gpt-5\.[56]/, { input: 5, output: 30, cacheRead: 0.5 }],
  [/gpt-5\.4-mini/, { input: 0.75, output: 4.5, cacheRead: 0.075 }],
  [/gpt-5\.4-nano/, { input: 0.2, output: 1.25, cacheRead: 0.02 }],
  [/gpt-5\.4/, { input: 2.5, output: 15, cacheRead: 0.25 }],
  [/gpt-5\.[23]/, { input: 1.75, output: 14, cacheRead: 0.175 }],
  [/gpt-5(\.1)?-mini|codex-mini/, { input: 0.25, output: 2, cacheRead: 0.025 }],
  [/gpt-5(\.1)?-nano/, { input: 0.05, output: 0.4, cacheRead: 0.005 }],
  [/gpt-5/, { input: 1.25, output: 10, cacheRead: 0.125 }],
  [/gpt-4\.1-mini/, { input: 0.4, output: 1.6, cacheRead: 0.1 }],
  [/gpt-4\.1-nano/, { input: 0.1, output: 0.4, cacheRead: 0.025 }],
  [/gpt-4\.1/, { input: 2, output: 8, cacheRead: 0.5 }],
  [/gpt-4o-mini/, { input: 0.15, output: 0.6, cacheRead: 0.075 }],
  [/gpt-4o/, { input: 2.5, output: 10, cacheRead: 1.25 }],
  [/o4-mini|o3-mini|o1-mini/, { input: 1.1, output: 4.4, cacheRead: 0.275 }],
  [/o3-pro/, { input: 20, output: 80 }],
  [/\bo3\b|^o3/, { input: 2, output: 8, cacheRead: 0.5 }],
  [/\bo1\b|^o1/, { input: 15, output: 60, cacheRead: 7.5 }],
  // Google Gemini
  [/gemini-3\.5-flash/, { input: 1.5, output: 9, cacheRead: 0.15 }],
  [/gemini-3(\.\d)?-flash-lite/, { input: 0.25, output: 1.5, cacheRead: 0.025 }],
  [/gemini-3(\.\d)?-pro/, { input: 2, output: 12, cacheRead: 0.2 }],
  [/gemini-3(\.\d)?-flash/, { input: 0.5, output: 3, cacheRead: 0.05 }],
  [/gemini-2\.5-pro/, { input: 1.25, output: 10, cacheRead: 0.125 }],
  [/gemini-2\.5-flash-lite/, { input: 0.1, output: 0.4, cacheRead: 0.01 }],
  [/gemini-2\.5-flash/, { input: 0.3, output: 2.5, cacheRead: 0.03 }],
  [/gemini-2\.0-flash-lite/, { input: 0.075, output: 0.3 }],
  [/gemini-2\.0-flash/, { input: 0.1, output: 0.4, cacheRead: 0.025 }],
];

const FALLBACK: Price = { input: 4, output: 20 };

/**
 * Preisänderungen mit Gültigkeitsdatum. Ändert Anthropic den Preis eines Modells, kommt der ALTE Preis
 * hier mit `until` (Zeitpunkt der Änderung) hinein, und TABLE bekommt den neuen. So werden frühere
 * Anfragen weiter zum damaligen Preis gerechnet. Bisher ohne Einträge: Stand Nov. 2026 gilt die Tabelle oben.
 */
export const PRICE_HISTORY: Array<{ match: RegExp; until: number; price: Price }> = [];

export function priceFor(model: string, ts?: number): Price {
  const m = model.toLowerCase();
  if (ts !== undefined) {
    // der früheste Eintrag, dessen Gültigkeit nach ts endet
    let best: { until: number; price: Price } | null = null;
    for (const h of PRICE_HISTORY) if (h.match.test(m) && ts < h.until && (!best || h.until < best.until)) best = h;
    if (best) return best.price;
  }
  for (const [re, p] of TABLE) if (re.test(m)) return p;
  return FALLBACK;
}

/** true, wenn die Preistabelle das Modell kennt (sonst gilt der Ersatzpreis). */
export const knownModel = (model: string) => TABLE.some(([re]) => re.test(model.toLowerCase()));

export interface UsageTokens {
  input: number;
  output: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
}

/** Kosten in USD. Cache-Schreiben: 1,25× (5 Min.) bzw. 2× (1 Std.) des Input-Preises. */
export function costFor(model: string, t: UsageTokens, ts?: number): number {
  const p = priceFor(model, ts);
  const cr = p.cacheRead ?? p.input * 0.1;
  return (
    (t.input * p.input +
      t.output * p.output +
      t.cacheWrite5m * p.input * 1.25 +
      t.cacheWrite1h * p.input * 2 +
      t.cacheRead * cr) /
    1_000_000
  );
}

export function familyOf(model: string): ModelFamily {
  const m = model.toLowerCase();
  if (m.includes('opus')) return 'opus';
  if (m.includes('sonnet')) return 'sonnet';
  if (m.includes('haiku')) return 'haiku';
  if (m.includes('fable') || m.includes('mythos')) return 'fable';
  if (/(^|[^a-z])(gpt|o[134])(-|$)|codex/.test(m)) return 'gpt';
  if (m.includes('gemini')) return 'gemini';
  return 'other';
}

/** "claude-opus-4-5-20251101" → "Opus 4.5" */
export function prettyModel(model: string): string {
  const m = model.toLowerCase().replace(/^claude-/, '').replace(/-\d{8}$/, '');
  const match = m.match(/^(opus|sonnet|haiku|fable|mythos)-([\d-]+)$/);
  if (match) {
    const name = match[1][0].toUpperCase() + match[1].slice(1);
    return `${name} ${match[2].replace(/-/g, '.')}`;
  }
  const old = m.match(/^([\d-]+)-(opus|sonnet|haiku)$/);
  if (old) return `${old[2][0].toUpperCase() + old[2].slice(1)} ${old[1].replace(/-/g, '.')}`;
  // "gpt-5.5-codex" → "GPT-5.5 Codex", "gemini-3.5-flash" → "Gemini 3.5 Flash"
  const cap = (w: string) => w[0]!.toUpperCase() + w.slice(1);
  const gpt = m.match(/^gpt-([\d.]+)(?:-(.+))?$/);
  if (gpt) return `GPT-${gpt[1]}${gpt[2] ? ' ' + gpt[2].split('-').map(cap).join(' ') : ''}`;
  const gem = m.match(/^gemini-([\d.]+)-(.+)$/);
  if (gem) return `Gemini ${gem[1]} ${gem[2].split('-').map(cap).join(' ')}`;
  return model;
}
