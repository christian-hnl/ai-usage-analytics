import { app, net } from 'electron';
import { EMPTY_UPDATE, pickMacPackage, pickRelease, type ReleaseInfo, type UpdateState } from '../src/core/update';
import { installMacUpdate, prepareMacUpdate, preparedVersion, selfUpdateBlocker } from './mac-update';

/** Öffentliches Repo, aus dem Releases kommen. */
export const RELEASE_REPO = { owner: 'christian-hnl', repo: 'ai-usage-analytics' };
const LATEST = `https://api.github.com/repos/${RELEASE_REPO.owner}/${RELEASE_REPO.repo}/releases/latest`;
const INTERVAL = 6 * 60 * 60 * 1000;

let state: UpdateState = { ...EMPTY_UPDATE };
let onChange: () => void = () => {};
let downloading = false;
let updater: typeof import('electron-updater').autoUpdater | null = null;

export const updateState = () => state;

function set(patch: Partial<UpdateState>) {
  state = { ...state, ...patch };
  onChange();
}

/**
 * Windows: electron-updater lädt neue Versionen im Hintergrund und installiert beim Neustart.
 * macOS: Squirrel bräuchte eine Apple-Entwickler-Signatur. Deshalb lädt die App das ZIP aus dem Release
 * selbst, prüft es und tauscht sich beim Neustart aus (mac-update.ts). Geht das nicht, bleibt der
 * Download-Link. Im Entwicklungsmodus wird nichts geprüft.
 */
export function initUpdates(changed: () => void) {
  onChange = changed;
  if (!app.isPackaged) return;
  if (process.platform === 'win32') {
    void import('electron-updater').then(({ autoUpdater }) => {
      updater = autoUpdater;
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = true;
      autoUpdater.on('update-available', (i) => set({ available: i.version, automatic: true, progress: 0, error: null }));
      autoUpdater.on('download-progress', (p) => set({ progress: Math.round(p.percent) }));
      autoUpdater.on('update-downloaded', (i) => set({ available: i.version, ready: true, progress: null }));
      autoUpdater.on('update-not-available', () => set({ checkedAt: Date.now(), error: null }));
      autoUpdater.on('error', () => {
        // Automatik gescheitert: auf den Hinweis mit Download zurückfallen.
        updater = null;
        void checkManual();
      });
      void check();
    }).catch(() => void checkManual());
  } else void check();
  setInterval(() => void check(), INTERVAL);
}

export async function check(): Promise<void> {
  if (!app.isPackaged) {
    set({ checkedAt: Date.now(), error: 'Im Entwicklungsmodus gibt es keine Updates.' });
    return;
  }
  if (updater) {
    try {
      await updater.checkForUpdates();
      set({ checkedAt: Date.now() });
      return;
    } catch {
      updater = null;
    }
  }
  await checkManual();
}

async function checkManual() {
  try {
    const res = await net.fetch(LATEST, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ai-usage-analytics' } });
    if (!res.ok) throw new Error(`GitHub antwortet mit ${res.status}`);
    const rel = (await res.json()) as ReleaseInfo;
    const found = pickRelease(rel, app.getVersion(), process.platform);
    if (process.platform === 'darwin' && found) {
      const pkg = pickMacPackage(rel, app.getVersion());
      if (pkg && preparedVersion() === pkg.version) {
        set({ available: pkg.version, url: found.url, automatic: true, ready: true, progress: null, checkedAt: Date.now(), error: null });
        return;
      }
      const blocker = pkg ? await selfUpdateBlocker() : null;
      if (pkg && !blocker && !downloading) {
        downloading = true;
        set({ available: pkg.version, url: found.url, automatic: true, ready: false, progress: 0, checkedAt: Date.now(), error: null });
        try {
          await prepareMacUpdate(pkg, (progress) => set({ progress }));
          set({ ready: true, progress: null });
        } catch (err) {
          // Automatik gescheitert: Download-Link bleibt.
          set({ automatic: false, ready: false, progress: null, error: `Automatisches Update fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}` });
        } finally {
          downloading = false;
        }
        return;
      }
      if (downloading) return;
      set({ available: found.version, url: found.url, automatic: false, ready: false, progress: null, checkedAt: Date.now(), error: blocker });
      return;
    }
    set({ available: found?.version ?? null, url: found?.url ?? null, automatic: false, ready: false, progress: null, checkedAt: Date.now(), error: null });
  } catch (err) {
    set({ checkedAt: Date.now(), error: `Update-Prüfung fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}` });
  }
}

/** Neu starten und installieren (Windows über electron-updater, Mac über das geprüfte ZIP). */
export async function installNow() {
  if (!state.ready) return;
  if (updater) updater.quitAndInstall(true, true);
  else if (process.platform === 'darwin') await installMacUpdate();
}
