import { app, net } from 'electron';
import { EMPTY_UPDATE, pickRelease, type ReleaseInfo, type UpdateState } from '../src/core/update';

/** Öffentliches Repo, aus dem Releases kommen. */
export const RELEASE_REPO = { owner: 'christian-hnl', repo: 'ai-usage-analytics' };
const LATEST = `https://api.github.com/repos/${RELEASE_REPO.owner}/${RELEASE_REPO.repo}/releases/latest`;
const INTERVAL = 6 * 60 * 60 * 1000;

let state: UpdateState = { ...EMPTY_UPDATE };
let onChange: () => void = () => {};
let updater: typeof import('electron-updater').autoUpdater | null = null;

export const updateState = () => state;

function set(patch: Partial<UpdateState>) {
  state = { ...state, ...patch };
  onChange();
}

/**
 * Windows: electron-updater lädt neue Versionen im Hintergrund und installiert beim Neustart.
 * macOS: Automatische Updates gehen nur mit Apple-Entwickler-Signatur. Ohne sie zeigt die App
 * einen Hinweis mit Download-Link. Im Entwicklungsmodus wird nichts geprüft.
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
    const found = pickRelease((await res.json()) as ReleaseInfo, app.getVersion(), process.platform);
    set({ available: found?.version ?? null, url: found?.url ?? null, automatic: false, ready: false, progress: null, checkedAt: Date.now(), error: null });
  } catch (err) {
    set({ checkedAt: Date.now(), error: `Update-Prüfung fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}` });
  }
}

/** Windows: neu starten und installieren. */
export function installNow() {
  if (updater && state.ready) updater.quitAndInstall(true, true);
}
