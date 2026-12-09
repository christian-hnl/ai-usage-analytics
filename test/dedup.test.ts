import { describe, expect, it } from 'vitest';
import { entryId, mergeUnique, pending } from '../src/core/ids';
import { entryFromRow } from '../src/core/rows';
import type { UsageEntry } from '../src/core/types';
import { Store } from '../server/store';

const e = (ts: number, session = 's1', output = 100, account = 'Privat'): UsageEntry => ({
  ts, model: 'claude-opus-5-5', project: 'p', sessionId: session, input: 10, output, cacheWrite: 0, cacheRead: 0, cost: 0.01, account,
});
const sum = (l: UsageEntry[]) => l.reduce((s, x) => s + x.output, 0);

/** Simuliert die Desktop-App: lädt hoch, was der Server noch nicht hat, und führt fremde Daten eindeutig zusammen. */
function device(store: Store, name: string) {
  const { device: d } = store.createDevice(name);
  const pushed = new Set<string>();
  let remote: UsageEntry[] = [];
  return {
    push(local: UsageEntry[], online = true) {
      const todo = pending(local, pushed, entryId);
      if (!online) return todo.length;
      store.ingest(d.id, todo.map((x) => x.item), []);
      for (const x of todo) pushed.add(x.id);
      return todo.length;
    },
    pull() {
      remote = store.rows(0, 0, d.id).entries.map(entryFromRow);
    },
    view(local: UsageEntry[]) {
      return mergeUnique(local, remote, entryId);
    },
  };
}

describe('Sync ohne Doppelte und ohne Verluste', () => {
  it('gleiches Konto auf zwei Geräten mit getrennten Logs: alles zählt, nichts doppelt', () => {
    const store = new Store(':memory:');
    const mac = device(store, 'Mac');
    const pc = device(store, 'PC');
    const macLogs = [e(1000), e(2000)];
    const pcLogs = [e(1500, 's2'), e(2500, 's2')];
    mac.push(macLogs);
    pc.push(pcLogs);
    mac.pull();
    pc.pull();
    expect(sum(mac.view(macLogs))).toBe(400);
    expect(sum(pc.view(pcLogs))).toBe(400);
  });

  it('dieselben Logs auf zwei Geräten (geteilter Claude-Ordner): zählt nur einmal', () => {
    const store = new Store(':memory:');
    const mac = device(store, 'Mac');
    const pc = device(store, 'PC');
    const shared = [e(1000), e(2000), e(3000)];
    mac.push(shared);
    pc.push(shared.map((x) => ({ ...x }))); // gleiche Antworten, auf dem PC eingelesen
    expect(store.rows(0, 0).entries).toHaveLength(3);
    mac.pull();
    pc.pull();
    expect(sum(mac.view(shared))).toBe(300);
    expect(sum(pc.view(shared))).toBe(300);
  });

  it('Konto heißt auf dem zweiten Gerät anders: trotzdem nicht doppelt', () => {
    const store = new Store(':memory:');
    const mac = device(store, 'Mac');
    const pc = device(store, 'PC');
    const logs = [e(1000), e(2000)];
    mac.push(logs);
    const pcLogs = logs.map((x) => ({ ...x, account: 'Standard' }));
    pc.push(pcLogs);
    pc.pull();
    expect(sum(pc.view(pcLogs))).toBe(200);
  });

  it('offline: bleibt offen und wird später vollständig nachgeholt', () => {
    const store = new Store(':memory:');
    const mac = device(store, 'Mac');
    const logs = [e(1000), e(2000)];
    expect(mac.push(logs, false)).toBe(2);
    logs.push(e(3000));
    expect(mac.push(logs)).toBe(3);
    expect(mac.push(logs)).toBe(0);
    expect(store.rows(0, 0).entries).toHaveLength(3);
  });

  it('später gefundene alte Logs (z. B. neues Konto oder neuer Ordner) gehen nicht verloren', () => {
    const store = new Store(':memory:');
    const mac = device(store, 'Mac');
    const logs = [e(5_000_000)];
    mac.push(logs);
    logs.unshift(e(1000, 'alt'), e(2000, 'alt')); // viel älter als alles bisher Hochgeladene
    expect(mac.push(logs)).toBe(2);
    expect(store.rows(0, 0).entries).toHaveLength(3);
  });

  it('erneutes Hochladen (z. B. nach Neuinstallation) erzeugt keine Doppelten', () => {
    const store = new Store(':memory:');
    const logs = [e(1000), e(2000)];
    const first = device(store, 'Mac');
    first.push(logs);
    const reinstalled = device(store, 'Mac neu');
    reinstalled.push(logs);
    expect(store.rows(0, 0).entries).toHaveLength(2);
    reinstalled.pull();
    expect(sum(reinstalled.view(logs))).toBe(200);
  });

  it('zwei echte Anfragen mit gleichen Token-Zahlen zählen beide', () => {
    const a = e(1000);
    const b = e(1001);
    expect(entryId(a)).not.toBe(entryId(b));
    expect(mergeUnique([a], [b], entryId)).toHaveLength(2);
  });
});
