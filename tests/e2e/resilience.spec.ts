import { expect, test } from '@playwright/test';

test('a part of the page that cannot load says so instead of leaving dead buttons', async ({ page }) => {
  await page.route(/\/_assets\/AbxTest[^/]*\.js/, (route) => route.fulfill({ status: 404, contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto('/en/challenges/abx');
  const note = page.locator('#part-missing');
  await expect(note).toBeVisible();
  await expect(note).toContainText('Part of this page did not load');
  await page.unrouteAll();
  await Promise.all([page.waitForEvent('load'), note.getByRole('button', { name: 'Reload the page' }).click()]);
  await expect(page.getByRole('button', { name: 'Load and check' })).toBeEnabled();
  await expect(note).toBeHidden();
});

test('a lost connection in the blind test is named as one, and trying again works', async ({ page }) => {
  await page.goto('/en/challenges/abx');
  const start = page.getByRole('button', { name: 'Load and check' });
  await expect(start).toBeEnabled();
  await page.route('**/audio/**/*.{flac,mp3,m4a,opus}*', (route) => route.abort('internetdisconnected'));
  await start.click();
  await expect(page.locator('.abx [role=alert]')).toContainText('The connection was lost');
  await page.unrouteAll();
  await start.click();
  await expect(page.locator('.abx__checks')).toBeVisible({ timeout: 30_000 });
});

test('a recording that never arrives becomes an error with a retry', async ({ page }) => {
  test.setTimeout(90_000);
  await page.route('**/audio/**/*.{flac,mp3,m4a,opus}*', () => { /* never answered */ });
  await page.goto('/en/museum/lossy');
  await expect(page.locator('main')).toContainText('The connection was lost', { timeout: 40_000 });
  await expect(page.locator('main').getByRole('button', { name: /try again|retry/i }).first()).toBeEnabled();
});

test('Spot the compressed: a version played while muted must be heard before an answer counts', async ({ page }) => {
  await page.goto('/en/challenges/spot-the-compressed');
  await page.locator('.spot__start .btn--solid').click();
  const pads = page.locator('.spot__pad'), answers = page.locator('.spot__side .btn');
  await expect(pads.first()).toBeEnabled({ timeout: 30_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('labsound:volume', { detail: -60 })));
  await pads.first().click();
  await expect(page.locator('.spot')).toContainText('Sound is muted');
  await expect(answers.first()).toHaveAttribute('aria-disabled', 'true');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('labsound:volume', { detail: -18 })));
  await expect(answers.first()).toHaveAttribute('aria-disabled', 'true');
  await pads.first().click();
  await expect(answers.first()).toHaveAttribute('aria-disabled', 'false');
});
