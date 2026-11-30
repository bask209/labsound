// Localized Open Graph images (1200×630) in the "Pop signal" style. The wave is a
// real Fourier partial sum (7 odd harmonics, amplitudes 4/(πn)); bars show those amplitudes.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
const b64 = (p) => readFileSync(p).toString('base64');
const disp = b64('node_modules/@fontsource-variable/unbounded/files/unbounded-latin-wght-normal.woff2');
const text = b64('node_modules/@fontsource-variable/onest/files/onest-latin-wght-normal.woff2');
const copy = {
  en: { h: 'See sound. Hear the difference.', s: ['Free', 'Open source', 'Audio stays on your device'] },
  es: { h: 'Mira el sonido. Escucha la diferencia.', s: ['Gratis', 'Código abierto', 'Tu audio no sale de tu dispositivo'] },
};
const POP = ['#FFE14D', '#FF3D8B', '#14E0B0', '#FF7A1A', '#38A8FF', '#C9B6FF', '#FFE14D'];
let wave = '';
for (let x = 0; x <= 1200; x += 3) { let y = 0; for (let n = 1; n <= 13; n += 2) y += (4 / (Math.PI * n)) * Math.sin(2 * Math.PI * n * (x / 1200) * 3.2); wave += `${x ? 'L' : 'M'}${x} ${(470 - y * 62).toFixed(1)}`; }
const bars = [1, 3, 5, 7, 9, 11, 13].map((n, i) => { const h = Math.sqrt((4 / (Math.PI * n)) / (4 / Math.PI)) * 120; return `<rect x="${876 + i * 44}" y="${150 - h}" width="30" height="${h}" rx="10" fill="${POP[i]}"/>`; }).join('');
const b = await chromium.launch();
for (const [l, c] of Object.entries(copy)) {
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  await p.setContent(`<!doctype html><html lang="${l}"><style>
  @font-face{font-family:D;src:url(data:font/woff2;base64,${disp})} @font-face{font-family:T;src:url(data:font/woff2;base64,${text})}
  *{box-sizing:border-box} body{margin:0;width:1200px;height:630px;background:#5B2EFF;color:#fff;font-family:T;position:relative;overflow:hidden}
  .brand{position:absolute;left:64px;top:56px;font:800 34px D;letter-spacing:-.04em;display:flex;gap:14px;align-items:center}
  h1{position:absolute;left:64px;top:120px;width:780px;font:800 76px/.98 D;letter-spacing:-.05em;margin:0}
  .st{position:absolute;left:64px;bottom:48px;display:flex;gap:12px}
  .st span{font:700 22px D;letter-spacing:-.02em;color:#1A0B47;padding:12px 20px;border-radius:999px}
  svg.w{position:absolute;inset:0}</style>
  <svg class="w" width="1200" height="630" viewBox="0 0 1200 630"><path d="${wave}" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="7" stroke-linejoin="round"/>${bars}</svg>
  <div class="brand"><svg width="46" height="46" viewBox="0 0 32 32"><clipPath id="d"><circle cx="16" cy="16" r="15"/></clipPath><g clip-path="url(#d)"><rect width="32" height="32" fill="#FF3D8B"/><path d="M0 0H32V16C28 16 26 8.5 22 8.5S16 23.5 10 23.5 4 16 0 16Z" fill="#FFE14D"/></g></svg>LabSound</div>
  <h1>${c.h}</h1>
  <div class="st">${c.s.map((s, i) => `<span style="background:${['#FFE14D', '#14E0B0', '#FF3D8B'][i]};transform:rotate(${[-3, 2, -1.5][i]}deg)">${s}</span>`).join('')}</div></html>`);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `public/og/${l}.png` });
  console.log(`public/og/${l}.png`);
}
await b.close();
