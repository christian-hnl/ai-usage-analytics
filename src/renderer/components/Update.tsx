import type { UpdateState } from '../../core/update';
import { relativeTime } from '../../core/format';
import { bridge } from '../bridge';

/** Hinweis auf eine neue Version. Die App lädt selbst und startet neu, sonst Download-Link. */
export function UpdateBanner({ update, compact = false }: { update: UpdateState; compact?: boolean }) {
  if (!update.available) return null;
  const v = update.available;
  if (update.automatic && !update.ready) {
    return (
      <div className={`update-banner${compact ? ' compact' : ''}`} role="status">
        <span>Version {v} wird geladen{update.progress != null ? ` · ${update.progress} %` : ''}</span>
      </div>
    );
  }
  return (
    <div className={`update-banner${compact ? ' compact' : ''}`} role="status">
      <span>{update.ready ? <>Version {v} ist bereit.</> : <>Version {v} ist da.</>}</span>
      {update.ready ? (
        <button className="btn primary small" onClick={() => void bridge.installUpdate()}>Neu starten</button>
      ) : (
        update.url && <button className="btn primary small" onClick={() => void bridge.openExternal(update.url!)}>Herunterladen</button>
      )}
    </div>
  );
}

/** Zeile für die Einstellungen. */
export function updateText(u: UpdateState, platform: string): string {
  if (u.available) {
    if (u.ready) return platform === 'darwin' ? `Version ${u.available} ist geladen. „Neu starten“ installiert sie.` : `Version ${u.available} ist geladen und wird beim Neustart installiert.`;
    if (u.automatic) return `Version ${u.available} wird geladen${u.progress != null ? ` (${u.progress} %)` : ''}.`;
    return `Version ${u.available} ist da.${u.error ? ` ${u.error}` : ''}`;
  }
  if (u.error) return u.error;
  const how = platform === 'win32' || platform === 'darwin' ? 'Neue Versionen werden automatisch geladen und beim Neustart installiert.' : 'Neue Versionen zeigt die App mit Download-Link an.';
  return u.checkedAt ? `Aktuell. Zuletzt geprüft ${relativeTime(u.checkedAt)}. ${how}` : how;
}
