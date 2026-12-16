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
