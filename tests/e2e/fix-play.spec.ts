import { test, expect } from '@playwright/test';

/** fixPlay lane: QuickCompare never blocks the main thread; hub order; end cards; results; mute label. */
const watchLongTasks = () => {
  (window as unknown as { __long: number[] }).__long = [];
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) (window as unknown as { __long: number[] }).__long.push(e.duration); }).observe({ entryTypes: ['longtask'] });
  } catch { /* unsupported */ }
};

for (const path of ['/en', '/en/challenges']) {
  test(`QuickCompare on ${path}: no long task over 500 ms, first sound within 3 s of a cold press`, async ({ page }) => {
    await page.addInitScript(watchLongTasks);
    await page.goto(path);
    const qc = page.locator('[data-qc]');
    await qc.scrollIntoViewIfNeeded();
    const t0 = Date.now();
    await page.locator('[data-qc-play=A]').click();
    await expect(page.locator('[data-qc-play=A]')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    const firstSound = Date.now() - t0;
    await page.waitForTimeout(500);
    const long = await page.evaluate(() => (window as unknown as { __long: number[] }).__long);
    console.log(path, 'first sound ms', firstSound, 'long tasks', JSON.stringify(long));
    // Guards against the re-audit's 5.1 s main-thread freeze (cold press waited 5.3 s). Budgets fit the shared CI
    // runner (measured 210 ms / 1.7 s there; ~100 ms / 0.9 s on a desktop) and still fail the old freeze by 10x.
    expect(Math.max(0, ...long)).toBeLessThan(500);
    expect(firstSound).toBeLessThan(3000);
  });
}

test('hub: Sound of the day and the quick games come before the quick demo', async ({ page }) => {
  await page.goto('/en/challenges');
  const daily = await page.locator('.games a[href$="sound-of-the-day"]').boundingBox();
  const demo = await page.locator('[data-qc]').boundingBox();
  expect(daily!.y).toBeLessThan(demo!.y);
  const first = await page.locator('main h2, main section h2').first().textContent();
  expect(first).toContain('Quick games');
});

test('QuickCompare reveal: the 1-minute game is the primary next step, ABX a secondary link; Spanish copy', async ({ page }) => {
  for (const [lang, spot, abx] of [['en', '/en/challenges/spot-the-compressed', 'blind test'], ['es', '/es/retos/encuentra-la-comprimida', 'prueba a ciegas']] as const) {
    await page.goto(`/${lang}`);
    const qc = page.locator('[data-qc]');
    await qc.scrollIntoViewIfNeeded();
    await page.locator('[data-qc-play=A]').click();
    await expect(page.locator('[data-qc-play=A]')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    await page.locator('[data-qc-play=B]').click();
    await qc.locator('[data-qc-guess=A]').click();
    const reveal = qc.locator('[data-qc-reveal]');
    await expect(reveal.locator('[data-qc-spot]')).toHaveAttribute('href', spot);
    await expect(reveal.locator('[data-qc-spot]')).toHaveClass(/btn--lemon/);
    await expect(reveal.locator('[data-qc-abx]')).toContainText(abx);
    await expect(reveal).not.toContainText('Prueba la prueba');
  }
});

test('Frequency hunter: the miss text says what happened; end card shows previous best, meaning and a share card', async ({ page }) => {
  await page.addInitScript(() => {
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (array) => { if (array instanceof Uint32Array && array.length === 1) { array[0] = 0; return array; } return random(array); };
    if (!localStorage.getItem('labsound.practice')) localStorage.setItem('labsound.practice', JSON.stringify({ v: 1, runs: [{ game: 'pitch', level: 'hard', score: 1, total: 5, at: '2026-12-15T00:00:00Z' }] }));
  });
  await page.goto('/en/challenges/frequency-hunter');
  await page.getByText('Hard', { exact: true }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  for (let n = 1; n <= 5; n++) {
    await page.getByRole('button', { name: 'Lock it in' }).click();
    if (n === 1) {
      const miss = page.locator('.pitch__explanation');
      await expect(miss).toContainText('Not a match this time');
      await expect(miss).not.toContainText('counts as a match');
    }
    await page.getByRole('button', { name: n === 5 ? 'See result' : 'Next round' }).click();
  }
  const card = page.locator('.game__finish');
  await expect(card.locator('[data-previous-best]')).toHaveText('Previous best: 1 of 5');
  await expect(card.locator('.game__meaning')).not.toBeEmpty();
  await card.getByRole('button', { name: 'Make a card' }).click();
  await expect(card.locator('canvas.sharecard__canvas')).toBeVisible();
});

test('Sound of the day end card: next game is primary, "a new sound tomorrow", no streak wording', async ({ page }) => {
  await page.goto('/en/challenges/sound-of-the-day');
  for (let i = 0; i < 4 && !(await page.locator('.daily__finish').count()); i++) {
    await page.getByRole('button', { name: /^Play \d/ }).click();
    const bands = page.locator('.daily__bands button:not([disabled])');
    await expect(bands.first()).toBeEnabled({ timeout: 30_000 });
    await bands.first().click();
  }
  const end = page.locator('.daily__finish');
  await expect(end).toBeVisible();
  await expect(end.locator('[data-daily-next]')).toHaveAttribute('href', '/en/challenges/spot-the-compressed');
  await expect(end.locator('[data-daily-next]')).toHaveClass(/btn--solid/);
  await expect(end.locator('[data-daily-tomorrow]')).toHaveText('A new sound tomorrow');
  await expect(end).not.toContainText(/streak/i);
  await expect(end.getByRole('button', { name: 'Make a card' })).toBeVisible();
});

test('header Mute button reads Unmute / Activar sonido while muted', async ({ page }) => {
  for (const [path, trigger, off, on] of [['/en', 'Sound level', 'Mute', 'Unmute'], ['/es', 'Nivel de sonido', 'Silenciar', 'Activar sonido']] as const) {
    await page.goto(path);
    await page.locator('.sound-level__toggle').click();
    await page.getByRole('button', { name: off, exact: true }).click();
    await expect(page.getByRole('button', { name: on, exact: true })).toBeVisible();
    await expect(page.locator('.sound-level__toggle')).toHaveAttribute('aria-label', new RegExp(trigger));
    await page.getByRole('button', { name: on, exact: true }).click();
    await expect(page.getByRole('button', { name: off, exact: true })).toBeVisible();
  }
});

test('My Results: real game titles, scores before the passport on phones, compact passport, no CSP console error', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    localStorage.setItem('labsound.practice', JSON.stringify({ v: 1, runs: [
      { game: 'spot', score: 3, total: 5, at: '2026-12-15T10:00:00Z', level: 'quick' },
      { game: 'pitch', score: 4, total: 5, at: '2026-12-13T10:00:00Z', level: 'normal' }] }));
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/my-results');
  await expect(page.locator('.ears__list').first()).toContainText('Spot the compressed version');
  await expect(page.locator('.ears__list').first()).toContainText('Frequency hunter');
  const practice = await page.locator('#ears-practice').boundingBox();
  const passport = await page.locator('#ears-passport').boundingBox();
  expect(practice!.y).toBeLessThan(passport!.y);
  await expect(page.locator('.ears__rooms')).toBeHidden();
  await expect(page.locator('.ears__pips li')).toHaveCount(12);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.waitForTimeout(500);
  expect(errors.filter((e) => /Content Security Policy|inline style/i.test(e))).toEqual([]);
});

test('QuickCompare: a press before its script has loaded still plays', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await page.route(/QuickCompare[^/]*\.js/, async (route) => { await held; await route.continue(); });
  await page.goto('/en');
  const pad = page.locator('[data-qc-play=A]');
  await pad.scrollIntoViewIfNeeded();
  await pad.click();
  await expect(pad).toHaveAttribute('aria-busy', 'true');
  release();
  await expect(pad).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await expect(pad).not.toHaveAttribute('aria-busy', 'true');
});

for (const cancel of ['Stop All', 'pagehide', 'second press'] as const) {
  test(`QuickCompare drops a pre-hydration press on ${cancel}`, async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/QuickCompare[^/]*\.js/, async (route) => { await held; await route.continue(); });
    await page.goto('/en');
    const pad = page.locator('[data-qc-play=A]');
    // The header Stop is on screen while anything sounds, here the wave above the demo.
    if (cancel === 'Stop All') await page.getByRole('button', { name: 'Listen to this wave' }).click();
    await pad.click();
    await expect(pad).toHaveAttribute('aria-busy', 'true');
    if (cancel === 'Stop All') await page.locator('[data-stop-all]').click();
    else if (cancel === 'pagehide') await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    else await pad.click();
    await expect(pad).not.toHaveAttribute('aria-busy', 'true');
    release();
    await expect(page.locator('[data-qc-status]')).toContainText('Press A, then B', { timeout: 30_000 });
    await expect(pad).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-qc-guess=A]')).toBeDisabled();
  });
}

test('QuickCompare loops at the output rate when it differs from the recording', async ({ page }) => {
  await page.addInitScript(() => {
    const Context = AudioContext;
    window.AudioContext = class extends Context {
      constructor(options?: AudioContextOptions) { super({ ...options, sampleRate: 32000 }); }
    };
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (message, ...args) {
      if (message?.type === 'loop' && message.range) {
        document.documentElement.setAttribute('data-loop-rate', String(message.range.sampleRate));
        document.documentElement.setAttribute('data-loop-smooth', String(message.smooth));
      }
      return Reflect.apply(post, this, [message, ...args]);
    };
  });
  await page.goto('/en');
  const pad = page.locator('[data-qc-play=A]');
  await pad.click();
  await expect(pad).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-loop-rate', '32000');
  await expect(page.locator('html')).toHaveAttribute('data-loop-smooth', 'true');
});

test('QuickCompare does not mark a side heard if the audio context cannot start', async ({ page }) => {
  await page.addInitScript(() => {
    window.AudioContext = new Proxy(AudioContext, {
      construct() { throw new Error('audio unavailable'); },
    });
  });
  await page.goto('/en');
  const pad = page.locator('[data-qc-play=A]');
  await pad.scrollIntoViewIfNeeded();
  await expect(page.locator('[data-qc-status]')).toContainText('Press A, then B', { timeout: 30_000 });
  await pad.click();
  await expect(pad).toBeDisabled();
  await expect(pad.locator('.qc__label')).toHaveText('Play');
  await expect(pad).toHaveAttribute('aria-pressed', 'false');
});

test('QuickCompare drops a hydrated press during a held download on Stop All', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/audio/brushed-cymbals/**', async (route) => { await held; await route.continue(); });
  await page.goto('/en');
  const pad = page.locator('[data-qc-play=A]');
  await pad.scrollIntoViewIfNeeded();
  await expect(pad.locator('xpath=ancestor::astro-island')).not.toHaveAttribute('ssr', '');
  await pad.click();
  await expect(pad).toHaveAttribute('aria-busy', 'true');
  await page.locator('[data-stop-all]').click();
  await expect(pad).not.toHaveAttribute('aria-busy', 'true');
  release();
  await expect(page.locator('[data-qc-status]')).toContainText('Press A, then B', { timeout: 30_000 });
  await expect(pad).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-qc-guess=A]')).toBeDisabled();
});
