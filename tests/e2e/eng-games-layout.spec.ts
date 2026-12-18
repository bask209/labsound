import { expect, test } from '@playwright/test';

const screens = [
  { width: 1440, height: 900, theme: 'light', locale: 'en' },
  { width: 1280, height: 800, theme: 'dark', locale: 'en' },
  { width: 390, height: 844, theme: 'light', locale: 'en' },
  { width: 360, height: 780, theme: 'dark', locale: 'es' },
] as const;

const games = [
  ['spot-the-compressed', 'encuentra-la-comprimida'],
  ['guess-the-codec', 'adivina-el-codec'],
  ['frequency-hunter', 'cazador-de-frecuencias'],
  ['audio-memory', 'memoria-auditiva'],
  ['volume-illusion', 'ilusion-de-volumen'],
  ['stereo-detective', 'detective-estereo'],
  ['beyond-cd', 'mas-alla-del-cd'],
  ['codec-detective', 'detective-de-codecs'],
  ['sound-of-the-day', 'sonido-del-dia'],
] as const;

for (const { width, height, theme, locale } of screens) {
  test(`Game layout ${width}×${height} ${theme} ${locale} keeps play above the fold`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    const spanish = locale === 'es';
    const shots = process.env.ENG_GAMES_SHOTS;
    for (const [en, es] of games) {
      await page.goto(spanish ? `/es/retos/${es}` : `/en/challenges/${en}`);
      const game = page.locator('main').locator('.game, .spot').first();
      const start = game.getByRole('button').first();
      await expect(start).toBeEnabled();
      await expect(start).toBeInViewport({ ratio: 1 });
      const button = await start.boundingBox();
      expect(button?.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

      if (shots) await page.screenshot({ path: `${shots}/${width}-${theme}-${en}.png` });
      if (en !== 'spot-the-compressed') continue;

      await start.click();
      const firstPick = game.getByRole('button', { name: spanish ? 'Elegir versión 1' : 'Pick version 1' });
      await expect(firstPick).toBeInViewport({ ratio: 1, timeout: 45_000 });
      await firstPick.click();
      const next = game.getByRole('button', { name: spanish ? 'Siguiente ronda' : 'Next round' });
      await expect(next).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      if (shots) await page.screenshot({ path: `${shots}/${width}-${theme}-spot-reveal.png` });
    }
  });
}
