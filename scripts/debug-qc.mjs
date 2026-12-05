import { chromium } from '@playwright/test';
const b = await chromium.launch(); const p = await b.newPage();
p.on('console', (m) => console.log('console', m.type(), m.text())); p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto((process.argv[2] || 'https://labsound.org') + '/en/audio-quality');
await p.getByRole('button', { name: 'Check my audio path' }).click();
for (let i = 0; i < 10; i++) { await p.waitForTimeout(1000); const n = await p.locator('.qc__table tr').count(); const st = await p.evaluate(() => { try { return (window).__ls_ctx_state ?? 'n/a'; } catch { return 'x'; } }); console.log('t', i, 'rows', n); if (n) break; }
console.log('button disabled:', await p.getByRole('button', { name: 'Check my audio path' }).isDisabled());
console.log(await p.evaluate(async () => { const c = new AudioContext(); const s1 = c.state; const r = await Promise.race([c.resume().then(() => 'resumed'), new Promise((r) => setTimeout(() => r('resume timeout'), 3000))]); return `${s1} -> ${r} -> ${c.state}`; }));
await b.close();
