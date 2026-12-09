import type { UsageEntry } from '../src/core/types';

const DAY = 86_400_000;
const URL = 'https://api.cursor.com/teams/filtered-usage-events';
export const CURSOR_ACCOUNT = 'Cursor';

type Fetch = typeof fetch;

interface CursorEvent {
  timestamp?: string | number;
  model?: string;
  userEmail?: string;
  conversationId?: string;
  projectName?: string;
  repo?: string;
  isChargeable?: boolean;
  chargedCents?: number;
  tokenUsage?: { inputTokens?: number; outputTokens?: number; cacheWriteTokens?: number; cacheReadTokens?: number; totalCents?: number } | null;
}

interface Resp {
  usageEvents?: CursorEvent[];
  pagination?: { hasNextPage?: boolean; numPages?: number };
}

const auth = (key: string) => `Basic ${Buffer.from(`${key}:`).toString('base64')}`;

function errorText(status: number): string {
  if (status === 401) return 'Key wurde abgelehnt. Admin-API-Keys legt ein Team-Admin im Cursor-Dashboard an.';
  if (status === 403) return 'Der Key hat keinen Zugriff auf die Admin-API (nur Team- bzw. Business-Konten).';
  if (status === 429) return 'Cursor drosselt gerade die Anfragen. Später erneut.';
  return `Cursor-Fehler ${status}`;
}

/** Ein Nutzungsereignis als Eintrag. Kosten = tatsächlich berechnete Cent (inkl. Cursor-Aufschlag). */
export function cursorEntry(ev: CursorEvent): UsageEntry | null {
  const ts = Number(ev.timestamp);
  if (!Number.isFinite(ts) || ts <= 0) return null;
  const t = ev.tokenUsage ?? {};
  const cents = typeof ev.chargedCents === 'number' ? ev.chargedCents : (t.totalCents ?? 0);
  const e: UsageEntry = {
    ts,
    model: ev.model || 'cursor',
    project: ev.projectName || (ev.repo ? ev.repo.split('/').pop()! : 'Cursor'),
    sessionId: ev.conversationId || `cursor-${ts}`,
    input: t.inputTokens ?? 0,
    output: t.outputTokens ?? 0,
    cacheWrite: t.cacheWriteTokens ?? 0,
    cacheRead: t.cacheReadTokens ?? 0,
    cost: cents / 100,
    account: CURSOR_ACCOUNT,
  };
  return e.input || e.output || e.cacheRead || e.cacheWrite || e.cost ? e : null;
}

/**
 * Holt die Nutzungsereignisse des Cursor-Teams (Admin-API). Mit E-Mail nur die eigenen, sonst die des
 * ganzen Teams. Cursor empfiehlt, höchstens stündlich abzufragen; die App tut das.
 */
export async function fetchCursorUsage(key: string, days: number, email: string | null, now = Date.now(), f: Fetch = fetch): Promise<UsageEntry[]> {
  const out: UsageEntry[] = [];
  const startDate = now - Math.min(days, 90) * DAY;
  for (let page = 1; page <= 100; page++) {
    const body: Record<string, unknown> = { startDate, endDate: now, page, pageSize: 1000 };
    if (email) body.email = email;
    const res = await f(URL, { method: 'POST', headers: { Authorization: auth(key), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(errorText(res.status));
    const r = (await res.json()) as Resp;
    for (const ev of r.usageEvents ?? []) {
      const e = cursorEntry(ev);
      if (e) out.push(e);
    }
    if (!r.pagination?.hasNextPage) break;
  }
  return out.sort((a, b) => a.ts - b.ts);
}

export async function testCursorKey(key: string, f: Fetch = fetch): Promise<string | null> {
  if (key.trim().length < 10) return 'Das sieht nicht wie ein Cursor-Admin-Key aus.';
  try {
    const now = Date.now();
    const res = await f(URL, { method: 'POST', headers: { Authorization: auth(key), 'Content-Type': 'application/json' }, body: JSON.stringify({ startDate: now - DAY, endDate: now, page: 1, pageSize: 1 }) });
    return res.ok ? null : errorText(res.status);
  } catch {
    return 'Keine Verbindung zu api.cursor.com.';
  }
}
