import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expandHome } from './logs';
import { parseStatusline, type StatuslineDump } from '../src/core/limits';
import type { Account, SubscriptionLimits } from '../src/core/types';

/**
 * Abo-Limits über die Statuszeile von Claude Code (offizieller Weg, siehe
 * https://code.claude.com/docs/en/statusline). Claude Code ruft nach jeder Antwort das Statuszeilen-Skript auf
 * und gibt ihm JSON mit `rate_limits`. Unser kleines Skript speichert diesen Teil in einer Datei und ruft danach
 * die vorher eingerichtete Statuszeile auf, damit dort alles so bleibt wie bisher. Kein Login, kein Token.
 */

const MARK = 'usage-tracker-statusline';


let dir = path.join(os.tmpdir(), 'usage-tracker');
let exe = process.execPath;

export function initStatusline(userData: string, execPath: string) {
  dir = path.join(userData, 'statusline');
  exe = execPath;
}

export const statuslineDir = () => dir;

function configDir(a: Account): string {
  return a.configDir ? expandHome(a.configDir) : path.join(os.homedir(), '.claude');
}

const safeId = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40) || 'konto';
const dumpFile = (a: Account) => path.join(dir, `${safeId(a.id)}.json`);
const prevFile = (a: Account) => path.join(dir, `${safeId(a.id)}.vorher.json`);

/** Das Skript, das Claude Code aufruft (läuft mit der App selbst als Node: ELECTRON_RUN_AS_NODE). */
export const BRIDGE_JS = `// ${MARK}: von Claude Usage Tracker angelegt. Speichert rate_limits aus der Statuszeile von Claude Code.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const [dir, id] = process.argv.slice(2);
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  let data = {};
  try { data = JSON.parse(input); } catch {}
  if (data && data.rate_limits) {
    try {
      const file = path.join(dir, id + '.json');
      fs.writeFileSync(file + '.tmp', JSON.stringify({ at: Date.now(), rate_limits: data.rate_limits }));
      fs.renameSync(file + '.tmp', file);
    } catch {}
  }
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(path.join(dir, id + '.vorher.json'), 'utf8')); } catch {}
  if (prev && prev.command) {
    try {
      process.stdout.write(cp.execSync(prev.command, { input, timeout: 4000, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }));
    } catch {}
    return;
  }
  const r = (data && data.rate_limits) || {};
  const parts = [];
  if (r.five_hour && typeof r.five_hour.used_percentage === 'number') parts.push('5h ' + Math.round(r.five_hour.used_percentage) + ' %');
  if (r.seven_day && typeof r.seven_day.used_percentage === 'number') parts.push('Woche ' + Math.round(r.seven_day.used_percentage) + ' %');
  const model = data && data.model && data.model.display_name;
  process.stdout.write([model, ...parts].filter(Boolean).join(' · '));
});
`;

const q = (s: string) => (process.platform === 'win32' ? `"${s}"` : `'${s.replace(/'/g, `'\\''`)}'`);

async function ensureBridge(): Promise<string> {
  await fs.mkdir(dir, { recursive: true });
  const js = path.join(dir, 'bridge.cjs');
  await fs.writeFile(js, BRIDGE_JS);
  if (process.platform === 'win32') {
    const cmd = path.join(dir, 'statusline.cmd');
    await fs.writeFile(cmd, `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${exe}" "${js}" %*\r\n`);
    return cmd;
  }
  const sh = path.join(dir, 'statusline.sh');
  await fs.writeFile(sh, `#!/bin/sh\n# ${MARK}\nELECTRON_RUN_AS_NODE=1 exec ${q(exe)} ${q(js)} "$@"\n`, { mode: 0o755 });
  await fs.chmod(sh, 0o755);
  return sh;
}

type ClaudeSettings = Record<string, unknown> & { statusLine?: { type?: string; command?: string; padding?: number } };

async function readSettings(a: Account): Promise<{ file: string; json: ClaudeSettings }> {
  const file = path.join(configDir(a), 'settings.json');
  const raw = await fs.readFile(file, 'utf8').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return null;
    throw err;
  });
  if (raw === null || !raw.trim()) return { file, json: {} };
  try {
    const json = JSON.parse(raw) as unknown;
    if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error();
    return { file, json: json as ClaudeSettings };
  } catch {
    throw new Error(`${file} ist kein gültiges JSON. Bitte erst reparieren, dann erneut verbinden.`);
  }
}

async function writeSettings(file: string, json: ClaudeSettings) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const backup = `${file}.vor-usage-tracker`;
  await fs.copyFile(file, backup, fs.constants.COPYFILE_EXCL).catch(() => undefined);
  await fs.writeFile(`${file}.tmp`, `${JSON.stringify(json, null, 2)}\n`);
  await fs.rename(`${file}.tmp`, file);
}

const ours = (cmd: string | undefined) => !!cmd && cmd.includes(dir);

export async function isConnected(a: Account): Promise<boolean> {
  try {
    return ours((await readSettings(a)).json.statusLine?.command);
  } catch {
    return false;
  }
}

/** Trägt die Statuszeile ein. Eine vorhandene Statuszeile wird gemerkt und weiter angezeigt. */
export async function connect(a: Account): Promise<void> {
  const { file, json } = await readSettings(a);
  const wrapper = await ensureBridge();
  const cur = json.statusLine;
  if (!ours(cur?.command)) {
    if (cur?.command) await fs.writeFile(prevFile(a), JSON.stringify(cur));
    else await fs.rm(prevFile(a), { force: true });
  }
  const keep = cur && !ours(cur.command) && typeof cur.padding === 'number' ? { padding: cur.padding } : {};
  json.statusLine = { ...keep, type: 'command', command: `${q(wrapper)} ${q(dir)} ${safeId(a.id)}` };
  await writeSettings(file, json);
}

/** Stellt die frühere Statuszeile wieder her (oder entfernt unsere). */
export async function disconnect(a: Account): Promise<void> {
  const { file, json } = await readSettings(a);
  if (!ours(json.statusLine?.command)) return;
  const prev = await fs.readFile(prevFile(a), 'utf8').then((t) => JSON.parse(t) as ClaudeSettings['statusLine']).catch(() => null);
  if (prev?.command) json.statusLine = prev;
  else delete json.statusLine;
  await writeSettings(file, json);
  await fs.rm(prevFile(a), { force: true });
  await fs.rm(dumpFile(a), { force: true });
}

export async function readLimits(a: Account, now = Date.now()): Promise<SubscriptionLimits> {
  if (!(await isConnected(a))) {
    return { account: a.name, plan: null, fetchedAt: now, fiveHour: null, sevenDay: null, sevenDayOpus: null, sevenDaySonnet: null, error: 'Noch nicht mit Claude Code verbunden. Einstellungen → Claude-Konten → Abo verbinden.' };
  }
  const dump = await fs.readFile(dumpFile(a), 'utf8').then((t) => JSON.parse(t) as StatuslineDump).catch(() => null);
  return parseStatusline(dump && typeof dump.at === 'number' ? dump : null, a.name, now);
}
