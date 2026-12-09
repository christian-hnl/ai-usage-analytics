import type { ModelFamily } from './types';

/** Preise in USD pro 1 Mio. Tokens (Anthropic-API-Listenpreise, Stand Nov. 2026). */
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
  return model;
}
