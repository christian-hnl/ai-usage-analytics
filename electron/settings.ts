import { app, safeStorage } from 'electron';
import { randomBytes } from 'node:crypto';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { isSealed, open as openSealed, seal } from '../src/core/secret-box';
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

/*
 * Schlüssel (API-Keys, Sync-Token) liegen verschlüsselt in userData.
 * Erste Wahl ist der System-Schlüsselbund (Keychain / DPAPI) über safeStorage.
 * Ist der nicht nutzbar (z. B. Keychain-Zugriff abgelehnt, weil sich die ad-hoc-Signatur
 * nach einem Update geändert hat, oder Linux ohne Keyring), verschlüsselt die App mit
 * AES-256-GCM und einem zufälligen Geräteschlüssel, den nur dein Benutzerkonto lesen darf.
 */
const masterFile = () => path.join(app.getPath('userData'), 'device.key');
let storageMode: 'keychain' | 'file' | null = null;
export const secretStorageMode = () => storageMode;

function keychainUsable(): boolean {
  try {
    if (!safeStorage.isEncryptionAvailable()) return false;
    // Ein echter Durchlauf zeigt, ob der Schlüsselbund wirklich antwortet.
    return safeStorage.decryptString(safeStorage.encryptString('ok')) === 'ok';
  } catch {
    return false;
  }
}

async function masterKey(): Promise<Buffer> {
  try {
    const k = await fs.readFile(masterFile());
    if (k.length === 32) return k;
  } catch {
    /* neu anlegen */
  }
  const k = randomBytes(32);
  await fs.mkdir(path.dirname(masterFile()), { recursive: true });
  await fs.writeFile(masterFile(), k, { mode: 0o600 });
  return k;
}

export async function saveKey(name: KeyName, key: string | null): Promise<void> {
  if (!key) {
    await fs.rm(keyFile(name), { force: true });
    return;
  }
  await fs.mkdir(path.dirname(keyFile(name)), { recursive: true });
  let data: Buffer;
  if (keychainUsable()) {
    data = safeStorage.encryptString(key);
    storageMode = 'keychain';
  } else {
    data = seal(key, await masterKey());
    storageMode = 'file';
  }
  await fs.writeFile(keyFile(name), data, { mode: 0o600 });
}

export async function loadKey(name: KeyName): Promise<string | null> {
  let buf: Buffer;
  try {
    buf = await fs.readFile(keyFile(name));
  } catch {
    return null;
  }
  try {
    if (isSealed(buf)) {
      storageMode ??= 'file';
      return openSealed(buf, await masterKey());
    }
    storageMode ??= 'keychain';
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
