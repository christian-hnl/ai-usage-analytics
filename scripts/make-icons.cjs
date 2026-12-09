// Erzeugt App-, Menüleisten- und Web-Icons aus dem Logo „Token-Säulen“ (nutzt Playwright/Chromium).
// Aufruf: npm run icons  (nur nötig, wenn sich das Logo ändert)
const { mkdirSync, writeFileSync } = require('node:fs');
const { chromium } = require('playwright'); // global installiert oder: npm i -D playwright

const MINT = '#5eead4';
let uid = 0;
// Münze: Seitenband + Deckel. Die Trennlinien kommen über eine Maske, damit es auch einfarbig funktioniert.
const coin = (cx, y, rx, ry, h, fill) => `<path d="M${cx - rx} ${y}v${h}a${rx} ${ry} 0 0 0 ${2 * rx} 0V${y}z" fill="${fill}"/><ellipse cx="${cx}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
const cut = (cx, y, rx, ry, h) => `<path d="M${cx - rx} ${y + h}a${rx} ${ry} 0 0 0 ${2 * rx} 0" fill="none" stroke="#000" stroke-width="1"/>`;
const column = (cx, n) => Array.from({ length: n }, (_, i) => [cx, 19 - i * 3.1, 2.9, 1.15, 1.6]);
const COINS = [...column(5.6, 2), ...column(12, 3), ...column(18.4, 4)];
const TOPS = new Set([1, 4, 8]);

/** Glyph im 24er-Raster; mono = eine Farbe (Menüleiste), sonst Weiß mit Mint-Spitzen. */
function glyph(mono, color = '#ffffff') {
  const id = `m${uid++}`;
  const body = COINS.map((c, i) => coin(...c, mono ? color : TOPS.has(i) ? MINT : 'rgba(255,255,255,.72)')).join('');
  const cuts = COINS.filter((_, i) => i !== 0 && i !== 2 && i !== 5).map((c) => cut(...c)).join('');
  return `<defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><rect width="24" height="24" fill="#fff"/>${cuts}</mask></defs><g mask="url(#${id})">${body}</g>`;
}

const appSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1c1c27"/><stop offset="1" stop-color="#0c0c11"/></linearGradient></defs>
  <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#bg)"/>
  <g transform="translate(212 212) scale(25)">${glyph(false)}</g>
</svg>`;
const traySvg = (color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="2 3 20 20">${glyph(true, color)}</svg>`;

// Für Favicon, Seitenleiste und README
mkdirSync('src/renderer/assets', { recursive: true });
// ohne Rand (macOS-Icons haben 10 % Luft), für Favicon, Seitenleiste und README
const tight = appSvg().replace('viewBox="0 0 1024 1024"', 'viewBox="100 100 824 824"');
writeFileSync('src/renderer/assets/logo.svg', tight);
writeFileSync('docs/logo.svg', tight);

const jobs = [
  ['build/tray/trayTemplate.png', traySvg('#000000'), 16],
  ['build/tray/trayTemplate@2x.png', traySvg('#000000'), 32],
  // Windows: Taskleiste kann hell oder dunkel sein, darum das App-Icon
  ['build/tray/tray.png', appSvg(), 16],
  ['build/tray/tray@2x.png', appSvg(), 32],
  ['build/icon.png', appSvg(), 1024],
];

mkdirSync('build/tray', { recursive: true });
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [out, svg, size] of jobs) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
    await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    console.log('wrote', out);
  }
  await browser.close();
})();
