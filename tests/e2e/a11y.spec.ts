import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const ROUTES = ['/en', '/es', '/en/museum', '/es/museo/fourier', '/en/museum/waves', '/en/museum/digital-microscope', '/es/museo/microscopio-digital', '/en/museum/stereo', '/es/museo/estereo', '/en/museum/lossless', '/es/museo/sin-perdida', '/es/museo/percepcion', '/es/museo/equipos', '/es/museo/ilusion-de-sonoridad', '/es/museo/universo-de-frecuencias',
  '/en/museum/lossy', '/en/museum/dsd', '/es/museo/dsd', '/en/museum/mastering', '/es/museo/masterizacion', '/es/retos/abx', '/en/lab', '/es/calidad-de-audio', '/es/retos', '/en/challenges/guess-the-codec', '/es/retos/memoria-auditiva', '/en/challenges/frequency-hunter', '/es/laboratorio', '/en/my-results', '/es/glosario', '/en/open-science', '/'];

for (const scheme of ['light', 'dark'] as const) {
  for (const route of ROUTES) {
    test(`axe WCAG 2.2 AA: ${route} (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(route);
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); } window.scrollTo(0, 0); });
      await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'), null, { timeout: 15_000 });
      await page.waitForTimeout(300);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      const summary = r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
      expect(summary).toEqual([]);
    });
  }
}
