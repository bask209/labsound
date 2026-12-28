import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const rooms = [
  { id: 'waves', en: 'waves', es: 'ondas', visual: '.if__canvas' },
  { id: 'fourier', en: 'fourier', es: 'fourier', visual: '.room-play .ff__plot' },
  { id: 'frequency', en: 'frequency-universe', es: 'universo-de-frecuencias', visual: '.sx__map' },
  { id: 'microscope', en: 'digital-microscope', es: 'microscopio-digital', visual: '.mic__scope canvas' },
  { id: 'stereo', en: 'stereo', es: 'estereo', visual: '.st__stage' },
  { id: 'lossless', en: 'lossless', es: 'sin-perdida', visual: '.ll__preview canvas' },
] as const;

const action = (page: Page) => page.locator('.room-play__action button').first();
// The stamp moment is the global toast (StampToast), not an inline message in the room.
const stamp = (page: Page) => page.locator('.stamp-toast__card');
const reveal = (page: Page) => page.locator('.predict__reveal');
const passport = (page: Page, id: string) => page.evaluate((key) =>
  JSON.parse(localStorage.getItem('labsound.progress') ?? '{}').stamps?.[`exhibit.${key}`] ?? null, id);
const open = async (page: Page, id: typeof rooms[number]['id']) => {
  await page.goto(`/en/museum/${rooms.find((room) => room.id === id)!.en}`);
  await expect(page.locator('.room-opener astro-island[ssr]')).toHaveCount(0);
};

async function screenshot(page: Page, name: string) {
  const directory = process.env.ROOMS_A_SHOTS;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, `${name}.png`) });
}

for (const { width, height, locale, theme } of [
  { width: 1440, height: 900, locale: 'en', theme: 'light' },
  { width: 1280, height: 800, locale: 'es', theme: 'dark' },
  { width: 390, height: 844, locale: 'en', theme: 'dark' },
  { width: 360, height: 780, locale: 'es', theme: 'light' },
] as const) {
  test(`all six openers fit at ${width}×${height}, ${locale} ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      const Original = window.AudioContext;
      Object.defineProperty(window, 'AudioContext', {
        value: class extends Original { constructor(options?: AudioContextOptions) {
          super(options);
          document.documentElement.dataset.createdAudioContext = '';
        } },
      });
    });
    for (const room of rooms) {
      await page.goto(`/${locale}/${locale === 'en' ? 'museum' : 'museo'}/${room[locale]}`);
      await expect(page.locator('.room-opener astro-island[ssr]')).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      await expect(action(page)).toBeEnabled();
      await expect(page.locator('.predict__q')).toBeInViewport({ ratio: 1 });
      await expect(action(page)).toBeInViewport({ ratio: 1 });
      await expect(page.locator(room.visual)).toBeInViewport({ ratio: 1 });
      const button = (await action(page).boundingBox())!;
      expect(button.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect(await passport(page, room.id)).toBeNull();
      expect(await page.locator('html').getAttribute('data-created-audio-context')).toBeNull();
      await expect(page.locator('.room-why')).not.toHaveAttribute('open', '');
      await expect(page.locator('.nextroom__door')).toBeVisible();
      if (process.env.ROOMS_A_SHOTS) {
        if (room.id === 'frequency') await expect(page.locator('.sx__status')).toHaveCount(0);
        await screenshot(page, `${room.id}-${width}-${theme}`);
      }
    }
  });
}

async function playThenStopAtSamePoint(page: Page) {
  await expect(action(page)).toBeEnabled();
  await action(page).scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const before = (await action(page).boundingBox())!;
  const x = before.x + before.width - 10, y = before.y + before.height / 2;
  await page.mouse.click(x, y);
  await expect(action(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(action(page)).toBeEnabled();
  const after = (await action(page).boundingBox())!;
  expect(after.x).toBeCloseTo(before.x);
  expect(after.y).toBeCloseTo(before.y);
  expect(after.width).toBeCloseTo(before.width);
  expect(after.height).toBeCloseTo(before.height);
  await page.mouse.click(x, y);
  await expect(action(page)).toHaveAttribute('aria-pressed', 'false');
}

test('Waves reveals cancellation and awards one stamp, with stable playback', async ({ page }) => {
  await open(page, 'waves');
  await page.locator('.predict__opt').first().click();
  await expect(page.locator('.predict__hint')).toContainText('move the listener until you find a quieter spot');
  await expect(reveal(page)).toHaveCount(0);
  await playThenStopAtSamePoint(page);
  expect(await passport(page, 'waves')).toBeNull();
  await action(page).click();
  await expect(action(page)).toHaveAttribute('aria-pressed', 'true');
  const listener = page.getByRole('button', { name: /^Listener:/ });
  await listener.press('Shift+ArrowUp');
  await page.getByLabel('Speaker 2 in opposite polarity').check();
  const field = page.locator('.if__stage');
  await field.scrollIntoViewIfNeeded();
  const plot = (await field.boundingBox())!;
  const ear = (await listener.boundingBox())!;
  const x = ear.x + ear.width / 2;
  await page.mouse.move(x, ear.y + ear.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, plot.y + plot.height / 2, { steps: 6 });
  await expect(page.locator('.if .readouts')).toContainText('Cancellation');
  await expect(reveal(page)).toHaveCount(0);
  expect((await field.boundingBox())!.y).toBe(plot.y);
  await page.mouse.up();
  await expect(reveal(page)).toContainText('the two waves cancel each other');
  await expect(stamp(page)).toContainText(/Room stamp earned · 1 of 12/);
  await expect(stamp(page).getByRole('link', { name: /Next: Fourier Factory/ })).toBeVisible();
  const original = await passport(page, 'waves');
  expect(original).toBeTruthy();
  await page.evaluate(() => window.scrollTo(0, 0));
  await screenshot(page, 'waves-stamp');
  await page.reload();
  await page.getByLabel('Speaker 2 in opposite polarity').check();
  await action(page).click();
  await expect(reveal(page)).toBeVisible();
  await expect(stamp(page)).toHaveCount(0);
  expect(await passport(page, 'waves')).toBe(original);
});

test('Fourier awards a stamp for listening to an edited wave', async ({ page }) => {
  await open(page, 'fourier');
  await playThenStopAtSamePoint(page);
  expect(await passport(page, 'fourier')).toBeNull();
  await page.getByRole('button', { name: 'Add harmonic 2' }).click();
  expect(await passport(page, 'fourier')).toBeNull();
  await playThenStopAtSamePoint(page);
  await expect(reveal(page)).toContainText('active harmonics');
  await expect(stamp(page)).toBeVisible();
});

test('Microscope folds 5 kHz to 3 kHz at 8 kHz sampling', async ({ page }) => {
  await open(page, 'microscope');
  await playThenStopAtSamePoint(page);
  expect(await passport(page, 'microscope')).toBeNull();
  await page.getByRole('button', { name: 'Try 8 kHz sampling' }).click();
  await playThenStopAtSamePoint(page);
  await expect(reveal(page)).toContainText(/5,000 Hz.*8 kHz.*3,000 Hz/);
  await expect(stamp(page)).toBeVisible();
});

test('Stereo earns the stamp by moving the sound', async ({ page }) => {
  await open(page, 'stereo');
  await page.locator('.predict__opt').first().click();
  await expect(page.locator('.predict__hint')).toContainText('move Balance away from the centre');
  await playThenStopAtSamePoint(page);
  await expect(reveal(page)).toHaveCount(0);
  expect(await passport(page, 'stereo')).toBeNull();
  await action(page).click();
  await expect(action(page)).toHaveAttribute('aria-pressed', 'true');
  const balance = page.getByRole('slider', { name: /^Balance/ });
  await balance.focus();
  await balance.press('End');
  await expect(reveal(page)).toContainText(/left channel.*right speaker/);
  await expect(stamp(page)).toBeVisible();
});

test('Lossless reveals measured changes after verification', async ({ page }) => {
  await open(page, 'lossless');
  await expect(reveal(page)).toHaveCount(0);
  await expect(page.locator('.ll__result')).toHaveCount(0);
  await page.locator('.predict__opt').first().click();
  await action(page).click();
  await expect(reveal(page)).toContainText(/4,096 samples.*changed 0 samples/);
  await expect(page.locator('.ll__result')).toContainText('0 differences');
  await screenshot(page, 'lossless-verified');
  await expect(stamp(page)).toBeVisible();
  await page.getByRole('button', { name: 'White noise' }).click();
  await expect(reveal(page)).toHaveCount(0);
  await action(page).click();
  await expect(reveal(page)).toContainText('changed 0 samples');
  expect(await passport(page, 'lossless')).toBeTruthy();
});

test('Frequency map probes and plays without WebGL', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      return /^webgl/.test(type) ? null : Reflect.apply(original, this, [type, ...args]);
    } as typeof original;
  });
  await open(page, 'frequency');
  const map = page.locator('.sx__stage');
  await expect(map).toHaveAttribute('data-cpu', '');
  await page.getByRole('button', { name: '3D landscape' }).click();
  await expect(page.getByRole('button', { name: '3D landscape' })).toBeDisabled();
  await expect(map).toHaveAttribute('data-cpu', '');
  await expect(page.locator('.sx__card, .sx__status')).toHaveCount(0);
  await map.focus();
  await map.press('ArrowRight');
  await map.press('Enter');
  // Probing while silent earns nothing: the visitor has to hear it.
  expect(await passport(page, 'frequency')).toBeNull();
  await action(page).click();
  await expect(action(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await passport(page, 'frequency')).toBeNull();
  await map.press('ArrowRight');
  await map.press('Enter');
  await expect(reveal(page)).toContainText(/You picked .*Hz/);
  await expect(stamp(page)).toBeVisible();
  expect(await passport(page, 'frequency')).toBeTruthy();
  await action(page).click();
  await playThenStopAtSamePoint(page);
});

test('Frequency context loss closes the tour and restores the CPU map', async ({ page }) => {
  // Stand in for the renderer so the loss path runs even on Chromium hosts without WebGL.
  await page.route(/\/explorerScene[.-][^/]+\.js$/, (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `
      export const pose2d = () => ({ morph: 0 });
      export const pose3d = () => ({ morph: 1 });
      export async function createExplorer(host, config) {
        const canvas = document.createElement('canvas');
        canvas.className = 'sx__gl';
        canvas.addEventListener('webglcontextlost', config.onLost);
        host.prepend(canvas);
        return {
          backend: 'Test renderer', aspect: 1, pose: pose3d(),
          go(pose) { this.pose = pose; },
          onFrame() {}, invalidate() {}, setDrift() {}, setHighlight() {}, setPlayhead() {},
          project() { return { x: 0, y: 0, ok: true }; },
          dispose() { canvas.remove(); }
        };
      }
    `,
  }));
  await open(page, 'frequency');
  await page.getByRole('button', { name: '3D landscape' }).click();
  await page.getByRole('button', { name: 'Take the tour' }).click();
  await expect(page.locator('.sx__card')).toBeVisible();
  await page.locator('.sx__gl').dispatchEvent('webglcontextlost', { cancelable: true });
  await expect(page.locator('.sx__card, .sx__status, .sx__gl')).toHaveCount(0);
  await expect(page.locator('.sx__stage')).toHaveAttribute('data-cpu', '');
  await expect(page.locator('.sx__map')).toBeVisible();
});

test('Stereo: nudging the balance in silence earns nothing; hearing it does', async ({ page }) => {
  await open(page, 'stereo');
  const balance = page.getByRole('slider', { name: /^Balance/ });
  await balance.focus();
  await balance.press('End');
  await expect(reveal(page)).toHaveCount(0);
  expect(await passport(page, 'stereo')).toBeNull();
  await expect(action(page)).toBeEnabled();
  await action(page).click();
  await expect(reveal(page)).toContainText(/left channel.*right speaker/);
  expect(await passport(page, 'stereo')).toBeTruthy();
});

test('Waves: flipping the polarity in silence earns nothing', async ({ page }) => {
  await open(page, 'waves');
  await page.getByLabel('Speaker 2 in opposite polarity').check();
  await page.getByRole('button', { name: /^Listener:/ }).press('Shift+ArrowUp');
  await expect(reveal(page)).toHaveCount(0);
  expect(await passport(page, 'waves')).toBeNull();
});

test('Waves: a slow drag through the field reaches the quiet spot while the tone plays', async ({ page }) => {
  await open(page, 'waves');
  await page.getByLabel('Speaker 2 in opposite polarity').check();
  await action(page).click();
  await expect(action(page)).toHaveAttribute('aria-pressed', 'true');
  const field = page.locator('.if__stage');
  await field.scrollIntoViewIfNeeded();
  const plot = (await field.boundingBox())!;
  const ear = (await page.getByRole('button', { name: /^Listener:/ }).boundingBox())!;
  const x = ear.x + ear.width / 2;
  await page.mouse.move(x, ear.y + ear.height / 2);
  await page.mouse.down();
  for (let y = plot.y + 4; y < plot.y + plot.height - 4; y += 2) await page.mouse.move(x, y);
  await page.mouse.up();
  await expect(reveal(page)).toContainText(/quieter|silent/);
  expect(await passport(page, 'waves')).toBeTruthy();
});

test('Frequency Universe repaints the map after the 3D view falls back', async ({ page }) => {
  await page.route(/\/explorerScene[.-][^/]+\.js$/, (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `
      export const pose2d = () => ({ morph: 0 });
      export const pose3d = () => ({ morph: 1 });
      export async function createExplorer(host, config) {
        const canvas = document.createElement('canvas');
        canvas.className = 'sx__gl';
        canvas.addEventListener('webglcontextlost', config.onLost);
        host.prepend(canvas);
        // Like the real scene: taking over the shared stage wipes the 2D map canvas.
        const map = host.querySelector('.sx__map');
        if (map) { map.width = map.width; }
        return { backend: 'Test renderer', aspect: 1, pose: pose3d(), go() {}, onFrame() {}, invalidate() {}, setDrift() {}, setHighlight() {}, setPlayhead() {},
          project() { return { x: 0, y: 0, ok: true }; }, dispose() { canvas.remove(); } };
      }
    `,
  }));
  await open(page, 'frequency');
  const painted = () => page.locator('.sx__map').evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d')!;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const bg = [data[0], data[1], data[2], data[3]];
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] !== bg[0] || data[i + 1] !== bg[1] || data[i + 2] !== bg[2] || data[i + 3] !== bg[3]) n++;
    return n;
  });
  await expect.poll(painted).toBeGreaterThan(5000);
  const before = await painted();
  await page.getByRole('button', { name: '3D landscape' }).click();
  await expect(page.locator('.sx__gl')).toHaveCount(1);
  await page.locator('.sx__gl').dispatchEvent('webglcontextlost', { cancelable: true });
  await expect(page.locator('.sx__gl')).toHaveCount(0);
  await expect(page.locator('.sx__stage')).toHaveAttribute('data-cpu', '');
  await expect.poll(painted).toBeGreaterThan(before * 0.9);
});

test('Microscope: the aliasing demo zooms to the fold and the lens badge sits outside the plot', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, 'microscope');
  await page.getByRole('button', { name: 'Try 8 kHz sampling' }).click();
  await expect(page.locator('.mic .k--c')).toContainText(/3,000 Hz/);
  const canvas = (await page.locator('.mic__scope canvas').boundingBox())!;
  const lens = (await page.locator('.mic__lens').boundingBox())!;
  expect(lens.y + lens.height).toBeLessThanOrEqual(canvas.y + 1);
});

test('Stamp toast: shows the count and the next room, can be dismissed, and Museum continues from it', async ({ page }) => {
  await page.goto('/en/museum');
  await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Start with the first room/ })).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem('labsound.progress', JSON.stringify({ v: 1, stamps: { 'exhibit.waves': new Date().toISOString(), 'exhibit.fourier': new Date().toISOString() } }));
    window.dispatchEvent(new CustomEvent('labsound:progress', { detail: { stamped: 'exhibit.fourier' } }));
  });
  const toast = page.locator('.stamp-toast__card');
  await expect(toast).toContainText('Room stamp earned · 2 of 12');
  await expect(toast.getByRole('link', { name: /Next: Frequency Universe/ })).toBeVisible();
  await expect(page.locator('[data-museum-main="continue"]')).toContainText('Continue: Frequency Universe');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
  await toast.getByRole('button', { name: 'Dismiss' }).click();
  await expect(toast).toHaveCount(0);
});

test('Frequency receives its measured tour landmarks in the worker spectrum reply', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', ({ data }) => {
          if (data.type === 'result' && data.result?.db instanceof Float32Array && data.result.landmarks) {
            document.documentElement.dataset.spectrumLandmarks = 'received';
          }
        });
      }
    };
  });
  await open(page, 'frequency');
  await expect(page.locator('html')).toHaveAttribute('data-spectrum-landmarks', 'received', { timeout: 60_000 });
  await expect(page.locator('.sx__map')).toBeVisible();
});

test('Waves: "Show me a quiet spot" starts the tone, glides to a true quiet point and stamps once', async ({ page }) => {
  await open(page, 'waves');
  await page.getByRole('button', { name: 'Show me a quiet spot' }).click();
  await expect(action(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.if__found')).toContainText('Quiet spot found', { timeout: 6000 });
  await expect(page.locator('.if__level')).toContainText(/\d+ dB quieter than where you started/);
  await expect(reveal(page)).toContainText(/quieter|silent/);
  expect(await passport(page, 'waves')).toBeTruthy();
  const quietLabel = await page.getByRole('button', { name: /^Listener:/ }).getAttribute('aria-label');
  await page.getByRole('button', { name: /^Listener:/ }).press('Shift+ArrowLeft');
  await expect(page.locator('.if__found')).toHaveText('');
  expect(await page.getByRole('button', { name: /^Listener:/ }).getAttribute('aria-label')).not.toBe(quietLabel);
});

test('Waves: with reduced motion the quiet spot is reached at once, and Stop cancels a glide', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'waves');
  await page.getByRole('button', { name: 'Show me a quiet spot' }).click();
  await expect(page.locator('.if__found')).toContainText('Quiet spot found', { timeout: 1500 });
  await page.reload();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.locator('.room-opener astro-island[ssr]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show me a quiet spot' }).click();
  await expect(action(page)).toHaveAttribute('aria-pressed', 'true');
  await action(page).click();
  await page.waitForTimeout(3000);
  await expect(page.locator('.if__found')).toHaveText('');
});

test('Waves: the guess hint never moves or sits under the Stop button on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'waves');
  const before = (await page.locator('.predict__hint').boundingBox())!;
  await page.locator('.predict__opt').first().click();
  const hint = (await page.locator('.predict__hint').boundingBox())!;
  const act = (await page.locator('.room-play__action').boundingBox())!;
  expect(hint.y).toBeCloseTo(before.y);
  expect(hint.y + hint.height).toBeLessThanOrEqual(act.y + 0.5);
});

test('Depth switch: the added items keep a "New in" marker and Show me steps through them', async ({ page }) => {
  await open(page, 'waves');
  await page.locator('.depth-switch').getByRole('button', { name: /Understand/ }).click();
  const show = page.locator('.depth-switch__change').getByRole('button');
  await expect(show).toHaveText('Show me');
  await expect(page.locator('[data-depth-new]').first()).toBeAttached();
  await page.waitForTimeout(3600);
  await expect(page.locator('[data-depth-new]').first()).toBeAttached();
  await show.click();
  await expect(show).toContainText(/Next new item \(2 of \d+\)/);
});

test('Frequency Universe: losing the graphics context brings the painted 2D map back', async ({ page }) => {
  await page.goto('/en/museum/frequency-universe');
  const inked = () => page.locator('.sx__map').evaluate((el) => {
    const c = el as HTMLCanvasElement, d = c.getContext('2d')!.getImageData(c.width / 2 | 0, c.height / 3 | 0, 40, 40).data;
    let n = 0; for (let i = 3; i < d.length; i += 4) n += Number(d[i]! > 0); return n;
  });
  await expect.poll(inked, { timeout: 30_000 }).toBe(1600);
  await page.getByRole('button', { name: '3D landscape' }).click();
  await expect(page.locator('.sx__stage canvas, .sx canvas').nth(1)).toBeAttached({ timeout: 20_000 });
  await page.evaluate(() => { for (const c of document.querySelectorAll('canvas')) c.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); });
  await expect(page.getByText('3D is not available on this device', { exact: false })).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800); // the browser wipes and restores 2D canvases shortly after
  expect(await inked()).toBe(1600);
});

test('Waves extends the desktop field without changing the metre scale', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'waves');
  const field = page.locator('.if__stage');
  await expect(field).toBeInViewport({ ratio: 1 });
  await expect(action(page)).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => {
    const metres = await page.locator('.if__rule').evaluate((line: SVGLineElement) => line.x2.baseVal.value);
    return Math.abs(metres - (await field.boundingBox())!.height / 5);
  }).toBeLessThan(1);
  const bounds = (await field.boundingBox())!;
  const card = (await page.locator('.if__opening .room-play').boundingBox())!;
  expect(bounds.width / card.width).toBeGreaterThan(0.9);
  const listener = page.getByRole('button', { name: /^Listener:/ });
  for (let i = 0; i < 5; i++) await listener.press('Shift+ArrowRight');
  await expect(listener).toHaveAccessibleName(/8\.7 m, 2\.5 m/);
});
