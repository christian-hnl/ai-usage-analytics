import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { cleanLimits } from '../src/core/limits';
import { limitPrompts } from '../src/core/review-prompt';
import type { ClaudeCodeResult } from '../src/core/claude-code';
import type { SubscriptionLimits, UsageEntry, UsageEvent } from '../src/core/types';
import { checkPassword, checkProxySecret, createSession, SESSION_COOKIE, SESSION_DAYS, verifySession } from './auth';
import type { Device, Store } from './store';

export interface AppOptions {
  /** Version und Commit des laufenden Servers, für /api/health. */
  build?: { version: string; commit: string };
  password: string;
  /** Cookies nur über HTTPS senden (aus bei lokalem Test über http) */
  secureCookies: boolean;
  /**
   * Optional: Schlüssel eines vorgeschalteten Login-Proxys. Schickt der Proxy ihn im Header X-Proxy-Auth
   * zusammen mit Remote-User, gilt die Anfrage als angemeldet (der Proxy hat den Login schon geprüft).
   */
  proxySecret?: string;
  /**
   * Optional: KI-Review über Claude Code auf diesem Server (eigenes Claude-Abo des Server-Betreibers).
   * Nur angemeldete Geräte dürfen es nutzen, höchstens `perDay` Läufe am Tag und einer gleichzeitig.
   */
  review?: { run: (prompts: string[]) => Promise<ClaudeCodeResult>; perDay: number };
}

type Vars = { device: Device };

const MAX_FAILS = 10;
const FAIL_WINDOW = 15 * 60_000;

/** Cursor "Einträge:Ereignisse" aus der Anfrage lesen. */
export function parseCursor(v: string | undefined): [number, number] {
  const [e, ev] = (v ?? '').split(':').map((x) => Math.max(0, Math.floor(Number(x)) || 0));
  return [e ?? 0, ev ?? 0];
}
const KINDS = new Set(['prompt', 'interrupt', 'command', 'compact', 'toolCall', 'toolError']);

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const str = (v: unknown, max = 300) => (typeof v === 'string' && v.length <= max ? v : null);

/** Prüft hochgeladene Einträge streng; Ungültiges wird verworfen. */
export function cleanEntries(raw: unknown): UsageEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: UsageEntry[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const ts = num(o.ts), model = str(o.model, 100), project = str(o.project), sessionId = str(o.sessionId, 100);
    const input = num(o.input), output = num(o.output), cacheWrite = num(o.cacheWrite), cacheRead = num(o.cacheRead), cost = num(o.cost);
    if (ts === null || model === null || project === null || sessionId === null || input === null || output === null || cacheWrite === null || cacheRead === null || cost === null) continue;
    const entry: UsageEntry = { ts, model, project, sessionId, input, output, cacheWrite, cacheRead, cost, sidechain: o.sidechain === true };
    const account = str(o.account, 40);
    if (account) entry.account = account;
    out.push(entry);
  }
  return out;
}

export function cleanEvents(raw: unknown): UsageEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: UsageEvent[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const ts = num(o.ts), sessionId = str(o.sessionId, 100), project = str(o.project);
    if (ts === null || sessionId === null || project === null || typeof o.kind !== 'string' || !KINDS.has(o.kind)) continue;
    const ev: UsageEvent = { ts, sessionId, project, kind: o.kind as UsageEvent['kind'] };
    const name = str(o.name, 100);
    if (name) ev.name = name;
    const len = num(o.len);
    if (len !== null) ev.len = len;
    const flags = num(o.flags);
    if (flags !== null) ev.flags = flags;
    if (o.sidechain === true) ev.sidechain = true;
    if (o.trigger === 'auto' || o.trigger === 'manual') ev.trigger = o.trigger;
    const account = str(o.account, 40);
    if (account) ev.account = account;
    out.push(ev);
  }
  return out;
}

function clientIp(c: Context): string {
  return c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || 'unknown';
}

export function createApp(store: Store, opts: AppOptions) {
  const app = new Hono<{ Variables: Vars }>();
  const secret = store.sessionSecret();

  app.use('*', secureHeaders());

  const viaProxy = (c: Context) => !!c.req.header('remote-user') && checkProxySecret(c.req.header('x-proxy-auth'), opts.proxySecret);
  const loggedIn = (c: Context) => viaProxy(c) || verifySession(secret, getCookie(c, SESSION_COOKIE));
  const requireLogin = async (c: Context, next: () => Promise<void>) => {
    if (!loggedIn(c)) return c.json({ error: 'Nicht angemeldet.' }, 401);
    await next();
  };

  // Anmeldung ---------------------------------------------------------------

  app.post('/api/login', bodyLimit({ maxSize: 4096 }), async (c) => {
    const ip = clientIp(c);
    if (store.failedLogins(ip, FAIL_WINDOW) >= MAX_FAILS) {
      return c.json({ error: 'Zu viele Versuche. Bitte in 15 Minuten erneut probieren.' }, 429);
    }
    const body = (await c.req.json().catch(() => ({}))) as { password?: unknown };
    if (typeof body.password !== 'string' || !checkPassword(body.password, opts.password)) {
      store.recordFailedLogin(ip);
      return c.json({ error: 'Passwort stimmt nicht.' }, 401);
    }
    setCookie(c, SESSION_COOKIE, createSession(secret), {
      httpOnly: true,
      secure: opts.secureCookies,
      sameSite: 'Strict',
      path: '/',
      maxAge: SESSION_DAYS * 86_400,
    });
    return c.json({ ok: true });
  });

  app.post('/api/logout', (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  app.get('/api/me', (c) => (loggedIn(c) ? c.json({ ok: true }) : c.json({ error: 'Nicht angemeldet.' }, 401)));

  // Web-Dashboard -----------------------------------------------------------

  app.get('/api/data', requireLogin, (c) => {
    const [afterE, afterV] = parseCursor(c.req.query('after'));
    const review = store.meta('review');
    const fx = store.meta('fx');
    return c.json({ ...store.rows(afterE, afterV), devices: store.devices(), review: review ? JSON.parse(review) : null, fx: fx ? JSON.parse(fx) : null, limits: store.limits() });
  });

  app.get('/api/devices', requireLogin, (c) => c.json({ devices: store.devices() }));

  app.post('/api/devices', requireLogin, bodyLimit({ maxSize: 4096 }), async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown };
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : '';
    if (!name) return c.json({ error: 'Bitte einen Namen angeben.' }, 400);
    return c.json(store.createDevice(name));
  });

  app.delete('/api/devices/:id', requireLogin, (c) => {
    const ok = store.deleteDevice(c.req.param('id') ?? '', c.req.query('data') === '1');
    return ok ? c.json({ ok: true }) : c.json({ error: 'Gerät nicht gefunden.' }, 404);
  });

  // Abgleich der Desktop-Apps (Geräte-Token) ---------------------------------

  const requireDevice = async (c: Context<{ Variables: Vars }>, next: () => Promise<void>) => {
    const auth = c.req.header('authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const device = token ? store.deviceByToken(token) : null;
    if (!device) return c.json({ error: 'Geräte-Code ungültig oder widerrufen.' }, 401);
    c.set('device', device);
    store.touchDevice(device.id);
    await next();
  };

  app.get('/api/sync/ping', requireDevice, (c) => c.json({ ok: true, device: c.get('device').name, id: c.get('device').id }));

  app.post('/api/sync/push', requireDevice, bodyLimit({ maxSize: 25 * 1024 * 1024 }), async (c) => {
    const body = (await c.req.json().catch(() => null)) as { entries?: unknown; events?: unknown } | null;
    if (!body) return c.json({ error: 'Ungültige Daten.' }, 400);
    const res = store.ingest(c.get('device').id, cleanEntries(body.entries), cleanEvents(body.events));
    return c.json({ ok: true, added: res });
  });

  // Letztes KI-Review der Desktop-App, damit es auch im Web sichtbar ist (enthält nur Beispiele, keine vollständigen Prompts).
  app.post('/api/sync/review', requireDevice, bodyLimit({ maxSize: 256 * 1024 }), async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== 'object' || typeof (body as { score?: unknown }).score !== 'number') return c.json({ error: 'Ungültige Daten.' }, 400);
    store.setMeta('review', JSON.stringify(body));
    return c.json({ ok: true });
  });

  // KI-Review über Claude Code auf dem Server. Prompts werden weder gespeichert noch geloggt.
  let reviewBusy = false;
  let reviewDay = '';
  let reviewCount = 0;
  app.get('/api/sync/review/status', requireDevice, (c) => {
    const today = new Date().toISOString().slice(0, 10);
    const used = reviewDay === today ? reviewCount : 0;
    return c.json({ enabled: !!opts.review, left: opts.review ? Math.max(0, opts.review.perDay - used) : 0 });
  });
  app.post('/api/sync/review/run', requireDevice, bodyLimit({ maxSize: 128 * 1024 }), async (c) => {
    if (!opts.review) return c.json({ error: 'Das KI-Review ist auf diesem Server nicht eingeschaltet.' }, 404);
    const today = new Date().toISOString().slice(0, 10);
    if (reviewDay !== today) {
      reviewDay = today;
      reviewCount = 0;
    }
    if (reviewCount >= opts.review.perDay) return c.json({ error: `Tageslimit von ${opts.review.perDay} Reviews erreicht.` }, 429);
    if (reviewBusy) return c.json({ error: 'Es läuft gerade schon ein Review.' }, 429);
    const body = (await c.req.json().catch(() => null)) as { prompts?: unknown } | null;
    const prompts = limitPrompts(body?.prompts);
    if (!prompts.length) return c.json({ error: 'Keine Prompts übergeben.' }, 400);
    reviewBusy = true;
    reviewCount++;
    try {
      const r = await opts.review.run(prompts);
      return c.json({ ok: true, model: r.model, costUsd: r.costUsd, output: r.output });
    } catch (err) {
      // Nur die Fehlermeldung, nie die Prompts
      const msg = err instanceof Error ? err.message : String(err);
      console.error('KI-Review:', msg);
      return c.json({ error: msg }, 502);
    } finally {
      reviewBusy = false;
    }
  });

  // Abo-Limits der Konten dieses Geräts (ersetzt die vorherigen)
  app.post('/api/sync/limits', requireDevice, bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const body = (await c.req.json().catch(() => null)) as { limits?: unknown } | null;
    if (!body || !Array.isArray(body.limits)) return c.json({ error: 'Ungültige Daten.' }, 400);
    const list = body.limits.map(cleanLimits).filter((x): x is SubscriptionLimits => x !== null);
    store.setLimits(c.get('device'), list);
    return c.json({ ok: true, stored: list.length });
  });

  app.get('/api/sync/pull', requireDevice, (c) => {
    const [afterE, afterV] = parseCursor(c.req.query('after'));
    const fx = store.meta('fx');
    return c.json({ ...store.rows(afterE, afterV, c.get('device').id), limits: store.limits(c.get('device').id), fx: fx ? JSON.parse(fx) : null, self: c.get('device').id, devices: store.devices().map((d) => ({ id: d.id, name: d.name, entries: d.entries, lastTs: d.lastTs })) });
  });

  app.get('/api/health', (c) => c.json({ ok: true, version: opts.build?.version ?? 'dev', commit: opts.build?.commit ?? '' }));

  return app;
}
