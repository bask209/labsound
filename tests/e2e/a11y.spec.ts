import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { wavPair } from './audio-harness/wav-pair';

const ROUTES = ['/en', '/es', '/en/museum', '/es/museo/fourier', '/en/museum/waves', '/en/museum/digital-microscope', '/es/museo/microscopio-digital', '/en/museum/stereo', '/es/museo/estereo', '/en/museum/lossless', '/es/museo/sin-perdida', '/es/museo/percepcion', '/es/museo/equipos', '/es/museo/ilusion-de-sonoridad', '/es/museo/universo-de-frecuencias',
  '/en/museum/lossy', '/en/museum/dsd', '/es/museo/dsd', '/en/museum/mastering', '/es/museo/masterizacion', '/es/retos/abx', '/en/lab', '/es/calidad-de-audio', '/es/retos', '/en/challenges/ear-tricks', '/en/headphone-speaker-test', '/es/prueba-audifonos-altavoces', '/en/your-hearing', '/en/challenges/guess-the-codec', '/es/retos/memoria-auditiva', '/en/challenges/frequency-hunter', '/es/laboratorio', '/en/my-results', '/es/glosario', '/en/open-science', '/en/for-teachers', '/es/para-docentes', '/en/guides', '/en/guides/hi-res-vs-cd', '/es/guias/que-son-los-lufs', '/en/guides/fake-flac', '/es/guias/flac-vs-mp3', '/'];

for (const scheme of ['light', 'dark'] as const) {
  for (const route of ROUTES) {
    test(`axe WCAG 2.2 AA: ${route} (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(route);
      for (const island of await page.locator('astro-island[client="visible"]').all()) {
        // A client:visible island observes its children because its wrapper uses display: contents.
        const trigger = island.locator(':scope > :visible').first();
        if (await trigger.count()) await trigger.scrollIntoViewIfNeeded();
      }
      await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'), null, { timeout: 15_000 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await checkAxe(page);
    });
  }
}

async function checkAxe(page: Page, region?: string) {
  const axe = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
  if (region) axe.include(region);
  // Let colour transitions finish (theme switch, hydration of pressed buttons) so contrast is judged on final colours.
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((animation) => animation instanceof CSSTransition).map((animation) => animation.finished.catch(() => undefined))));
  const { violations } = await axe.analyze();
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) }))).toEqual([]);
}

test('axe WCAG 2.2 AA with examples opened, loading and failed', async ({ page }) => {
  let fail!: () => void;
  const held = new Promise<void>((resolve) => { fail = resolve; });
  await page.route(/\/audio\/[^/]+\/[^/]+\.(?:flac|mp3)(?:\?|$)/, async (route) => {
    await held;
    await route.fulfill({ status: 503 });
  });
  await page.goto('/en/lab');
  await page.locator('.wf--examples').click();
  await expect(page.locator('.lab__ex')).toBeVisible();
  await checkAxe(page, '.lab');
  const load = page.locator('.lab__ex .btn--solid');
  await load.click();
  const loading = page.locator('.lab__list .small').filter({ hasText: 'Step 1 of 3' });
  try {
    await expect(loading.first()).toBeVisible();
    await checkAxe(page, '.lab');
  } finally {
    fail();
  }
  await expect(page.locator('.lab__list')).toContainText('Not supported');
  await checkAxe(page, '.lab');
});

test('axe WCAG 2.2 AA with a completed Lab comparison', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('labsound.gpu-display', 'cpu'));
  await page.goto('/en/lab');
  await page.locator('.wf--files').click();
  const [a, b] = wavPair();
  await page.locator('.lab input[type=file]').setInputFiles([
    { name: 'reference.wav', mimeType: 'audio/wav', buffer: a },
    { name: 'candidate.wav', mimeType: 'audio/wav', buffer: b },
  ]);
  await expect(page.locator('.lab__compare .readouts')).toBeVisible({ timeout: 40_000 });
  await checkAxe(page, '.lab__compare');
});
