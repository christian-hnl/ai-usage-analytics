import { costFor } from './pricing';
import type { UsageEntry } from './types';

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
export function parseGemini(text: string, project: string, fallbackSession = ''): UsageEntry[] {
  let session = fallbackSession;
  const msgs = new Map<string, Message>();
  let ordinal = 0;
  const add = (m: Message) => {
    if (m.type !== 'gemini' || !m.tokens) return;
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
  for (const m of msgs.values()) {
    const t = m.tokens!;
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
  return out.sort((a, b) => a.ts - b.ts);
}
