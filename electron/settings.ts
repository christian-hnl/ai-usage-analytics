import { app, safeStorage } from 'electron';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { DEFAULT_SETTINGS, type Settings } from '../src/core/types';

const file = () => path.join(app.getPath('userData'), 'settings.json');
type KeyName = 'admin' | 'api' | 'sync' | 'openai' | 'cursor' | 'chatpair' | `admin-${string}`;
const keyFile = (name: KeyName = 'admin') => path.join(app.getPath('userData'), `${name}-key.bin`);
const reviewFile = () => path.join(app.getPath('userData'), 'prompt-review.json');

export async function loadSettings(): Promise<Settings> {
  try {
    const raw = JSON.parse(await fs.readFile(file(), 'utf8'));
    // Ältere Versionen speicherten nur rangeDays.
    if (!raw.range && typeof raw.rangeDays === 'number') raw.range = { preset: `${raw.rangeDays}d` === '14d' ? '30d' : `${raw.rangeDays}d` };
    delete raw.rangeDays;
    const s = { ...DEFAULT_SETTINGS, ...raw } as Settings;
    s.tools = { ...DEFAULT_SETTINGS.tools, ...(raw.tools ?? {}) };
    // Wer schon einen API-Key für das Review hatte, behält diesen Weg.
    if (!['api', 'local', 'server'].includes(raw.reviewVia)) s.reviewVia = existsSync(keyFile('api')) ? 'api' : 'local';
    if (!Array.isArray(s.accounts) || !s.accounts.length) s.accounts = DEFAULT_SETTINGS.accounts;
    return s;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(s: Settings): Promise<void> {
  await fs.mkdir(path.dirname(file()), { recursive: true });
  await fs.writeFile(file(), JSON.stringify(s, null, 2));
}

/** Der Admin-Key wird über den System-Schlüsselbund (Keychain / DPAPI) verschlüsselt. */
export async function saveKey(name: KeyName, key: string | null): Promise<void> {
  if (!key) {
    await fs.rm(keyFile(name), { force: true });
    return;
  }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Sichere Speicherung ist auf diesem System nicht verfügbar.');
  await fs.mkdir(path.dirname(keyFile(name)), { recursive: true });
  await fs.writeFile(keyFile(name), safeStorage.encryptString(key));
}

export async function loadKey(name: KeyName): Promise<string | null> {
  try {
    const buf = await fs.readFile(keyFile(name));
    return safeStorage.decryptString(buf);
  } catch {
    return null;
  }
}

export async function loadReview<T>(): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(reviewFile(), 'utf8')) as T;
  } catch {
    return null;
  }
}

export async function saveReview(review: unknown): Promise<void> {
  await fs.mkdir(path.dirname(reviewFile()), { recursive: true });
  await fs.writeFile(reviewFile(), JSON.stringify(review, null, 2));
}

const fxFile = () => path.join(app.getPath('userData'), 'fx-usd-eur.json');

export async function loadFx(): Promise<Record<string, number> | null> {
  try {
    return JSON.parse(await fs.readFile(fxFile(), 'utf8')) as Record<string, number>;
  } catch {
    return null;
  }
}

export async function saveFx(table: Record<string, number>): Promise<void> {
  await fs.mkdir(path.dirname(fxFile()), { recursive: true });
  await fs.writeFile(fxFile(), JSON.stringify(table));
}
