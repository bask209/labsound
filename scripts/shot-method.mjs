import { chromium } from '@playwright/test';
const [url, out] = process.argv.slice(2);
const b = await chromium.launch(); const c = await b.newContext({ viewport: { width: 1366, height: 900 } });
await c.addInitScript(() => { try { localStorage.setItem('labsound.depth', 'investigate'); } catch {} });
const p = await c.newPage(); const errs = []; p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await p.goto(url); await p.waitForTimeout(800);
await p.locator('details[data-method]').scrollIntoViewIfNeeded(); await p.waitForTimeout(500);
console.log('open:', await p.locator('details[data-method]').evaluate((e) => e.open), 'errors:', errs.length);
await p.locator('details[data-method]').screenshot({ path: out }); await b.close();
