import { randomBytes } from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import { shell } from 'electron';

/**
 * Verbindet die Desktop-App über den Browser-Login: Der Browser öffnet die Web-Version (hinter dem Login),
 * dort bestätigst du das Gerät, und die Seite leitet den neuen Geräte-Code an einen nur lokal
 * erreichbaren Port dieser App weiter (127.0.0.1). Der Code verlässt dabei nie deinen Rechner.
 */
export function loginViaBrowser(baseUrl: string, timeoutMs = 5 * 60_000): Promise<string> {
  const state = randomBytes(24).toString('base64url');
  return new Promise((resolve, reject) => {
    let done = false;
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== '/callback') {
        res.writeHead(404).end();
        return;
      }
      const ok = url.searchParams.get('state') === state && /^cut_[A-Za-z0-9_-]{20,}$/.test(url.searchParams.get('token') ?? '');
      res.writeHead(ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        `<!doctype html><meta charset="utf-8"><title>Claude Usage Tracker</title><body style="font:15px -apple-system,Segoe UI,sans-serif;display:grid;place-items:center;height:90vh;color:#222">` +
          (ok ? '<div><h2>Verbunden ✓</h2><p>Du kannst dieses Fenster schließen.</p></div>' : '<div><h2>Das hat nicht geklappt</h2><p>Bitte in der App erneut versuchen.</p></div>') +
          '</body>',
      );
      if (!ok || done) return;
      done = true;
      finish();
      resolve(url.searchParams.get('token')!);
    });
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      finish();
      reject(new Error('Zeit abgelaufen. Bitte erneut verbinden.'));
    }, timeoutMs);
    const finish = () => {
      clearTimeout(timer);
      setTimeout(() => server.close(), 500);
    };
    server.on('error', (err) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        reject(err);
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port;
      const name = os.hostname().replace(/\.local$/, '').slice(0, 60);
      const target = new URL('/connect', baseUrl);
      target.searchParams.set('port', String(port));
      target.searchParams.set('state', state);
      target.searchParams.set('name', name);
      void shell.openExternal(target.toString());
    });
  });
}
