import type { UpdateState } from '../../core/update';
import { relativeTime } from '../../core/format';
import { bridge } from '../bridge';

/** Hinweis auf eine neue Version. Windows: lädt selbst und startet neu. Mac: Download-Link. */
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
  if (u.available) return u.ready ? `Version ${u.available} ist geladen und wird beim Neustart installiert.` : u.automatic ? `Version ${u.available} wird geladen.` : `Version ${u.available} ist da.`;
  if (u.error) return u.error;
  const how = platform === 'win32' ? 'Neue Versionen werden automatisch geladen und beim Neustart installiert.' : 'Neue Versionen zeigt die App mit Download-Link an. Automatisch installieren geht auf dem Mac nur mit Apple-Signatur.';
  return u.checkedAt ? `Aktuell. Zuletzt geprüft ${relativeTime(u.checkedAt)}. ${how}` : how;
}
