import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { updateFx, type FxTable } from '../src/core/fx';
import { createApp } from './app';
import { Store } from './store';

const password = process.env.APP_PASSWORD ?? '';
if (password.length < 12) {
  console.error('APP_PASSWORD fehlt oder ist kürzer als 12 Zeichen.');
  process.exit(1);
}

const dataDir = process.env.DATA_DIR ?? path.resolve('data');
mkdirSync(dataDir, { recursive: true });
const store = new Store(path.join(dataDir, 'tracker.db'));
const proxySecret = process.env.PROXY_AUTH_SECRET || undefined;
if (proxySecret && proxySecret.length < 32) {
  console.error('PROXY_AUTH_SECRET ist kürzer als 32 Zeichen.');
  process.exit(1);
}
const app = createApp(store, { password, secureCookies: process.env.INSECURE_COOKIES !== '1', proxySecret });

const webRoot = process.env.WEB_ROOT ?? 'dist-web';
app.use('/*', serveStatic({ root: webRoot }));
app.get('*', serveStatic({ root: webRoot, path: 'index.html' }));

const port = Number(process.env.PORT ?? 8080);
serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, () => console.log(`Claude Usage Tracker Web läuft auf Port ${port}`));

/** EZB-Tageskurse für die Umrechnung zum Zeitpunkt der Nutzung, alle 6 Stunden ergänzen. */
async function refreshFx() {
  try {
    const raw = store.meta('fx');
    const table: FxTable = raw ? JSON.parse(raw) : {};
    const next = await updateFx(table, store.firstTs(), Date.now());
    if (next !== table) store.setMeta('fx', JSON.stringify(next));
  } catch (err) {
    console.error('Wechselkurse:', err instanceof Error ? err.message : err);
  }
}
void refreshFx();
setInterval(() => void refreshFx(), 3_600_000);
