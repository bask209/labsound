import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const EN = '/en/headphone-speaker-test', ES = '/es/prueba-audifonos-altavoces';
/** Fixed order: the left side first, and sound 1 is the one in step. `rate` imitates headphones in call mode. */
async function open(page: Page, path: string, setup: string, rate?: number) {
  await page.addInitScript((rate) => {
    Math.random = () => 0.2;
    const heard: number[][] = ((window as any).__heard = []), start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...a: any[]) {
      const b = this.buffer!;
      heard.push([b.sampleRate, ...Array.from({ length: b.numberOfChannels }, (_, c) => Math.max(...Array.from(b.getChannelData(c).subarray(0, 40000), Math.abs)))]);
      return start.apply(this, a as []);
    };
    if (rate) { const C = window.AudioContext; (window as any).AudioContext = class extends C { constructor(o: any) { super({ ...o, sampleRate: rate }); } }; }
  }, rate);
  await page.goto(path);
  await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
  await page.locator(`[data-setup="${setup}"]`).click();
}
const heard = (page: Page) => page.evaluate(() => (window as any).__heard as number[][]);
const answer = (page: Page, value: string) => page.locator(`[data-answer="${value}"]`);
/** Plays a sound to its end. */
async function hear(page: Page, id: string) {
  const disc = page.locator(`[data-play="${id}"]`);
  await disc.click();
  await expect(disc).toHaveAttribute('data-on', '');
  await expect(disc).not.toHaveAttribute('data-on', '', { timeout: 20_000 });
}
async function say(page: Page, id: string, value: string) { await hear(page, id); await answer(page, value).click(); }
const next = (page: Page) => page.locator('[data-next]').click();
const truth = (page: Page) => page.locator('.sc__truth h3');

test('the whole check with working headphones: every step tells, the end says what to do next', async ({ page }) => {
  test.setTimeout(120_000);
  const sent: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()); });
  await open(page, EN, 'headphones');
  await expect(page.locator('[data-question]')).toBeFocused();
  // Nothing sounds, and nothing can be answered, before the press.
  expect(await heard(page)).toEqual([]);
  await answer(page, 'left').dispatchEvent('click');
  await say(page, 'side', 'left');
  await expect(page.locator('.sc__hint')).toHaveText('Now one more.');
  await expect(answer(page, 'right')).toHaveAttribute('aria-disabled', 'true');
  await say(page, 'side', 'right');
  await expect(truth(page)).toBeFocused();
  await expect(truth(page)).toHaveText('Both sides work, and each is in its place.');
  const [first, second] = await heard(page);
  expect(first[1]).toBeGreaterThan(0.05); expect(first[2]).toBe(0);
  expect(second[1]).toBe(0); expect(second[2]).toBeGreaterThan(0.05);

  await next(page);
  await expect(page.locator('.sc__count')).toHaveText('2 of 5');
  await hear(page, 'pair-1');
  await expect(answer(page, '1')).toHaveAttribute('aria-disabled', 'true'); // both must be heard
  // The wrong one, once: asked again. The right one after that leaves it open.
  await say(page, 'pair-2', '2');
  await expect(page.locator('.sc__hint')).toContainText('Once more');
  await hear(page, 'pair-1');
  await say(page, 'pair-2', '1');
  await expect(truth(page)).toHaveText('This one stays open.');
  await page.locator('[data-repeat]').click();
  await hear(page, 'pair-1');
  await say(page, 'pair-2', '1');
  await expect(truth(page)).toHaveText('Both sides push together.');

  await next(page);
  await page.locator('[data-hz="40"]').dispatchEvent('click'); // not before the tones
  await expect(truth(page)).toHaveCount(0);
  await hear(page, 'bass');
  await page.locator('[data-hz="40"]').click();
  await expect(truth(page)).toHaveText('Heard down to 40 Hz.');
  await expect(page.locator('.sc__columns [data-lit]')).toHaveCount(7);
  await page.locator('[data-hz="50"]').click(); // a second thought
  await expect(truth(page)).toHaveText('Heard down to 50 Hz.');

  await next(page);
  await hear(page, 'treble');
  await page.locator('[data-hz="16000"]').click();
  await expect(truth(page)).toHaveText('Heard all the way up to 16 kHz.');

  await next(page);
  await page.locator('[data-play="delay"]').click();
  await page.waitForFunction(() => document.querySelector('.sc__flash')!.hasAttribute('data-flash'), null, { timeout: 10_000 }); // looks at every frame
  await expect(answer(page, 'late')).toHaveAttribute('aria-disabled', 'false', { timeout: 10_000 });
  await answer(page, 'late').click();
  await page.locator('#sc-move').fill('180');
  await next(page);

  await expect(page.locator('.sc__end h2')).toBeFocused();
  await expect(page.locator('.sc__lines li')).toHaveText(['Both sides work and are in their place.', 'Low tones down to 50 Hz, high tones up to 16 kHz, at this low level.', 'Sound arrives about 180 ms late.']);
  await expect(page.locator('[data-use="stereo"]')).toContainText('Good to go');
  await expect(page.locator('[data-use="abx"]')).toContainText('both versions arrive equally late');
  await expect(page.locator('[data-best]')).toHaveAttribute('href', '/en/challenges/abx');
  // Nothing is kept: neither here nor anywhere else.
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'labsound.locale'))).toEqual([]);
  expect(sent).toEqual([]);
  await page.locator('[data-again]').click();
  await expect(page.locator('[data-setup="speakers"]')).toBeVisible();
});

test('one silent side in call mode: the pair is left out, impossible tones too, and repairing comes first', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, ES, 'headphones', 16000);
  await say(page, 'side', 'left');
  await say(page, 'side', 'none');
  await expect(truth(page)).toHaveText('El sonido derecho no llegó.');
  await expect(page.locator('.sc__count')).toHaveText('1 de 4');
  await next(page);
  await expect(page.locator('.sc')).toHaveAttribute('data-screen', 'bass');
  await say(page, 'bass', 'none');
  await expect(truth(page)).toHaveText('No llegó ningún tono grave.');
  await next(page);
  await expect(page.locator('.sc__columns button')).toHaveCount(3);
  await hear(page, 'treble');
  await page.locator('[data-hz="6000"]').click();
  await expect(page.locator('.sc__truth')).toContainText('Tu salida de sonido funciona a 16 kHz');
  await next(page);
  await page.locator('[data-play="delay"]').click();
  await expect(answer(page, 'unsure')).toHaveAttribute('aria-disabled', 'false', { timeout: 10_000 });
  await answer(page, 'unsure').click();
  await next(page);
  await expect(page.locator('.sc__lines')).toContainText('Ningún tono grave, agudos hasta 6 kHz');
  await expect(page.locator('[data-best]')).toHaveCount(0);
  await expect(page.locator('.sc__next')).toHaveText('¿Ya lo corregiste? Prueba otra vez');
});

test('no sound at all: no further steps', async ({ page }) => {
  await open(page, EN, 'device');
  await say(page, 'side', 'none');
  await say(page, 'side', 'none');
  await expect(truth(page)).toHaveText('No sound arrived at all.');
  await expect(page.locator('[data-next]')).toHaveCount(0);
  await page.locator('[data-repeat]').click();
  await expect(truth(page)).toHaveCount(0);
});

test('a sound played while LabSound is muted gives no finding, until it plays again', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('labsound.volumeDb', '-60'));
  await open(page, EN, 'device');
  const disc = page.locator('[data-play="side"]');
  await disc.click();
  await expect(page.locator('.sc__hint')).toContainText('LabSound is muted');
  await expect(disc).toHaveAttribute('aria-label', 'Play', { timeout: 10_000 });
  await expect(page.locator('.sc__hint')).toContainText('then play again');
  await expect(answer(page, 'none')).toHaveAttribute('aria-disabled', 'true');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('labsound:volume', { detail: -18 })));
  await disc.click();
  await expect(answer(page, 'none')).toHaveAttribute('aria-disabled', 'false', { timeout: 10_000 });
});

test('the header Stop and Escape end the sound, and a cut sound does not count as heard', async ({ page }) => {
  await open(page, EN, 'speakers');
  const disc = page.locator('[data-play="side"]');
  for (const stop of [() => page.locator('[data-stop-all]').click(), () => page.keyboard.press('Escape'), () => disc.click()]) {
    await disc.click();
    await expect(disc).toHaveAttribute('aria-label', 'Stop');
    await stop();
    await expect(disc).toHaveAttribute('aria-label', 'Play');
    await expect(answer(page, 'left')).toHaveAttribute('aria-disabled', 'true');
  }
});

test('a device that comes or goes offers a new start', async ({ page }) => {
  await open(page, EN, 'headphones');
  await expect(page.locator('.sc__changed')).toHaveCount(0);
  await page.evaluate(() => navigator.mediaDevices.dispatchEvent(new Event('devicechange')));
  await page.locator('.sc__changed button').click();
  await expect(page.locator('[data-setup="headphones"]')).toBeVisible();
});

test('the ways in', async ({ page }) => {
  for (const from of ['/en/challenges', '/en/your-hearing', '/en/audio-quality', '/en/glossary', '/en/guides/blind-abx-test']) {
    await page.goto(from);
    await expect(page.locator(`main a[href="${EN}"]`).first(), from).toBeVisible();
    await expect(page.locator(`footer a[href="${EN}"]`)).toBeVisible();
  }
});

for (const [name, size] of [['phone', { width: 390, height: 844 }], ['small phone', { width: 320, height: 568 }], ['sideways', { width: 844, height: 390 }], ['desktop', { width: 1440, height: 900 }]] as const) {
  test(`fits and is accessible: ${name}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    const check = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
      const { violations } = await new AxeBuilder({ page }).include('.sc').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) }))).toEqual([]);
    };
    await open(page, ES, 'device');
    await expect(page.locator('[data-play="side"]')).toBeInViewport({ ratio: 0.9 });
    await check();
    await say(page, 'side', 'middle'); await say(page, 'side', 'middle'); await check(); await next(page);
    await expect(page.locator('[data-play="pair-2"]')).toBeInViewport({ ratio: 0.9 });
    await hear(page, 'pair-1'); await say(page, 'pair-2', 'one'); await check(); await next(page);
    await expect(page.locator('[data-play="bass"]')).toBeInViewport({ ratio: 0.9 });
    await hear(page, 'bass'); await page.locator('[data-hz="150"]').click(); await check(); await next(page);
    await hear(page, 'treble'); await page.locator('[data-hz="12000"]').click(); await check(); await next(page);
    await page.locator('[data-play="delay"]').click();
    await expect(answer(page, 'late')).toHaveAttribute('aria-disabled', 'false', { timeout: 10_000 });
    await answer(page, 'late').click(); await check(); await next(page);
    await expect(page.locator('[data-best]')).toHaveAttribute('href', '/es/retos/trampas-para-el-oido');
    await check();
  });
}
