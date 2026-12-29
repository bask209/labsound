import { expect, test } from '@playwright/test';

test('larger default text: the header collapses before its controls leave the screen', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.enable'); await cdp.send('Page.setFontSizes', { fontSizes: { standard: 24 } });
  await page.setViewportSize({ width: 1200, height: 800 });
  for (const path of ['/en', '/es', '/es/retos']) {
    await page.goto(path);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), 'the setting applies').toBe('24px');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
    await expect(page.locator('.menu-toggle')).toBeInViewport({ ratio: 1 });
  }
});

test('400% zoom: the challenges page does not scroll sideways and the memory pads keep their size', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto('/en/challenges');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.goto('/en/challenges/audio-memory');
  const pad = (await page.locator('.memory__pad').first().boundingBox())!;
  expect(pad.width).toBeGreaterThan(44); expect(pad.height).toBeGreaterThan(44);
});

test('Ear tricks says when an answer can be given, and answers an early press', async ({ page }) => {
  await page.goto('/en/challenges/ear-tricks');
  const card = page.locator('.trick').filter({ has: page.locator('.trick__hint') }).first(), hint = card.locator('.trick__hint');
  const before = await hint.evaluate((element) => element.textContent);
  await card.locator('[data-answer]').first().click({ force: true });
  await expect.poll(() => hint.evaluate((element) => element.textContent)).not.toBe(before);
  await expect(hint).toHaveText('Press play, then answer.');
  await card.getByRole('button', { name: /^Play/ }).first().click();
  await expect(hint).toHaveText('Now choose your answer.', { timeout: 20_000 });
});

test('pages that need ears say where the same ideas can be seen', async ({ page }) => {
  for (const [path, first] of [['/en/challenges', '/en/museum/waves'], ['/es/tu-audicion', '/es/museo/ondas']]) {
    await page.goto(path);
    await expect(page.locator('.no-sound a')).toHaveCount(3);
    await expect(page.locator('.no-sound a').first()).toHaveAttribute('href', first);
  }
});
