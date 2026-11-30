import { chromium } from '@playwright/test';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1366, height: 1000 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://127.0.0.1:47841/en'); await p.waitForTimeout(800);
for (const v of ['Samples', 'Spectrum']) { await p.getByRole('button', { name: v, exact: true }).click(); await p.waitForTimeout(900); await p.locator('.hero-inst').screenshot({ path: `${process.argv[2]}-${v}.png` }); }
console.log('errors', errs); await b.close();
