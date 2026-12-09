import { app } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { entryFromRow, eventFromRow, type EntryRow, type EventRow } from '../src/core/rows';
import type { SubscriptionLimits, SyncState, UsageEntry, UsageEvent } from '../src/core/types';

const CHUNK = 4000;
/** Überlappung beim Hochladen: spät geschriebene Einträge gehen nicht verloren, doppelte verwirft der Server. */
const OVERLAP = 30 * 60_000;

interface Persisted {
  url: string | null;
  pushedUntil: number;
  device: string | null;
}

const file = () => path.join(app.getPath('userData'), 'sync.json');

/** Hält die Desktop-App mit dem eigenen Server abgleichen: eigene Daten hoch, Daten der anderen Geräte runter. */
export class SyncClient {
  private p: Persisted = { url: null, pushedUntil: 0, device: null };
  private token: string | null = null;
  private pullCursor = '0:0';
  private busy = false;
  remoteEntries: UsageEntry[] = [];
  remoteEvents: UsageEvent[] = [];
  remoteLimits: SubscriptionLimits[] = [];
  remoteFx: Record<string, number> | null = null;
  lastSync: number | null = null;
  error: string | null = null;

  async load(token: string | null) {
    try {
      this.p = { ...this.p, ...JSON.parse(await fs.readFile(file(), 'utf8')) };
    } catch {
      /* noch nicht eingerichtet */
    }
    this.token = token;
  }

  private async save() {
    await fs.mkdir(path.dirname(file()), { recursive: true });
    await fs.writeFile(file(), JSON.stringify(this.p, null, 2));
  }

  get configured() {
    return !!(this.p.url && this.token);
  }

  state(): SyncState {
    return {
      configured: this.configured,
      url: this.p.url,
      device: this.p.device,
      lastSync: this.lastSync,
      error: this.error,
      remoteEntries: this.remoteEntries.length,
    };
  }

  private async req<T>(method: string, pathname: string, body?: unknown, url = this.p.url, token = this.token): Promise<T> {
    if (!url || !token) throw new Error('Sync ist nicht eingerichtet.');
    const res = await fetch(new URL(pathname, url), {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(data.error ?? `Server antwortet mit ${res.status}`);
    return data;
  }

  /** Prüft Adresse und Geräte-Code. Gibt den Gerätenamen zurück. */
  async connect(url: string, token: string): Promise<string> {
    const clean = new URL(url);
    if (clean.protocol !== 'https:' && clean.hostname !== 'localhost' && clean.hostname !== '127.0.0.1') {
      throw new Error('Bitte eine https-Adresse verwenden.');
    }
    const res = await this.req<{ device: string }>('GET', '/api/sync/ping', undefined, clean.origin, token);
    this.p = { url: clean.origin, pushedUntil: 0, device: res.device };
    this.token = token;
    this.pullCursor = '0:0';
    this.remoteEntries = [];
    this.remoteEvents = [];
    this.error = null;
    await this.save();
    return res.device;
  }

  async disconnect() {
    this.p = { url: null, pushedUntil: 0, device: null };
    this.token = null;
    this.remoteEntries = [];
    this.remoteEvents = [];
    this.remoteLimits = [];
    this.lastSync = null;
    this.error = null;
    await this.save();
  }

  /** Ein Abgleich. Gibt true zurück, wenn neue Daten anderer Geräte dazugekommen sind. */
  async run(entries: UsageEntry[], events: UsageEvent[]): Promise<boolean> {
    if (!this.configured || this.busy) return false;
    this.busy = true;
    try {
      const since = this.p.pushedUntil - OVERLAP;
      const newE = entries.filter((e) => e.ts > since);
      const newV = events.filter((e) => e.ts > since);
      for (let i = 0; i < Math.max(newE.length, newV.length); i += CHUNK) {
        await this.req('POST', '/api/sync/push', { entries: newE.slice(i, i + CHUNK), events: newV.slice(i, i + CHUNK) });
      }
      let maxTs = this.p.pushedUntil;
      for (const e of newE) if (e.ts > maxTs) maxTs = e.ts;
      for (const e of newV) if (e.ts > maxTs) maxTs = e.ts;
      if (maxTs !== this.p.pushedUntil) {
        this.p.pushedUntil = maxTs;
        await this.save();
      }
      const pulled = await this.req<{ cursor: string; entries: EntryRow[]; events: EventRow[]; limits?: SubscriptionLimits[]; fx?: Record<string, number> | null }>('GET', `/api/sync/pull?after=${encodeURIComponent(this.pullCursor)}`);
      for (const r of pulled.entries) this.remoteEntries.push(entryFromRow(r));
      for (const r of pulled.events) this.remoteEvents.push(eventFromRow(r));
      this.pullCursor = pulled.cursor;
      this.remoteLimits = pulled.limits ?? [];
      if (pulled.fx) this.remoteFx = pulled.fx;
      this.lastSync = Date.now();
      this.error = null;
      return pulled.entries.length + pulled.events.length > 0;
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err);
      return false;
    } finally {
      this.busy = false;
    }
  }

  async pushLimits(limits: SubscriptionLimits[]) {
    if (!this.configured) return;
    await this.req('POST', '/api/sync/limits', { limits }).catch(() => undefined);
  }

  async pushReview(review: unknown) {
    if (!this.configured) return;
    await this.req('POST', '/api/sync/review', review).catch(() => undefined);
  }
}
