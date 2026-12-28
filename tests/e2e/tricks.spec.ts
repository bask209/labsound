import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const EN = '/en/challenges/ear-tricks', ES = '/es/retos/trampas-para-el-oido';
async function open(page: Page, id: string, answer = '0') {
  const card = page.locator(`#${id}`);
  await card.evaluate((e) => e.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await card.locator('[data-play]').click();
  await expect(card.locator('[data-answer="0"]')).toHaveAttribute('aria-disabled', 'false', { timeout: 20_000 });
  await card.locator(`[data-answer="${answer}"]`).click();
  await expect(card.locator('.trick__truth h3')).toBeFocused();
  return card;
}
const drawn = (page: Page, id: string) => page.locator(`#${id} canvas`).evaluate((c: HTMLCanvasElement) => {
  const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height), colours = new Set<number>();
  for (let i = 0; i < data.length; i += 4) colours.add(data[i] << 16 | data[i + 1] << 8 | data[i + 2]);
  return colours.size;
});

test('no answer before the sound, no sound before the press, then the disc opens', async ({ page }) => {
  await page.goto(EN);
  const card = page.locator('#hole');
  await card.evaluate((e) => e.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await page.waitForTimeout(600);
  await expect(page.locator('html')).not.toHaveClass(/sounding/);
  await card.locator('[data-answer="1"]').dispatchEvent('click');
  await expect(card).not.toHaveAttribute('data-open', '');
  await expect(card).not.toContainText('It stopped six times');
  await open(page, 'hole', '1');
  await expect(card.locator('.trick__you')).toHaveText('The trick worked on you.');
  await expect.poll(() => drawn(page, 'hole')).toBeGreaterThan(20);
  const before = await card.locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await card.locator('[data-apart]').click();
  await expect(card.locator('[data-apart]')).toHaveText('Stop');
  await expect.poll(() => card.locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL())).not.toBe(before);
  await expect(card.locator('[data-apart]')).toHaveText('Remove the noise', { timeout: 10_000 }); // it ends by itself
});

test('a sound stops when its card is left, and with the header Stop', async ({ page }) => {
  await page.goto(EN);
  const first = page.locator('#clicks [data-play]');
  await first.click();
  await expect(first).toHaveAttribute('aria-label', 'Stop');
  await page.locator('#smile').evaluate((e) => e.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await expect(first).toHaveAttribute('aria-label', 'Play');
  const third = page.locator('#smile [data-play]');
  await third.click();
  await expect(third).toHaveAttribute('aria-label', 'Stop');
  await page.locator('[data-stop-all]').click();
  await expect(third).toHaveAttribute('aria-label', 'Play');
});

test('three tricks, a pause with their pictures, and the way back is remembered', async ({ page }) => {
  await page.goto(EN);
  for (const id of ['clicks', 'hole', 'smile']) await open(page, id);
  await page.locator('#smile [data-next]').click();
  const pause = page.locator('.trick-pause').first();
  await expect(pause.locator('canvas')).toHaveCount(3);
  await expect(pause.getByRole('link', { name: 'Finish here' })).toHaveAttribute('href', '/en/challenges');
  expect(await page.evaluate(() => localStorage.getItem('labsound.tricks'))).toBe('{"v":1,"seen":["clicks","hole","smile"]}');
  await page.reload();
  await expect(page.locator('.trick__resume')).toHaveAttribute('href', '#reverse');
});

test('Delete all results also forgets the opened tricks', async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', '1'); localStorage.setItem('labsound.tricks', '{"v":1,"seen":["hole"]}'); } });
  await page.goto('/en/my-results');
  await page.getByText('Manage data').click();
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Delete all results' }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('labsound.tricks'))).toBeNull();
});

test('a lost recording says so and can be asked for again', async ({ page }) => {
  let lost = true;
  await page.route('**/audio/piano-bach-ishizaka/**', (route) => lost ? route.abort() : route.continue());
  await page.goto(`${ES}#reverse`);
  const card = page.locator('#reverse');
  await card.locator('[data-play]').click();
  await expect(card.locator('.trick__hint')).toContainText('Se perdió la conexión');
  lost = false;
  await open(page, 'reverse');
  await expect(card).toContainText('Un piano al revés.');
});

test('one deck, one page: nothing leaves the site and no answer is stored', async ({ page }) => {
  const outside: string[] = [], sent: string[] = [];
  page.on('request', (r) => { if (!r.url().startsWith(new URL(page.url() === 'about:blank' ? r.url() : page.url()).origin) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) outside.push(r.url()); if (r.method() !== 'GET') sent.push(r.url()); });
  await page.goto(EN);
  await open(page, 'tritone', 'unsure');
  await expect(page.locator('#tritone .trick__circle [data-note]')).toHaveCount(2);
  expect(outside).toEqual([]);
  expect(sent).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage).map((k) => localStorage.getItem(k)).join())).not.toContain('unsure');
});

for (const [name, size] of [['phone', { width: 390, height: 844 }], ['small phone', { width: 320, height: 568 }], ['sideways', { width: 844, height: 390 }], ['desktop', { width: 1440, height: 900 }]] as const) {
  test(`fits and is accessible: ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(ES);
    await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
    // Play is in sight at once.
    await expect(page.locator('#clicks [data-play]')).toBeInViewport({ ratio: 0.9 });
    for (const id of ['hole', 'tritone', 'scale']) await open(page, id);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
    const { violations } = await new AxeBuilder({ page }).include('.tricks').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) }))).toEqual([]);
  });
}
