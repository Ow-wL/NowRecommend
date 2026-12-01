// Draws the PNG icons from the SVG sources: `node scripts/make-icons.cjs`. Run again whenever public/icon.svg or
// public/icon-maskable.svg changes. iOS takes no SVG for the home screen icon and Android wants 192 and 512 pixel PNGs to
// offer installing; the SVGs stay the source and stay in the manifest.
const { chromium } = require('@playwright/test');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..', 'public');
const targets = [
  { from: 'icon.svg', to: 'icon-192.png', size: 192, transparent: true },
  { from: 'icon.svg', to: 'icon-512.png', size: 512, transparent: true },
  { from: 'icon-maskable.svg', to: 'icon-maskable-512.png', size: 512, transparent: false },
  { from: 'icon-maskable.svg', to: 'apple-touch-icon.png', size: 180, transparent: false },  // iOS rounds the corners itself
];

(async () => {
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge', headless: true });
  for (const { from, to, size, transparent } of targets) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    const svg = readFileSync(join(root, from), 'utf8').replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`);
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`);
    await page.screenshot({ path: join(root, to), omitBackground: transparent, clip: { x: 0, y: 0, width: size, height: size } });
    await page.close();
    console.log(`${to} ${size}x${size}`);
  }
  // favicon.ico (2026-12-01): search engines that show a site's icon beside its result look for /favicon.ico and want
  // 48 pixels or a multiple; the tab icon stays favicon.svg. One 48 pixel PNG inside the ICO wrapper (6 + 16 bytes).
  const page = await browser.newPage({ viewport: { width: 48, height: 48 }, deviceScaleFactor: 1 });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:48px;height:48px}</style>${readFileSync(join(root, 'favicon.svg'), 'utf8')}`);
  const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: 48, height: 48 } });
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);            // an icon file, one picture
  head.writeUInt8(48, 6); head.writeUInt8(48, 7);                // 48 by 48
  head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12);         // one plane, 32 bits a pixel
  head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);  // the PNG's length, and where it starts
  writeFileSync(join(root, 'favicon.ico'), Buffer.concat([head, png]));
  console.log('favicon.ico 48x48');
  await browser.close();
})();
