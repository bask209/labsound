import { expect, test, type Locator } from '@playwright/test';

test.skip(({ isMobile, browserName }) => !isMobile || browserName !== 'chromium', 'Uses Chromium touch emulation.');

async function point(locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  const rect = (await locator.boundingBox())!;
  return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
}

for (const variant of ['d', 'b', 'c']) {
  test(`${variant} resizes, pinches and selects a region with touch`, async ({ page, context }) => {
    await page.goto(`/dev/uisdk/${variant}/load`);
    await expect(page.locator('[data-audio-ready="true"]')).toBeVisible();
    const cdp = await context.newCDPSession(page);
    const left = page.getByRole('separator', { name: 'Library files' });
    const split = await point(left);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [split] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...split, x: split.x + 25 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(left).toHaveAttribute('aria-valuenow', '221');

    const surface = page.getByRole('region', { name: 'Spectrogram viewport' });
    const center = await point(surface);
    const pinch = (offset: number) => [
      { x: center.x - offset, y: center.y, id: 0 },
      { x: center.x + offset, y: center.y, id: 1 },
    ];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pinch(30) });
    for (const offset of [40, 50, 60]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pinch(offset) });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(async () => Number(await page.locator('.plot').getAttribute('data-zoom'))).toBeCloseTo(2, 1);

    await page.getByRole('button', { name: 'Select region' }).tap();
    const start = await point(surface);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + 40, y: start.y + 20 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.wave-selection')).toBeVisible();
    await expect(page.locator('[data-range]')).toHaveText(/s · .*–.* Hz/);

  });

  if (variant !== 'd') {
    test(`${variant} taps a playback device option`, async ({ page }) => {
      await page.goto(`/dev/uisdk/${variant}/load`);
      await expect(page.locator('[data-audio-ready="true"]')).toBeVisible();
      const device = page.getByRole('combobox', { name: 'Playback device (mock)' });
      await device.scrollIntoViewIfNeeded();
      await device.tap();
      await expect(device).toHaveAttribute('aria-expanded', 'true');
      await page.getByRole('option', { name: 'USB headphones' }).tap();
      await expect(page.locator('[data-device]')).toHaveAttribute('data-device', 'usb');
    });
  }
}
