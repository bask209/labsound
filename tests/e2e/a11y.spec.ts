import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const ROUTES = ['/en', '/es', '/en/museum', '/es/museo/fourier', '/en/museum/waves', '/en/museum/digital-microscope', '/es/museo/microscopio-digital', '/en/museum/stereo', '/es/museo/estereo', '/en/museum/lossless', '/es/museo/sin-perdida', '/es/museo/percepcion', '/es/museo/equipos', '/es/museo/ilusion-de-sonoridad', '/es/museo/universo-de-frecuencias',
  '/en/museum/lossy', '/en/museum/dsd', '/es/museo/dsd', '/en/museum/mastering', '/es/museo/masterizacion', '/es/retos/abx', '/en/lab', '/es/calidad-de-audio', '/es/retos', '/en/challenges/guess-the-codec', '/es/retos/memoria-auditiva', '/en/challenges/frequency-hunter', '/es/laboratorio', '/en/my-results', '/es/glosario', '/en/open-science', '/'];

for (const scheme of ['light', 'dark'] as const) {
  for (const route of ROUTES) {
    test(`axe WCAG 2.2 AA: ${route} (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(route);
      for (const island of await page.locator('astro-island[ssr][client="visible"]').all()) {
        // A client:visible island observes its children because its wrapper uses display: contents.
        const trigger = island.locator(':scope > :visible').first();
        if (await trigger.count()) await trigger.scrollIntoViewIfNeeded();
      }
      await page.waitForFunction(() => !document.querySelector('astro-island[ssr][client="load"]'));
      await checkAxe(page);
    });
  }
}

async function checkAxe(page: Page, region?: string) {
  const axe = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
  if (region) axe.include(region);
  const { violations } = await axe.analyze();
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) }))).toEqual([]);
}

test('axe WCAG 2.2 AA during example loading, failure and recovery', async ({ page }) => {
  let fail!: () => void;
  const held = new Promise<void>((resolve) => { fail = resolve; });
  await page.route('**/audio/**/*.flac', async (route) => {
    await held;
    await route.fulfill({ status: 503 });
  });
  await page.goto('/en/lab');
  await page.locator('.wf--examples').click();
  await expect(page.locator('.lab__ex')).toBeVisible();
  await checkAxe(page, '.lab');
  const load = page.locator('.lab__ex .btn--solid');
  await load.click();
  const loading = page.locator('.lab__list .small').filter({ hasText: 'Loading' });
  try {
    await expect(loading.first()).toBeVisible();
    await checkAxe(page, '.lab');
  } finally {
    fail();
  }
  await expect(page.locator('.lab__list')).toContainText('Not supported');
  await checkAxe(page, '.lab');
  await page.unroute('**/audio/**/*.flac');
  await load.click();
  await expect(page.locator('.lab__compare .readouts')).toBeVisible({ timeout: 40_000 });
  await checkAxe(page, '.lab');
});
