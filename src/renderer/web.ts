import { buildApiSnapshot, buildSnapshot } from '../core/aggregate';
import type { PromptReview, ReviewState } from '../core/review-types';
import { moneyState } from '../core/money';
import { effectiveView, limitsByDevice, selectByDevice } from '../core/devices';
import { EMPTY_UPDATE } from '../core/update';
import { entryFromRow, eventFromRow, type DeviceInfo, type EntryRow, type EventRow } from '../core/rows';
import { DEFAULT_SETTINGS, type AppState, type SubscriptionLimits, type Settings, type UsageEntry, type UsageEvent } from '../core/types';
import type { TrackerApi } from '../../electron/preload';

const SETTINGS_KEY = 'cut-settings';

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: 'same-origin', headers: { 'content-type': 'application/json' }, ...init });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (res.status === 401) {
    webAuth.onLoggedOut?.();
    throw new Error(body.error ?? 'Nicht angemeldet.');
  }
  if (!res.ok) throw new Error(body.error ?? `Fehler ${res.status}`);
  return body;
}

/** Anmeldung und Geräteverwaltung, nur in der Web-Version. */
export const webAuth = {
  onLoggedOut: undefined as undefined | (() => void),
  async check(): Promise<boolean> {
    const res = await fetch('/api/me', { credentials: 'same-origin' });
    return res.ok;
  },
  async login(password: string): Promise<string | null> {
    const res = await fetch('/api/login', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) });
    if (res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return body.error ?? 'Anmeldung fehlgeschlagen.';
  },
  async logout() {
    await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
    location.reload();
  },
  devices: () => call<{ devices: DeviceInfo[] }>('/api/devices').then((r) => r.devices),
  createDevice: (name: string) => call<{ device: DeviceInfo; token: string }>('/api/devices', { method: 'POST', body: JSON.stringify({ name }) }),
  deleteDevice: (id: string, withData: boolean) => call<{ ok: boolean }>(`/api/devices/${encodeURIComponent(id)}${withData ? '?data=1' : ''}`, { method: 'DELETE' }),
};

export function webBridge(): TrackerApi {
  let settings: Settings = { ...DEFAULT_SETTINGS };
  try {
    settings = { ...settings, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') };
  } catch {
    /* Standardwerte */
  }
  const entries: UsageEntry[] = [];
  const events: UsageEvent[] = [];
  let cursor = '0:0';
  let devices: DeviceInfo[] = [];
  let review: PromptReview | null = null;
  let fx: Record<string, number> | null = null;
  let limits: SubscriptionLimits[] = [];
  let error: string | null = null;
  let fetchedAt: number | null = null;
  const listeners = new Set<(s: AppState) => void>();

  async function load() {
    try {
      const data = await call<{ cursor: string; entries: EntryRow[]; events: EventRow[]; devices: DeviceInfo[]; review: PromptReview | null; fx?: Record<string, number> | null; limits?: SubscriptionLimits[] }>(`/api/data?after=${encodeURIComponent(cursor)}`);
      for (const r of data.entries) entries.push(entryFromRow(r));
      for (const r of data.events) events.push(eventFromRow(r));
      if (data.entries.length) entries.sort((a, b) => a.ts - b.ts);
      if (data.events.length) events.sort((a, b) => a.ts - b.ts);
      cursor = data.cursor;
      devices = data.devices;
      review = data.review ?? null;
      if (data.fx) fx = data.fx;
      limits = data.limits ?? [];
      error = null;
      fetchedAt = Date.now();
    } catch (e) {
      error = (e as Error).message;
    }
  }

  let serverVersion = 'Web';
  void fetch('/api/health').then((r) => r.json()).then((h: { version?: string; commit?: string }) => {
    if (h.version) { serverVersion = `${h.version}${h.commit ? ` (${h.commit})` : ''}`; emit(); }
  }).catch(() => undefined);
  const make = (): AppState => {
    const now = Date.now();
    const reviewState: ReviewState = { keyConfigured: false, via: 'api', ready: false, hint: null, estimate: null, preview: [], last: review, running: false, error: null };
    const mon = moneyState(settings, fx);
    const f = settings.accountFilter;
    const opts = devices.map((d) => ({ id: d.id, name: d.name, entries: d.entries, lastTs: d.lastTs }));
    // Web: es gibt kein „dieses Gerät“, also alle oder ein bestimmtes Gerät
    const raw = effectiveView(settings.deviceView, true, opts, null);
    const view = raw === 'this' ? 'all' : raw;
    const byDev = <T extends { device?: string }>(l: T[]) => selectByDevice<T>([], l, view, (_a, b) => b);
    const pick = <T extends { account?: string; device?: string }>(l: T[]) => { const d = byDev(l); return f ? d.filter((e) => e.account === f) : d; };
    const devLimits = limitsByDevice([], limits, view, opts, null);
    const names = new Set<string>();
    for (const e of entries) if (e.account) names.add(e.account);
    for (const l of limits) names.add(l.account);
    return {
      limits: f ? devLimits.filter((l) => l.account === f) : devLimits,
      accountNames: [...names],
      accountKeys: [],
      money: mon.money,
      moneyNow: mon.moneyNow,
      fxInfo: mon.fxInfo,
      local: buildSnapshot(pick(entries), pick(events), settings.range, now, devices.map((d) => d.name), mon.opts),
      sync: { configured: true, url: location.origin, device: null, lastSync: fetchedAt, error, remoteEntries: entries.length, deviceId: null, devices: opts, view },
      api: { configured: false, fetchedAt: null, error: null, loading: false, ...buildApiSnapshot([], settings.range, now) },
      review: reviewState,
      update: EMPTY_UPDATE,
      providers: { codex: { enabled: false, sessions: 0 }, gemini: { enabled: false, sessions: 0 }, openai: { keyConfigured: false, error: null, fetchedAt: null }, cursor: { keyConfigured: false, error: null, fetchedAt: null, email: null }, claudeAi: { answers: 0, conversations: 0, importedAt: null, lastLive: null, paired: false } },
      settings,
      platform: 'web',
      version: serverVersion,
    };
  };
  const emit = () => {
    const s = make();
    listeners.forEach((l) => l(s));
  };

  let timer: ReturnType<typeof setInterval> | null = null;
  const notAvailable = async () => ({ ok: false, error: 'Nur in der Desktop-App verfügbar.' });

  return {
    getState: async () => {
      timer ??= setInterval(() => void load().then(emit), 60_000);
      if (!fetchedAt) await load();
      return make();
    },
    refresh: async () => {
      await load();
      return make();
    },
    setSettings: async (patch) => {
      settings = { ...settings, ...patch };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      emit();
      return make();
    },
    setAccountKey: notAvailable,
    setStatusline: notAvailable,
    setProviderKey: notAvailable,
    importClaudeExport: notAvailable,
    pairExtension: notAvailable,
    clearClaudeAi: notAvailable,
    syncLogin: notAvailable,
    setReviewKey: notAvailable,
    setSync: notAvailable,
    runReview: async () => make(),
    openDashboard: async () => undefined,
    hidePopover: async () => undefined,
    fitPopover: async () => undefined,
    quit: async () => undefined,
    checkUpdate: async () => make(),
    installUpdate: async () => undefined,
    openExternal: async (url) => void window.open(url, '_blank', 'noopener'),
    onState: (cb) => {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
    onNavigate: () => () => {},
  };
}
