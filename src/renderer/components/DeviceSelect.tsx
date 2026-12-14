import { deviceLabel } from '../../core/devices';
import type { AppState } from '../../core/types';
import { bridge } from '../bridge';

/** Gibt es etwas zu wählen? Desktop: sobald Sync verbunden ist. Web: ab zwei Geräten. */
export function hasDeviceChoice(state: AppState): boolean {
  const sy = state.sync;
  if (!sy.configured) return false;
  return state.platform === 'web' ? (sy.devices?.length ?? 0) > 1 : true;
}

/** Überschrift-Text zur aktuellen Geräteauswahl, oder null, wenn es nichts zu wählen gibt. */
export function deviceViewLabel(state: AppState): string | null {
  if (!hasDeviceChoice(state)) return null;
  const sy = state.sync;
  return deviceLabel(sy.view ?? 'all', sy.devices ?? [], state.platform === 'web' ? null : sy.device);
}

/** Auswahl: alle Geräte zusammen, nur dieses Gerät oder ein bestimmtes Gerät. Jederzeit umschaltbar. */
export function DeviceSelect({ state, compact }: { state: AppState; compact?: boolean }) {
  if (!hasDeviceChoice(state)) return null;
  const sy = state.sync;
  const web = state.platform === 'web';
  const others = (sy.devices ?? []).filter((d) => web || d.id !== sy.deviceId);
  const value = web && sy.view === 'this' ? 'all' : (sy.view ?? 'all');
  const set = (v: string) => void bridge.setSettings({ deviceView: v, showRemote: v !== 'this' });
  return (
    <select className="account-select" aria-label="Gerät" title="Welche Geräte angezeigt werden" value={value} style={compact ? { alignSelf: 'flex-start' } : undefined}
      onChange={(e) => set(e.target.value)}>
      <option value="all">Alle Geräte{web ? '' : ' (kombiniert)'}</option>
      {!web && <option value="this">Nur dieses Gerät{sy.device ? ` (${sy.device})` : ''}</option>}
      {others.map((d) => <option key={d.id} value={d.id}>{web ? d.name : `Nur ${d.name}`}</option>)}
      {!web && others.length === 0 && <option disabled value="">Noch kein anderes Gerät verbunden</option>}
    </select>
  );
}
