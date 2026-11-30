// Generates localized Open Graph images (1200×630) from an inline template with
// a real computed Fourier partial sum (9 odd harmonics). Run: node scripts/build-og.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
const font = (p) => readFileSync(p).toString('base64');
const disp = font('node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-standard-normal.woff2');
const text = font('node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2');
const copy = {
  en: { h: 'See sound. Hear the difference.', s: 'A free, open museum of sound and an audio lab that runs in your browser.' },
  es: { h: 'Mira el sonido. Escucha la diferencia.', s: 'Un museo del sonido libre y abierto, con un laboratorio de audio que funciona en tu navegador.' },
};
let path = '';
for (let x = 0; x <= 560; x += 2) { let y = 0; for (let n = 1; n <= 17; n += 2) y += (4 / (Math.PI * n)) * Math.sin(2 * Math.PI * n * (x / 560) * 2); path += `${x === 0 ? 'M' : 'L'}${x} ${(150 - y * 110).toFixed(1)}`; }
const b = await chromium.launch();
for (const [l, c] of Object.entries(copy)) {
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  await p.setContent(`<!doctype html><html lang="${l}"><style>
  @font-face{font-family:D;src:url(data:font/woff2;base64,${disp})} @font-face{font-family:T;src:url(data:font/woff2;base64,${text})}
  body{margin:0;width:1200px;height:630px;display:grid;grid-template-columns:560px 640px;background:#F5F6F8;color:#181C34;font-family:T}
  .l{padding:64px 48px 56px 64px;display:flex;flex-direction:column;justify-content:space-between}
  .b{font:800 40px D;letter-spacing:-.02em;display:flex;gap:14px;align-items:center}
  h1{font:760 68px/1.0 D;letter-spacing:-.025em;margin:0} p{font-size:24px;line-height:1.4;color:#4A5070;margin:0}
  .r{background:#2340D8;display:grid;place-items:center}</style>
  <div class="l"><div class="b"><svg width="44" height="44" viewBox="0 0 32 32"><clipPath id="d"><circle cx="16" cy="16" r="15"/></clipPath><g clip-path="url(#d)"><rect width="32" height="32" fill="#C21F63"/><path d="M0 0H32V16C28 16 26 8.5 22 8.5S16 23.5 10 23.5 4 16 0 16Z" fill="#2340D8"/></g></svg>LabSound</div><h1>${c.h}</h1><p>${c.s}</p></div>
  <div class="r"><svg width="560" height="300" viewBox="0 0 560 300"><path d="${path}" fill="none" stroke="#fff" stroke-width="5" stroke-linejoin="round"/></svg></div></html>`);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `public/og/${l}.png` });
  console.log(`public/og/${l}.png`);
}
await b.close();
