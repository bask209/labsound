import { test, expect } from '@playwright/test';

// Owner decision 2026-12-16: "/" opens the English home page, with a clear language switch in the header.
test('the root opens the English home page, not a language chooser', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const sw = page.locator('[data-lang-switch]');
  await expect(sw).toBeVisible();
  await expect(sw).toContainText('Español');
  await expect(sw).toHaveAttribute('href', '/es');
});

test('a visitor who chose Spanish before returns to the Spanish home page', async ({ page }) => {
  await page.goto('/en');
  await page.locator('[data-lang-switch]').click();
  await expect(page).toHaveURL(/\/es$/);
  await expect(page.locator('[data-lang-switch]')).toContainText('English');
  await page.goto('/');
  await expect(page).toHaveURL(/\/es$/);
});

test('on a narrow phone the switch stays visible as a globe and language code', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 375, height: 760 } });
  await page.goto('/en');
  const sw = page.locator('[data-lang-switch]');
  await expect(sw).toBeVisible();
  await expect(sw.locator('.lang__code')).toBeVisible();
  await expect(sw.locator('.lang__name')).toBeHidden();
  const box = (await sw.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  await page.close();
});
