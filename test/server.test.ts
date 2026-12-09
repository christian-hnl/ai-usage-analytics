import { describe, expect, it } from 'vitest';
import { createApp, parseCursor } from '../server/app';
import { createSession, verifySession } from '../server/auth';
import { Store } from '../server/store';

const PW = 'ein-langes-passwort';
const entry = (ts: number, extra = {}) => ({ ts, model: 'claude-opus-5-5', project: 'shop', sessionId: 's1', input: 10, output: 20, cacheWrite: 0, cacheRead: 5, cost: 0.01, ...extra });

function setup() {
  const store = new Store(':memory:');
  const app = createApp(store, { password: PW, secureCookies: false });
  const json = (body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  async function login() {
    const res = await app.request('/api/login', json({ password: PW }));
    return res.headers.get('set-cookie')!.split(';')[0]!;
  }
  return { store, app, json, login };
}

describe('Server', () => {
  it('schützt die Daten mit Login', async () => {
    const { app, json, login } = setup();
    expect((await app.request('/api/data')).status).toBe(401);
    expect((await app.request('/api/login', json({ password: 'falsch' }))).status).toBe(401);
    const cookie = await login();
    expect((await app.request('/api/data', { headers: { cookie } })).status).toBe(200);
    expect((await app.request('/api/data', { headers: { cookie: 'cut_session=123.abc' } })).status).toBe(401);
  });

  it('akzeptiert den Login-Proxy nur mit richtigem Schlüssel und Benutzer', async () => {
    const proxySecret = 'p'.repeat(40);
    const app = createApp(new Store(':memory:'), { password: PW, secureCookies: false, proxySecret });
    const req = (h: Record<string, string>) => app.request('/api/data', { headers: h });
    expect((await req({ 'x-proxy-auth': proxySecret, 'remote-user': 'anna' })).status).toBe(200);
    expect((await req({ 'x-proxy-auth': proxySecret })).status).toBe(401);
    expect((await req({ 'x-proxy-auth': 'falsch', 'remote-user': 'anna' })).status).toBe(401);
    const ohne = createApp(new Store(':memory:'), { password: PW, secureCookies: false });
    expect((await ohne.request('/api/data', { headers: { 'x-proxy-auth': '', 'remote-user': 'x' } })).status).toBe(401);
  });

  it('bremst nach zu vielen Fehlversuchen', async () => {
    const { app, json } = setup();
    for (let i = 0; i < 10; i++) await app.request('/api/login', json({ password: 'x' }));
    expect((await app.request('/api/login', json({ password: PW }))).status).toBe(429);
  });

  it('gleicht Geräte ab, verwirft Doppeltes und Ungültiges', async () => {
    const { app, json, login } = setup();
    const cookie = await login();
    const mk = async (name: string) => (await (await app.request('/api/devices', { ...json({ name }), headers: { 'content-type': 'application/json', cookie } })).json()) as { token: string };
    const a = await mk('Mac');
    const b = await mk('PC');
    const auth = (t: string) => ({ 'content-type': 'application/json', authorization: `Bearer ${t}` });

    const push = await app.request('/api/sync/push', { method: 'POST', headers: auth(a.token), body: JSON.stringify({ entries: [entry(1), entry(2), { ts: 'x' }], events: [{ ts: 1, sessionId: 's1', project: 'shop', kind: 'prompt', len: 5 }, { ts: 1, kind: 'hack' }] }) });
    expect(await push.json()).toMatchObject({ added: { entries: 2, events: 1 } });
    const again = await app.request('/api/sync/push', { method: 'POST', headers: auth(a.token), body: JSON.stringify({ entries: [entry(2), entry(3)], events: [] }) });
    expect(await again.json()).toMatchObject({ added: { entries: 1, events: 0 } });

    // Gerät B sieht die Daten von A, A sieht seine eigenen nicht zurück.
    const pullB = (await (await app.request('/api/sync/pull?after=0:0', { headers: auth(b.token) })).json()) as { cursor: string; entries: unknown[]; events: unknown[] };
    expect(pullB.entries).toHaveLength(3);
    expect(pullB.events).toHaveLength(1);
    const pullA = (await (await app.request('/api/sync/pull', { headers: auth(a.token) })).json()) as { entries: unknown[] };
    expect(pullA.entries).toHaveLength(0);

    // Inkrementell: nach dem Cursor kommt nur Neues.
    await app.request('/api/sync/push', { method: 'POST', headers: auth(a.token), body: JSON.stringify({ entries: [entry(4)], events: [] }) });
    const next = (await (await app.request(`/api/sync/pull?after=${pullB.cursor}`, { headers: auth(b.token) })).json()) as { entries: unknown[]; events: unknown[] };
    expect(next.entries).toHaveLength(1);
    expect(next.events).toHaveLength(0);

    expect((await app.request('/api/sync/ping', { headers: auth('cut_falsch') })).status).toBe(401);
  });

  it('widerruft Geräte-Codes', async () => {
    const { app, json, login } = setup();
    const cookie = await login();
    const res = (await (await app.request('/api/devices', { ...json({ name: 'Mac' }), headers: { 'content-type': 'application/json', cookie } })).json()) as { token: string; device: { id: string } };
    const auth = { authorization: `Bearer ${res.token}` };
    expect((await app.request('/api/sync/ping', { headers: auth })).status).toBe(200);
    await app.request(`/api/devices/${res.device.id}`, { method: 'DELETE', headers: { cookie } });
    expect((await app.request('/api/sync/ping', { headers: auth })).status).toBe(401);
  });

  it('prüft Sitzungen und Cursor', () => {
    const s = createSession('geheim', 1000);
    expect(verifySession('geheim', s, 2000)).toBe(true);
    expect(verifySession('anders', s, 2000)).toBe(false);
    expect(verifySession('geheim', s, 1000 + 31 * 86_400_000)).toBe(false);
    expect(parseCursor('12:7')).toEqual([12, 7]);
    expect(parseCursor('x')).toEqual([0, 0]);
    expect(parseCursor(undefined)).toEqual([0, 0]);
  });
});

describe('Konten und Abo-Limits', () => {
  it('speichert Konto je Eintrag und Limits je Gerät', async () => {
    const store = new Store(':memory:');
    const app = createApp(store, { password: PW, secureCookies: false });
    const a = store.createDevice('Mac');
    const b = store.createDevice('PC');
    const h = (t: string) => ({ 'content-type': 'application/json', authorization: `Bearer ${t}` });
    await app.request('/api/sync/push', { method: 'POST', headers: h(a.token), body: JSON.stringify({ entries: [entry(1, { account: 'Arbeit' })], events: [{ ts: 1, sessionId: 's', project: 'p', kind: 'prompt', account: 'Arbeit' }] }) });
    const lim = { account: 'Arbeit', plan: 'Max 5×', fetchedAt: 5, fiveHour: { pct: 140, resetsAt: 9 }, sevenDay: { pct: 20, resetsAt: null }, sevenDayOpus: null, sevenDaySonnet: null, error: null };
    expect((await app.request('/api/sync/limits', { method: 'POST', headers: h(a.token), body: JSON.stringify({ limits: [lim, { kaputt: true }] }) })).status).toBe(200);
    const pull = (await (await app.request('/api/sync/pull', { headers: h(b.token) })).json()) as { entries: unknown[][]; events: unknown[][]; limits: { account: string; device: string; fiveHour: { pct: number } }[] };
    expect(pull.entries[0]![11]).toBe('Arbeit');
    expect(pull.events[0]![10]).toBe('Arbeit');
    expect(pull.limits).toHaveLength(1);
    expect(pull.limits[0]).toMatchObject({ account: 'Arbeit', device: 'Mac', fiveHour: { pct: 100 } });
    // eigenes Gerät bekommt seine Limits nicht zurück
    const own = (await (await app.request('/api/sync/pull', { headers: h(a.token) })).json()) as { limits: unknown[] };
    expect(own.limits).toHaveLength(0);
  });
});
