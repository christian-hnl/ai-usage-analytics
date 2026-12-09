import { build } from 'esbuild';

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
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
console.log('server bundle ok');
