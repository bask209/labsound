import { test, expect } from '@playwright/test';

for (const [room, canvas] of [
  ['waves', '.if__canvas'],
  ['dsd', '.fz--dsd canvas'],
  ['fourier', '.ff__plot--scrub'],
]) {
  test(`${room}: animation stops off-screen and while the tab is hidden`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 900, height: 360 });
    await page.addInitScript((selector) => {
      const root = () => document.documentElement;
      const stroke = CanvasRenderingContext2D.prototype.stroke;
      CanvasRenderingContext2D.prototype.stroke = function (...args: [] | [Path2D]) {
        if (this.canvas.matches(selector)) {
          root().dataset.roomStrokes = String(Number(root().dataset.roomStrokes ?? 0) + 1);
        }
        return Reflect.apply(stroke, this, args);
      };
    }, canvas);
    await page.goto(`/en/museum/${room}`);
    const target = page.locator(canvas);
    const strokes = () => page.evaluate(() => Number(document.documentElement.dataset.roomStrokes ?? 0));
    const expectMotion = async () => {
      const before = await strokes();
      await expect.poll(strokes).toBeGreaterThan(before + 30);
    };
    const expectStill = async () => {
      await page.waitForTimeout(250);
      const before = await strokes();
      await page.waitForTimeout(250);
      expect(await strokes()).toBe(before);
    };
    await target.scrollIntoViewIfNeeded();
    await expectMotion();
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
    await expect(target).not.toBeInViewport();
    await expectStill();
    await target.scrollIntoViewIfNeeded();
    await expectMotion();
    const visibility = (hidden: boolean) => page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await visibility(true);
    await expectStill();
    await visibility(false);
    await expectMotion();
  });
}

for (const [path, technical, control] of [
  ['/en/museum/waves', '.wr__lambda', '.if input[type=range]'],
  ['/en/museum/frequency-universe', '.sx [data-depth-min="understand"]', '.fu select'],
  ['/en/museum/stereo', '.st__meter', '.st input[type=range]'],
  ['/en/museum/mastering', '.ms__table', '#ms-gain'],
  ['/es/museo/sin-perdida', '.fz__bits', '.ll__orders button'],
  ['/es/museo/dsd', '.dsd [data-depth-min="understand"]', '#dsd-pos'],
]) {
  test(`${path}: Understand reveals technical detail while Explore keeps controls available`, async ({ page }) => {
    await page.goto(path);
    const details = page.locator(technical).first();
    await expect(page.locator(control).first()).toBeVisible({ timeout: 40_000 });
    await expect(details).toBeAttached({ timeout: 40_000 });
    await expect(details).toBeHidden();
    await page.locator('.depth-switch').getByRole('button', { name: path.startsWith('/es') ? 'Comprende' : 'Understand' }).click();
    await expect(details).toBeVisible();
    await expect(page.locator(control).first()).toBeVisible();
  });
}

for (const [path, touch, keys] of [
  ['/en/museum/dsd', /Drag up or down/, /Use Up and Down/],
  ['/es/museo/dsd', /Arrastra hacia arriba o abajo/, /Usa Arriba y Abajo/],
] as const) {
  test(`${path}: keyboard guidance is described and appears on keyboard focus`, async ({ page }) => {
    await page.goto(path);
    const scope = page.locator('.fz--dsd');
    const canvas = scope.locator('canvas');
    const hint = scope.locator('#fmt-dsd-keys');
    await canvas.scrollIntoViewIfNeeded();
    await expect(scope.locator('#fmt-dsd-hint')).toHaveText(touch);
    await expect(hint).toBeHidden();
    await expect(canvas).toHaveAccessibleDescription(keys);
    await page.keyboard.press('Tab');
    await canvas.focus();
    await expect(hint).toBeVisible();
    await expect(hint).toHaveText(keys);
    await scope.locator('button').first().focus();
    await expect(hint).toBeHidden();
  });
}

test('Microscope labels its zoom and reports the samples in view', async ({ page }) => {
  await page.goto('/en/museum/digital-microscope');
  await expect(page.locator('.mic__lens')).toContainText(/Zoom \d+×/);
  const zoom = page.getByRole('slider', { name: 'Zoom', exact: true });
  await zoom.fill('1');
  await expect(page.locator('.mic__zoom output')).toContainText('10 samples in view');
});

for (const [path, control] of [
  ['/en/museum/waves', '.if input[type=range]'],
  ['/en/museum/stereo', '.st input[type=range]'],
  ['/en/museum/fourier', '#ff-f0'],
  ['/en/museum/loudness-illusion', '#ll-gain'],
  ['/en/museum/mastering', '#ms-gain'],
  ['/en/museum/digital-microscope', '.mic__zoom input'],
  ['/es/museo/sin-perdida', '#fmt-bits'],
  ['/es/museo/dsd', '#dsd-zoom'],
]) {
  test(`${path}: room sliders and values fit at 320 px`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 650 });
    await page.goto(path);
    const slider = page.locator(control).first();
    await expect(slider).toBeVisible({ timeout: 40_000 });
    const row = slider.locator('xpath=..');
    await expect(row).toHaveClass(/room-range/);
    const output = row.locator('output');
    await expect(output).toBeVisible();
    await expect(output).toHaveCSS('font-variant-numeric', 'tabular-nums');
    const [rangeBox, outputBox] = await Promise.all([slider.boundingBox(), output.boundingBox()]);
    expect(rangeBox!.height).toBeGreaterThanOrEqual(44);
    expect(rangeBox!.x + rangeBox!.width).toBeLessThanOrEqual(outputBox!.x);
    expect(outputBox!.x + outputBox!.width).toBeLessThanOrEqual(320);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    if (path.endsWith('/waves')) {
      const polarity = page.locator('.if__check');
      expect((await polarity.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(polarity).toHaveCSS('padding-inline-start', '8px');
    }
    if (path.endsWith('/fourier')) {
      await expect(page.locator('.ff__fader input').first()).toHaveCSS('writing-mode', 'vertical-lr');
    }
  });
}
