import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseCodex, type CodexLimits } from '../src/core/codex';
import { geminiProject, parseGemini } from '../src/core/gemini';
import { entryId } from '../src/core/ids';
import type { UsageEntry, UsageEvent } from '../src/core/types';
import { eventId } from '../src/core/ids';

export type LocalTool = 'codex' | 'gemini';

/** Ordner, in denen Codex und Gemini CLI ihre Sitzungen ablegen. */
export function toolRoots(tool: LocalTool): string[] {
  const home = os.homedir();
  if (tool === 'codex') {
    const base = process.env.CODEX_HOME?.trim() || path.join(home, '.codex');
    return [path.join(base, 'sessions'), path.join(base, 'archived_sessions')];
  }
  return [path.join(process.env.GEMINI_CLI_HOME?.trim() || home, '.gemini', 'tmp')];
}

interface FileState {
  size: number;
  mtimeMs: number;
  entries: UsageEntry[];
  events: UsageEvent[];
  limits?: CodexLimits | null;
}

/**
 * Liest die Sitzungen von Codex und Gemini CLI. Geänderte Dateien werden ganz neu gelesen (Gemini schreibt
 * Nachrichten um), unveränderte nicht. Dieselbe Antwort in zwei Dateien (Codex-Abzweigungen, archivierte Kopien)
 * zählt einmal.
 */
export class ToolStore {
  private files = new Map<string, FileState>();
  entries: UsageEntry[] = [];
  events: UsageEvent[] = [];
  found: Record<LocalTool, number> = { codex: 0, gemini: 0 };
  /** Neuester Stand der ChatGPT-Planlimits aus allen Codex-Sitzungen. */
  codexLimits: CodexLimits | null = null;

  async scan(enabled: Record<LocalTool, boolean>): Promise<void> {
    const seenFiles = new Set<string>();
    const sessions: Record<LocalTool, Set<string>> = { codex: new Set(), gemini: new Set() };
    for (const tool of ['codex', 'gemini'] as LocalTool[]) {
      if (!enabled[tool]) continue;
      const list: string[] = [];
      for (const root of toolRoots(tool)) await walk(root, list, 0, tool);
      for (const file of list) {
        seenFiles.add(file);
        let stat;
        try {
          stat = await fs.stat(file);
        } catch {
          continue;
        }
        let st = this.files.get(file);
        if (!st || st.size !== stat.size || st.mtimeMs !== stat.mtimeMs) {
          let text = '';
          try {
            text = await fs.readFile(file, 'utf8');
          } catch {
            continue;
          }
          const name = path.basename(file).replace(/\.jsonl?$/, '');
          if (tool === 'codex') {
            const r = parseCodex(text, name);
            st = { size: stat.size, mtimeMs: stat.mtimeMs, entries: r.entries, events: r.events, limits: r.limits };
          } else {
            const r = parseGemini(text, geminiProject(path.basename(path.dirname(path.dirname(file)))), name);
            st = { size: stat.size, mtimeMs: stat.mtimeMs, entries: r.entries, events: r.events, limits: null };
          }
          this.files.set(file, st);
        }
        for (const e of st.entries) sessions[tool].add(e.sessionId);
      }
      this.found[tool] = sessions[tool].size;
    }
    for (const f of [...this.files.keys()]) if (!seenFiles.has(f)) this.files.delete(f);
    if (!enabled.codex) this.found.codex = 0;
    if (!enabled.gemini) this.found.gemini = 0;

    this.codexLimits = null;
    if (enabled.codex) for (const st of this.files.values()) if (st.limits && (!this.codexLimits || st.limits.at > this.codexLimits.at)) this.codexLimits = st.limits;
    const seen = new Set<string>();
    const all: UsageEntry[] = [];
    for (const st of this.files.values()) {
      for (const e of st.entries) {
        const id = entryId(e);
        if (seen.has(id)) continue;
        seen.add(id);
        all.push(e);
      }
    }
    this.entries = all.sort((a, b) => a.ts - b.ts);
    const seenEv = new Set<string>();
    const ev: UsageEvent[] = [];
    for (const st of this.files.values()) {
      for (const e of st.events) {
        const id = eventId(e);
        if (seenEv.has(id)) continue;
        seenEv.add(id);
        ev.push(e);
      }
    }
    this.events = ev.sort((a, b) => a.ts - b.ts);
  }
}

async function walk(dir: string, out: string[], depth: number, tool: LocalTool): Promise<void> {
  if (depth > 5) return;
  let items;
  try {
    items = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const it of items) {
    const p = path.join(dir, it.name);
    if (it.isDirectory()) await walk(p, out, depth + 1, tool);
    else if (!it.isFile()) continue;
    else if (tool === 'codex' ? /^rollout-.*\.jsonl$/.test(it.name) : /^session-.*\.jsonl?$/.test(it.name) && path.basename(dir) === 'chats') out.push(p);
  }
}
