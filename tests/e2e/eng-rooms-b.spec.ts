import { test, expect, type Page } from '@playwright/test';

const rooms = [
  ['lossy', 'con-perdida', '.lc__play'],
  ['dsd', 'dsd', '.dsd-b-listen .rooms-b-transport button'],
  ['loudness-illusion', 'ilusion-de-sonoridad', '.ld__exp .rooms-b-transport button'],
  ['hardware', 'equipos', '.dv .rooms-b-transport button'],
  ['perception', 'percepcion', '.perception-b-practice .rooms-b-transport button'],
  ['mastering', 'masterizacion', '.ms .rooms-b-transport button'],
] as const;

const openings = [
  { width: 1440, height: 900, locale: 'en', theme: 'light' },
  { width: 1280, height: 800, locale: 'es', theme: 'dark' },
  { width: 390, height: 844, locale: 'es', theme: 'light' },
  { width: 360, height: 780, locale: 'en', theme: 'dark' },
] as const;

for (const [en, es, play] of rooms) {
  test(`${en} opens with the experiment in view at each size`, async ({ page }) => {
    for (const { width, height, locale, theme } of openings) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto(locale === 'en' ? `/en/museum/${en}` : `/es/museo/${es}`);
      await expect(page.locator('.rooms-b-stage .predict__q').first()).toBeInViewport({ ratio: 1 });
      const opener = page.locator(play).first();
      await expect(opener).toBeInViewport({ ratio: 1 });
      await expect(opener).toBeEnabled({ timeout: 20_000 });
      expect((await opener.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      if (process.env.ENG_ROOM_SHOTS) {
        await page.screenshot({ path: `${process.env.ENG_ROOM_SHOTS}/${en}-${width}-${theme}-${locale}.png` });
      }
    }
  });
}

function roomStamp(page: Page, id: string) {
  return page.evaluate((id) => JSON.parse(localStorage.getItem('labsound.progress') ?? '{}').stamps?.[id], id);
}

test('Hardware earns its stamp after hearing both paths and keeps the transport in place', async ({ page }) => {
  await page.goto('/en/museum/hardware');
  const panel = page.locator('.dv');
  const [direct, software] = [panel.locator('.rooms-b-transport button').nth(0), panel.locator('.rooms-b-transport button').nth(1)];
  await panel.getByRole('button', { name: 'In software', exact: true }).click();
  await expect(direct).toBeEnabled(); // a click that has to wait may scroll the page
  const before = await direct.boundingBox();
  await direct.click();
  await expect(direct).toHaveAttribute('aria-pressed', 'true');
  expect(await direct.boundingBox()).toEqual(before);
  expect(await roomStamp(page, 'exhibit.hardware')).toBeUndefined();
  await software.click();
  await expect(panel.locator('.predict')).toHaveAttribute('data-verdict', 'right');
  await expect(panel.getByText('Room stamp earned')).toHaveCount(0); // the global toast is the only stamp moment
  const earned = await roomStamp(page, 'exhibit.hardware');
  expect(earned).toEqual(expect.any(String));
  await page.reload();
  await direct.click();
  await expect(direct).toHaveAttribute('aria-pressed', 'true');
  await software.click();
  await expect(panel.locator('.predict__reveal')).toBeVisible();
  await expect(panel.getByText('Room stamp earned')).toHaveCount(0);
  expect(await roomStamp(page, 'exhibit.hardware')).toBe(earned);
});

test('Lossy waits to reveal the comparison when the encoded version is played first', async ({ page }) => {
  await page.goto('/en/museum/lossy');
  await expect(page.getByTestId('lossy-full')).toBeAttached({ timeout: 45_000 });
  const play = page.locator('.lc__play');
  const reveal = page.locator('.lossy-b-opener .predict__reveal');
  await page.getByRole('radio', { name: /Hear the encoded version/ }).click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(400);
  await expect(reveal).toHaveCount(0);
  await page.getByRole('radio', { name: /Hear the master/ }).click();
  await expect(reveal).toContainText('changed most', { timeout: 20_000 });
});

test('Lossy earns its stamp by playing two encoded bitrates', async ({ page }) => {
  await page.goto('/en/museum/lossy');
  await page.getByRole('button', { name: 'In the high shimmer' }).click();
  const play = page.locator('.lc__play');
  await expect(play).toBeEnabled({ timeout: 30_000 });
  // Tapping a version while stopped plays it.
  await page.getByRole('radio', { name: /Hear the encoded version/ }).click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  // Let the first encoded rendition advance before asking the deck to replace it.
  await page.waitForTimeout(400);
  expect(await roomStamp(page, 'exhibit.lossy')).toBeUndefined();
  // Hearing the original too reveals what the encoder changed most.
  await page.getByRole('radio', { name: /Hear the master/ }).click();
  await expect(page.locator('.lossy-b-opener .predict__reveal')).toContainText('changed most', { timeout: 20_000 });
  await page.getByRole('button', { name: /^Switch to MP3 (?:VBR V2|320 kbps CBR)$/ }).click();
  await page.getByRole('radio', { name: /Hear the encoded version/ }).click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => roomStamp(page, 'exhibit.lossy'), { timeout: 30_000 }).toEqual(expect.any(String));
  await expect(page.locator('.lossy-b-opener .rooms-b-status')).not.toContainText('Room stamp earned');
});

test('Mastering earns its stamp after changing a preset and hearing the new A/B pair', async ({ page }) => {
  await page.goto('/en/museum/mastering');
  const studio = page.locator('.ms');
  const original = studio.locator('.rooms-b-transport button').nth(0);
  const processed = studio.locator('.rooms-b-transport button').nth(1);
  await studio.locator('.predict__opt').first().click();
  await expect(studio.locator('.predict__hint')).toContainText(/original.*your master.*Over-cooked/i);
  await expect(studio.locator('.predict__reveal')).toHaveCount(0);
  await studio.getByRole('button', { name: 'Over-cooked', exact: true }).click();
  await expect(page.getByTestId('ms-status')).toContainText('same measured loudness', { timeout: 40_000 });
  await original.click();
  await expect(original).toHaveAttribute('aria-pressed', 'true');
  expect(await roomStamp(page, 'exhibit.mastering')).toBeUndefined();
  await expect(studio.locator('.predict__reveal')).toHaveCount(0);
  await processed.click();
  await expect(studio.locator('.predict__reveal')).toContainText('dB over the whole recording');
  expect(await roomStamp(page, 'exhibit.mastering')).toEqual(expect.any(String));
});

for (const { room, visual, count } of [
  { room: 'hardware', visual: '.dv__bit-picture', count: 1 },
  { room: 'loudness-illusion', visual: '.loudness-b-framing .loudness-b-pairs span', count: 12 },
  { room: 'lossy', visual: '.lossy-b-sizes meter', count: 2 },
  { room: 'perception', visual: '.perception-b-notes span', count: 2 },
  { room: 'mastering', visual: '.ms__waves canvas', count: 2 },
]) {
  test(`${room} gives its opening graphic room on desktop`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/en/museum/${room}`);
    const visuals = page.locator(visual);
    await expect(visuals).toHaveCount(count);
    for (const item of await visuals.all()) await expect(item).toBeInViewport({ ratio: 1 });
    const box = (await visuals.first().boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(room === 'mastering' ? 110 : 80);
    if (room === 'mastering') {
      const master = (await visuals.last().boundingBox())!;
      expect(box.width).toBeGreaterThan(700);
      expect(master.width).toBe(box.width);
      expect(master.height).toBe(box.height);
      await expect(page.locator('.ms .rooms-b-transport button').first()).toBeEnabled();
      const changed = await visuals.first().evaluate((canvas: HTMLCanvasElement) => {
        const light = canvas.toDataURL();
        document.documentElement.dataset.theme = 'dark';
        window.dispatchEvent(new CustomEvent('labsound:theme'));
        return canvas.toDataURL() !== light;
      });
      expect(changed).toBe(true);
    }
  });
}

test('DSD shows changes in the measured pulse density during playback', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/en/museum/dsd');
  const trace = page.locator('.dsd-b-density-trace');
  await expect(trace).toHaveAttribute('d', /^M.+L/);
  const initial = await trace.getAttribute('d');
  const play = page.getByRole('button', { name: 'Play the converted DSD', exact: true });
  await play.click();
  await expect(trace).not.toHaveAttribute('d', initial!);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(100);
  const still = await trace.getAttribute('d');
  await page.waitForTimeout(200);
  await expect(trace).toHaveAttribute('d', still!);
});

test('desktop room explanations and helpers are readable', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/en/museum/hardware');
  const helperSize = await page.locator('.dv .predict__hint').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(helperSize).toBeGreaterThanOrEqual(14);
  const explanation = await page.locator('.rooms-b-desktop-explanation').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(explanation).toBeGreaterThanOrEqual(16);
  expect(explanation).toBeLessThanOrEqual(17);
});
