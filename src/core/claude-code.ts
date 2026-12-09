import { spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildUserMessage, cleanOutput, REVIEW_JSON_SCHEMA, SYSTEM, type ReviewOutput } from './review-prompt';

/**
 * KI-Review über das unveränderte Claude Code (`claude -p`), angemeldet mit dem eigenen Claude-Abo.
 * Die App liest dabei keinen Login und kein Token: Claude Code meldet sich selbst an.
 * Sicherheit: leerer Arbeitsordner, keine Werkzeuge, keine MCP-Server, keine Befehle, keine gespeicherte Sitzung.
 * Die Prompts gehen über stdin hinein, nicht über die Befehlszeile (dort wären sie für andere Prozesse sichtbar).
 */

export interface ClaudeCodeResult {
  output: ReviewOutput;
  model: string;
  /** Gegenwert laut Claude Code; mit Abo fällt er nicht extra an */
  costUsd: number;
}

const TIMEOUT = 4 * 60_000;
const MAX_STDOUT = 2 * 1024 * 1024;

/** Übliche Installationsorte, weil Apps aus Finder/Startmenü keinen vollen PATH haben. */
export function claudeCandidates(home = os.homedir(), platform = process.platform): string[] {
  if (platform === 'win32') {
    const w = path.win32;
    return [w.join(home, '.local', 'bin', 'claude.exe'), w.join(process.env.LOCALAPPDATA ?? w.join(home, 'AppData', 'Local'), 'Programs', 'claude', 'claude.exe')];
  }
  const p = path.posix;
  return [
    p.join(home, '.local', 'bin', 'claude'),
    p.join(home, '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
    '/usr/bin/claude',
  ];
}

/** Findet Claude Code: eigener Pfad, bekannte Orte, sonst der PATH (auch der Login-Shell). */
export async function findClaude(custom?: string | null): Promise<string | null> {
  if (custom && existsSync(custom)) return custom;
  for (const c of claudeCandidates()) if (existsSync(c)) return c;
  const fromPath = (process.env.PATH ?? '').split(path.delimiter).map((d) => path.join(d, process.platform === 'win32' ? 'claude.exe' : 'claude')).find((p) => existsSync(p));
  if (fromPath) return fromPath;
  if (process.platform === 'win32') return null;
  const shell = process.env.SHELL || '/bin/zsh';
  const out = await run(shell, ['-lc', 'command -v claude'], '', 10_000).catch(() => null);
  const p = out?.stdout.trim().split('\n').pop();
  return p && p.startsWith('/') && existsSync(p) ? p : null;
}

interface RunOut {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(bin: string, args: string[], input: string, timeout: number, cwd?: string, env?: NodeJS.ProcessEnv): Promise<RunOut> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGINT');
      setTimeout(() => child.kill('SIGKILL'), 5_000).unref();
      reject(new Error('Claude Code hat nicht rechtzeitig geantwortet.'));
    }, timeout);
    child.stdout.on('data', (d: Buffer) => {
      if (stdout.length < MAX_STDOUT) stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d: Buffer) => {
      if (stderr.length < 64 * 1024) stderr += d.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.stdin.end(input);
  });
}

/** Die Argumente für einen abgeschotteten Review-Lauf. */
export function reviewArgs(model: string): string[] {
  return [
    '-p', 'Bewerte die Prompts aus der Eingabe nach deinen Anweisungen.',
    '--output-format', 'json',
    '--json-schema', JSON.stringify(REVIEW_JSON_SCHEMA),
    '--system-prompt', SYSTEM,
    '--model', model,
    '--tools', '',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--no-session-persistence',
    '--max-turns', '3',
  ];
}

/** Liest die JSON-Ausgabe von `claude -p --output-format json`. */
export function parseClaudeOutput(stdout: string): ClaudeCodeResult {
  let res: Record<string, unknown>;
  try {
    // Die Ausgabe ist ein JSON-Objekt; zur Sicherheit das letzte vollständige nehmen.
    const start = stdout.indexOf('{');
    res = JSON.parse(start > 0 ? stdout.slice(start) : stdout);
  } catch {
    throw new Error('Claude Code hat keine lesbare Antwort geliefert.');
  }
  const result = typeof res.result === 'string' ? res.result : '';
  if (res.is_error === true || res.subtype !== 'success') {
    if (/log ?in|not logged|authenticat|oauth|credential/i.test(result)) throw new Error('Claude Code ist nicht angemeldet. Einmal `claude` starten und mit deinem Claude-Konto anmelden.');
    if (/limit/i.test(result)) throw new Error(`Abo-Limit erreicht: ${result.slice(0, 200)}`);
    throw new Error(`Claude Code meldet einen Fehler${result ? `: ${result.slice(0, 200)}` : '.'}`);
  }
  const output = cleanOutput(res.structured_output);
  if (!output) throw new Error('Die Antwort hatte nicht das erwartete Format.');
  const usage = res.modelUsage && typeof res.modelUsage === 'object' ? Object.keys(res.modelUsage as object) : [];
  return { output, model: usage[0] ?? 'claude', costUsd: typeof res.total_cost_usd === 'number' ? res.total_cost_usd : 0 };
}

/**
 * Führt das Review über Claude Code aus. `env` erlaubt auf dem Server das Abo-Token aus `claude setup-token`
 * (CLAUDE_CODE_OAUTH_TOKEN). Ein gesetzter ANTHROPIC_API_KEY wird entfernt, damit wirklich das Abo zählt.
 */
export async function reviewViaClaudeCode(prompts: string[], opts: { bin?: string | null; model?: string; env?: NodeJS.ProcessEnv } = {}): Promise<ClaudeCodeResult> {
  const bin = await findClaude(opts.bin);
  if (!bin) throw new Error('Claude Code wurde nicht gefunden. Installieren: code.claude.com/docs/en/setup');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aua-review-'));
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, ...opts.env };
    delete env.ANTHROPIC_API_KEY;
    delete env.ANTHROPIC_AUTH_TOKEN;
    env.CLAUDE_CODE_SKIP_PROMPT_HISTORY = '1';
    const out = await run(bin, reviewArgs(opts.model ?? 'opus'), buildUserMessage(prompts), TIMEOUT, dir, env);
    if (!out.stdout.trim()) throw new Error(`Claude Code ist ohne Antwort beendet (Code ${out.code ?? '?'}). ${out.stderr.trim().split('\n').pop()?.slice(0, 200) ?? ''}`.trim());
    return parseClaudeOutput(out.stdout);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Ist Claude Code installiert und angemeldet? (`claude auth status`, Exit-Code 0 = angemeldet) */
export async function claudeStatus(custom?: string | null, env?: NodeJS.ProcessEnv): Promise<{ found: boolean; loggedIn: boolean; path: string | null }> {
  const bin = await findClaude(custom);
  if (!bin) return { found: false, loggedIn: false, path: null };
  const e = { ...process.env, ...env };
  delete e.ANTHROPIC_API_KEY;
  const out = await run(bin, ['auth', 'status'], '', 20_000, os.tmpdir(), e).catch(() => null);
  return { found: true, loggedIn: out?.code === 0, path: bin };
}
