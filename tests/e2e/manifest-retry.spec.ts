import { test, expect, type Page } from '@playwright/test';

const ROOMS = [
  ['lossy', '/en/museum/lossy'],
  ['lossless', '/en/museum/lossless'],
  ['stereo', '/en/museum/stereo'],
  ['frequency-universe', '/en/museum/frequency-universe'],
  ['loudness-illusion', '/en/museum/loudness-illusion'],
  ['mastering', '/en/museum/mastering'],
  ['hardware', '/en/museum/hardware'],
  ['abx', '/en/challenges/abx'],
] as const;

async function recordingsCount(page: Page) {
  return page.locator('main select').first().locator('option').count();
}

for (const [name, url] of ROOMS) {
  test(`${name}: a lost list of recordings says so and Retry recovers`, async ({ page }) => {
    let requests = 0;
    await page.route('**/audio/manifest.json', (route) => { requests++; return route.abort('connectionfailed'); });
    await page.goto(url);
    const alert = page.getByRole('alert').filter({ hasText: 'The connection was lost' }).first();
    await alert.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await expect(alert).toBeVisible();
    if (name === 'loudness-illusion') {
      const start = page.locator('.ld__exp .rooms-b-transport button');
      await expect(start).toHaveText('Start');
      await expect(start).toBeDisabled();
    }
    await expect(page.getByText('Something went wrong inside LabSound')).toHaveCount(0);
    const retry = page.getByRole('button', { name: 'Try again' }).first();
    await expect(retry).toBeVisible();
    await page.unroute('**/audio/manifest.json');
    await retry.click();
    await expect(page.getByRole('alert').filter({ hasText: 'The connection was lost' })).toHaveCount(0);
    await expect.poll(() => recordingsCount(page)).toBeGreaterThan(1);
    if (name === 'abx') await expect(page.getByRole('button', { name: /^Start/ }).first()).toBeEnabled();
    expect(requests).toBeLessThan(3);
    await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(false);
  });
}

test('dsd: a lost list or file offers Try loading again, and it recovers', async ({ page }) => {
  await page.route('**/audio/manifest.json', (route) => route.abort('connectionfailed'));
  await page.goto('/en/museum/dsd');
  const alert = page.getByRole('alert').filter({ hasText: 'The connection was lost' });
  await expect(alert.first()).toBeVisible();
  await page.unroute('**/audio/manifest.json');
  await page.getByRole('button', { name: 'Try loading again' }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Play the converted DSD/i }).first()).toBeEnabled({ timeout: 30000 });
});

test('es: Spanish wording on the lossless room', async ({ page }) => {
  await page.route('**/audio/manifest.json', (route) => route.abort('connectionfailed'));
  await page.goto('/es/museo/sin-perdida');
  await expect(page.getByRole('alert').filter({ hasText: 'Se perdió la conexión' }).first()).toBeVisible();
  await page.unroute('**/audio/manifest.json');
  await page.getByRole('button', { name: 'Reintentar' }).first().click();
  await expect.poll(() => recordingsCount(page)).toBeGreaterThan(1);
});
