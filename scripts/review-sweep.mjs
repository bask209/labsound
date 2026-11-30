// Independent visitor sweep. Usage: node scripts/review-sweep.mjs <baseURL> <outDir> [browser=chromium]
import { chromium, firefox, webkit } from '@playwright/test';
import { writeFileSync } from 'node:fs';
const [base, out, bname = 'chromium'] = process.argv.slice(2);
const routes = ['/', '/en', '/es', '/en/museum', '/es/museo', '/en/museum/waves', '/es/museo/ondas', '/en/museum/fourier', '/es/museo/fourier',
  '/en/museum/frequency-universe', '/es/museo/universo-de-frecuencias', '/en/museum/lossy', '/es/museo/con-perdida', '/en/museum/loudness-illusion',
  '/es/museo/ilusion-de-sonoridad', '/en/museum/perception', '/es/museo/percepcion', '/en/museum/hardware', '/es/museo/equipos',
  '/en/challenges', '/es/retos', '/en/challenges/abx', '/es/retos/abx', '/en/challenges/spot-the-compressed', '/es/retos/encuentra-la-comprimida',
  '/en/lab', '/es/laboratorio', '/en/your-hearing', '/es/tu-audicion', '/en/my-results', '/es/mis-resultados', '/en/audio-quality', '/es/calidad-de-audio',
  '/en/open-science', '/es/ciencia-abierta', '/en/glossary', '/es/glosario', '/en/privacy', '/es/privacidad'];
const widths = [390, 768, 1366, 1920];
const B = { chromium, firefox, webkit }[bname];
const browser = await B.launch();
const rows = [];
for (const scheme of ['light', 'dark']) for (const w of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w < 500 ? 844 : w < 1000 ? 1024 : w < 1500 ? 860 : 1080 }, colorScheme: scheme });
  for (const r of routes) {
    const page = await ctx.newPage(); const errs = []; let bytes = 0;
    page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    page.on('response', async (res) => { try { const l = res.headers()['content-length']; if (l) bytes += +l; } catch {} });
    const t0 = Date.now();
    let status = 0;
    try { status = (await page.goto(base + r, { waitUntil: 'load', timeout: 45000 }))?.status() ?? 0; } catch (e) { errs.push('NAV ' + e.message); }
    const loadMs = Date.now() - t0;
    await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 50)); } window.scrollTo(0, 0); }).catch(() => {});
    await page.waitForTimeout(700);
    const m = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, h: document.body.scrollHeight, lang: document.documentElement.lang, title: document.title,
      lcp: (performance.getEntriesByType('largest-contentful-paint').pop() || {}).startTime ?? null, focusables: document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])').length })).catch(() => ({}));
    const name = `${bname}_${scheme}_${w}${r.replace(/\//g, '_') || '_root'}.png`;
    if (scheme === 'light' || w === 390 || w === 1366) await page.screenshot({ path: `${out}/${name}`, fullPage: true }).catch(() => {});
    rows.push({ browser: bname, scheme, w, route: r, status, loadMs, bytes, ...m, errors: errs.slice(0, 5) });
    await page.close();
  }
  await ctx.close();
}
await browser.close();
writeFileSync(`${out}/sweep-${bname}.json`, JSON.stringify(rows, null, 1));
const bad = rows.filter((x) => x.status !== 200 || x.over > 0 || x.errors.length);
console.log(`${bname}: ${rows.length} page loads; problems: ${bad.length}`);
for (const b of bad.slice(0, 40)) console.log(` ${b.scheme} ${b.w} ${b.route} status=${b.status} over=${b.over} ${b.errors.join(' | ').slice(0, 160)}`);
