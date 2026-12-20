import { test, expect, type Page } from '@playwright/test';

// Fourier lane (UX 2026-12): direct manipulation, shared motion clock, detail levels and formulas.
test.use({ trace: 'off' });

async function open(page: Page, depth: string, path = '/en/museum/fourier') {
  await page.addInitScript((d) => localStorage.setItem('labsound.depth', d), depth);
  await page.goto(path);
  await expect(page.locator('astro-island[ssr] .ff, astro-island[ssr] .depth-switch')).toHaveCount(0);
}

/** Moves over the stage until the pointer is on a draggable phasor tip. */
async function findTip(page: Page) {
  const stage = page.locator('.ff__phasor-canvas');
  const box = (await stage.boundingBox())!;
  for (let y = 0.1; y < 0.9; y += 0.02) {
    for (let x = 0.03; x < 0.5; x += 0.01) {
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
      if (await stage.evaluate((el) => el.style.cursor === 'grab')) return { x: box.x + box.width * x, y: box.y + box.height * y };
    }
  }
  throw new Error('no phasor tip under the pointer');
}

test('phasors move by default, and dragging a tip reshapes the mix', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, 'understand');
  const stage = page.locator('.ff__phasor-canvas');
  await stage.scrollIntoViewIfNeeded();
  const play = page.locator('.ff__play');
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  const a = await stage.screenshot();
  await page.waitForTimeout(400);
  expect((await stage.screenshot()).equals(a)).toBe(false);
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  const tip = await findTip(page);
  await expect(page.locator('.ff__readout')).toHaveText(/Harmonic \d+ · [\d,]+ Hz · amplitude/);
  await page.mouse.down();
  await page.mouse.move(tip.x + 40, tip.y - 30, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Your mix', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('the spectrum is a handle: dragging a bar sets that harmonic and keys work too', async ({ page }) => {
  await open(page, 'explore');
  const spec = page.locator('.ff__plot--handles');
  await spec.scrollIntoViewIfNeeded();
  const box = (await spec.boundingBox())!;
  // Plot area: 48 px left padding, 14 px right; x axis spans 0…25 harmonics.
  const x = box.x + 48 + (box.width - 62) * (2 / 25);
  await page.mouse.move(x, box.y + box.height * 0.8);
  await page.mouse.down();
  await page.mouse.move(x, box.y + box.height * 0.35, { steps: 6 });
  await page.mouse.up();
  const h2 = page.getByRole('slider', { name: 'Amplitude of harmonic 2', exact: true });
  await expect.poll(async () => Number(await h2.inputValue())).toBeGreaterThan(0.5);
  await spec.focus();
  const before = Number(await h2.inputValue());
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => Number(await h2.inputValue())).toBeLessThan(before);
});

test('reduced motion starts paused with an explicit Play, and a live preference change pauses', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'explore');
  const play = page.locator('.ff__play');
  await expect(play).toHaveText(/Play motion/);
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  const stage = page.locator('.ff__phasor-canvas');
  await stage.scrollIntoViewIfNeeded();
  const a = await stage.screenshot();
  await page.waitForTimeout(400);
  expect((await stage.screenshot()).equals(a)).toBe(true);
  await play.click();
  await expect(play).toHaveText(/Pause motion/);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(() => page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(false);
  await page.waitForTimeout(100);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(play).toHaveText(/Play motion/);
});

test('detail levels visibly change the room and say what changed', async ({ page }) => {
  await open(page, 'explore');
  await expect(page.locator('html')).toHaveAttribute('data-depth', 'explore');
  await expect(page.locator('.ff math')).toHaveCount(0);
  await expect(page.locator('details[data-method]')).toBeHidden();
  await expect(page.getByRole('combobox', { name: 'Window' })).toHaveCount(0);
  const sw = page.locator('.depth-switch');
  await expect(sw.getByRole('button', { name: /Explore/ })).toHaveAttribute('aria-pressed', 'true');
  await sw.getByRole('button', { name: /Understand/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-depth', 'understand');
  await expect(sw.getByRole('status')).toContainText(/Understand added \d+ items? to this page/);
  await expect(page.locator('.depth-new').first()).toBeVisible();
  await expect(page.locator('.ff .formula math')).toHaveCount(1);
  await page.locator('#dft-title').scrollIntoViewIfNeeded(); // the DFT lab hydrates when visible
  await expect(page.getByRole('combobox', { name: 'Window' })).toBeVisible();
  await expect(page.locator('details[data-method]')).toBeVisible();
  await sw.getByRole('button', { name: /Investigate/ }).click();
  await expect(page.locator('details[data-method]')).toHaveAttribute('open', '');
  await expect(page.locator('#ff-coefficients')).toBeVisible();
  await sw.getByRole('button', { name: 'Show me' }).click();
  await sw.getByRole('button', { name: /Explore/ }).click();
  await expect(sw.getByRole('status')).toContainText(/Explore tucked away \d+ items/);
  await expect(page.locator('#ff-coefficients')).toHaveCount(0);
});

test('formulas are MathML with a bundled math font, no raw TeX on screen', async ({ page }) => {
  for (const path of ['/en/museum/fourier', '/es/museo/fourier']) {
    await open(page, 'investigate', path);
    const prose = page.locator('.ff__explain');
    await expect(prose.locator('math').first()).toBeVisible();
    const text = await page.locator('.room-body').innerText();
    expect(text).not.toMatch(/\\(frac|sum|pi|varphi|text)|\^\{|_\{|\$/);
    // Sub/superscripts are real MathML layout, and the math font is ours.
    await expect(prose.locator('msub, msup').first()).toBeAttached();
    const font = await prose.locator('math').first().evaluate((el) => getComputedStyle(el).fontFamily);
    expect(font).toContain('LabSound Math');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => [...document.fonts].some((f) => f.family.includes('LabSound Math') && f.status === 'loaded'))).toBe(true);
    // The formula sits on the line: its box is about as tall as a couple of text lines, not a broken stack.
    const h = await prose.locator('.math-inline').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(h).toBeLessThan(48);
  }
});

for (const width of [360, 390]) {
  test(`the ${width}px mixer keeps all fader centres reachable after an edit`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, 'explore');
    const sliders = page.locator('.ff__fader input');
    await expect(sliders).toHaveCount(9);
    await page.getByRole('button', { name: 'Add harmonic 2' }).click();
    await expect(sliders).toHaveCount(9);
    await page.locator('#ff-count').fill('24');
    await expect(sliders).toHaveCount(24);
    for (const slider of await sliders.all()) {
      await slider.scrollIntoViewIfNeeded();
      expect(await slider.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return box.width >= 44 && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el;
      })).toBe(true);
    }
  });
}
