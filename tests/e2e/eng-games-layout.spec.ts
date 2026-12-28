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

test('related games wrap in hub order below the stage and never rise towards the player', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/challenges/codec-detective');
  const strip = page.getByRole('region', { name: 'More quick games' });
  const links = strip.getByRole('link');
  await expect(links).toHaveCount(4);
  await expect(links.nth(0)).toHaveAttribute('href', '/en/challenges/sound-of-the-day');
  await expect(links.nth(1)).toHaveAttribute('href', '/en/challenges/spot-the-compressed');
  await expect(links.nth(2)).toHaveAttribute('href', '/en/challenges/frequency-hunter');
  await expect(links.nth(3)).toHaveAttribute('href', '/en/challenges/guess-the-codec');
  const [first, second, third] = await Promise.all([0, 1, 2].map((i) => links.nth(i).boundingBox()));
  expect(first!.y).toBe(second!.y);
  expect(third!.y).toBeGreaterThan(first!.y);
  const top = () => strip.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const before = await top();
  await page.getByRole('button', { name: 'Open five cases' }).click();
  await expect(page.getByText('Case 1 of 5', { exact: false }).first()).toBeVisible();
  expect(await top()).toBeGreaterThanOrEqual(before - 1);
});

test('a game never scrolls inside its own card', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/es/retos/memoria-auditiva', '/en/challenges/codec-detective', '/es/retos/sonido-del-dia']) {
    await page.goto(path);
    await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
    const inner = await page.locator('.gstage').evaluate((stage) => [stage, ...stage.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).map((e) => e.className));
    expect(inner, path).toEqual([]);
  }
});

test('the decorative game illustration pauses offscreen and respects reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/challenges/frequency-hunter');
  const picture = page.locator('[data-illustration]');
  await expect(picture).toHaveAttribute('aria-hidden', 'true');
  const wave = picture.locator('.wave');
  await expect(wave).toHaveCSS('animation-play-state', 'running');
  await page.locator('.gstage-more').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(wave).toHaveCSS('animation-play-state', 'paused');
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(wave).toHaveCSS('animation-play-state', 'running');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(wave).toHaveCSS('animation-name', 'none');
});

test('the hub fits two tiles after the full-width daily card on phones', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/es/retos');
  const cards = page.locator('.games--quick a');
  const [daily, spot, pitch] = await Promise.all([0, 1, 2].map((i) => cards.nth(i).boundingBox()));
  expect(daily!.height).toBeGreaterThanOrEqual(150);
  expect(spot!.height).toBeGreaterThanOrEqual(150);
  expect(spot!.y).toBe(pitch!.y);
  expect(daily!.width).toBeGreaterThan(spot!.width * 2);
  await expect(cards.nth(1).locator('.games__short')).toBeVisible();
  await expect(cards.nth(1).locator('.games__learn')).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(cards.nth(1).locator('.games__body')).toBeInViewport({ ratio: 1 });
  await expect(cards.nth(1).locator('.games__learn')).toBeVisible();
});

test('small game instructions are at least 14 pixels on phones', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/challenges/beyond-cd');
  const note = page.locator('.gstage__play .note').first();
  expect(parseFloat(await note.evaluate((el) => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);
});
