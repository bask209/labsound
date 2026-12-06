import { expect, test, type Page } from '@playwright/test';

const atlases = ['/en/museum', '/es/museo'];
const pitchPages = [
  ['/en/challenges/frequency-hunter', 'Start', 'Play the hidden tone', 'Stop all sound'],
  ['/es/retos/cazador-de-frecuencias', 'Empezar', 'Reproducir el tono oculto', 'Detener todo el sonido'],
];

function luminance(rgb: string) {
  const channels = rgb.match(/[\d.]+/g)!.map((value) => {
    const srgb = Number(value) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

async function expectReadableStations(page: Page) {
  const labels = await page.locator('.atlas__label').evaluateAll((nodes) => nodes.map((label) => {
    const { fill, stroke } = getComputedStyle(label);
    let opacity = 1;
    for (let el: Element | null = label; el; el = el.parentElement) {
      opacity *= Number(getComputedStyle(el).opacity);
    }
    return { name: label.textContent, fill, stroke, opacity };
  }));
  expect(labels).toHaveLength(15);
  for (const { name, fill, stroke, opacity } of labels) {
    expect(opacity, name ?? '').toBe(1);
    const [light, dark] = [luminance(fill), luminance(stroke)].sort((a, b) => b - a);
    expect((light + 0.05) / (dark + 0.05), name ?? '').toBeGreaterThanOrEqual(4.5);
  }
}

for (const route of atlases) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${route} station labels retain their contrast in ${colorScheme} mode`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto(route);
      await expectReadableStations(page);

      const journey = page.locator('.atlas__chip').first();
      await journey.click();
      await expect(journey).toHaveAttribute('aria-pressed', 'true');
      await expectReadableStations(page);
      const line = page.locator('.atlas__line.is-on');
      const lineColor = await line.evaluate((el) => getComputedStyle(el).stroke);
      await expect(page.locator('.atlas__station.is-on .atlas__marker').first()).toHaveCSS('stroke', lineColor);
    });
  }
}

for (const route of ['/en/museum/loudness-illusion', '/es/museo/ilusion-de-sonoridad']) {
  for (const width of [390, 1440]) {
    test(`${route} fits the meter values and units at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(route);
      const cards = page.locator('.ld__meters > div');
      await expect(cards).toHaveCount(8);
      await expect(cards.locator('dd')).toHaveText([
        / LUFS$/, / LUFS$/, / LUFS$/, / LU$/, / dBFS$/, / dBTP$/, / dBFS$/, / dB$/,
      ]);
      await page.evaluate(() => document.fonts.ready);
      const clipped = await cards.evaluateAll((nodes) => nodes
        .filter((card) => card.scrollWidth > card.clientWidth)
        .map((card) => card.textContent));
      expect(clipped).toEqual([]);
    });
  }
}

for (const [route, development, sealed, holdout] of [
  ['/en/open-science/matching-v2', 'Development validation', 'Sealed evaluation', 'Holdout results'],
  ['/en/open-science/provenance-v2', 'Development data and validation', 'Sealed evaluation', 'Holdout results'],
  ['/es/ciencia-abierta/alineacion-v2', 'Validación de desarrollo', 'Evaluación sellada', 'Resultados de la prueba reservada'],
  ['/es/ciencia-abierta/procedencia-v2', 'Datos y validación de desarrollo', 'Evaluación sellada', 'Resultados de la prueba reservada'],
]) {
  test(`${route} keeps metric headings readable in labelled scroll regions at 390px`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(route);
    await page.evaluate(() => document.fonts.ready);
    for (const name of [development, sealed, holdout]) {
      const region = page.getByRole('region', { name, exact: true });
      await expect(region.getByRole('table')).toBeVisible();
      const headings = await region.getByRole('columnheader').evaluateAll((cells) => cells.map((cell) => ({
        text: cell.textContent,
        retainsWords: getComputedStyle(cell).overflowWrap === 'normal' && cell.scrollWidth <= cell.clientWidth,
      })));
      expect(headings).toHaveLength(5);
      expect(headings.filter(({ retainsWords }) => !retainsWords)).toEqual([]);
      await region.focus();
      await region.press('ArrowRight');
      await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    }
  });
}

for (const [route, start, play, stopName] of pitchPages) {
  test(`${route} keeps the desktop header fixed when the stop control appears`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(route);
    await page.getByRole('button', { name: start, exact: true }).click();
    const stop = page.getByRole('button', { name: stopName, exact: true });
    const layout = () => page.locator('.site-header :is(.site-header__inner, .primary-nav, .utility)').evaluateAll((nodes) => ({
      widths: nodes.map((node) => node.scrollWidth),
      boxes: nodes.map((node) => node.getBoundingClientRect().toJSON()),
      documentWidth: document.documentElement.scrollWidth,
    }));
    await page.evaluate(() => document.fonts.ready);
    await expect(stop).toBeHidden();
    const idle = await layout();
    expect(idle.documentWidth).toBeLessThanOrEqual(1440);
    await page.getByRole('button', { name: play, exact: true }).click();
    await expect(stop).toBeVisible();
    expect(await layout()).toEqual(idle);
    await expect(stop).toBeHidden();
  });
}
