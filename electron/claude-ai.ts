import { randomBytes, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import {
  CHAT_SITES, chatEntry, chatPrompt, parseChatExport, turnKey, validTurn, type ChatTurn, type PromptMark,
} from '../src/core/claude-ai';
import type { UsageEntry, UsageEvent } from '../src/core/types';

/** Fester Port, damit die Erweiterung die App findet. Nur auf 127.0.0.1 erreichbar. */
export const CHAT_PORT = 47613;

interface Saved {
  turns: Record<string, ChatTurn & { src: 'export' | 'live' }>;
  prompts: Record<string, PromptMark>;
  importedAt: number | null;
  conversations: number;
  lastLive: number | null;
}

/**
 * claude.ai-Chats: aus dem offiziellen Export und optional live von der Browser-Erweiterung.
 * Gespeichert werden nur Zahlen (Zeichen, Zeiten, Modell), nie Texte.
 */
export class ChatStore {
  private data: Saved = { turns: {}, prompts: {}, importedAt: null, conversations: 0, lastLive: null };
  entries: UsageEntry[] = [];
  events: UsageEvent[] = [];

  constructor(private dirOf: () => string, private onChange: () => void) {}

  private get dir() {
    return this.dirOf();
  }

  private get file() {
    return path.join(this.dir, 'claude-ai.json');
  }

  async load() {
    try {
      this.data = { ...this.data, ...JSON.parse(await fs.readFile(this.file, 'utf8')) };
    } catch { /* noch nichts gespeichert */ }
    this.rebuild();
  }

  private async save() {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file, JSON.stringify(this.data));
  }

  private rebuild() {
    this.entries = Object.values(this.data.turns).map(chatEntry).sort((a, b) => a.ts - b.ts);
    this.events = Object.values(this.data.prompts).map(chatPrompt).sort((a, b) => a.ts - b.ts);
  }

  info() {
    const bySite: Record<string, number> = {};
    for (const t of Object.values(this.data.turns)) {
      const a = CHAT_SITES[t.site ?? 'claude.ai'].account;
      bySite[a] = (bySite[a] ?? 0) + 1;
    }
    return { importedAt: this.data.importedAt, conversations: new Set(Object.values(this.data.turns).map((t) => t.conversation)).size, answers: Object.keys(this.data.turns).length, lastLive: this.data.lastLive, bySite };
  }

  /** Export-ZIP oder conversations.json einlesen. Export-Werte haben Vorrang vor Live-Schätzungen. */
  async importFile(file: string): Promise<{ conversations: number; answers: number; source: string }> {
    const buf = await fs.readFile(file);
    let parsed: unknown;
    try {
      if (buf[0] === 0x50 && buf[1] === 0x4b) {
        // claude.ai und ChatGPT legen conversations.json ins ZIP, große ChatGPT-Exporte teilen es auf.
        const files = unzipSync(new Uint8Array(buf), { filter: (f) => /(^|\/)conversations(-\d+)?\.json$/.test(f.name) });
        const names = Object.keys(files).sort();
        if (!names.length) throw new Error('In der ZIP-Datei fehlt conversations.json. Ist das der Export von claude.ai oder ChatGPT?');
        parsed = names.flatMap((n) => {
          const v = JSON.parse(strFromU8(files[n]!)) as unknown;
          return Array.isArray(v) ? v : [];
        });
      } else {
        parsed = JSON.parse(buf.toString('utf8'));
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('In der ZIP')) throw err;
      throw new Error('Die Datei ist kein gültiger Export von claude.ai oder ChatGPT.');
    }
    const r = parseChatExport(parsed);
    if (!r.conversations) throw new Error('Keine Chats im Export gefunden.');
    // Live-Schätzungen derselben Gespräche ersetzen, damit nichts doppelt zählt.
    const convs = new Set(r.turns.map((t) => `${t.site ?? 'claude.ai'}:${t.conversation}`));
    for (const [k, t] of Object.entries(this.data.turns)) {
      if (t.src === 'live' && convs.has(`${t.site ?? 'claude.ai'}:${t.conversation}`)) {
        delete this.data.turns[k];
        delete this.data.prompts[k];
      }
    }
    for (const t of r.turns) this.data.turns[turnKey(t)] = { ...t, src: 'export' };
    for (const p of r.prompts) this.data.prompts[turnKey(p)] = p;
    this.data.importedAt = Date.now();
    this.data.conversations = r.conversations;
    await this.save();
    this.rebuild();
    this.onChange();
    return { conversations: r.conversations, answers: r.turns.length, source: r.source };
  }

  /** Von der Erweiterung: nur Zahlen. Bereits importierte Antworten bleiben unverändert. */
  async addLive(raw: unknown): Promise<number> {
    const list = Array.isArray(raw) ? raw.slice(0, 500) : [];
    let added = 0;
    for (const item of list) {
      const t = validTurn(item);
      if (!t) continue;
      const key = turnKey(t);
      if (this.data.turns[key]?.src === 'export') continue;
      this.data.turns[key] = { ...t, src: 'live' };
      if (t.promptChars > 0) this.data.prompts[key] = { ...(t.site ? { site: t.site } : {}), conversation: t.conversation, index: t.index, ts: t.ts, len: t.promptChars };
      added++;
    }
    if (added) {
      this.data.lastLive = Date.now();
      await this.save();
      this.rebuild();
      this.onChange();
    }
    return added;
  }

  async clear() {
    this.data = { turns: {}, prompts: {}, importedAt: null, conversations: 0, lastLive: null };
    await this.save();
    this.rebuild();
    this.onChange();
  }
}

export const newPairCode = () => randomBytes(18).toString('base64url');

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Empfänger für die Browser-Erweiterung, nur auf 127.0.0.1. Jede Anfrage braucht den Kopplungs-Code,
 * den die App unter Einstellungen anzeigt. Anfragen von Webseiten (Origin http/https) werden abgelehnt.
 */
export function startChatReceiver(store: ChatStore, pairCode: () => string | null): http.Server {
  const server = http.createServer((req, res) => {
    const origin = req.headers.origin ?? '';
    const fromExtension = !origin || /^(chrome|moz|safari-web)-extension:\/\//.test(origin);
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    const code = pairCode();
    const given = String(req.headers['x-pair-code'] ?? '');
    if (!fromExtension) return send(403, { error: 'Nur für die Browser-Erweiterung.' });
    if (!code || !given || !same(code, given)) return send(401, { error: 'Kopplungs-Code stimmt nicht.' });
    if (req.method === 'GET' && req.url === '/claude-ai/ping') return send(200, { ok: true, app: 'ai-usage-analytics' });
    if (req.method !== 'POST' || req.url !== '/claude-ai/turns') return send(404, { error: 'unbekannt' });
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > 256 * 1024) req.destroy();
      else chunks.push(c);
    });
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        void store.addLive(body?.turns).then((added) => send(200, { ok: true, added }), () => send(500, { error: 'Speichern fehlgeschlagen' }));
      } catch {
        send(400, { error: 'Ungültige Daten' });
      }
    });
  });
  server.on('error', (err) => console.error('claude.ai-Empfänger:', err.message));
  server.listen(CHAT_PORT, '127.0.0.1');
  return server;
}
