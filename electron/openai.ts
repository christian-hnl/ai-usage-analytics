import type { UsageEntry } from '../src/core/types';

const DAY = 86_400_000;
const BASE = 'https://api.openai.com/v1/organization';
export const OPENAI_ACCOUNT = 'OpenAI API';

type Fetch = typeof fetch;

interface Page<T> {
  data?: { start_time: number; results?: T[] }[];
  has_more?: boolean;
  next_page?: string | null;
}

interface UsageResult {
  model?: string | null;
  input_tokens?: number;
  input_cached_tokens?: number;
  output_tokens?: number;
}

interface CostResult {
  line_item?: string | null;
  amount?: { value?: number | string; currency?: string };
}

async function* pages<T>(path: string, params: Record<string, string | string[]>, key: string, f: Fetch): AsyncGenerator<{ start_time: number; results?: T[] }> {
  let page: string | null | undefined;
  for (let guard = 0; guard < 200; guard++) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) for (const x of Array.isArray(v) ? v : [v]) q.append(k, x);
    if (page) q.set('page', page);
    const res = await f(`${BASE}${path}?${q}`, { headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } });
    if (!res.ok) throw new Error(errorText(res.status, await res.text().catch(() => '')));
    const body = (await res.json()) as Page<T>;
    for (const b of body.data ?? []) yield b;
    page = body.next_page;
    if (!page || body.has_more === false) return;
  }
}

function errorText(status: number, body: string): string {
  if (status === 401) return 'Key wurde abgelehnt. Ist es ein Admin-Key (sk-admin-…)?';
  if (status === 403) return 'Dem Key fehlt die Berechtigung für Nutzungsdaten.';
  if (status === 429) return 'OpenAI drosselt gerade die Anfragen. Später erneut.';
  const msg = body.match(/"message"\s*:\s*"([^"]+)"/)?.[1];
  return `OpenAI-Fehler ${status}${msg ? `: ${msg}` : ''}`;
}

/** "gpt-5.5-2026-10-01, input" → "gpt-5.5-2026-10-01" */
export function modelOfLineItem(item: string): string {
  return item.split(',')[0]!.trim();
}

/**
 * Holt Nutzung (Usage API, pro Tag und Modell) und echte Kosten (Costs API, pro Tag und Posten) der
 * OpenAI-Organisation. Kosten werden dem Modell ihres Postens zugeordnet; Posten ohne Modell (z. B. Websuche)
 * bekommen eine eigene Zeile. Braucht einen Admin-Key (sk-admin-…).
 */
export async function fetchOpenAiUsage(key: string, days: number, now = Date.now(), f: Fetch = fetch): Promise<UsageEntry[]> {
  const end = new Date(now);
  end.setUTCHours(0, 0, 0, 0);
  const endSec = Math.floor(end.getTime() / 1000) + 86_400; // inkl. heute
  const startSec = endSec - Math.min(days + 1, 366) * 86_400;
  const rows = new Map<string, UsageEntry>();
  const ensure = (startTime: number, model: string): UsageEntry => {
    const day = startTime * 1000;
    const k = `${day}|${model}`;
    let e = rows.get(k);
    if (!e) {
      e = { ts: day, model, project: 'API', sessionId: '', input: 0, output: 0, cacheWrite: 0, cacheRead: 0, cost: 0, account: OPENAI_ACCOUNT };
      rows.set(k, e);
    }
    return e;
  };

  const common = { start_time: String(startSec), end_time: String(endSec), bucket_width: '1d', limit: '31' };
  for await (const b of pages<UsageResult>('/usage/completions', { ...common, group_by: ['model'] }, key, f)) {
    for (const r of b.results ?? []) {
      const e = ensure(b.start_time, r.model || 'unbekannt');
      const cached = r.input_cached_tokens ?? 0;
      e.input += Math.max(0, (r.input_tokens ?? 0) - cached);
      e.cacheRead += cached;
      e.output += r.output_tokens ?? 0;
    }
  }
  const usageModels = new Set([...rows.values()].map((r) => r.model));
  for await (const b of pages<CostResult>('/costs', { ...common, group_by: ['line_item'] }, key, f)) {
    for (const r of b.results ?? []) {
      const value = Number(r.amount?.value ?? 0);
      if (!value) continue;
      const cur = (r.amount?.currency ?? 'usd').toLowerCase();
      if (cur !== 'usd') continue; // OpenAI rechnet in USD ab
      const item = r.line_item || 'Sonstiges';
      const model = modelOfLineItem(item);
      ensure(b.start_time, usageModels.has(model) ? model : model || item).cost += value;
    }
  }
  return [...rows.values()].filter((e) => e.cost || e.input || e.output || e.cacheRead);
}

/** Prüft den Key mit einer kleinen Anfrage. Gibt eine deutsche Fehlermeldung zurück oder null. */
export async function testOpenAiKey(key: string, f: Fetch = fetch): Promise<string | null> {
  if (!/^sk-/.test(key)) return 'Das sieht nicht wie ein OpenAI-Key aus (sk-admin-…).';
  try {
    const start = Math.floor((Date.now() - 2 * DAY) / 1000);
    const res = await f(`${BASE}/costs?start_time=${start}&limit=1`, { headers: { Authorization: `Bearer ${key}` } });
    return res.ok ? null : errorText(res.status, await res.text().catch(() => ''));
  } catch {
    return 'Keine Verbindung zu api.openai.com.';
  }
}
