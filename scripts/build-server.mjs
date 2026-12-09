import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
let commit = process.env.GIT_COMMIT ?? '';
commit = commit.slice(0, 7);
try { commit ||= execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* kein Git im Build */ }

// Bündelt den Web-Server (Hono + node:sqlite) in eine Datei, damit das Docker-Image keine node_modules braucht.
await build({
  entryPoints: ['server/index.ts'],
  outfile: 'dist-server/index.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: false,
  logLevel: 'warning',
  define: { __APP_VERSION__: JSON.stringify(version), __APP_COMMIT__: JSON.stringify(commit) },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
console.log('server bundle ok');
