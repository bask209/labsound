import { test, expect, type Page } from '@playwright/test';

/** Shell rules shared by many pages: focus ring, depth row, room navigation, phone layouts, layout shift. */
const ROOMS = ['waves', 'fourier', 'frequency-universe', 'digital-microscope', 'lossless', 'lossy', 'dsd', 'loudness-illusion', 'perception', 'stereo', 'mastering', 'hardware'];

test('the focus ring has two colours that contrast with each other on any background', async ({ page }) => {
  // Two tones 9:1 apart leave at least one of them 3:1 or better against every possible background.
  const ratio = (selector: string) => page.locator(selector).first().evaluate((el) => {
    const rgb = (s: string) => s.match(/rgba?\(([^)]+)\)/)![1].split(/[ ,]+/).slice(0, 3).map(Number);
    const lum = (c: number[]) => { const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const style = getComputedStyle(el);
    if (style.outlineStyle !== 'solid' || parseFloat(style.outlineWidth) < 3 || !/ 8px/.test(style.boxShadow)) return 0;
    const [a, b] = [lum(rgb(style.outlineColor)), lum(rgb(style.boxShadow))].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.goto('/en');
    await page.locator('.hero-inst').scrollIntoViewIfNeeded();
    await expect(page.locator('astro-island:has(.hero-inst)')).not.toHaveAttribute('ssr', { timeout: 15_000 });
    for (const selector of ['.hero .btn--lemon', '.hero .btn--white', '.hero__lab', '.pad__next', '.hero-inst input[type=range]', '.door--abx .btn', '.door__alt', '.door--lab .btn', '.nav-abx', '.playrow a']) {
      await page.keyboard.press('Tab');
      await page.locator(selector).first().focus();
      await expect.poll(() => ratio(selector), { message: `${colorScheme} ${selector}` }).toBeGreaterThanOrEqual(9);
    }
  }
});

for (const width of [320, 390, 768, 1440]) {
  test(`depth switch sits directly under the title in all twelve rooms, clear of everything (${width} px)`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 844 });
    for (const room of ROOMS) {
      await page.goto(`/en/museum/${room}`);
      await expect(page.locator('.depth-switch')).toHaveCount(1);
      const box = await page.evaluate(() => {
        const at = (s: string) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && { top: r.top, bottom: r.bottom }; };
        return { intro: at('.room-intro')!, row: at('.room-depth')!, stage: at('.room-body > .room-section')!, why: at('.room-why'), opener: at('.room-opener'), wide: document.documentElement.scrollWidth };
      });
      expect(box.row.top, room).toBeGreaterThanOrEqual(box.intro.bottom - 0.5);
      expect(box.row.top - box.intro.bottom, room).toBeLessThan(2);
      expect(box.row.bottom - box.row.top, room).toBeLessThan(64);
      expect(box.stage.top, room).toBeGreaterThanOrEqual(box.row.bottom - 0.5);
      if (box.why) expect(box.why.top, room).toBeGreaterThanOrEqual(box.opener!.bottom - 0.5);
      expect(box.wide, room).toBe(width);
    }
  });
}

test('related rooms leave out the previous and next room; the museum has no stale notice', async ({ page }) => {
  for (const room of ROOMS) {
    await page.goto(`/en/museum/${room}`);
    const doors = await page.locator('.roomnav__door[href]').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
    const related = await page.locator('.room-related a').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
    expect(related.length, room).toBeGreaterThanOrEqual(2);
    expect(related.filter((href) => doors.includes(href)), room).toEqual([]);
  }
  await page.goto('/en/museum');
  await expect(page.getByText('This room is being built')).toHaveCount(0);
});

test('phone: one back link, compact room cards, padded map, one harmonics toy, games after the demo', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/museum/lossy');
  await expect(page.locator('.crumbs li:visible')).toHaveText(['Museum']);
  await page.goto('/en/museum');
  const cards = await page.locator('.bento .tile').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), h: r.height }; }));
  expect(new Set(cards.map((c) => c.x)).size).toBe(2);
  expect(Math.max(...cards.map((c) => c.h))).toBeLessThan(170);
  const map = (await page.locator('.atlas__scroll').boundingBox())!;
  expect(map.x).toBeGreaterThanOrEqual(16);
  expect(map.x + map.width).toBeLessThanOrEqual(374);
  await page.goto('/en');
  await expect(page.locator('.hero-inst')).toBeHidden();
  const top = async (s: string) => (await page.locator(s).boundingBox())!.y;
  expect(await top('.playrow')).toBeGreaterThan(await top('.qc-wrap'));
  expect(await top('.playrow')).toBeLessThan(await top('.start'));
});

test('model cards load without a CSP violation', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (/Content Security Policy|inline style/i.test(m.text())) errors.push(m.text()); });
  for (const path of ['/en/open-science/matching-v2', '/en/open-science/provenance-v2', '/es/ciencia-abierta/alineacion-v2', '/es/ciencia-abierta/procedencia-v2']) {
    await page.goto(path);
    await expect(page.locator('.model-card table').first()).toBeVisible();
    await expect(page.locator('.model-card [style]')).toHaveCount(0);
    await expect(page.locator('.model-card td').nth(1)).toHaveCSS('text-align', 'end');
  }
  expect(errors).toEqual([]);
});

const shift = (page: Page) => page.evaluate(() => (window as unknown as { shift: number }).shift);
for (const path of ['/en/my-results', '/en/museum/fourier', '/en/museum/stereo', '/en/museum/lossy', '/en/museum/digital-microscope']) {
  test(`${path} barely shifts while it loads on a slow phone`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: 400_000, uploadThroughput: 100_000 });
    await page.addInitScript(() => {
      const w = window as unknown as { shift: number }; w.shift = 0;
      new PerformanceObserver((list) => { for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.shift += e.value; }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(path);
    await expect(page.locator('#main astro-island[client="load"][ssr]')).toHaveCount(0, { timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1000);
    expect(await shift(page)).toBeLessThan(0.05);
  });
}
