import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/** Share of canvas pixels that are clearly yellow: the colour of what changed. */
const yellow = (page: Page) => page.locator('.reveal canvas').evaluate((canvas: HTMLCanvasElement) => {
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  let n = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] > 150 && data[i + 1] > 130 && data[i + 2] < 130) n++;
  return n / (data.length / 4);
});
const axe = async (page: Page) => expect((await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => v.id)).toEqual([]);

test('Spot: the answer shows what changed, plays it alone, and the run is marked', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/challenges/spot-the-compressed');
  await page.getByRole('button', { name: 'Play 3 pairs' }).click();
  await page.getByRole('button', { name: 'Pick version 1' }).click({ timeout: 45_000 });
  await expect(page.getByRole('img', { name: /relative to it/ })).toBeVisible();
  await expect(page.locator('.game__pips [data-mark="hit"], .game__pips [data-mark="miss"]')).toHaveCount(1);
  await expect(page.locator('.game__pips [data-mark="open"]')).toHaveCount(2);
  await expect(page.getByText(/^[01] of 1 right so far$/)).toBeAttached();
  const difference = page.getByRole('button', { name: 'Hear only the difference' });
  await difference.click();
  await expect(difference).toHaveAttribute('aria-pressed', 'true');
  // Going back to a version takes over from the difference: one sound at a time.
  await page.getByRole('button', { name: 'Play version 1' }).click();
  await expect(difference).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Play version 1' })).toHaveAttribute('aria-pressed', 'true');
  await axe(page);
  await page.getByRole('button', { name: 'Next round' }).click();
  await expect(page.getByText('Round 2 of 3')).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('.reveal')).toHaveCount(0);
});

test('Stereo detective: both maps are drawn and the altered one is yellow', async ({ page }) => {
  await page.goto('/es/retos/detective-estereo');
  await page.getByRole('button', { name: 'Empezar cuatro casos' }).click();
  await page.getByRole('button', { name: 'La versión 1 fue alterada' }).click({ timeout: 45_000 });
  await page.getByRole('button', { name: 'Convertida a mono' }).click();
  const altered = Number((await page.locator('.reveal canvas').getAttribute('aria-label'))!.match(/alterada es la (\d)/)![1]);
  const [left, right] = await page.locator('.reveal canvas').evaluate((canvas: HTMLCanvasElement) => {
    const g = canvas.getContext('2d')!, side = canvas.height;
    return [0, canvas.width - side].map((x) => { const { data } = g.getImageData(x, 0, side, side); let n = 0; for (let i = 0; i < data.length; i += 4) if (data[i] > 130 && data[i + 1] > 110 && data[i + 2] < 100) n++; return n; });
  });
  expect(altered === 1 ? left : right).toBeGreaterThan(50);
  expect(altered === 1 ? right : left).toBe(0);
  await axe(page);
});

test('the hi-res guide plays its game in place, and the raised difference can be heard', async ({ page }) => {
  await page.goto('/en/guides/hi-res-vs-cd');
  const start = page.getByRole('button', { name: 'Start five rounds' });
  await start.scrollIntoViewIfNeeded();
  await start.click();
  await page.getByRole('button', { name: 'Version 2 is the CD' }).click({ timeout: 45_000 });
  await expect(page.getByRole('img', { name: /drawn \d+ dB stronger/ })).toBeVisible();
  expect(await yellow(page)).toBeGreaterThan(0.001);
  const hear = page.getByRole('button', { name: /Hear the difference \(\+\d+ dB\)/ });
  await hear.click();
  await expect(hear).toHaveAttribute('aria-pressed', 'true');
  await axe(page);
});

test('guides: no sideways scrolling on small phones, sources and links present', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ['/en/guides', '/en/guides/hi-res-vs-cd', '/es/guias/que-son-los-lufs', '/es/guias/flac-falso', '/en/guides/flac-vs-mp3']) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBe(320);
  }
  await page.goto('/en/guides/what-is-lufs');
  await expect(page.getByRole('heading', { name: 'Where these figures come from' })).toBeVisible();
  await page.goto('/en/museum/loudness-illusion');
  await expect(page.getByRole('link', { name: /What is LUFS/ })).toHaveAttribute('href', '/en/guides/what-is-lufs');
});
