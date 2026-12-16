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
  const before = await direct.boundingBox();
  await direct.click();
  await expect(direct).toHaveAttribute('aria-pressed', 'true');
  expect(await direct.boundingBox()).toEqual(before);
  expect(await roomStamp(page, 'exhibit.hardware')).toBeUndefined();
  await software.click();
  await expect(panel.locator('.predict')).toHaveAttribute('data-verdict', 'right');
  await expect(panel.locator('[data-stamped="true"]').filter({ hasText: 'Room stamp earned' })).toHaveCount(1);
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

test('Lossy earns its stamp by playing two encoded bitrates', async ({ page }) => {
  await page.goto('/en/museum/lossy');
  await page.getByRole('button', { name: 'Lower bitrate' }).click();
  const play = page.locator('.lc__play');
  await page.getByRole('radio', { name: /Hear the encoded version/ }).click();
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  // Let the first encoded rendition advance before asking the deck to replace it.
  await page.waitForTimeout(400);
  expect(await roomStamp(page, 'exhibit.lossy')).toBeUndefined();
  await page.getByRole('button', { name: /^Switch to .* kbps$/ }).click();
  await expect(page.locator('.lossy-b-opener .predict')).toHaveAttribute('data-verdict', 'right', { timeout: 20_000 });
  expect(await roomStamp(page, 'exhibit.lossy')).toEqual(expect.any(String));
});

test('Perception practice reveals the notes but does not earn a measurement stamp', async ({ page }) => {
  await page.goto('/en/museum/perception');
  await page.locator('.perception-b-practice').getByRole('button', { name: 'Second', exact: true }).click();
  await page.getByRole('button', { name: 'Try two notes' }).click();
  await expect(page.locator('.perception-b-practice .predict')).toHaveAttribute('data-verdict', 'right');
  expect(await roomStamp(page, 'exhibit.perception')).toBeUndefined();
});

test('Mastering earns its stamp after changing a preset and hearing the new A/B pair', async ({ page }) => {
  await page.goto('/en/museum/mastering');
  const studio = page.locator('.ms');
  const original = studio.locator('.rooms-b-transport button').nth(0);
  const processed = studio.locator('.rooms-b-transport button').nth(1);
  await studio.getByRole('button', { name: 'Over-cooked', exact: true }).click();
  await expect(page.getByTestId('ms-status')).toContainText('same measured loudness', { timeout: 40_000 });
  await original.click();
  await expect(original).toHaveAttribute('aria-pressed', 'true');
  expect(await roomStamp(page, 'exhibit.mastering')).toBeUndefined();
  await processed.click();
  await expect(studio.locator('.predict__reveal')).toContainText('dB in the pair you heard');
  expect(await roomStamp(page, 'exhibit.mastering')).toEqual(expect.any(String));
});
