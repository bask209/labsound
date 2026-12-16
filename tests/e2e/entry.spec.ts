import { test, expect } from '@playwright/test';

// Owner decision 2026-12-16: "/" opens the English home page, with a clear language switch in the header.
test('the root opens the English home page, not a language chooser', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const sw = page.locator('[data-lang-switch]');
  await expect(sw).toBeVisible();
  await expect(sw).toContainText('Español');
  await expect(sw).toHaveAttribute('href', '/es');
});

test('a visitor who chose Spanish before returns to the Spanish home page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/en');
  await page.locator('[data-lang-switch]').click();
  await expect(page).toHaveURL(/\/es$/);
  await expect(page.locator('[data-lang-switch]')).toContainText('English');
  await page.goto('/');
  await expect(page).toHaveURL(/\/es$/);
});

test('below 1280 px the switch stays visible as a globe and language code', async ({ browser }) => {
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

test('the header never pushes the page wider than the window, in either language', async ({ page }) => {
  // Main overflowed at 600–680 px and (Spanish) 1100–1180 px before the menu breakpoints moved.
  const bad: string[] = [];
  for (const path of ['/en', '/es']) {
    for (const width of [320, 380, 420, 560, 600, 640, 680, 720, 768, 1024, 1120, 1160, 1199, 1200, 1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(path);
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
      if (scroll > width) bad.push(`${path}@${width}: ${scroll}`);
    }
  }
  expect(bad).toEqual([]);
});
