import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CLINE_TOOLS, clineModel, parseClineTask } from '../src/core/cline';
import { entryId, eventId } from '../src/core/ids';
import { opencodeEntry } from '../src/core/opencode';
import type { UsageEntry, UsageEvent } from '../src/core/types';

/*
 * Weitere Coding-Tools mit lokalen Token-Zahlen:
 * - Cline, Roo Code, Kilo Code (VS-Code-Erweiterungen, auch in Cursor, Windsurf, VSCodium): Aufgaben-Ordner
 * - OpenCode: Nachrichten als JSON-Dateien (1.x) und/oder SQLite (opencode*.db, 1.x und 2.x)
 * Gelesen werden nur Zahlen, Zeitpunkte und Modellnamen, keine Texte.
 */

export type ExtraTool = 'cline' | 'opencode';

const EDITORS = ['Code', 'Code - Insiders', 'VSCodium', 'Cursor', 'Windsurf'];

function configBase(): string {
  const home = os.homedir();
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support');
  if (process.platform === 'win32') return process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  return process.env.XDG_CONFIG_HOME || path.join(home, '.config');
}

/** Alle Orte, an denen Cline-artige Erweiterungen ihre Aufgaben ablegen: [Ordner tasks/, Tool-Name]. */
export function clineRoots(): [string, string][] {
  const out: [string, string][] = [];
  for (const editor of EDITORS)
    for (const [ext, name] of Object.entries(CLINE_TOOLS)) out.push([path.join(configBase(), editor, 'User', 'globalStorage', ext, 'tasks'), name]);
  out.push([path.join(os.homedir(), '.cline', 'data', 'tasks'), 'Cline']);
  return out;
}

export function opencodeDir(): string {
  const env = process.env.OPENCODE_DATA_DIR?.trim();
  if (env) return env;
  const xdg = process.env.XDG_DATA_HOME?.trim();
  return path.join(xdg || path.join(os.homedir(), '.local', 'share'), 'opencode');
}

interface Cached {
  key: string;
  entries: UsageEntry[];
  events: UsageEvent[];
}

const stamp = async (file: string) => {
  try {
    const s = await fs.stat(file);
    return `${s.size}:${s.mtimeMs}`;
  } catch {
    return null;
  }
};
const read = (file: string) => fs.readFile(file, 'utf8').catch(() => null);
async function dirs(dir: string): Promise<string[]> {
  try {
    return (await fs.readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
}

export class ExtraToolStore {
  private cache = new Map<string, Cached>();
  entries: UsageEntry[] = [];
  events: UsageEvent[] = [];
  found: Record<string, number> = {};
  /** z. B. „SQLite nicht verfügbar“ */
  notes: string[] = [];

  async scan(enabled: Record<ExtraTool, boolean>): Promise<void> {
    const used = new Set<string>();
    const found: Record<string, number> = {};
    this.notes = [];

    if (enabled.cline) {
      const seenTasks = new Set<string>();
      for (const [root, tool] of clineRoots()) {
        for (const id of await dirs(root)) {
          if (seenTasks.has(`${tool}:${id}`)) continue;
          const dir = path.join(root, id);
          const ui = path.join(dir, 'ui_messages.json');
          const key = await stamp(ui);
          if (!key) continue;
          seenTasks.add(`${tool}:${id}`);
          used.add(ui);
          let c = this.cache.get(ui);
          if (!c || c.key !== key) {
            const text = await read(ui);
            if (text === null) continue;
            const model = clineModel(await read(path.join(dir, 'api_conversation_history.json')), await read(path.join(dir, 'task_metadata.json')));
            const r = parseClineTask(text, { tool, taskId: id, model });
            c = { key, ...r };
            this.cache.set(ui, c);
          }
          if (c.entries.length) found[tool] = (found[tool] ?? 0) + 1;
        }
      }
    }

    if (enabled.opencode) {
      const base = opencodeDir();
      const sessions = new Set<string>();
      // 1.x Dateien: storage/message/<session>/<msg>.json
      const msgRoot = path.join(base, 'storage', 'message');
      for (const sess of await dirs(msgRoot)) {
        let files: string[] = [];
        try {
          files = (await fs.readdir(path.join(msgRoot, sess))).filter((f) => f.endsWith('.json'));
        } catch {
          continue;
        }
        for (const f of files) {
          const file = path.join(msgRoot, sess, f);
          const key = await stamp(file);
          if (!key) continue;
          used.add(file);
          let c = this.cache.get(file);
          if (!c || c.key !== key) {
            const text = await read(file);
            let e = null;
            try {
              e = text ? opencodeEntry(JSON.parse(text), { id: f.replace(/\.json$/, ''), session: sess }) : null;
            } catch {
              e = null;
            }
            c = { key, entries: e ? [e] : [], events: [] };
            this.cache.set(file, c);
          }
          for (const e of c.entries) sessions.add(e.sessionId);
        }
      }
      // SQLite: opencode*.db
      let names: string[] = [];
      try {
        names = (await fs.readdir(base)).filter((n) => /^opencode.*\.db$/.test(n));
      } catch {
        names = [];
      }
      for (const n of names) {
        const db = path.join(base, n);
        const key = `${await stamp(db)}|${await stamp(`${db}-wal`)}`;
        used.add(db);
        let c = this.cache.get(db);
        if (!c || c.key !== key) {
          try {
            c = { key, entries: await readOpencodeDb(db), events: [] };
          } catch (err) {
            this.notes.push(`OpenCode-Datenbank nicht lesbar: ${err instanceof Error ? err.message : String(err)}`);
            c = { key: '', entries: [], events: [] };
          }
          this.cache.set(db, c);
        }
        for (const e of c.entries) sessions.add(e.sessionId);
      }
      if (sessions.size) found.OpenCode = sessions.size;
    }

    for (const k of [...this.cache.keys()]) if (!used.has(k)) this.cache.delete(k);
    this.found = found;

    // Dieselbe Nachricht in Datei und Datenbank (oder alt und neu migriert) zählt einmal.
    const seen = new Set<string>();
    const all: UsageEntry[] = [];
    const evs: UsageEvent[] = [];
    const seenEv = new Set<string>();
    for (const c of this.cache.values()) {
      for (const e of c.entries) {
        const id = 'msgId' in e ? `oc:${(e as { msgId: string }).msgId}` : entryId(e);
        if (seen.has(id)) continue;
        seen.add(id);
        const { msgId: _drop, ...clean } = e as UsageEntry & { msgId?: string };
        all.push(clean);
      }
      for (const e of c.events) {
        const id = eventId(e);
        if (seenEv.has(id)) continue;
        seenEv.add(id);
        evs.push(e);
      }
    }
    this.entries = all.sort((a, b) => a.ts - b.ts);
    this.events = evs.sort((a, b) => a.ts - b.ts);
  }
}

/** Liest Assistenten-Nachrichten aus einer OpenCode-Datenbank, nur lesend. */
async function readOpencodeDb(file: string): Promise<(UsageEntry & { msgId: string })[]> {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 2000');
    const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name));
    const out: (UsageEntry & { msgId: string })[] = [];
    const cwdOf = new Map<string, string>();
    for (const t of ['session_v2', 'session'])
      if (tables.has(t)) {
        try {
          for (const r of db.prepare(`SELECT id, directory FROM ${t}`).all() as { id: string; directory: string }[]) if (!cwdOf.has(r.id)) cwdOf.set(r.id, r.directory);
        } catch {
          /* Spalte fehlt in alten Versionen */
        }
      }
    const take = (r: Record<string, unknown>) => {
      const id = String(r.id ?? '');
      const session = String(r.session_id ?? r.sessionID ?? '');
      let parsed: Record<string, any>;
      try {
        parsed = JSON.parse(String(r.data ?? ''));
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== 'object') return;
      // Zeitpunkt steht je nach Version im JSON oder in einer Spalte (Sekunden oder Millisekunden).
      if (!parsed.time?.created) {
        const col = Number(r.time_created ?? r.created_at ?? r.created ?? 0);
        if (col > 0) parsed = { ...parsed, time: { ...(parsed.time ?? {}), created: col < 1e12 ? col * 1000 : col } };
      }
      const e = opencodeEntry(parsed, { id, session, cwd: cwdOf.get(session) });
      if (e) out.push({ ...e, msgId: id });
    };
    if (tables.has('message')) for (const r of db.prepare('SELECT * FROM message').all() as Record<string, unknown>[]) take(r);
    if (tables.has('session_message'))
      for (const r of db.prepare("SELECT * FROM session_message WHERE type IN ('assistant', 'compaction')").all() as Record<string, unknown>[]) take(r);
    return out;
  } finally {
    db.close();
  }
}
