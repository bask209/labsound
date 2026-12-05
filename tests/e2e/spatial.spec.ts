import { test, expect, type ElementHandle, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Keep recording overhead out of software WebGL and playback tests.
test.use({ actionTimeout: 10_000, trace: 'off' });

test.describe('3D scenes', () => {
  const scenes = [
    { label: 'Fourier', en: '/en/museum/fourier', es: '/es/museo/fourier', slug: 'fourier',
      presets: ['Three-quarter', 'From the side', 'From the end'], pick: /Harmonic \d+ ·/, fallback: '.ff__phasor-canvas',
      instrument: '.ff__phasors', play: 'Listen to the mix' },
    { label: 'DSD', en: '/en/museum/dsd', es: '/es/museo/dsd', slug: 'dsd',
      presets: ['Across the orders', 'Spectrum profile', 'From above'], pick: /Hz · order \d+ · .*dBFS\/Hz/,
      fallback: '[data-testid="dsd-landscape-2d"]', instrument: '[aria-labelledby="dsd-landscape"]', play: 'Play the converted DSD' },
    { label: 'Stereo', en: '/en/museum/stereo', es: '/es/museo/estereo', slug: 'stereo',
      presets: ['Through time', 'Goniometer (M/S)', 'Front (L/R)'], pick: /Frame [\d,]+ · .* L .* R .* M .* S /,
      fallback: '.st__scope canvas', instrument: '.st__right', play: 'Play in stereo' },
  ];

  test.beforeEach(async ({ page }) => {
    await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
  });

  async function switchTo3d(page: Page) {
    const button = page.getByRole('button', { name: '3D', exact: true });
    await expect(button).toBeVisible();
    await expect(button.locator('xpath=ancestor::astro-island[@ssr]')).toHaveCount(0);
    await button.click();
    return page.getByTestId('spatial-viewport');
  }

  async function open3d(page: Page, route: string) {
    await page.goto(route);
    return switchTo3d(page);
  }

  async function auditRoom(page: Page, browserName: string) {
    const axe = new AxeBuilder({ page }).include('.room-body').options({ resultTypes: ['violations'] })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']);
    // Scan Firefox's single-document rooms before the interaction assertions to
    // avoid the content-process crash reproduced in docs/review/PERFORMANCE.md.
    if (browserName === 'firefox') axe.setLegacyMode(true);
    const results = await axe.analyze();
    expect(results.violations).toEqual([]);
  }

  async function requireWebGlDraw(page: Page) {
    const unavailable = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const gl = canvas.getContext('webgl2', { antialias: false });
      if (!gl) return 'Browser cannot create a WebGL 2 context';
      try {
        // Creating a context alone passes on hosts where the software shader compiler crashes.
        const program = gl.createProgram();
        if (!program) return 'Browser cannot create a WebGL 2 shader program';
        const shaders = [
          [gl.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(0,0,0,1);gl_PointSize=1.0;}'],
          [gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;out vec4 color;void main(){color=vec4(1,0,0,1);}'],
        ] as const;
        for (const [type, source] of shaders) {
          const shader = gl.createShader(type)!;
          gl.shaderSource(shader, source);
          gl.compileShader(shader);
          gl.attachShader(program, shader);
        }
        gl.linkProgram(program);
        gl.useProgram(program);
        gl.drawArrays(gl.POINTS, 0, 1);
        const pixel = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        if (pixel[0] !== 255 || pixel[3] !== 255) {
          // Chromium reports a software GPU-process crash asynchronously after readPixels returns.
          if (!gl.isContextLost()) await new Promise<void>((resolve) => {
            canvas.addEventListener('webglcontextlost', () => resolve(), { once: true });
            setTimeout(resolve, 1_000);
          });
          if (gl.isContextLost()) return 'Browser lost the WebGL 2 context during a minimal shader draw';
          throw new Error(`WebGL 2 probe did not draw opaque red (GL error ${gl.getError()}): ${pixel}`);
        }
        return '';
      } finally {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    });
    test.skip(Boolean(unavailable), unavailable);
  }

  for (const scene of scenes) {
    test(`${scene.label} keyboard presets, picking, reduced motion and axe`, async ({ page, browserName }) => {
      await requireWebGlDraw(page);
      const errors: string[] = [];
      const imports: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('request', (request) => {
        if (/\/(?:three\.(?:core|module)|spatialRenderer)\./.test(request.url())) imports.push(request.url());
      });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(scene.en);
      expect(imports).toEqual([]);
      const viewport = await switchTo3d(page);
      await viewport.and(page.locator('[aria-busy="false"]')).waitFor({ state: 'visible', timeout: 30_000 });
      expect(imports.length).toBeGreaterThan(0);
      await viewport.scrollIntoViewIfNeeded();
      if (browserName === 'firefox') await auditRoom(page, browserName);
      await viewport.focus();
      const preset = (i: number) => page.getByRole('button', { name: scene.presets[i], exact: true });
      // The visible axis overlays show the camera projection. Hidden labels keep their last positions.
      const pose = () => viewport.locator('.spatial__axis:not([hidden])').evaluateAll((axes: HTMLElement[]) =>
        axes.filter((axis) => axis.style.left).map((axis) => `${axis.style.left} ${axis.style.top}`));
      await expect(preset(0)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => (await pose()).length).toBeGreaterThan(0);
      const home = await pose();
      await viewport.press('2');
      await expect(preset(1)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(pose).not.toEqual(home);
      const side = await pose();
      // The projected axes stay put after the immediate change in reduced-motion mode.
      await page.evaluate(() => new Promise<void>((done) => {
        const start = performance.now();
        const wait = () => performance.now() - start < 260 ? requestAnimationFrame(wait) : done();
        requestAnimationFrame(wait);
      }));
      expect(await pose()).toEqual(side);
      await viewport.press('3');
      await expect(preset(2)).toHaveAttribute('aria-pressed', 'true');
      await viewport.press('1');
      await expect(preset(0)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(pose).toEqual(home);
      await viewport.press('ArrowRight');
      await viewport.press('ArrowUp');
      await viewport.press('+');
      await expect.poll(pose).not.toEqual(home);
      await viewport.press('-');
      await viewport.press('Home');
      await expect.poll(pose).toEqual(home);

      const readout = page.getByTestId('spatial-readout');
      const box = (await viewport.boundingBox())!;
      // Sweep a short section across the rendered data, avoiding any DOM overlays.
      for (const y of [0.5, 0.42, 0.57, 0.35, 0.65]) {
        for (const x of [0.5, 0.4, 0.6, 0.32, 0.68]) {
          await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
          if (scene.pick.test(await readout.innerText())) break;
        }
        if (scene.pick.test(await readout.innerText())) break;
      }
      await expect(readout).toHaveText(scene.pick);
      if (scene.slug === 'fourier') await expect(page.locator('.ff__fader.spatial__selection')).toHaveCount(1);
      if (browserName !== 'firefox') await auditRoom(page, browserName);
      expect(errors).toEqual([]);
    });

    test(`${scene.label} localized fallback and axe with WebGL off`, async ({ page, browserName }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
          return ['webgl', 'webgl2', 'experimental-webgl'].includes(type) ? null : Reflect.apply(original, this, [type, ...args]);
        } as typeof original;
      });
      await open3d(page, scene.es);
      await page.getByText('3D no está disponible', { exact: false }).waitFor({ state: 'visible', timeout: 30_000 });
      await auditRoom(page, browserName);
      await expect(page.getByRole('button', { name: '2D', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator(scene.fallback)).toBeVisible();
      expect(errors).toEqual([]);
    });
  }

  test('restores the same context after showing the localized 2D instrument', async ({ page }) => {
    await requireWebGlDraw(page);
    await page.goto(scenes[0].es);
    const viewport = await switchTo3d(page);
    await expect(viewport).toHaveAttribute('aria-busy', 'false');
    await viewport.scrollIntoViewIfNeeded();
    const canvas = await viewport.locator('canvas').elementHandle() as ElementHandle<HTMLCanvasElement>;
    expect(canvas).not.toBeNull();
    await canvas!.evaluate((element) => {
      const context = element.getContext('webgl2')!;
      const extension = context.getExtension('WEBGL_lose_context')!;
      element.addEventListener('test-restore-context', () => extension.restoreContext(), { once: true });
      extension.loseContext();
    });
    const fallback = page.locator(scenes[0].fallback);
    await expect(fallback).toBeVisible();
    await expect(viewport).toBeHidden();
    await expect(page.locator('[role="status"]').filter({ hasText: 'La vista 3D perdió la conexión' })).toBeVisible();
    await canvas!.evaluate((element) => element.dispatchEvent(new Event('test-restore-context')));
    await expect(viewport).toBeVisible();
    await expect(fallback).toBeHidden();
    expect(await canvas!.evaluate((element) => element.isConnected && !element.getContext('webgl2')!.isContextLost())).toBe(true);
    await expect(viewport.locator('canvas')).toHaveCount(1);
    await page.getByRole('button', { name: '2D', exact: true }).click();
    await expect(viewport).toHaveCount(0);
    await expect.poll(() => canvas!.evaluate((element) => element.getContext('webgl2')!.isContextLost())).toBe(true);
  });

  test('screenshots at 1440 and 390 px in both languages', async ({ page }) => {
    test.skip(!process.env.SPATIAL_EVIDENCE, 'Opt-in screenshot evidence');
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const scene of scenes) {
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
        for (const locale of ['en', 'es'] as const) {
          const viewport = await open3d(page, scene[locale]);
          await expect(viewport).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 });
          await page.locator(scene.instrument).evaluate((el) => {
            el.scrollIntoView({ block: 'start' });
            window.scrollBy(0, -82);
          });
          await expect(viewport).toBeInViewport();
          await page.screenshot({ path: `docs/evidence/shots/3d/${scene.slug}-${locale}-${width}.jpg`, quality: 91 });
        }
      }
    }
    expect(errors).toEqual([]);
  });

  for (const scene of scenes) {
    test(`${scene.label} playback frame timing`, async ({ page }) => {
      test.skip(!process.env.SPATIAL_TIMING, 'Opt-in frame timing and audio continuity measurement');
      test.setTimeout(90_000);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(() => {
        const Original = AudioWorkletNode;
        window.AudioWorkletNode = class extends Original {
          constructor(...args: ConstructorParameters<typeof Original>) {
            super(...args);
            if (!args[1].includes('transport')) return;
            const diagnostics = document.documentElement.dataset;
            diagnostics.audioUnderruns = '0';
            this.port.addEventListener('message', ({ data }) => {
              if (data.type === 'state') {
                diagnostics.audioPosition = String(data.positionFrames);
                diagnostics.audioStatus = data.status;
              }
              if (data.type === 'underrun' || data.type === 'late') diagnostics.audioUnderruns = String(data.underruns);
            });
          }
        };
      });
      await page.setViewportSize({ width: 1440, height: 900 });
      const viewport = await open3d(page, scene.en);
      await expect(viewport).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 });
      if (scene.slug === 'dsd') await page.getByRole('button', { name: 'Convert DSD to PCM', exact: true }).click();
      await page.getByRole('button', { name: scene.play, exact: true }).click({ timeout: 30_000 });
      const diagnostics = page.locator('html');
      await expect(diagnostics).toHaveAttribute('data-audio-status', 'playing');
      await expect(diagnostics).toHaveAttribute('data-audio-position', /[1-9]/);
      await viewport.scrollIntoViewIfNeeded();
      if (scene.slug !== 'dsd') await expect(viewport).toHaveAttribute('data-position-frames', /[1-9]/);
      // The piano-nocturne DSD fixture is two seconds long.
      const duration = scene.slug === 'dsd' ? 1_250 : 3_000;
      const result = await viewport.evaluate((el, duration) => new Promise<{
        intervals: number[]; underruns: number; reports: number; stillPlaying: boolean;
      }>((resolve) => {
        const intervals: number[] = [];
        const start = performance.now();
        let previous = 0, reports = 0, frame = '';
        const stats = document.documentElement.dataset;
        const measure = (time: number) => {
          if (previous) intervals.push(time - previous);
          previous = time;
          if (frame !== stats.audioPosition) reports++;
          frame = stats.audioPosition ?? '';
          // Repaint the static landscape during playback under sustained camera input.
          if (el.getAttribute('aria-label') === 'Noise-shaping landscape') {
            el.dispatchEvent(new KeyboardEvent('keydown', { key: intervals.length % 2 ? 'ArrowRight' : 'ArrowLeft' }));
          }
          if (time - start < duration) requestAnimationFrame(measure);
          else resolve({ intervals, underruns: Number(stats.audioUnderruns), reports, stillPlaying: stats.audioStatus === 'playing' });
        };
        requestAnimationFrame(measure);
      }), duration);
      expect(result.reports).toBeGreaterThan(5);
      expect(result.stillPlaying).toBe(true);
      expect(result.underruns).toBe(0);
      const sorted = [...result.intervals].sort((a, b) => a - b);
      const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1].toFixed(1);
      console.log(`3D-TIMING ${scene.slug}: ${sorted.length} intervals, p50 ${percentile(0.5)} ms, p95 ${percentile(0.95)} ms, max ${percentile(1)} ms, ${result.reports} engine positions, ${result.underruns} underruns`);
      expect(errors).toEqual([]);
    });
  }
});
