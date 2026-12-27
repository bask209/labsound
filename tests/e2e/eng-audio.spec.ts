import { expect, test } from '@playwright/test';

test.use({
  viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  launchOptions: { args: ['--autoplay-policy=user-gesture-required'] },
});

test.describe('first sound on touch', () => {

  test('a fresh touch retries resume on release and plays only a preview', async ({ page }) => {
    await page.addInitScript(() => {
      const resume = AudioContext.prototype.resume;
      const start = OscillatorNode.prototype.start;
      const NativeContext = AudioContext;
      let resumed = false;
      window.AudioContext = class extends NativeContext {
        override get state(): AudioContextState { return resumed ? super.state : 'suspended'; }
      };
      const trace = { attempts: [] as string[], starts: 0, ends: 0 };
      Object.assign(window, { audioTrace: trace });
      let phase = 'before touch';
      for (const name of ['pointerdown', 'pointerup', 'click']) {
        document.addEventListener(name, (e) => { if (e.isTrusted) phase = e.type; }, true);
      }
      AudioContext.prototype.resume = function () {
        trace.attempts.push(phase);
        // Model the resume that stays pending until a trusted release, even if the runner activates early.
        if (phase !== 'pointerup' && phase !== 'click') return new Promise<void>(() => {});
        return resume.call(this).then(() => { resumed = true; });
      };
      OscillatorNode.prototype.start = function (when) {
        trace.starts++;
        this.addEventListener('ended', () => trace.ends++);
        start.call(this, when);
      };
    });
    await page.goto('/en');
    const pad = page.getByRole('application', { name: /Sound pad/ });
    await expect(pad).toBeInViewport();
    const box = (await pad.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
      { x: box.x + box.width * .4, y: box.y + box.height * .45 },
    ] });
    await expect(pad).toHaveClass(/is-dragging/);
    await expect(pad).not.toHaveAttribute('aria-label', /Playing\./);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    const trace = () => page.evaluate(() => (window as unknown as {
      audioTrace: { attempts: string[]; starts: number; ends: number };
    }).audioTrace);
    await expect.poll(async () => (await trace()).ends).toBe(24);
    const result = await trace();
    expect(result.attempts.slice(0, 2)).toEqual(['pointerdown', 'pointerup']);
    expect(result.starts).toBe(24);
    await expect(pad).not.toHaveAttribute('aria-label', /Playing\./);
  });

  test('blocked playback offers a localized button that retries from its own gesture', async ({ page }) => {
    await page.addInitScript(() => {
      const resume = AudioContext.prototype.resume;
      const NativeContext = AudioContext;
      window.AudioContext = class extends NativeContext {
        override get state(): AudioContextState {
          return unlocked ? super.state : 'suspended';
        }
      };
      let unlocked = false;
      document.addEventListener('click', (event) => {
        if (event.isTrusted && event.target instanceof Element && event.target.closest('.pad__enable')) unlocked = true;
      }, true);
      AudioContext.prototype.resume = function () {
        return unlocked ? resume.call(this) : new Promise<void>(() => {});
      };
    });
    await page.goto('/es');
    await page.locator('.pad__surface').tap();
    const enable = page.getByRole('button', { name: 'Toca para activar el sonido' });
    await expect(enable).toBeVisible();
    await enable.tap();
    await expect(enable).toHaveCount(0);
    await expect(page.locator('.pad__steps li').first()).toHaveClass('is-done');
  });
});

for (const locale of ['en', 'es']) {
  test(`/${locale}: the fresh tap is audible and peaks at or below −12 dBFS`, async ({ page }) => {
    await page.addInitScript(() => {
      const connect = AudioNode.prototype.connect;
      const probe = { peak: 0 };
      Object.assign(window, { padPeakProbe: probe });
      AudioNode.prototype.connect = function (this: AudioNode, target: AudioNode | AudioParam, output?: number, input?: number) {
        if (target instanceof AudioDestinationNode) {
          const analyser = this.context.createAnalyser();
          analyser.fftSize = 8192;
          Reflect.apply(connect, this, [analyser]);
          const samples = new Float32Array(analyser.fftSize);
          const interval = window.setInterval(() => {
            analyser.getFloatTimeDomainData(samples);
            for (const value of samples) probe.peak = Math.max(probe.peak, Math.abs(value));
          }, 16);
          window.addEventListener('pagehide', () => clearInterval(interval), { once: true });
        }
        return Reflect.apply(connect, this, target instanceof AudioNode ? [target, output, input] : [target, output]);
      } as typeof AudioNode.prototype.connect;
    });
    await page.goto(`/${locale}`);
    const pad = page.locator('.pad__surface');
    const box = (await pad.boundingBox())!;
    // Start near the top of the surface, where the harmonic sum is greatest.
    await page.touchscreen.tap(box.x + box.width * .33, box.y + 28);
    const peak = () => page.evaluate(() => (window as unknown as { padPeakProbe: { peak: number } }).padPeakProbe.peak);
    await expect.poll(peak).toBeGreaterThan(.003);
    await expect(page.locator('[data-stop-all]')).toBeHidden();
    expect(20 * Math.log10(await peak())).toBeLessThanOrEqual(-12);
  });
}

test('a quick tap rings for about 0.8 s; a slide ends when the finger lifts', async ({ page }) => {
  await page.addInitScript(() => {
    const trace = { start: 0, end: 0 };
    Object.assign(window, { ring: trace });
    const start = ConstantSourceNode.prototype.start;
    ConstantSourceNode.prototype.start = function (when) {
      trace.start = this.context.currentTime; trace.end = 0;
      this.addEventListener('ended', () => { trace.end = this.context.currentTime; });
      start.call(this, when);
    };
  });
  await page.goto('/en');
  const pad = page.locator('.pad__surface');
  await expect(page.locator('astro-island:has(.pad)')).not.toHaveAttribute('ssr', { timeout: 15_000 });
  const box = (await pad.boundingBox())!;
  const ring = () => page.evaluate(() => { const r = (window as unknown as { ring: { start: number; end: number } }).ring; return r.end ? r.end - r.start : 0; });
  await page.touchscreen.tap(box.x + box.width * .4, box.y + box.height * .5);
  await expect.poll(ring).toBeGreaterThan(.75);
  expect(await ring()).toBeLessThan(1.1);

  const touch = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: box.y + box.height * .5 }] });
  await send('touchStart', box.x + box.width * .4);
  await expect(pad).toHaveAttribute('aria-label', /Playing\./);
  await send('touchMove', box.x + box.width * .6);
  await send('touchEnd');
  await expect(pad).not.toHaveAttribute('aria-label', /Playing\./, { timeout: 500 });
});

test('a stationary press earns only play; direction and Spectrum require their own actions', async ({ page }) => {
  await page.goto('/en');
  const pad = page.locator('.pad__surface');
  const steps = page.locator('.pad__steps li');
  const box = (await pad.boundingBox())!;
  const x = box.x + box.width * .7;
  const y = box.y + box.height * .42;
  const touch = await page.context().newCDPSession(page);
  const press = async (type: 'touchStart' | 'touchMove' | 'touchEnd', px = x, py = y) => {
    await touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: px, y: py }] });
  };

  await press('touchStart');
  await press('touchEnd');
  await expect(steps.nth(0)).toHaveClass('is-done');
  await expect(page.locator('.pad__steps .is-done')).toHaveCount(1);
  await expect(page.locator('[data-stop-all]')).toBeHidden();

  await press('touchStart');
  await press('touchMove', x - 46, y);
  await expect(steps.nth(1)).toHaveClass('is-done');
  await expect(steps.nth(2)).not.toHaveClass('is-done');
  await press('touchMove', x - 46, y - 34);
  await expect(steps.nth(2)).toHaveClass('is-done');
  await expect(steps.nth(3)).not.toHaveClass('is-done');
  await press('touchEnd');

  await page.locator('.pad').getByRole('button', { name: 'Spectrum' }).tap();
  await expect(page.locator('.pad__win')).toContainText('Fourier synthesis');
  await expect(page.locator('.pad__next')).toBeInViewport({ ratio: 1 });
});

for (const [width, height] of [[1440, 900], [1280, 800], [390, 844], [360, 780]]) {
  for (const locale of ['en', 'es']) {
    test(`/${locale} at ${width}×${height} keeps the pad and its next action on screen`, async ({ browser, baseURL }) => {
      const page = await browser.newPage({ viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500 });
      try {
        await page.goto(`${baseURL}/${locale}`);
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator('.pad__surface')).toBeInViewport({ ratio: 1 });
        await expect(page.locator('.pad__steps')).toBeInViewport({ ratio: 1 });
        await expect(page.locator('.pad__next')).toBeInViewport({ ratio: 1 });
        await expect(page.locator('.sound-level__toggle')).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      } finally {
        await page.close();
      }
    });
  }
}

test('a slow audio start still plays the key press (no second press needed)', async ({ page }) => {
  // Busy devices and some Firefox builds take over a second to resume audio. The press must survive that.
  await page.addInitScript(() => {
    // Contexts report 'suspended' until a resume that takes 1.5 s has completed (CI Chromium would otherwise start running).
    const stateOf = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state')!.get!;
    const resumed = new WeakSet<object>();
    Object.defineProperty(BaseAudioContext.prototype, 'state', {
      configurable: true,
      get(this: BaseAudioContext) { const s = stateOf.call(this); return s === 'running' && !resumed.has(this) ? 'suspended' : s; },
    });
    const resume = AudioContext.prototype.resume;
    AudioContext.prototype.resume = function (this: AudioContext) {
      return new Promise<void>((done, fail) => setTimeout(() => resume.call(this).then(() => { resumed.add(this); done(); }, fail), 1500));
    };
  });
  await page.goto('/en');
  await expect(page.locator('astro-island:has(.pad)')).not.toHaveAttribute('ssr', { timeout: 15_000 });
  const pad = page.getByRole('application', { name: /Sound pad/ });
  await pad.focus();
  await page.keyboard.press('Space');
  await expect(pad).toHaveAttribute('aria-label', /Playing\./, { timeout: 5_000 });
});
