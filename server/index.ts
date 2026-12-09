import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { updateFx, type FxTable } from '../src/core/fx';
import { createApp } from './app';
import { reviewViaClaudeCode } from '../src/core/claude-code';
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
// KI-Review über Claude Code (nur wenn ausdrücklich eingeschaltet). Das Abo-Token aus `claude setup-token`
// steht in CLAUDE_CODE_OAUTH_TOKEN und wird nur an Claude Code weitergereicht.
const reviewOn = process.env.REVIEW_VIA_CLAUDE === '1';
if (reviewOn && !process.env.CLAUDE_CODE_OAUTH_TOKEN) console.warn('REVIEW_VIA_CLAUDE=1, aber CLAUDE_CODE_OAUTH_TOKEN fehlt. Claude Code braucht dann einen eigenen Login im Container.');
const review = reviewOn
  ? {
      perDay: Math.max(1, Math.min(100, Number(process.env.REVIEW_PER_DAY ?? 10) || 10)),
      run: (prompts: string[]) => reviewViaClaudeCode(prompts, { bin: process.env.CLAUDE_BIN || null, model: process.env.REVIEW_MODEL || 'opus' }),
    }
  : undefined;
declare const __APP_VERSION__: string, __APP_COMMIT__: string;
const build = { version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev', commit: typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : '' };
const app = createApp(store, { build, password, secureCookies: process.env.INSECURE_COOKIES !== '1', proxySecret, review });
if (review) console.log(`KI-Review über Claude Code ist eingeschaltet (höchstens ${review.perDay} am Tag).`);

const webRoot = process.env.WEB_ROOT ?? 'dist-web';
// index.html nie zwischenspeichern, damit nach einem Update sofort die neue Version lädt.
// Dateien unter /assets/ tragen einen Inhalts-Hash im Namen und dürfen lange im Cache bleiben.
const noCache = { onFound: (_p: string, c: { header: (k: string, v: string) => void }) => c.header('Cache-Control', 'no-cache') };
app.use('/assets/*', serveStatic({ root: webRoot, onFound: (_p, c) => c.header('Cache-Control', 'public, max-age=31536000, immutable') }));
app.use('/*', serveStatic({ root: webRoot, ...noCache }));
app.get('*', serveStatic({ root: webRoot, path: 'index.html', ...noCache }));

const port = Number(process.env.PORT ?? 8080);
serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, () => console.log(`AI Usage Analytics Web ${build.version} (${build.commit || '?'}) läuft auf Port ${port}`));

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
