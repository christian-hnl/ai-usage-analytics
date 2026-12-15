import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { deviceLabel, effectiveView, limitsByDevice, selectByDevice, type DeviceOption } from '../src/core/devices';
import { mergeUnique, entryId } from '../src/core/ids';
import { entryFromRow, type EntryRow } from '../src/core/rows';
import type { SubscriptionLimits, UsageEntry } from '../src/core/types';

const e = (ts: number, sessionId: string, device?: string): UsageEntry => ({ ts, model: 'claude-opus-5-5', project: 'p', sessionId, input: 1, output: 1, cacheWrite: 0, cacheRead: 0, cost: 1, ...(device ? { device } : {}) });
const devices: DeviceOption[] = [
  { id: 'mac1', name: 'Mac', entries: 1, lastTs: 1 },
  { id: 'pc1', name: 'PC', entries: 2, lastTs: 2 },
];
const merge = (a: UsageEntry[], b: UsageEntry[]) => mergeUnique(a, b, entryId);

describe('Geräteauswahl', () => {
  const own = [e(1, 'mac')];
  const remote = [e(2, 'pc', 'pc1'), e(3, 'pc', 'pc1'), e(1, 'mac', 'mac1')];

  it('kombiniert alle Geräte, jeder Eintrag zählt einmal', () => {
    expect(selectByDevice(own, remote, 'all', merge)).toHaveLength(3);
  });

  it('zeigt nur dieses Gerät oder nur ein anderes', () => {
    expect(selectByDevice(own, remote, 'this', merge)).toEqual(own);
    expect(selectByDevice(own, remote, 'pc1', merge).map((x) => x.ts)).toEqual([2, 3]);
  });

  it('übernimmt die alte Einstellung und fängt gelöschte Geräte ab', () => {
    expect(effectiveView('all', false, devices, 'mac1')).toBe('this');
    expect(effectiveView(undefined, true, devices, 'mac1')).toBe('all');
    expect(effectiveView('mac1', true, devices, 'mac1')).toBe('this');
    expect(effectiveView('weg', true, devices, 'mac1')).toBe('all');
    // vor dem ersten Abgleich ist die Liste leer: Auswahl bleibt
    expect(effectiveView('pc1', true, [], 'mac1')).toBe('pc1');
    expect(deviceLabel('pc1', devices, 'Mac')).toBe('PC');
    expect(deviceLabel('this', devices, 'Mac')).toBe('Nur Mac');
  });

  it('filtert Abo-Limits nach Gerät', () => {
    const lim = (account: string, device: string, deviceId?: string): SubscriptionLimits => ({ account, device, deviceId, plan: null, fetchedAt: 0, fiveHour: null, sevenDay: null, sevenDayOpus: null, sevenDaySonnet: null, error: null });
    const own = [lim('Privat', '')];
    const remote = [lim('Privat', 'PC', 'pc1'), lim('Arbeit', 'PC', 'pc1'), lim('Codex', 'PC')];
    expect(limitsByDevice(own, remote, 'this', devices, 'Mac')).toEqual(own);
    expect(limitsByDevice(own, remote, 'all', devices, 'Mac').map((l) => l.account)).toEqual(['Privat', 'Arbeit', 'Codex']);
    expect(limitsByDevice(own, remote, 'pc1', devices, 'Mac').map((l) => l.account)).toEqual(['Privat', 'Arbeit', 'Codex']);
  });
});

describe('Server liefert Geräte für die Auswahl', () => {
  it('nennt Geräte, eigene ID und Gerät je Eintrag', async () => {
    const store = new Store(':memory:');
    const app = createApp(store, { password: 'ein-langes-passwort', secureCookies: false });
    const a = store.createDevice('Mac');
    const b = store.createDevice('PC');
    const h = (t: string) => ({ 'content-type': 'application/json', authorization: `Bearer ${t}` });
    await app.request('/api/sync/push', { method: 'POST', headers: h(b.token), body: JSON.stringify({ entries: [e(5, 's')], events: [] }) });
    const ping = (await (await app.request('/api/sync/ping', { headers: h(a.token) })).json()) as { id: string };
    expect(ping.id).toBe(a.device.id);
    const pull = (await (await app.request('/api/sync/pull', { headers: h(a.token) })).json()) as { self: string; devices: DeviceOption[]; entries: EntryRow[] };
    expect(pull.self).toBe(a.device.id);
    expect(pull.devices.map((d) => [d.name, d.entries]).sort()).toEqual([['Mac', 0], ['PC', 1]]);
    expect(entryFromRow(pull.entries[0]!).device).toBe(b.device.id);
  });
});
