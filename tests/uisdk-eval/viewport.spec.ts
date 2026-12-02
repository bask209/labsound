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

    await page.mouse.move(x + width / 2, y + height / 2);
    await expect(page.locator('[data-cursor]')).toHaveText('6.000 s · 692.8 Hz');
    await page.getByRole('button', { name: 'Log frequency' }).click();
    await page.mouse.move(x + width / 2, y + height / 2);
    await expect(page.locator('[data-cursor]')).toHaveText('6.000 s · 12000.0 Hz');
    await plot.press('=');
    await expect(state).toHaveAttribute('data-zoom', '1.25');
    await expect(page.locator('.time-ruler')).toHaveText('1.200 s6.000 s10.800 s');

    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.wheel(0, -100);
    await expect.poll(async () => Number(await state.getAttribute('data-zoom'))).toBeGreaterThan(1.4);
    await expect.poll(async () => Number((await page.locator('[data-cursor]').textContent())?.split(' ')[0]))
      .toBeCloseTo(6, 2);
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
    await expect(page.locator('[data-range]')).toHaveText('3.000–9.000 s · 6000.0–18000.0 Hz');
    await expect(page.locator('.wave-selection')).toBeVisible();
    expect(errors).toEqual([]);
  });
}
