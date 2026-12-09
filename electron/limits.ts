import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expandHome } from './logs';
import { LIMITS_BETA, LIMITS_URL, parseLimits, planLabel } from '../src/core/limits';
import type { Account, SubscriptionLimits } from '../src/core/types';

interface OAuth {
  accessToken?: string;
  expiresAt?: number;
  subscriptionType?: string;
  rateLimitTier?: string;
}

function configDirOf(a: Account): string {
  return a.configDir ? expandHome(a.configDir) : path.join(os.homedir(), '.claude');
}

/** macOS: Claude Code legt den Login im Schlüsselbund ab, mit Hash-Suffix bei eigenem Konfigurationsordner. */
function keychainService(a: Account): string {
  if (!a.configDir) return 'Claude Code-credentials';
  const hash = createHash('sha256').update(path.resolve(expandHome(a.configDir))).digest('hex').slice(0, 8);
  return `Claude Code-credentials-${hash}`;
}

function readKeychain(service: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('/usr/bin/security', ['find-generic-password', '-s', service, '-w'], { timeout: 15_000 }, (err, stdout) => resolve(err ? null : stdout.trim()));
  });
}

/** Liest den Claude-Code-Login (nur lesen, nie erneuern: das macht Claude Code selbst). */
export async function readOAuth(a: Account): Promise<OAuth | null> {
  let raw: string | null = null;
  if (process.platform === 'darwin') raw = await readKeychain(keychainService(a));
  if (!raw) raw = await fs.readFile(path.join(configDirOf(a), '.credentials.json'), 'utf8').catch(() => null);
  if (!raw) return null;
  try {
    return (JSON.parse(raw) as { claudeAiOauth?: OAuth }).claudeAiOauth ?? null;
  } catch {
    return null;
  }
}

export async function fetchLimits(a: Account, now = Date.now()): Promise<SubscriptionLimits> {
  const empty = (error: string): SubscriptionLimits => ({ account: a.name, plan: null, fetchedAt: now, fiveHour: null, sevenDay: null, sevenDayOpus: null, sevenDaySonnet: null, error });
  const auth = await readOAuth(a);
  if (!auth?.accessToken) return empty('Kein Claude-Login gefunden. Melde dich in Claude Code mit deinem Abo an (/login).');
  const plan = planLabel(auth.subscriptionType, auth.rateLimitTier);
  if (auth.expiresAt && auth.expiresAt < now) return { ...empty('Login abgelaufen. Öffne Claude Code einmal, dann wird er erneuert.'), plan };
  try {
    const res = await fetch(LIMITS_URL, {
      headers: { authorization: `Bearer ${auth.accessToken}`, 'anthropic-beta': LIMITS_BETA, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401) return { ...empty('Login nicht mehr gültig. Öffne Claude Code einmal.'), plan };
    if (!res.ok) return { ...empty(`Abo-Limits nicht abrufbar (${res.status}).`), plan };
    return parseLimits(await res.json(), a.name, plan, now);
  } catch (err) {
    return { ...empty(err instanceof Error ? err.message : String(err)), plan };
  }
}
