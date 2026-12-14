import type { UsageEntry, UsageEvent } from './types';

/** Kompakte Zeilen, wie der Server sie überträgt (siehe server/store.ts). */
export type EntryRow = [number, string, string, string, number, number, number, number, number, number, string, (string | null)?];
export type EventRow = [number, string, string, UsageEvent['kind'], string | null, number | null, number | null, number, string | null, string, (string | null)?];

export function entryFromRow(r: EntryRow): UsageEntry {
  const e: UsageEntry = { ts: r[0], model: r[1], project: r[2], sessionId: r[3], input: r[4], output: r[5], cacheWrite: r[6], cacheRead: r[7], cost: r[8] };
  if (r[9]) e.sidechain = true;
  if (r[11]) e.account = r[11];
  if (r[10]) e.device = r[10];
  return e;
}

export function eventFromRow(r: EventRow): UsageEvent {
  const e: UsageEvent = { ts: r[0], sessionId: r[1], project: r[2], kind: r[3] };
  if (r[4] !== null) e.name = r[4];
  if (r[5] !== null) e.len = r[5];
  if (r[6] !== null) e.flags = r[6];
  if (r[7]) e.sidechain = true;
  if (r[8] === 'auto' || r[8] === 'manual') e.trigger = r[8];
  if (r[10]) e.account = r[10];
  if (r[9]) e.device = r[9];
  return e;
}

export interface DeviceInfo {
  id: string;
  name: string;
  createdAt: number;
  lastSeen: number | null;
  entries: number;
  lastTs: number | null;
}
