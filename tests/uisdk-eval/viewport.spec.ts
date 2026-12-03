import { expect, test } from '@playwright/test';

for (const variant of ['d', 'b', 'c']) {
  test(`${variant} maps the real spectrogram and keeps the waveform synchronized`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`/dev/uisdk/${variant}/load`);
    await expect(page.locator('[data-audio-ready="true"]')).toBeVisible();
    const plot = page.getByRole('region', { name: 'Spectrogram viewport' });
    const area = await plot.boundingBox();
    expect(area).not.toBeNull();
    const { x, y, width, height } = area!;
    const state = page.locator('.plot');
    const duration = Number(await state.getAttribute('data-duration'));
    const nyquist = Number(await state.getAttribute('data-nyquist'));
    expect(duration).toBe(12);
    expect(nyquist).toBe(24000);

    await plot.evaluate((el) => {
      for (const type of ['pointermove', 'pointerdown', 'pointerup']) {
        el.addEventListener(type, (event: Event) => {
          const { clientX, clientY } = event as PointerEvent;
          const rect = el.getBoundingClientRect();
          el.setAttribute(`data-test-${type}`, JSON.stringify([
            (clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height,
          ]));
        }, true);
      }
    });
    async function relative(type: string) {
      return JSON.parse((await plot.getAttribute(`data-test-${type}`))!) as [number, number];
    }
    const linear = (y: number) => 24000 * (1 - y);

    await page.mouse.move(x + width / 2, y + height / 2);
    let [px, py] = await relative('pointermove');
    await expect(page.locator('[data-cursor]'))
      .toHaveText(`${(12 * px).toFixed(3)} s · ${(20 ** py * 24000 ** (1 - py)).toFixed(1)} Hz`);
    await page.getByRole('button', { name: 'Log frequency' }).click();
    await page.mouse.move(x + width / 2, y + height / 2);
    [px, py] = await relative('pointermove');
    await expect(page.locator('[data-cursor]')).toHaveText(`${(12 * px).toFixed(3)} s · ${linear(py).toFixed(1)} Hz`);
    await plot.press('=');
    await expect(state).toHaveAttribute('data-zoom', '1.25');
    await expect(page.locator('.time-ruler')).toHaveText('1.200 s6.000 s10.800 s');

    await page.mouse.move(x + width / 2, y + height / 2);
    const timeBeforeWheel = Number((await page.locator('[data-cursor]').textContent())?.split(' ')[0]);
    await page.mouse.wheel(0, -100);
    await expect.poll(async () => Number(await state.getAttribute('data-zoom'))).toBeGreaterThan(1.4);
    await expect.poll(async () => Number((await page.locator('[data-cursor]').textContent())?.split(' ')[0]))
      .toBeCloseTo(timeBeforeWheel, 2);
    const beforePan = Number(await state.getAttribute('data-x'));
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + 24, y + height / 2, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => Number(await state.getAttribute('data-x'))).toBeCloseTo(beforePan + 24, 0);

    await plot.press('0');
    await page.keyboard.down('Shift');
    await page.mouse.move(x + width / 4, y + height / 4);
    await page.mouse.down();
    await page.mouse.move(x + width * 0.75, y + height * 0.75, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    const [fromX, fromY] = await relative('pointerdown');
    const [toX, toY] = await relative('pointerup');
    await expect(page.locator('[data-range]')).toHaveText(
      `${(12 * fromX).toFixed(3)}–${(12 * toX).toFixed(3)} s · ${linear(toY).toFixed(1)}–${linear(fromY).toFixed(1)} Hz`,
    );
    await expect(page.locator('.wave-selection')).toBeVisible();
    expect(errors).toEqual([]);
  });
}
