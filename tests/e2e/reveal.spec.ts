import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/** Share of canvas pixels that are clearly yellow: the colour of what changed. */
const yellow = (page: Page) => page.locator('.reveal canvas').evaluate((canvas: HTMLCanvasElement) => {
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  let n = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] > 150 && data[i + 1] > 130 && data[i + 2] < 130) n++;
  return n / (data.length / 4);
});
// Not in Firefox: there the scan crashes the browser itself (100 of 120 runs on the CI runner; 0 of 120 without it). Chromium and WebKit scan the same pages.
const axe = async (page: Page) => {
  if (test.info().project.name.startsWith('firefox')) return;
  expect((await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => v.id)).toEqual([]);
};

test('Spot: the answer shows what changed, plays it alone, and the run is marked', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/challenges/spot-the-compressed');
  await page.getByRole('button', { name: 'Play 3 pairs' }).click();
  await page.getByRole('button', { name: 'Pick version 1' }).click({ timeout: 45_000 });
  await expect(page.getByRole('img', { name: /relative to it/ })).toBeVisible();
  await expect(page.locator('.game__pips [data-mark="hit"], .game__pips [data-mark="miss"]')).toHaveCount(1);
  await expect(page.locator('.game__pips [data-mark="open"]')).toHaveCount(2);
  await expect(page.getByText(/^[01] of 1 right so far$/)).toBeAttached();
  const difference = page.getByRole('button', { name: 'Hear only the difference' });
  await difference.click();
  await expect(difference).toHaveAttribute('aria-pressed', 'true');
  // Going back to a version takes over from the difference: one sound at a time.
  await page.getByRole('button', { name: 'Play version 1' }).click();
  await expect(difference).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Play version 1' })).toHaveAttribute('aria-pressed', 'true');
  await axe(page);
  await page.getByRole('button', { name: 'Next round' }).click();
  await expect(page.getByText('Round 2 of 3')).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('.reveal')).toHaveCount(0);
});

test('Stereo detective: both maps are drawn and the altered one is yellow', async ({ page }) => {
  await page.goto('/es/retos/detective-estereo');
  await page.getByRole('button', { name: 'Empezar cuatro casos' }).click();
  await page.getByRole('button', { name: 'La versión 1 fue alterada' }).click({ timeout: 45_000 });
  await page.getByRole('button', { name: 'Convertida a mono' }).click();
  const altered = Number((await page.locator('.reveal canvas').getAttribute('aria-label'))!.match(/alterada es la (\d)/)![1]);
  const [left, right] = await page.locator('.reveal canvas').evaluate((canvas: HTMLCanvasElement) => {
    const g = canvas.getContext('2d')!, side = canvas.height;
    return [0, canvas.width - side].map((x) => { const { data } = g.getImageData(x, 0, side, side); let n = 0; for (let i = 0; i < data.length; i += 4) if (data[i] > 130 && data[i + 1] > 110 && data[i + 2] < 100) n++; return n; });
  });
  expect(altered === 1 ? left : right).toBeGreaterThan(50);
  expect(altered === 1 ? right : left).toBe(0);
  await axe(page);
});

test('the hi-res guide plays its game in place, and the raised difference can be heard', async ({ page }) => {
  await page.goto('/en/guides/hi-res-vs-cd');
  const start = page.getByRole('button', { name: 'Start five rounds' });
  await start.scrollIntoViewIfNeeded();
  await start.click();
  await page.getByRole('button', { name: 'Version 2 is the CD' }).click({ timeout: 45_000 });
  await expect(page.getByRole('img', { name: /drawn \d+ dB stronger/ })).toBeVisible();
  expect(await yellow(page)).toBeGreaterThan(0.001);
  const hear = page.getByRole('button', { name: /Hear the difference \(\+\d+ dB\)/ });
  await hear.click();
  await expect(hear).toHaveAttribute('aria-pressed', 'true');
  await axe(page);
});

test('guides: no sideways scrolling on small phones, sources and links present', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ['/en/guides', '/en/guides/hi-res-vs-cd', '/es/guias/que-son-los-lufs', '/es/guias/flac-falso', '/en/guides/flac-vs-mp3']) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBe(320);
  }
  await page.goto('/en/guides/what-is-lufs');
  await expect(page.getByRole('heading', { name: 'Where these figures come from' })).toBeVisible();
  await page.goto('/en/museum/loudness-illusion');
  await expect(page.getByRole('link', { name: /What is LUFS/ })).toHaveAttribute('href', '/en/guides/what-is-lufs');
});

test('a phone on its side: pages start at their title and a memory round fits the screen', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/en/challenges/abx');
  await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
  for (const path of ['/en/lab', '/es/tu-audicion', '/en/challenges']) {
    await page.goto(path);
    expect((await page.locator('.page-head').boundingBox())!.height, path).toBeLessThan(200);
  }
  await page.goto('/es/retos/memoria-auditiva');
  await page.getByRole('button', { name: 'Empezar' }).click();
  const pads = page.locator('.memory__pad');
  await expect(pads.first()).toBeEnabled({ timeout: 15_000 });
  for (let i = 0; i < 6; i++) await expect(pads.nth(i)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(844);
});

test('the share card wears the game colour and shows the run', async ({ page }) => {
  await page.goto('/en/challenges/spot-the-compressed');
  await page.getByRole('button', { name: 'Play 3 pairs' }).click();
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Pick version 1' }).click({ timeout: 45_000 });
    await page.getByRole('button', { name: i < 2 ? 'Next round' : 'See result' }).click();
  }
  await expect(page.locator('.game__finish .game__pips [data-mark]')).toHaveCount(3);
  await page.getByRole('button', { name: 'Make a card' }).click();
  const corner = await page.locator('.sharecard__canvas').evaluate((c: HTMLCanvasElement) => [...c.getContext('2d')!.getImageData(4, 4, 1, 1).data.slice(0, 3)]);
  expect(corner).toEqual([255, 61, 139]);
  // With only games played, My Results says once that there is no blind test yet.
  await page.goto('/en/my-results');
  await expect(page.getByText(/^No results yet\. Run a blind/)).toHaveCount(1);
});

test('Beyond CD converts in a worker, so the page never freezes while it prepares', async ({ page }) => {
  await page.goto('/es/retos/mas-alla-del-cd');
  const workers: string[] = [];
  page.on('worker', (worker) => workers.push(worker.url()));
  await page.getByRole('button', { name: 'Empezar cinco rondas' }).click();
  await expect(page.getByRole('button', { name: 'La versión 1 es el CD' })).toBeVisible({ timeout: 45_000 });
  expect(workers.some((url) => /cd\.worker/.test(url))).toBe(true);
});

test('a browser without AAC still finishes the three pairs, and names the format it played', async ({ page }) => {
  // Same failure as a browser with no AAC decoder: the file arrives and cannot be read.
  await page.route(/aac-128/, (route) => route.fulfill({ status: 200, contentType: 'audio/mp4', body: Buffer.alloc(4096, 7) }));
  await page.goto('/en/challenges/spot-the-compressed');
  await page.getByRole('button', { name: 'Play 3 pairs' }).click();
  for (let i = 1; i <= 3; i++) {
    await expect(page.getByText(`Round ${i} of 3`)).toBeVisible({ timeout: 45_000 });
    await page.getByRole('button', { name: 'Pick version 1' }).click();
    await expect(page.locator('.game__verdict')).not.toContainText('AAC');
    await page.getByRole('button', { name: i < 3 ? 'Next round' : 'See result' }).click();
  }
  await expect(page.locator('.game__finish')).toBeVisible();
});
