import { test, expect } from '@playwright/test';

/** fixPlay lane: QuickCompare never blocks the main thread; hub order; end cards; results; mute label. */
const watchLongTasks = () => {
  (window as unknown as { __long: number[] }).__long = [];
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) (window as unknown as { __long: number[] }).__long.push(e.duration); }).observe({ entryTypes: ['longtask'] });
  } catch { /* unsupported */ }
};

for (const path of ['/en', '/en/challenges']) {
  test(`QuickCompare on ${path}: no long task over 200 ms, first sound within 1.5 s of a cold press`, async ({ page }) => {
    await page.addInitScript(watchLongTasks);
    await page.goto(path);
    const qc = page.locator('[data-qc]');
    await qc.scrollIntoViewIfNeeded();
    const t0 = Date.now();
    await page.locator('[data-qc-play=A]').click();
    await expect(page.locator('[data-qc-play=A]')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    const firstSound = Date.now() - t0;
    await page.waitForTimeout(500);
    const long = await page.evaluate(() => (window as unknown as { __long: number[] }).__long);
    console.log(path, 'first sound ms', firstSound, 'long tasks', JSON.stringify(long));
    expect(Math.max(0, ...long)).toBeLessThan(200);
    expect(firstSound).toBeLessThan(1500);
  });
}

test('hub: Sound of the day and the quick games come before the quick demo', async ({ page }) => {
  await page.goto('/en/challenges');
  const daily = await page.locator('.games a[href$="sound-of-the-day"]').boundingBox();
  const demo = await page.locator('[data-qc]').boundingBox();
  expect(daily!.y).toBeLessThan(demo!.y);
  const first = await page.locator('main h2, main section h2').first().textContent();
  expect(first).toContain('Quick games');
});

test('QuickCompare reveal: the 1-minute game is the primary next step, ABX a secondary link; Spanish copy', async ({ page }) => {
  for (const [lang, spot, abx] of [['en', '/en/challenges/spot-the-compressed', 'blind test'], ['es', '/es/retos/encuentra-la-comprimida', 'prueba a ciegas']] as const) {
    await page.goto(`/${lang}`);
    const qc = page.locator('[data-qc]');
    await qc.scrollIntoViewIfNeeded();
    await page.locator('[data-qc-play=A]').click();
    await expect(page.locator('[data-qc-play=A]')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    await page.locator('[data-qc-play=B]').click();
    await qc.locator('[data-qc-guess=A]').click();
    const reveal = qc.locator('[data-qc-reveal]');
    await expect(reveal.locator('[data-qc-spot]')).toHaveAttribute('href', spot);
    await expect(reveal.locator('[data-qc-spot]')).toHaveClass(/btn--lemon/);
    await expect(reveal.locator('[data-qc-abx]')).toContainText(abx);
    await expect(reveal).not.toContainText('Prueba la prueba');
  }
});
