import { chromium } from '@playwright/test';
const [base, outDir, w = '1366', scheme = 'light'] = process.argv.slice(2);
const rooms = ['en/museum/waves', 'en/museum/fourier', 'es/museo/universo-de-frecuencias', 'en/museum/lossy', 'es/museo/ilusion-de-sonoridad', 'en/museum/perception', 'en/museum/hardware'];
const b = await chromium.launch();
for (const r of rooms) {
  const p = await b.newPage({ viewport: { width: +w, height: 900 }, colorScheme: scheme });
  await p.goto(`${base}/${r}`); await p.evaluate(async () => { for (let y = 0; y < 3000; y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); } scrollTo(0, 0); });
  await p.waitForTimeout(2500);
  await p.screenshot({ path: `${outDir}/room_${r.replace(/\//g, '_')}_${w}_${scheme}.png`, clip: { x: 0, y: 0, width: +w, height: 1700 } });
  await p.close();
}
await b.close();
