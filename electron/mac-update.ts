import { app, net } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import { access, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { MacPackage } from '../src/core/update';

/*
 * Selbst-Update auf dem Mac ohne Apple-Entwicklerkonto.
 * Squirrel (electron-updater) verlangt eine Developer-ID-Signatur. Stattdessen:
 * 1. ZIP der App aus dem GitHub-Release laden und gegen das SHA-256 prüfen, das GitHub zum Asset meldet.
 * 2. Mit ditto entpacken (erhält Symlinks der Frameworks), Bundle-ID, Version und Signatur prüfen.
 * 3. Nach dem Beenden ersetzt ein kleines Skript die App und startet sie neu.
 */

const run = promisify(execFile);

/** Pfad des laufenden .app-Bundles, z. B. /Applications/AI Usage Analytics.app */
export function bundlePath(): string {
  return resolve(process.execPath, '..', '..', '..');
}

/** Warum die App sich nicht selbst ersetzen kann, oder null, wenn es geht. */
export async function selfUpdateBlocker(): Promise<string | null> {
  if (process.platform !== 'darwin' || !app.isPackaged) return 'nicht verfügbar';
  const bundle = bundlePath();
  if (!bundle.endsWith('.app')) return 'App-Bundle nicht gefunden';
  if (bundle.includes('/AppTranslocation/') || bundle.startsWith('/Volumes/'))
    return 'Die App läuft nicht aus dem Programme-Ordner. Bitte einmal in „Programme“ ziehen, dann klappen Updates automatisch.';
  try {
    await access(dirname(bundle), constants.W_OK);
    await access(bundle, constants.W_OK);
  } catch {
    return 'Keine Schreibrechte auf den Programme-Ordner. Update bitte von Hand installieren.';
  }
  return null;
}

let prepared: { app: string; version: string } | null = null;
export const preparedVersion = () => prepared?.version ?? null;

/** Lädt, prüft und entpackt die neue Version. Wirft bei jedem Fehler. */
export async function prepareMacUpdate(pkg: MacPackage, progress: (pct: number) => void): Promise<void> {
  if (prepared?.version === pkg.version) return;
  const dir = join(tmpdir(), `ai-usage-analytics-update-${pkg.version}`);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const zip = join(dir, 'update.zip');

  const res = await net.fetch(pkg.url, { headers: { 'User-Agent': 'ai-usage-analytics' } });
  if (!res.ok || !res.body) throw new Error(`Download fehlgeschlagen (${res.status})`);
  const hash = createHash('sha256');
  const out = createWriteStream(zip);
  let got = 0;
  let last = -1;
  const reader = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (got > pkg.size) throw new Error('Download ist größer als angekündigt');
      hash.update(value);
      if (!out.write(value)) await new Promise((r) => out.once('drain', r));
      const pct = Math.floor((got / pkg.size) * 100);
      if (pct !== last) progress((last = pct));
    }
  } finally {
    await new Promise<void>((r) => out.end(r));
  }
  if (got !== pkg.size) throw new Error('Download unvollständig');
  if (hash.digest('hex') !== pkg.sha256) throw new Error('Prüfsumme stimmt nicht, Update verworfen');

  const unpacked = join(dir, 'app');
  await run('/usr/bin/ditto', ['-x', '-k', zip, unpacked]);
  await rm(zip, { force: true });
  const name = (await readdir(unpacked)).find((n) => n.endsWith('.app'));
  if (!name) throw new Error('Keine App im Update gefunden');
  const next = join(unpacked, name);

  const plist = async (bundle: string, key: string) =>
    (await run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', join(bundle, 'Contents', 'Info.plist')])).stdout.trim();
  if ((await plist(next, 'CFBundleIdentifier')) !== (await plist(bundlePath(), 'CFBundleIdentifier')))
    throw new Error('Update gehört zu einer anderen App');
  if ((await plist(next, 'CFBundleShortVersionString')) !== pkg.version) throw new Error('Versionsnummer im Update passt nicht');
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', next]);
  // Selbst geladene Dateien tragen meist keine Quarantäne, sicher ist sicher.
  await run('/usr/bin/xattr', ['-cr', next]).catch(() => undefined);

  prepared = { app: next, version: pkg.version };
}

// $1 = PID der laufenden App, $2 = alte App, $3 = neue App
const SCRIPT = `#!/bin/sh
PID="$1"; OLD="$2"; NEW="$3"
i=0
while kill -0 "$PID" 2>/dev/null && [ $i -lt 300 ]; do sleep 0.2; i=$((i+1)); done
BAK="$OLD.update-alt"
rm -rf "$BAK"
if mv "$OLD" "$BAK"; then
  if mv "$NEW" "$OLD"; then rm -rf "$BAK"; else mv "$BAK" "$OLD"; fi
fi
open "$OLD"
`;

/** Beendet die App, tauscht das Bundle aus und startet die neue Version. */
export async function installMacUpdate(): Promise<boolean> {
  if (!prepared) return false;
  const script = join(dirname(dirname(prepared.app)), 'install.sh');
  await writeFile(script, SCRIPT, { mode: 0o700 });
  const child = spawn('/bin/sh', [script, String(process.pid), bundlePath(), prepared.app], { detached: true, stdio: 'ignore' });
  child.unref();
  app.quit();
  return true;
}
