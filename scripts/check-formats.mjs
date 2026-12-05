import { chromium, firefox, webkit } from '@playwright/test';
const [base, bname = 'chromium'] = process.argv.slice(2);
const b = await ({ chromium, firefox, webkit })[bname].launch(); const p = await b.newPage();
await p.goto(base + '/en/audio-quality'); await p.locator('.fm').scrollIntoViewIfNeeded();
await p.getByRole('button', { name: 'Test lossy formats in this browser' }).click();
await p.waitForTimeout(12000);
for (const r of await p.locator('.fm__table tbody tr').all()) console.log((await r.innerText()).replace(/\t|\n/g, ' | '));
await b.close();
