// Erzeugt Tray- und App-Icons als PNG aus SVG (nutzt Playwright/Chromium).
// Aufruf: npm run icons  (nur nötig, wenn sich das Logo ändert)
const { mkdirSync } = require('node:fs');
const { chromium } = require('playwright'); // global installiert oder: npm i -D playwright

const glyph = (color, sw = 2.4) => `
  <path d="M4.5 16.5a8 8 0 1 1 15 0" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>
  <path d="M12 13l3.5-4.5" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>
  <circle cx="12" cy="13.5" r="1.6" fill="${color}"/>`;

const traySvg = (color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="2 2 20 20">${glyph(color)}</svg>`;
const appSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6e6ee6"/><stop offset="1" stop-color="#4646c4"/></linearGradient></defs>
  <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#g)"/>
  <g transform="translate(232 252) scale(23.3)">${glyph('#ffffff', 2)}</g>
</svg>`;

const jobs = [
  ['build/tray/trayTemplate.png', traySvg('#000000'), 16],
  ['build/tray/trayTemplate@2x.png', traySvg('#000000'), 32],
  ['build/tray/tray.png', traySvg('#6e6ee6'), 16],
  ['build/tray/tray@2x.png', traySvg('#6e6ee6'), 32],
  ['build/icon.png', appSvg, 1024],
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
