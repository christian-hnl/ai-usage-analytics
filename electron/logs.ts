import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newParseState, parseRecord, projectFromDir, type ParseState } from '../src/core/parser';
import type { Account, UsageEntry, UsageEvent } from '../src/core/types';

export interface Root {
  path: string;
  /** Kontoname, mit dem die Einträge markiert werden */
  account: string;
}

interface FileState {
  account: string;
  size: number;
  mtimeMs: number;
  /** Bis hierhin vollständig gelesene Bytes */
  offset: number;
  entries: UsageEntry[];
  events: UsageEvent[];
  prompts: PromptText[];
}

export interface PromptText {
  ts: number;
  text: string;
}

/** „~/…“ in den Benutzerordner auflösen. */
export function expandHome(p: string): string {
  return p === '~' || p.startsWith('~/') || p.startsWith('~\\') ? path.join(os.homedir(), p.slice(1)) : p;
}

/** Ordner aller Konten mit lokaler Auswertung. Das erste Konto bekommt auch die Standardordner und Zusatzordner. */
export function accountRoots(accounts: Account[], extra: string[] = []): Root[] {
  const out: Root[] = [];
  const seen = new Set<string>();
  const add = (p: string, account: string) => {
    const key = path.resolve(p);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ path: p, account });
  };
  for (const a of accounts) {
    if (!a.local) continue;
    if (a.configDir) add(path.join(expandHome(a.configDir), 'projects'), a.name);
    else for (const p of defaultRoots(extra)) add(p, a.name);
  }
  return out;
}

/** Alle Orte, an denen Claude Code seine Transkripte ablegt. */
export function defaultRoots(extra: string[] = []): string[] {
  const home = os.homedir();
  const roots = new Set<string>();
  const env = process.env.CLAUDE_CONFIG_DIR;
  if (env) for (const p of env.split(',')) roots.add(path.join(p.trim(), 'projects'));
  roots.add(path.join(home, '.config', 'claude', 'projects'));
  roots.add(path.join(home, '.claude', 'projects'));
  for (const p of extra) if (p.trim()) roots.add(p.trim());
  return [...roots];
}

/**
 * Liest JSONL-Transkripte inkrementell: Neue Bytes am Dateiende werden nachgelesen,
 * unveränderte Dateien nicht erneut geparst.
 */
export class LogStore {
  private files = new Map<string, FileState>();
  private state: ParseState = newParseState(true);
  activeRoots: string[] = [];
  entries: UsageEntry[] = [];
  events: UsageEvent[] = [];

  /** Setzt alles zurück, z. B. wenn die Prompt-Analyse umgeschaltet wird. */
  reset(analyzePrompts: boolean) {
    this.files.clear();
    this.state = newParseState(analyzePrompts);
  }

  /** Die letzten Prompt-Texte (nur im Arbeitsspeicher, für das optionale KI-Review). */
  recentPrompts(start: number, end: number, limit: number): PromptText[] {
    const all: PromptText[] = [];
    for (const s of this.files.values()) for (const p of s.prompts) if (p.ts >= start && p.ts < end) all.push(p);
    return all.sort((a, b) => b.ts - a.ts).slice(0, limit);
  }

  async scan(roots: Root[]): Promise<void> {
    const found: string[] = [];
    const accountOf = new Map<string, string>();
    this.activeRoots = [];
    for (const root of roots) {
      const before = found.length;
      await walk(root.path, found, 0);
      for (let i = before; i < found.length; i++) accountOf.set(found[i]!, root.account);
      if (found.length > before) this.activeRoots.push(root.path);
    }

    const alive = new Set(found);
    for (const f of [...this.files.keys()]) if (!alive.has(f)) this.files.delete(f);

    for (const file of found) {
      let stat;
      try {
        stat = await fs.stat(file);
      } catch {
        continue;
      }
      const prev = this.files.get(file);
      if (prev && prev.size === stat.size && prev.mtimeMs === stat.mtimeMs) continue;
      const fallback = projectFromDir(path.basename(path.dirname(file)));
      if (prev && stat.size > prev.size) {
        const r = await this.readFrom(file, prev.offset, fallback);
        prev.entries.push(...r.entries);
        prev.events.push(...r.events);
        prev.prompts.push(...r.prompts);
        if (prev.prompts.length > 200) prev.prompts = prev.prompts.slice(-200);
        prev.offset = r.offset;
        prev.size = stat.size;
        prev.mtimeMs = stat.mtimeMs;
      } else {
        const r = await this.readFrom(file, 0, fallback);
        this.files.set(file, { account: '', size: stat.size, mtimeMs: stat.mtimeMs, offset: r.offset, entries: r.entries, events: r.events, prompts: r.prompts.slice(-200) });
      }
    }

    const all: UsageEntry[] = [];
    const ev: UsageEvent[] = [];
    for (const [file, s] of this.files) {
      const acc = accountOf.get(file) ?? '';
      s.account = acc;
      for (const e of s.entries) {
        if (e.account !== acc) e.account = acc;
        all.push(e);
      }
      for (const e of s.events) {
        if (e.account !== acc) e.account = acc;
        ev.push(e);
      }
    }
    this.entries = all;
    this.events = ev;
  }

  private async readFrom(file: string, start: number, fallback: string) {
    const handle = await fs.open(file, 'r');
    try {
      const { size } = await handle.stat();
      const len = size - start;
      if (len <= 0) return { entries: [], events: [], prompts: [], offset: start };
      const buf = Buffer.alloc(len);
      await handle.read(buf, 0, len, start);
      // Nur bis zum letzten Zeilenumbruch lesen, halbe Zeilen später nachholen.
      const lastNl = buf.lastIndexOf(10);
      if (lastNl < 0) return { entries: [], events: [], prompts: [], offset: start };
      const text = buf.subarray(0, lastNl).toString('utf8');
      const entries: UsageEntry[] = [];
      const events: UsageEvent[] = [];
      const prompts: PromptText[] = [];
      for (const line of text.split('\n')) {
        const r = parseRecord(line.trim(), fallback, this.state);
        if (r.usage) entries.push(r.usage);
        for (const ev of r.events) events.push(ev);
        if (r.promptText) prompts.push({ ts: r.events[r.events.length - 1]?.ts ?? 0, text: r.promptText });
      }
      return { entries, events, prompts, offset: start + lastNl + 1 };
    } finally {
      await handle.close();
    }
  }
}

async function walk(dir: string, out: string[], depth: number): Promise<void> {
  if (depth > 6) return;
  let items;
  try {
    items = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const it of items) {
    const p = path.join(dir, it.name);
    if (it.isDirectory()) await walk(p, out, depth + 1);
    else if (it.isFile() && it.name.endsWith('.jsonl')) out.push(p);
  }
}
