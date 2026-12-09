import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { EntryRow, EventRow } from '../src/core/rows';
import type { SubscriptionLimits, UsageEntry, UsageEvent } from '../src/core/types';

export interface Device {
  id: string;
  name: string;
  createdAt: number;
  lastSeen: number | null;
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const hashToken = (token: string) => sha(`device:${token}`);

export function entryId(e: UsageEntry): string {
  return sha([e.sessionId, e.ts, e.model, e.input, e.output, e.cacheWrite, e.cacheRead].join('|')).slice(0, 32);
}
export function eventId(e: UsageEvent): string {
  return sha([e.sessionId, e.ts, e.kind, e.name ?? '', e.len ?? '', e.trigger ?? ''].join('|')).slice(0, 32);
}

export class Store {
  readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL, last_seen INTEGER
      );
      CREATE TABLE IF NOT EXISTS entries (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, device TEXT NOT NULL,
        ts INTEGER NOT NULL, model TEXT NOT NULL, project TEXT NOT NULL, session_id TEXT NOT NULL,
        input INTEGER NOT NULL, output INTEGER NOT NULL, cache_write INTEGER NOT NULL, cache_read INTEGER NOT NULL,
        cost REAL NOT NULL, sidechain INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, device TEXT NOT NULL,
        ts INTEGER NOT NULL, session_id TEXT NOT NULL, project TEXT NOT NULL, kind TEXT NOT NULL,
        name TEXT, len INTEGER, flags INTEGER, sidechain INTEGER NOT NULL DEFAULT 0, trigger TEXT
      );
      CREATE TABLE IF NOT EXISTS login_failures (ip TEXT NOT NULL, ts INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS entries_ts ON entries(ts);
      CREATE TABLE IF NOT EXISTS limits (device TEXT NOT NULL, account TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (device, account));
      CREATE INDEX IF NOT EXISTS events_ts ON events(ts);
    `);
    this.migrate();
  }

  /** Spalte „account“ nachrüsten (Datenbanken aus Version 0.3). */
  private migrate() {
    for (const t of ['entries', 'events']) {
      const cols = this.db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[];
      if (!cols.some((c) => c.name === 'account')) this.db.exec(`ALTER TABLE ${t} ADD COLUMN account TEXT`);
    }
  }

  meta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  setMeta(key: string, value: string) {
    this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  /** Geheimnis zum Signieren der Login-Cookies; wird beim ersten Start erzeugt. */
  sessionSecret(): string {
    let s = this.meta('session_secret');
    if (!s) {
      s = randomBytes(32).toString('hex');
      this.setMeta('session_secret', s);
    }
    return s;
  }

  // Geräte ----------------------------------------------------------------

  createDevice(name: string): { device: Device; token: string } {
    const id = randomBytes(8).toString('hex');
    const token = `cut_${randomBytes(24).toString('base64url')}`;
    const createdAt = Date.now();
    this.db.prepare('INSERT INTO devices (id, name, token_hash, created_at) VALUES (?, ?, ?, ?)').run(id, name, hashToken(token), createdAt);
    return { device: { id, name, createdAt, lastSeen: null }, token };
  }

  deviceByToken(token: string): Device | null {
    const r = this.db.prepare('SELECT id, name, created_at, last_seen FROM devices WHERE token_hash = ?').get(hashToken(token)) as
      | { id: string; name: string; created_at: number; last_seen: number | null }
      | undefined;
    return r ? { id: r.id, name: r.name, createdAt: r.created_at, lastSeen: r.last_seen } : null;
  }

  touchDevice(id: string) {
    this.db.prepare('UPDATE devices SET last_seen = ? WHERE id = ?').run(Date.now(), id);
  }

  devices(): (Device & { entries: number; lastTs: number | null })[] {
    const rows = this.db
      .prepare(
        `SELECT d.id, d.name, d.created_at, d.last_seen, COUNT(e.seq) AS n, MAX(e.ts) AS last_ts
         FROM devices d LEFT JOIN entries e ON e.device = d.id GROUP BY d.id ORDER BY d.created_at`,
      )
      .all() as { id: string; name: string; created_at: number; last_seen: number | null; n: number; last_ts: number | null }[];
    return rows.map((r) => ({ id: r.id, name: r.name, createdAt: r.created_at, lastSeen: r.last_seen, entries: r.n, lastTs: r.last_ts }));
  }

  deleteDevice(id: string, withData: boolean): boolean {
    const res = this.db.prepare('DELETE FROM devices WHERE id = ?').run(id);
    this.db.prepare('DELETE FROM limits WHERE device = ?').run(id);
    if (withData) {
      this.db.prepare('DELETE FROM entries WHERE device = ?').run(id);
      this.db.prepare('DELETE FROM events WHERE device = ?').run(id);
    }
    return Number(res.changes) > 0;
  }

  // Daten -----------------------------------------------------------------

  ingest(device: string, entries: UsageEntry[], events: UsageEvent[]): { entries: number; events: number } {
    const insE = this.db.prepare(
      `INSERT OR IGNORE INTO entries (id, device, ts, model, project, session_id, input, output, cache_write, cache_read, cost, sidechain, account)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insV = this.db.prepare(
      `INSERT OR IGNORE INTO events (id, device, ts, session_id, project, kind, name, len, flags, sidechain, trigger, account)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    let ne = 0;
    let nv = 0;
    this.db.exec('BEGIN');
    try {
      for (const e of entries) {
        const r = insE.run(entryId(e), device, e.ts, e.model, e.project, e.sessionId, e.input, e.output, e.cacheWrite, e.cacheRead, e.cost, e.sidechain ? 1 : 0, e.account ?? null);
        ne += Number(r.changes);
      }
      for (const v of events) {
        const r = insV.run(eventId(v), device, v.ts, v.sessionId, v.project, v.kind, v.name ?? null, v.len ?? null, v.flags ?? null, v.sidechain ? 1 : 0, v.trigger ?? null, v.account ?? null);
        nv += Number(r.changes);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return { entries: ne, events: nv };
  }

  /** Alle Daten ab einem Cursor ("Einträge:Ereignisse"), optional ohne ein Gerät (für den Abgleich der Desktop-App). */
  rows(afterE = 0, afterV = 0, excludeDevice?: string) {
    const ex = excludeDevice ?? '';
    const entries = this.db
      .prepare(
        `SELECT seq, ts, model, project, session_id, input, output, cache_write, cache_read, cost, sidechain, device, account
         FROM entries WHERE seq > ? AND device != ? ORDER BY seq`,
      )
      .all(afterE, ex) as Record<string, number | string>[];
    const events = this.db
      .prepare(
        `SELECT seq, ts, session_id, project, kind, name, len, flags, sidechain, trigger, device, account
         FROM events WHERE seq > ? AND device != ? ORDER BY seq`,
      )
      .all(afterV, ex) as Record<string, number | string | null>[];
    const maxE = this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM entries').get() as { m: number };
    const maxV = this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM events').get() as { m: number };
    return {
      cursor: `${Math.max(maxE.m, afterE)}:${Math.max(maxV.m, afterV)}`,
      entries: entries.map((r) => [r.ts, r.model, r.project, r.session_id, r.input, r.output, r.cache_write, r.cache_read, r.cost, r.sidechain, r.device, r.account ?? null] as EntryRow),
      events: events.map((r) => [r.ts, r.session_id, r.project, r.kind, r.name, r.len, r.flags, r.sidechain, r.trigger, r.device, r.account ?? null] as EventRow),
    };
  }

  setLimits(device: Device, list: SubscriptionLimits[]) {
    this.db.prepare('DELETE FROM limits WHERE device = ?').run(device.id);
    const ins = this.db.prepare('INSERT OR REPLACE INTO limits (device, account, data) VALUES (?, ?, ?)');
    for (const l of list.slice(0, 12)) ins.run(device.id, l.account, JSON.stringify({ ...l, device: device.name }));
  }

  limits(excludeDevice?: string): SubscriptionLimits[] {
    const rows = this.db.prepare('SELECT data FROM limits WHERE device != ?').all(excludeDevice ?? '') as { data: string }[];
    return rows.map((r) => JSON.parse(r.data) as SubscriptionLimits);
  }

  firstTs(): number | null {
    const r = this.db.prepare('SELECT MIN(ts) AS m FROM entries').get() as { m: number | null };
    return r.m ?? null;
  }

  // Login-Bremse ------------------------------------------------------------

  failedLogins(ip: string, windowMs: number): number {
    const since = Date.now() - windowMs;
    this.db.prepare('DELETE FROM login_failures WHERE ts < ?').run(since);
    return (this.db.prepare('SELECT COUNT(*) AS n FROM login_failures WHERE ip = ?').get(ip) as { n: number }).n;
  }

  recordFailedLogin(ip: string) {
    this.db.prepare('INSERT INTO login_failures (ip, ts) VALUES (?, ?)').run(ip, Date.now());
  }
}
