/**
 * Wechselkurse USD → EUR je Tag (Referenzkurse der EZB über frankfurter.dev).
 * Jeder Eintrag wird mit dem Kurs seines Tages umgerechnet, nicht mit dem heutigen.
 */
export type FxTable = Record<string, number>;

export const FX_SOURCE = 'https://api.frankfurter.dev/v1';

const pad = (n: number) => String(n).padStart(2, '0');
/** Kalendertag in UTC (die EZB veröffentlicht Tageskurse). */
export const fxDay = (ts: number) => {
  const d = new Date(ts);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

/**
 * Liefert für jeden Zeitpunkt den passenden Kurs. Für Wochenenden, Feiertage und den heutigen Tag
 * vor Veröffentlichung gilt der letzte bekannte Kurs davor, vor dem ersten bekannten Tag der erste.
 */
export function fxLookup(table: FxTable | null | undefined, fallback: number): (ts: number) => number {
  const days = table ? Object.keys(table).sort() : [];
  if (!days.length) return () => fallback;
  const cache = new Map<string, number>();
  return (ts: number) => {
    const day = fxDay(ts);
    const hit = cache.get(day);
    if (hit !== undefined) return hit;
    // Binärsuche nach dem letzten Tag <= day
    let lo = 0;
    let hi = days.length - 1;
    let idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (days[mid]! <= day) {
        idx = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    const rate = table![days[Math.max(0, idx)]!]!;
    cache.set(day, rate);
    return rate;
  };
}

/** Jüngster Kurs der Tabelle (für Schwellenwerte, die in US-Dollar angegeben sind). */
export function latestRate(table: FxTable | null | undefined, fallback: number): number {
  const days = table ? Object.keys(table).sort() : [];
  return days.length ? table![days[days.length - 1]!]! : fallback;
}

/** Liest die Antwort von frankfurter.dev ({ rates: { "2026-12-01": { "EUR": 0.95 } } }). Ungültiges wird verworfen. */
export function parseFrankfurter(json: unknown): FxTable {
  const out: FxTable = {};
  const rates = (json as { rates?: Record<string, unknown> } | null)?.rates;
  if (!rates || typeof rates !== 'object') return out;
  // Einzelabfrage: { date, rates: { EUR: 0.95 } }
  const single = (json as { date?: unknown }).date;
  if (typeof single === 'string' && typeof (rates as Record<string, unknown>).EUR === 'number') {
    const v = (rates as Record<string, number>).EUR;
    if (v > 0.2 && v < 5) out[single] = v;
    return out;
  }
  for (const [day, r] of Object.entries(rates)) {
    const v = (r as { EUR?: unknown } | null)?.EUR;
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof v === 'number' && v > 0.2 && v < 5) out[day] = v;
  }
  return out;
}

/** Welcher Zeitraum noch geladen werden muss: ab dem letzten bekannten Tag (oder dem Start) bis heute. */
export function fxMissing(table: FxTable, firstTs: number | null, now: number): { from: string; to: string } | null {
  if (firstTs === null) return null;
  const today = fxDay(now);
  const days = Object.keys(table).sort();
  const start = fxDay(firstTs - 7 * 86_400_000); // eine Woche Puffer, falls der erste Tag ein Wochenende ist
  // Nachladen nur, wenn für den ersten Nutzungstag selbst noch kein Kurs davor existiert
  if (!days.length || days[0]! > fxDay(firstTs)) return { from: start, to: today };
  const last = days[days.length - 1]!;
  if (last >= today) return null;
  return { from: last, to: today };
}

/** Lädt fehlende Kurse nach und gibt die ergänzte Tabelle zurück. Fehler lassen die Tabelle unverändert. */
export async function updateFx(table: FxTable, firstTs: number | null, now: number, fetchImpl: typeof fetch = fetch): Promise<FxTable> {
  const gap = fxMissing(table, firstTs, now);
  if (!gap) return table;
  const res = await fetchImpl(`${FX_SOURCE}/${gap.from}..${gap.to}?base=USD&symbols=EUR`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Wechselkurse nicht abrufbar (${res.status})`);
  return { ...table, ...parseFrankfurter(await res.json()) };
}
