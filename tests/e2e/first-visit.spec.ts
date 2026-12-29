import { expect, test } from '@playwright/test';
import { wavPair } from './audio-harness/wav-pair';

test('on a phone, choosing what to do in the Lab brings that panel into view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/lab');
  await page.locator('.wf--files').click();
  await expect(page.locator('.lab__open')).toBeInViewport();
  await expect(page.locator('.lab__drop')).toBeFocused();
});

test('the file summary says whether past compression was checked, and leads to the check', async ({ page }) => {
  await page.goto('/en/lab');
  await page.locator('.wf--files').click();
  await page.locator('.lab input[type=file]').setInputFiles({ name: 'short.wav', mimeType: 'audio/wav', buffer: wavPair(3)[0] });
  const verdict = page.getByTestId('file-verdict');
  await expect(verdict).toContainText('at least 4 s', { timeout: 30_000 });
  await page.locator('.lab input[type=file]').setInputFiles({ name: 'long.wav', mimeType: 'audio/wav', buffer: wavPair(6)[0] });
  await expect(verdict).toContainText('has not been checked', { timeout: 30_000 });
  await verdict.getByRole('button', { name: 'Check it' }).click();
  await expect(page.locator('#prov-title')).toBeFocused();
  await page.getByRole('button', { name: 'Check for signs of past lossy encoding' }).click();
  await expect(page.getByTestId('prov-verdict')).toBeVisible({ timeout: 60_000 });
  await expect(verdict).not.toContainText('has not been checked');
});

test('My Results starts with one next step', async ({ page }) => {
  await page.goto('/en');
  await page.evaluate(() => localStorage.setItem('labsound.practice', JSON.stringify({ v: 1, runs: [{ game: 'spot', score: 2, total: 3, at: new Date().toISOString() }] })));
  await page.goto('/en/my-results');
  await expect(page.locator('.ears__next')).toHaveText('Next: take a blind test');
  await expect(page.locator('.ears__next')).toHaveAttribute('href', '/en/challenges/abx');
});

test('the blind test: letter shortcuts can be turned off, and stay off', async ({ page }) => {
  await page.goto('/en/challenges/abx');
  await page.getByRole('button', { name: 'Load and check' }).click();
  const checks = page.locator('.abx__checks input');
  await expect(checks.first()).toBeVisible({ timeout: 30_000 });
  for (const check of await checks.all()) await check.check();
  await page.getByRole('button', { name: 'Begin' }).click();
  const padA = page.locator('.abx-pad--a');
  await expect(padA).toBeVisible();
  await page.getByLabel('Keyboard shortcuts').uncheck();
  await page.locator('#abx-h').focus();
  await page.keyboard.press('a');
  await page.waitForTimeout(400);
  await expect(padA).toHaveAttribute('aria-pressed', 'false');
  await expect(padA).not.toHaveAttribute('aria-keyshortcuts');
  await page.getByLabel('Keyboard shortcuts').check();
  await page.locator('#abx-h').focus();
  await page.keyboard.press('a');
  await expect(padA).toHaveAttribute('aria-pressed', 'true');
});

test('Audio Quality: the map of file sizes fills its column', async ({ page }) => {
  await page.goto('/en/audio-quality');
  const table = page.locator('.fm__table'), map = page.locator('.fm__map');
  await table.scrollIntoViewIfNeeded();
  await expect(map).toBeAttached();
  expect((await map.boundingBox())!.width).toBeGreaterThan(600);
});
