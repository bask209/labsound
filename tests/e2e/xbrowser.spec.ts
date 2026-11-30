import { test, expect } from '@playwright/test';

// Cross-browser smoke + decode-timing evidence. Runs in chromium, firefox, webkit (CI).
const ROUTES = ['/en', '/es', '/en/museum/fourier', '/es/museo/con-perdida', '/en/challenges/abx', '/es/laboratorio', '/en/audio-quality'];
for (const r of ROUTES) {
  test(`loads without page errors: ${r}`, async ({ page }) => {
    const errs: string[] = [];
    page.on('pageerror', (e) => errs.push(e.message));
    const res = await page.goto(r);
    expect(res?.status()).toBe(200);
    await page.waitForTimeout(800);
    expect(errs).toEqual([]);
  });
}

test('decode timing per codec (evidence; Opus/Vorbis must be exact)', async ({ page, browserName }, info) => {
  test.setTimeout(240_000);
  await page.goto('/en/lab');
  await page.locator('.wf--examples').click();
  const out: Record<string, string> = {};
  for (const v of ['mp3-128', 'aac-128', 'opus-128', 'vorbis-q3']) {
    await page.selectOption('#ex-clip', 'piano-nocturne'); await page.selectOption('#ex-a', 'flac'); await page.selectOption('#ex-b', v);
    await page.locator('.lab__ex .btn--solid').click();
    const ok = await page.waitForFunction(() => /provenance|uncertain|incompatible|verified/.test(document.querySelector('.lab__compare')?.textContent || '') || document.querySelectorAll('.lab__list li .small').length >= 2 && [...document.querySelectorAll('.lab__list li .small')].some((e) => /Not supported|No compatible/.test(e.textContent || '')), null, { timeout: 40_000 }).then(() => true).catch(() => false);
    const txt = ok ? await page.locator('.lab').innerText() : 'timeout';
    const m = /Alignment\s*\n?\s*(−?\d+) samples/.exec(txt);
    out[v] = /Not supported/.test(txt) && !m ? 'decoder unavailable' : m ? `${m[1].replace('−', '-')} samples` : 'no result';
  }
  await info.attach(`decode-timing-${browserName}.json`, { body: JSON.stringify(out, null, 2), contentType: 'application/json' });
  console.log(browserName, JSON.stringify(out));
  for (const v of ['opus-128', 'vorbis-q3']) expect(out[v], `${v} in ${browserName}`).toBe('0 samples');
});
