import { explainNetError } from '../src/core/net-error';
import { normalizeServerUrl } from '../src/core/server-url';
import { app } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { entryId, eventId, pending } from '../src/core/ids';
import { entryFromRow, eventFromRow, type EntryRow, type EventRow } from '../src/core/rows';
import type { DeviceOption } from '../src/core/devices';
import type { SubscriptionLimits, SyncState, UsageEntry, UsageEvent } from '../src/core/types';

const CHUNK = 4000;

interface Persisted {
  url: string | null;
  pushedUntil: number;
  device: string | null;
  /** Server-ID dieses Geräts */
  deviceId?: string | null;
}

const file = () => path.join(app.getPath('userData'), 'sync.json');
/** IDs, die der Server bestätigt hat. So geht nichts verloren (auch alte oder nachträglich gefundene Logs) und nichts wird doppelt geschickt. */
const pushedFile = () => path.join(app.getPath('userData'), 'sync-pushed.json');

/** Hält die Desktop-App mit dem eigenen Server abgleichen: eigene Daten hoch, Daten der anderen Geräte runter. */
export class SyncClient {
  private p: Persisted = { url: null, pushedUntil: 0, device: null };
  private token: string | null = null;
  private pullCursor = '0:0';
  private busy = false;
  private pushed = new Set<string>();
  remoteEntries: UsageEntry[] = [];
  remoteEvents: UsageEvent[] = [];
  remoteLimits: SubscriptionLimits[] = [];
  remoteFx: Record<string, number> | null = null;
  /** Alle Geräte auf dem Server (auch dieses), aus dem letzten Abgleich */
  devices: DeviceOption[] = [];
  lastSync: number | null = null;
  error: string | null = null;

  async load(token: string | null) {
    try {
      this.p = { ...this.p, ...JSON.parse(await fs.readFile(file(), 'utf8')) };
    } catch {
      /* noch nicht eingerichtet */
    }
    try {
      this.pushed = new Set(JSON.parse(await fs.readFile(pushedFile(), 'utf8')) as string[]);
    } catch {
      this.pushed = new Set();
    }
    this.token = token;
  }

  private async savePushed() {
    await fs.mkdir(path.dirname(pushedFile()), { recursive: true });
    await fs.writeFile(`${pushedFile()}.tmp`, JSON.stringify([...this.pushed]));
    await fs.rename(`${pushedFile()}.tmp`, pushedFile());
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
      deviceId: this.p.deviceId ?? null,
      devices: this.devices,
    };
  }

  private async req<T>(method: string, pathname: string, body?: unknown, url = this.p.url, token = this.token, timeout = 60_000): Promise<T> {
    if (!url || !token) throw new Error('Sync ist nicht eingerichtet.');
    const target = new URL(pathname, url);
    let res: Response;
    try {
      res = await fetch(target, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (err) {
      throw new Error(explainNetError(err, target.host));
    }
    if (!(res.headers.get('content-type') ?? '').includes('json')) {
      const moved = res.url && new URL(res.url).host !== target.host;
      throw new Error(moved || res.status === 401 || res.status === 302
        ? `${target.host} leitet die Sync-Schnittstelle auf eine Anmeldeseite um. /api/sync/* muss ohne Login erreichbar sein (siehe README).`
        : `${target.host} ist kein AI-Usage-Analytics-Server (Antwort ${res.status}). Stimmt die Adresse?`);
    }
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(data.error ?? `Server antwortet mit ${res.status}`);
    return data;
  }

  /** Ist unter dieser Adresse ein AI-Usage-Analytics-Server erreichbar? Wirft eine verständliche Meldung, wenn nicht. */
  async probe(origin: string): Promise<void> {
    const target = new URL('/api/health', origin);
    let res: Response;
    try {
      res = await fetch(target, { signal: AbortSignal.timeout(15_000) });
    } catch (err) {
      throw new Error(explainNetError(err, target.host));
    }
    const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    if (!res.ok || !data?.ok) {
      const moved = res.url && new URL(res.url).host !== target.host;
      throw new Error(moved
        ? `${target.host} leitet auf eine Anmeldeseite um. /api/health und /api/sync/* müssen ohne Login erreichbar sein (siehe README).`
        : `${target.host} ist kein AI-Usage-Analytics-Server (Antwort ${res.status}). Stimmt die Adresse?`);
    }
  }

  /** Kann der eigene Server KI-Reviews über Claude Code ausführen? */
  async reviewStatus(): Promise<{ enabled: boolean; left: number }> {
    return this.req<{ enabled: boolean; left: number }>('GET', '/api/sync/review/status');
  }

  /** KI-Review auf dem eigenen Server ausführen (dauert bis zu einigen Minuten). */
  async runRemoteReview(prompts: string[]): Promise<{ model: string; costUsd: number; output: import('../src/core/review-prompt').ReviewOutput }> {
    return this.req('POST', '/api/sync/review/run', { prompts }, this.p.url, this.token, 5 * 60_000);
  }

  /** Prüft Adresse und Geräte-Code. Gibt den Gerätenamen zurück. */
  async connect(url: string, token: string): Promise<string> {
    const clean = new URL(normalizeServerUrl(url));
    if (clean.protocol !== 'https:' && clean.hostname !== 'localhost' && clean.hostname !== '127.0.0.1') {
      throw new Error('Bitte eine https-Adresse verwenden.');
    }
    const res = await this.req<{ device: string; id?: string }>('GET', '/api/sync/ping', undefined, clean.origin, token);
    this.p = { url: clean.origin, pushedUntil: 0, device: res.device, deviceId: res.id ?? null };
    this.devices = [];
    this.token = token;
    this.pullCursor = '0:0';
    this.remoteEntries = [];
    this.remoteEvents = [];
    this.error = null;
    this.pushed = new Set();
    await this.save();
    await this.savePushed();
    return res.device;
  }

  async disconnect() {
    this.p = { url: null, pushedUntil: 0, device: null };
    this.token = null;
    this.devices = [];
    this.remoteEntries = [];
    this.remoteEvents = [];
    this.remoteLimits = [];
    this.lastSync = null;
    this.error = null;
    this.pushed = new Set();
    await this.save();
    await this.savePushed();
  }

  /** Ein Abgleich. Gibt true zurück, wenn neue Daten anderer Geräte dazugekommen sind. */
  async run(entries: UsageEntry[], events: UsageEvent[]): Promise<boolean> {
    if (!this.configured || this.busy) return false;
    this.busy = true;
    try {
      // Alles hochladen, was der Server noch nicht bestätigt hat. Bricht die Verbindung ab, bleibt der Rest offen
      // und geht beim nächsten Abgleich mit. Doppelt Geschicktes verwirft der Server (gleiche ID).
      const newE = pending(entries, this.pushed, entryId);
      const newV = pending(events, this.pushed, (v) => `v:${eventId(v)}`);
      for (let i = 0; i < Math.max(newE.length, newV.length); i += CHUNK) {
        const e = newE.slice(i, i + CHUNK);
        const v = newV.slice(i, i + CHUNK);
        await this.req('POST', '/api/sync/push', { entries: e.map((x) => x.item), events: v.map((x) => x.item) });
        for (const x of e) this.pushed.add(x.id);
        for (const x of v) this.pushed.add(x.id);
        await this.savePushed();
      }
      const pulled = await this.req<{ cursor: string; entries: EntryRow[]; events: EventRow[]; limits?: SubscriptionLimits[]; fx?: Record<string, number> | null; self?: string; devices?: DeviceOption[] }>('GET', `/api/sync/pull?after=${encodeURIComponent(this.pullCursor)}`);
      for (const r of pulled.entries) this.remoteEntries.push(entryFromRow(r));
      for (const r of pulled.events) this.remoteEvents.push(eventFromRow(r));
      this.pullCursor = pulled.cursor;
      this.remoteLimits = pulled.limits ?? [];
      if (pulled.fx) this.remoteFx = pulled.fx;
      if (pulled.devices) this.devices = pulled.devices;
      if (pulled.self && pulled.self !== this.p.deviceId) {
        this.p = { ...this.p, deviceId: pulled.self };
        await this.save();
      }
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
