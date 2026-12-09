import Anthropic from '@anthropic-ai/sdk';
import type { UsageEntry } from '../src/core/types';

const DAY = 86_400_000;
/** Frühestes Datum, das die Usage-and-Cost-Analytics-API liefert. */
const API_FLOOR = Date.parse('2026-01-01T00:00:00Z');

/**
 * Holt Nutzung und Kosten der Anthropic-Organisation über die
 * Usage and Cost Analytics API (beta) und wandelt sie in Tages-Einträge
 * pro Modell um. Braucht einen Admin-API-Key (sk-ant-admin…).
 */
export async function fetchApiUsage(adminKey: string, days: number, now = Date.now(), baseURL?: string): Promise<UsageEntry[]> {
  const client = new Anthropic({ apiKey: adminKey, maxRetries: 2, timeout: 30_000, ...(baseURL ? { baseURL } : {}) });
  const end = new Date(now);
  end.setUTCHours(0, 0, 0, 0);
  // Bis heute 0:00 UTC: Der laufende Tag ist ohnehin unvollständig (Verzögerung 4–24 Std.).
  const endMs = end.getTime();
  const startMs = Math.max(API_FLOOR, endMs - days * DAY, now - 364 * DAY);

  const rows = new Map<string, UsageEntry>();
  const keyOf = (start: string, model: string | null) => `${start}|${model ?? 'unbekannt'}`;
  const ensure = (start: string, model: string | null): UsageEntry => {
    const k = keyOf(start, model);
    let e = rows.get(k);
    if (!e) {
      e = {
        ts: Date.parse(start), model: model ?? 'unbekannt', project: 'API', sessionId: '',
        input: 0, output: 0, cacheWrite: 0, cacheRead: 0, cost: 0,
      };
      rows.set(k, e);
    }
    return e;
  };

  // Die API erlaubt höchstens 31 Tage pro Anfrage.
  for (let s = startMs; s < endMs; s += 31 * DAY) {
    const window = {
      starting_at: new Date(s).toISOString(),
      ending_at: new Date(Math.min(endMs, s + 31 * DAY)).toISOString(),
      time_bucket_width: '1d' as const,
      group_by: ['model' as const],
      limit: 1000,
    };
    for await (const item of client.beta.organization.analytics.usage.list(window)) {
      const e = ensure(item.starting_at, item.group.model);
      const u = item.usage;
      const cc = u.cache_creation as { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number } | null;
      e.input += u.uncached_input_tokens ?? 0;
      e.output += u.output_tokens ?? 0;
      e.cacheRead += u.cache_read_input_tokens ?? 0;
      e.cacheWrite += (cc?.ephemeral_5m_input_tokens ?? 0) + (cc?.ephemeral_1h_input_tokens ?? 0);
    }
    for await (const item of client.beta.organization.analytics.cost.list(window)) {
      const e = ensure(item.starting_at, item.group.model);
      e.cost += Number(item.cost.amount) / 100; // Cent → USD
    }
  }
  return [...rows.values()];
}

/** Prüft einen Key mit einer kleinen Anfrage. Gibt eine deutsche Fehlermeldung zurück oder null. */
export async function testAdminKey(adminKey: string): Promise<string | null> {
  if (!adminKey.startsWith('sk-ant-')) return 'Das sieht nicht wie ein Anthropic-Key aus (sk-ant-…).';
  try {
    const client = new Anthropic({ apiKey: adminKey, maxRetries: 0, timeout: 15_000 });
    await client.beta.organization.analytics.cost.list({ starting_at: new Date(Date.now() - 2 * DAY).toISOString(), limit: 1 });
    return null;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return 'Key wurde abgelehnt. Ist es ein Admin-Key (sk-ant-admin…)?';
    if (err instanceof Anthropic.PermissionDeniedError) return 'Dem Key fehlt die Berechtigung für Nutzungsdaten (read:analytics).';
    if (err instanceof Anthropic.NotFoundError) return 'Die Analytics-API ist für diese Organisation nicht verfügbar.';
    if (err instanceof Anthropic.APIConnectionError) return 'Keine Verbindung zu api.anthropic.com.';
    if (err instanceof Anthropic.APIError) return `API-Fehler ${err.status ?? ''}: ${err.message}`;
    return String(err);
  }
}
