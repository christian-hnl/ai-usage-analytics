import type { SubscriptionLimits } from './types';

/** Ein Gerät, das mit dem eigenen Server abgleicht. */
export interface DeviceOption {
  id: string;
  name: string;
  /** Einträge dieses Geräts auf dem Server */
  entries: number;
  /** Letzter Eintrag dieses Geräts */
  lastTs: number | null;
}

/**
 * Welche Geräte angezeigt werden: 'all' = alle zusammen, 'this' = nur dieses Gerät,
 * sonst die Server-ID eines bestimmten Geräts.
 */
export type DeviceView = string;

/** Die tatsächlich geltende Auswahl (alte Einstellung „Andere Geräte einblenden: aus“ heißt „nur dieses Gerät“). */
export function effectiveView(view: string | null | undefined, showRemote: boolean, devices: DeviceOption[], selfId: string | null): DeviceView {
  if (!showRemote) return 'this';
  const v = view || 'all';
  if (v === 'all' || v === 'this') return v;
  if (selfId && v === selfId) return 'this';
  // Gerät gibt es nicht mehr (gelöscht): wieder alles zeigen
  if (devices.length && !devices.some((d) => d.id === v)) return 'all';
  return v;
}

/** Einträge passend zur Geräteauswahl. Bei „alle“ zählt jeder Eintrag genau einmal (merge). */
export function selectByDevice<T extends { device?: string }>(own: T[], remote: T[], view: DeviceView, merge: (own: T[], other: T[]) => T[]): T[] {
  if (view === 'this') return own;
  if (view === 'all') return remote.length ? merge(own, remote) : own;
  return remote.filter((e) => e.device === view);
}

/** Abo-Limits passend zur Geräteauswahl. Eigene Limits gehen bei gleichem Konto vor. */
export function limitsByDevice(own: SubscriptionLimits[], remote: SubscriptionLimits[], view: DeviceView, devices: DeviceOption[], selfName: string | null): SubscriptionLimits[] {
  const others = remote.filter((l) => !selfName || l.device !== selfName);
  if (view === 'this') return own;
  if (view === 'all') return [...own, ...others.filter((l) => !own.some((x) => x.account === l.account))];
  const name = devices.find((d) => d.id === view)?.name;
  return others.filter((l) => (l.deviceId ? l.deviceId === view : !!name && l.device === name));
}

/** Kurzer Text für Überschriften, z. B. „Alle Geräte“ oder „MacBook“. */
export function deviceLabel(view: DeviceView, devices: DeviceOption[], selfName: string | null): string {
  if (view === 'all') return 'Alle Geräte';
  if (view === 'this') return selfName ? `Nur ${selfName}` : 'Nur dieses Gerät';
  return devices.find((d) => d.id === view)?.name ?? 'Gerät';
}
