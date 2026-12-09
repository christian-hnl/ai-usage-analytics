import { costFor } from './pricing';
import type { UsageEntry, UsageEvent } from './types';

/** Kontoname, unter dem Gemini-CLI-Einträge erscheinen (auch im Filter). */
export const GEMINI_ACCOUNT = 'Gemini CLI';

interface Tokens {
  input?: number;
  output?: number;
  cached?: number;
  thoughts?: number;
  tool?: number;
}

interface Message {
  id?: string;
  timestamp?: string;
  type?: string;
  model?: string;
  tokens?: Tokens | null;
  content?: unknown;
  toolCalls?: { name?: string }[];
}

/** Länge eines Inhalts (Text oder Teile), ohne ihn zu speichern. */
function contentLength(c: unknown): number {
  if (typeof c === 'string') return c.length;
  if (Array.isArray(c)) return c.reduce((n: number, p) => n + (p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string' ? (p as { text: string }).text.length : 0), 0);
  return 0;
}

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** Projektname aus dem Ordner unter ~/.gemini/tmp: ältere Versionen nutzen einen SHA-256 des Pfads. */
export function geminiProject(dir: string): string {
  return /^[0-9a-f]{64}$/i.test(dir) ? `Gemini-Projekt ${dir.slice(0, 8)}` : dir;
}

/**
 * Liest eine Gemini-CLI-Sitzung (`~/.gemini/tmp/<projekt>/chats/session-*.json` oder `.jsonl`).
 * Ältere Versionen schreiben eine JSON-Datei mit `messages`, neuere eine JSONL-Datei: erste Zeile
 * Metadaten, dann Nachrichten und Änderungen (`$set`, `$patch`, `$rewindTo`). Eine Nachricht kann
 * mehrmals vorkommen, es zählt ihr letzter Stand. Zurückgespulte Antworten bleiben, sie wurden berechnet.
 * Google rechnet gecachte Tokens in `input` mit ein; Gedanken und Tool-Prompts werden wie Output bzw.
 * Input berechnet. Prompt-Texte werden nicht gelesen.
 */
export function parseGemini(text: string, project: string, fallbackSession = ''): { entries: UsageEntry[]; events: UsageEvent[] } {
  let session = fallbackSession;
  const msgs = new Map<string, Message>();
  let ordinal = 0;
  const users = new Map<string, Message>();
  const add = (m: Message) => {
    if (m.type === 'user') {
      users.set(m.id ?? `u#${ordinal++}`, m);
      return;
    }
    if (m.type !== 'gemini') return;
    msgs.set(m.id ?? `#${ordinal++}`, m);
  };
  const meta = (o: Record<string, unknown>) => {
    if (typeof o.sessionId === 'string' && o.sessionId) session = o.sessionId;
  };

  let whole: unknown = null;
  try {
    whole = JSON.parse(text);
  } catch {
    whole = null;
  }
  if (whole && typeof whole === 'object' && Array.isArray((whole as { messages?: unknown }).messages)) {
    meta(whole as Record<string, unknown>);
    for (const m of (whole as { messages: Message[] }).messages) add(m);
  } else {
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (!line) continue;
      let rec: Record<string, unknown>;
      try {
        rec = JSON.parse(line);
      } catch {
        continue;
      }
      if (!rec || typeof rec !== 'object') continue;
      if ('$set' in rec) {
        const set = rec.$set as Record<string, unknown> | undefined;
        if (set) {
          meta(set);
          if (Array.isArray(set.messages)) for (const m of set.messages as Message[]) add(m);
        }
        continue;
      }
      if ('$patch' in rec || '$rewindTo' in rec) continue;
      if ('type' in rec) add(rec as Message);
      else meta(rec);
    }
  }

  const out: UsageEntry[] = [];
  const events: UsageEvent[] = [];
  const at = (m: Message) => (m.timestamp ? Date.parse(m.timestamp) : NaN);
  for (const u of users.values()) {
    const ts = at(u);
    if (Number.isFinite(ts)) events.push({ ts, sessionId: session, project, kind: 'prompt', len: contentLength(u.content), account: GEMINI_ACCOUNT });
  }
  for (const m of msgs.values()) {
    const ts0 = at(m);
    if (Number.isFinite(ts0)) for (const c of m.toolCalls ?? []) events.push({ ts: ts0, sessionId: session, project, kind: 'toolCall', name: (c.name ?? 'tool').slice(0, 60), account: GEMINI_ACCOUNT });
    if (!m.tokens) continue;
    const t = m.tokens;
    const cached = n(t.cached);
    const input = Math.max(0, n(t.input) - cached) + n(t.tool);
    const output = n(t.output) + n(t.thoughts);
    if (!input && !output && !cached) continue;
    const ts = m.timestamp ? Date.parse(m.timestamp) : NaN;
    if (!Number.isFinite(ts)) continue;
    const model = m.model || 'gemini';
    out.push({
      ts, model, project, sessionId: session, input, output, cacheWrite: 0, cacheRead: cached,
      cost: costFor(model, { input, output, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: cached }, ts),
      account: GEMINI_ACCOUNT,
    });
  }
  return { entries: out.sort((a, b) => a.ts - b.ts), events: events.sort((a, b) => a.ts - b.ts) };
}
