import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { wavPair } from './audio-harness/wav-pair';

async function expectPageToFit(page: Page) {
  await expect(page.locator('astro-island[client="load"][ssr]')).toHaveCount(0);
  const { width, limit } = await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    return { width: document.documentElement.scrollWidth, limit: innerWidth };
  });
  const offenders = width > limit + 1 ? await page.evaluate(() =>
    [...document.body.querySelectorAll('*')]
      .filter((el) => el.getBoundingClientRect().right > innerWidth + 1)
      .slice(0, 8)
      .map((el) => `${el.localName}.${el.getAttribute('class') ?? ''}`),
  ) : [];
  expect.soft(width, `${page.url()} at ${limit}px: ${offenders.join(', ')}`).toBeLessThanOrEqual(limit + 1);
}

async function expectScrollableTable(region: Locator) {
  await expect(region.getByRole('table')).toBeVisible();
  expect(await region.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(1);
  await region.focus();
  await region.press('ArrowRight');
  await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
}

test.describe('A14 layout (Opus)', () => {
  for (const locale of ['en', 'es', 'shared']) {
    for (const [width, height] of [[390, 844], [1440, 900]]) {
      test(`all ${locale} routes at ${width}px`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width, height });
        const routes = readdirSync(new URL('../../dist/', import.meta.url), { recursive: true, encoding: 'utf8' })
          .map((file) => file.replaceAll('\\', '/')) // Windows lists with backslashes
          .filter((file) => file.endsWith('.html') && (locale === 'shared'
            ? !/^(en|es)(?:\/|\.html$)/.test(file)
            : file === `${locale}.html` || file.startsWith(`${locale}/`)))
          .sort();
        expect(routes.length).toBeGreaterThan(1);
        for (const file of routes) {
          const route = `/${file.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '')}`;
          await test.step(route, async () => {
            expect((await page.goto(route))?.status()).toBe(200);
            for (const island of await page.locator('astro-island[client="visible"]').all()) {
              // The home harmonics toy is hidden on phones and never loads there.
              if (width === 390 && await island.locator(':scope > .hero-inst').count()) {
                await expect(island.locator('.hero-inst')).toBeHidden();
                continue;
              }
              await island.locator(':scope > :visible').first().scrollIntoViewIfNeeded();
              await expect(island).not.toHaveAttribute('ssr');
            }
            await page.waitForLoadState('networkidle');
            await expectPageToFit(page);
          });
        }
      });
    }
  }

  for (const [route, depth, summary] of [
    ['/en/museum/fourier', 'Investigate', 'Harmonic values'],
    ['/es/museo/fourier', 'Investiga', 'Valores de los armónicos'],
  ]) {
    test(`${route} with harmonic values open at 390px`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(route);
      await page.getByRole('button', { name: depth, exact: true }).click();
      await page.locator('summary').filter({ hasText: summary }).click();
      await expectScrollableTable(page.getByRole('region', { name: summary, exact: true }));
      await expectPageToFit(page);
    });
  }

  test('Spanish Lab with a measured comparison at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/es/laboratorio');
    await page.locator('.wf--files').click();
    await page.locator('.lab input[type=file]').setInputFiles(wavPair().map((buffer, i) => ({
      name: `take-${i + 1}.wav`, mimeType: 'audio/wav', buffer,
    })));
    await expect(page.locator('.lab__compare .readouts')).toContainText('300 muestras', { timeout: 30_000 });
    await expect(page.locator('.lab__cols .readouts')).toContainText('LUFS');
    await page.locator('.lab__compare summary').click();
    await expectScrollableTable(page.getByRole('region', { name: 'Mediciones de alineación local' }));
    await expectPageToFit(page);
  });

  test('Spanish Frequency Hunter after guessing at 1440px', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/es/retos/cazador-de-frecuencias');
    await page.getByRole('button', { name: 'Empezar', exact: true }).click();
    await expect(page.getByRole('slider')).toBeVisible();
    await expectPageToFit(page);
    await page.getByRole('button', { name: 'Fijar', exact: true }).click();
    await expect(page.locator('.pitch__gap')).toBeVisible();
    await expectPageToFit(page);
  });
});

for (const [route, loudness, spectrum, chart, json, csv] of [
  ['/en/lab', 'Loudness', 'Spectrum', 'Average spectrum', 'Export analysis (JSON)', 'Export spectrum (CSV)'],
  ['/es/laboratorio', 'Sonoridad', 'Espectro', 'Espectro promedio', 'Exportar análisis (JSON)', 'Exportar espectro (CSV)'],
]) {
  test(`${route} offers the spectrum CSV in the desktop inspector`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(route);
    await page.locator('.wf--files').click();
    await page.locator('.lab input[type=file]').setInputFiles(wavPair().map((buffer, i) => ({
      name: `take-${i + 1}.wav`, mimeType: 'audio/wav', buffer,
    })));
    await page.getByRole('tab', { name: loudness, exact: true }).click();
    await expect(page.getByRole('button', { name: json, exact: true })).toBeVisible();
    await page.getByRole('tab', { name: spectrum, exact: true }).click();
    await expect(page.getByRole('tabpanel', { name: spectrum }).getByRole('img', { name: chart })).toBeVisible();
    const exportButton = page.getByRole('button', { name: csv, exact: true });
    await expect(exportButton).toBeEnabled();
    const downloadEvent = page.waitForEvent('download');
    await exportButton.click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toBe('labsound-average-spectrum.csv');
    const text = readFileSync(await download.path(), 'utf8');
    expect(text.split('\n')[0]).toBe('frequency_hz,level_dbfs');
  });
}

function numericValues(text: string) {
  return text.match(/\d+(?:[.,]\d+)*/g) ?? [];
}

for (const [card, cardEs, development] of [
  ['matching', 'alineacion', 'Validación de desarrollo'],
  ['provenance', 'procedencia', 'Datos y validación de desarrollo'],
]) {
  test(`${card} model card localizes the same quantitative evidence`, async ({ page }) => {
    const article = page.locator('.model-card');
    const evidence = async () => ({
      values: numericValues(await article.innerText()).sort(),
      tableRows: (await article.locator('tbody tr').allInnerTexts()).map(numericValues),
      links: await article.getByRole('link').evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href)),
    });
    await page.goto(`/en/open-science/${card}-v2`);
    await expect(article.getByRole('heading', { name: 'Sealed evaluation', exact: true })).toBeVisible();
    const english = await evidence();
    expect(english.tableRows.length).toBeGreaterThan(2);
    expect(english.links.some((href) => href.endsWith('/SEALED_EVALUATION.md'))).toBe(true);
    for (const href of english.links) {
      expect(href).toMatch(/^https:\/\/github\.com\/bask209\/labsound\/blob\/[a-f0-9]{40}\//);
    }
    await page.goto(`/es/ciencia-abierta/${cardEs}-v2`);
    await expect(article.getByRole('heading', { name: development, exact: true })).toBeVisible();
    await expect(article.getByRole('heading', { name: 'Evaluación sellada', exact: true })).toBeVisible();
    await expect(article.getByRole('heading', { name: 'Ficha archivada del modelo v1', exact: true })).toBeVisible();
    await expect(article.getByRole('columnheader', { name: 'Sensibilidad', exact: true }).first()).toBeVisible();
    expect(await evidence()).toEqual(english);
  });
}

for (const atlas of ['/en/museum', '/es/museo']) {
  test(`${atlas} station labels and markers share a pointer target`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(atlas);
    const stations = page.locator('.atlas__station');
    await expect(stations).toHaveCount(15);
    const destinations = await stations.evaluateAll((links) => links.map((link) => link.getAttribute('href')!));
    for (const href of destinations) {
      await test.step(href, async () => {
        const station = page.locator(`.atlas__station[href="${href}"]`);
        const target = station.locator('.atlas__hit');
        await expect(target).toHaveAttribute('width', /[0-9]/);
        await target.scrollIntoViewIfNeeded();
        const box = await station.locator('.atlas__label').boundingBox();
        expect(box).not.toBeNull();
        expect(await target.evaluate((rect) => {
          const { x, y, width, height } = rect.getBoundingClientRect();
          return document.elementFromPoint(x + width / 2, y + height / 2)?.closest('.atlas__station') === rect.parentElement;
        })).toBe(true);
        await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
        await expect(page).toHaveURL((url) => url.pathname === href);
        await page.goto(atlas);
      });
    }
  });
}
