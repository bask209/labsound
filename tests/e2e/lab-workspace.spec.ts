import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { wavPair } from './audio-harness/wav-pair';

const sampleRate = 48_000, fftSize = 2048, hop = 512, duration = 4;
const toneHz = 1500, toneAmplitude = 0.5;

function tone(name = 'tone.wav', amplitude = toneAmplitude, seconds = duration) {
  const frames = seconds * sampleRate;
  const buffer = Buffer.alloc(44 + frames * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) {
    buffer.writeInt16LE(Math.round(32768 * amplitude * Math.sin(2 * Math.PI * toneHz * i / sampleRate)), 44 + i * 2);
  }
  return { name, mimeType: 'audio/wav', buffer };
}

const locales = [
  { route: '/en/lab', panes: ['Files pane', 'Measurement inspector'], tabs: ['File', 'Loudness', 'Spectrum', 'Compare', 'Provenance'], window: 'Visible time window', abx: 'Blind-test these two files (ABX)' },
  { route: '/es/laboratorio', panes: ['Panel de archivos', 'Inspector de mediciones'], tabs: ['Archivo', 'Sonoridad', 'Espectro', 'Comparar', 'Procedencia'], window: 'Intervalo de tiempo visible', abx: /ABX/ },
] as const;

async function visit(page: Page, route: string, width = 1440, height = 900) {
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => localStorage.setItem('labsound.gpu-display', 'cpu'));
  await page.goto(route);
  await page.locator('.wf--files').click();
}

const upload = (page: Page, file = tone()) => page.locator('.lab input[type=file]').setInputFiles(file);

test('desktop spectrogram measures the original PCM even when GPU pixels disagree', async ({ page }) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...args) {
      if (message?.op !== 'displayStft') return Reflect.apply(post, this, [message, ...args]);
      const { config, sampleRate } = message.payload;
      const frames = 1 + Math.floor(message.payload.input.length / config.hopSize);
      const bins = config.fftSize / 2 + 1;
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: {
        v: message.v, id: message.id, type: 'result',
        result: {
          evidence: { backend: 'gpu' },
          spectrogram: {
            config, sampleRate, frames, bins, db: new Float32Array(frames * bins).fill(-38),
            frameCentres: Float64Array.from({ length: frames }, (_, frame) => frame * config.hopSize),
          },
        },
      } })));
    };
  });
  await visit(page, '/en/lab');
  await upload(page, tone('silence.wav', 0));
  await expect(page.locator('.lab__spectro-overlay')).toBeVisible();
  await expect(page.locator('.spectro__readout')).toContainText('−200.0 dBFS');
});

test('a long recording identifies the opening interval analyzed by the spectrogram', async ({ page }) => {
  await visit(page, '/en/lab');
  await upload(page, tone('long.wav', 0, 60));
  // Analysing 60 s of audio takes about 5 s in Firefox on a CI runner; this waits longer, it does not relax the check.
  await expect(page.locator('.lab__spectro-overlay')).toBeVisible({ timeout: 30_000 });
  // 1,023 hops of 1,024 samples at 48 kHz cover 21.824 seconds.
  await expect(page.locator('.spectro')).toContainText('0–21.824 s of 60.000 s');
  await expect(page.locator('.spectro__readout')).toContainText('At 7.637 s');

  // A passage outside that interval moves the analysis there; the grid keeps the recording's own time.
  const wave = page.locator('.wov__canvas');
  await wave.scrollIntoViewIfNeeded();
  const box = (await wave.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.7, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.75, box.y + 40, { steps: 4 });
  await page.mouse.up();
  // 42 s to 45 s, centred in 21.824 s: from about 32.6 s.
  await expect(page.locator('.spectro__caption')).toContainText(/analyzes 3[23]\.\d+–5[34]\.\d+ s of 60\.000 s/, { timeout: 30_000 });
  const selection = page.locator('.lab__spectro-selection');
  expect(Number(await selection.getAttribute('data-start'))).toBeCloseTo(42, 0);
  const left = await selection.evaluate((element) => parseFloat((element as HTMLElement).style.left));
  expect(left).toBeGreaterThan(38);
  expect(left).toBeLessThan(48);
});

for (const size of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
  test(`every inspector tab keeps its height at ${size.width}x${size.height}`, async ({ page }) => {
    const [reference, candidate] = wavPair();
    await visit(page, '/en/lab', size.width, size.height);
    await page.locator('.lab input[type=file]').setInputFiles([
      { name: 'reference.wav', mimeType: 'audio/wav', buffer: reference }, { name: 'candidate.wav', mimeType: 'audio/wav', buffer: candidate }]);
    await expect(page.locator('.lab__compare .readouts')).toBeVisible({ timeout: 30_000 });
    for (const name of locales[0].tabs) {
      const tab = page.getByRole('tab', { name, exact: true });
      await tab.click();
      expect((await page.getByRole('tablist').boundingBox())!.height).toBeGreaterThanOrEqual(40);
      expect((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(24);
    }
  });
}

for (const width of [320, 390]) {
  test(`file details badges stay on one line at ${width}px`, async ({ page }) => {
    await visit(page, '/en/lab', width, 844);
    await upload(page);
    const badges = page.locator('.lab__table .evidence');
    await expect(badges.first()).toBeVisible();
    for (const box of await badges.evaluateAll((all) => all.map((badge) => { const r = badge.getBoundingClientRect(); return [r.width, r.height]; }))) {
      expect(box[0]).toBeGreaterThan(box[1]);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('silent and very short files say so instead of showing a number or waiting', async ({ page }) => {
  await visit(page, '/en/lab');
  const numbers = page.locator('.five__num');
  await upload(page, tone('silent.wav', 0, 1));
  await expect(numbers.nth(2)).toHaveText('silent');
  await expect(numbers.nth(0)).toHaveText('silent');
  await upload(page, tone('click.wav', 0.5, 0.05));
  await expect(numbers.nth(2)).toHaveText('too short');
  await expect(numbers.nth(0)).toHaveText('too short');
  await expect(numbers.nth(4)).toHaveText('too short');
});

for (const locale of locales) {
  test.describe(locale.route, () => {
    test('uses the bench from 1200 px only after decode and keeps the page within the viewport', async ({ page }) => {
      await visit(page, locale.route);
      await expect(page.getByRole('separator')).toHaveCount(0);
      await upload(page);
      const bench = page.locator('.lab__bench');
      await expect(bench).toHaveCSS('display', 'grid');
      for (const width of [390, 1024, 1200, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(bench).toHaveCSS('display', width < 1200 ? 'contents' : 'grid');
        await expect(page.getByRole('tablist')).toHaveCount(width < 1200 ? 0 : 1);
        if (width >= 1200) {
          await expect(bench).toHaveCSS('height', '832px');
          for (const pane of ['files', 'inspector']) {
            await page.locator(`.lab__splitter[aria-controls="lab-${pane}-pane"]`).press('End');
          }
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      }
    });

    test('splitters support bounds, shifted steps, drag cancellation and reload', async ({ page }) => {
      await visit(page, locale.route);
      await upload(page);
      const files = page.getByRole('separator', { name: locale.panes[0] });
      const inspector = page.getByRole('separator', { name: locale.panes[1] });
      await files.press('Home');
      await expect(files).toHaveAttribute('aria-valuenow', '200');
      await files.press('ArrowRight');
      await files.press('Shift+ArrowRight');
      await expect(files).toHaveAttribute('aria-valuenow', '256');
      await inspector.press('End');
      await inspector.press('ArrowRight');
      await inspector.press('Shift+ArrowRight');
      await expect(inspector).toHaveAttribute('aria-valuenow', '464');
      await files.scrollIntoViewIfNeeded();
      const splitter = (await files.boundingBox())!;
      await page.mouse.move(splitter.x + splitter.width / 2, splitter.y + 75);
      await page.mouse.down();
      await page.mouse.move(splitter.x + splitter.width / 2 + 30, splitter.y + 75);
      await expect(files).toHaveAttribute('aria-valuenow', '286');
      await page.keyboard.press('Escape');
      await page.mouse.up();
      await expect(files).toHaveAttribute('aria-valuenow', '256');
      await page.reload();
      await page.locator('.wf--files').click();
      await upload(page);
      await expect(files).toHaveAttribute('aria-valuenow', '256');
      await expect(inspector).toHaveAttribute('aria-valuenow', '464');
      await expect(page.locator('#lab-files-pane')).toHaveCSS('width', '256px');
      await expect(page.locator('#lab-inspector-pane')).toHaveCSS('width', '464px');
    });

    test('inspector tabs activate with the keyboard and switch to Compare when the pair forms', async ({ page }) => {
      const [reference, candidate] = wavPair();
      await visit(page, locale.route);
      await upload(page, { name: 'reference.wav', mimeType: 'audio/wav', buffer: reference });
      const [file, loudness, spectrum, compare, provenance] = locale.tabs.map((name) => page.getByRole('tab', { name, exact: true }));
      await expect(file).toHaveAttribute('aria-selected', 'true');
      await file.press('ArrowLeft');
      await expect(provenance).toBeFocused();
      await expect(page.getByRole('tabpanel', { name: locale.tabs[4] })).toBeVisible();
      await provenance.press('Home');
      await file.press('ArrowRight');
      await expect(loudness).toBeFocused();
      await expect(page.getByRole('tabpanel', { name: locale.tabs[1] })).toBeVisible();
      await loudness.press('ArrowRight');
      await expect(spectrum).toBeFocused();
      await expect(page.getByRole('tabpanel', { name: locale.tabs[2] }).locator('canvas')).toBeVisible();
      await spectrum.press('End');
      await expect(provenance).toBeFocused();
      await upload(page, { name: 'candidate.wav', mimeType: 'audio/wav', buffer: candidate });
      await expect(compare).toHaveAttribute('aria-selected', 'true');
      const enter = page.getByRole('tabpanel', { name: locale.tabs[3] }).getByRole('button', { name: locale.abx });
      await expect(enter).toBeEnabled({ timeout: 30_000 });
      await enter.click();
      const abx = page.locator('.lab__stage .abx');
      await expect(abx.locator('h2')).toBeVisible();
      await expect(page.locator('.lab__stage .spectro')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(abx).toBeVisible();
      await enter.click();
      await expect(abx).toHaveCount(0);
      await expect(page.locator('.lab__stage .spectro')).toBeVisible();
    });

    test('keyboard moves, announces and seeks the desktop spectrogram probe', async ({ page }) => {
      await visit(page, locale.route);
      await upload(page);
      // The pointer rests where the last click was; WebKit sends pointermove when the layout shifts under it,
      // which moves the probe as a mouse would. Keep it off the plot so this test measures the keyboard only.
      await page.mouse.move(1, 1);
      const canvas = page.locator('.spectro__canvas');
      const readout = page.locator('.spectro__readout');
      const spanish = locale.route.startsWith('/es');
      await expect(readout).toContainText(spanish ? '1,397 s' : '1.397 s');
      await canvas.press('ArrowRight');
      await expect(readout).toContainText(spanish ? '1,440 s' : '1.440 s');
      await expect(canvas).toHaveAccessibleName(spanish ? /Sonda del espectrograma/ : /Spectrogram probe/);
      await expect(page.locator('.spectro [aria-live="polite"]')).toHaveText(await readout.innerText());
      await canvas.press('Enter');
      await expect(page.locator('.clip-player__seek')).toHaveValue('360');
    });

    test('wheel and keyboard preserve the grid probe and both views share the panned interval', async ({ page }) => {
      // The probe is placed by pixel. At 900 px the plot is 224 px tall, so one pixel spans ~48 Hz near the tone,
      // more than the one-bin tolerance below: the result then depended on sub-pixel placement (it flipped when
      // content above the plot moved by 40 px). A 1,200 px window gives a 524 px plot, ~20 Hz per pixel.
      await visit(page, locale.route, 1440, 1200);
      await upload(page);
      const canvas = page.locator('.spectro__canvas');
      const plot = page.locator('.lab__spectro-overlay');
      const readout = page.locator('.spectro__readout');
      const window = page.getByRole('slider', { name: locale.window });
      await plot.scrollIntoViewIfNeeded();
      const rect = (await plot.boundingBox())!;
      const probeFraction = 0.42;
      const x = rect.x + rect.width * probeFraction;
      const y = rect.y + rect.height * Math.log((sampleRate / 2) / toneHz) / Math.log((sampleRate / 2) / 20);
      const assertProbe = async () => {
        await expect(readout).toContainText('dBFS');
        const values = (await readout.innerText()).match(/([\d.,]+) s, ([\d.,\s]+) Hz: ([−\-\d.,]+) dBFS/);
        expect(values).not.toBeNull();
        const time = Number(values![1].replace(',', '.'));
        const hz = Number(values![2].replace(/[^\d]/g, ''));
        const level = Number(values![3].replace(',', '.').replace('−', '-'));
        expect(Math.abs(time - duration * probeFraction)).toBeLessThanOrEqual(hop / sampleRate);
        expect(Math.abs(hz - toneHz)).toBeLessThanOrEqual(Math.ceil(sampleRate / fftSize));
        // A periodic Hann halves the coherent amplitude in either directly adjacent bin.
        expect(Math.abs(level - 20 * Math.log10(toneAmplitude * (hz === toneHz ? 1 : 0.5)))).toBeLessThan(0.15);
      };
      await page.mouse.move(x, y);
      await assertProbe();
      await page.mouse.wheel(0, -350);
      await expect(window).toBeVisible();
      const wheelStart = +(await window.getAttribute('aria-valuenow'))!;
      await assertProbe();
      await canvas.press('+');
      await expect.poll(async () => +(await window.getAttribute('aria-valuenow'))!).toBeGreaterThan(wheelStart);
      const afterKey = (await plot.boundingBox())!;
      const probeX = afterKey.x + afterKey.width * probeFraction;
      const probeY = afterKey.y + afterKey.height * Math.log((sampleRate / 2) / toneHz) / Math.log((sampleRate / 2) / 20);
      await page.mouse.move(probeX + 1, probeY);
      await page.mouse.move(probeX, probeY);
      await assertProbe();
      await page.mouse.click(probeX, probeY);
      await expect.poll(async () => Math.abs(Number(await page.locator('.clip-player__seek').inputValue()) - 1000 * probeFraction)).toBeLessThanOrEqual(2);
      await canvas.press('Shift+ArrowRight');
      const before = +(await window.getAttribute('aria-valuenow'))!;
      await window.scrollIntoViewIfNeeded();
      const bracket = (await window.boundingBox())!;
      await page.mouse.move(bracket.x + bracket.width / 2, bracket.y + 8);
      await page.mouse.down();
      await page.mouse.move(bracket.x + bracket.width / 2 + 18, bracket.y + 8);
      await page.mouse.up();
      await expect.poll(async () => +(await window.getAttribute('aria-valuenow'))!).toBeGreaterThan(before);
      await plot.scrollIntoViewIfNeeded();
      const area = (await plot.boundingBox())!;
      await page.keyboard.down('Shift');
      await page.mouse.move(area.x + area.width * 0.3, area.y + 35);
      await page.mouse.down();
      await page.mouse.move(area.x + area.width * 0.7, area.y + 35, { steps: 6 });
      await page.mouse.up();
      await page.keyboard.up('Shift');
      const selection = page.locator('.lab__spectro-selection');
      const waveform = page.locator('.lab__wave-selection');
      await expect(selection).toBeVisible();
      for (const edge of ['data-start', 'data-end']) await expect(waveform).toHaveAttribute(edge, (await selection.getAttribute(edge))!);
      await canvas.press('0');
      await expect(window).toHaveCount(0);
      await expect(selection).toBeVisible();
    });

    for (const theme of ['light', 'dark'] as const) {
      test(`axe WCAG 2.2 AA on the ${theme} bench`, async ({ page }, info) => {
        // Firefox's content process crashes while axe walks the whole active bench (CI and locally); the
        // comparison-panel scan in a11y.spec.ts still covers Firefox. See docs/review/BROWSER_COMPAT.md.
        test.skip(info.project.name.startsWith('firefox'), 'Firefox crashes under a full-bench axe scan');
        await page.emulateMedia({ colorScheme: theme, contrast: 'more', reducedMotion: 'reduce' });
        await visit(page, locale.route);
        await upload(page);
        await expect(page.locator('.lab__spectro-overlay')).toBeVisible();
        const result = await new AxeBuilder({ page }).include('.lab')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        expect(result.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) }))).toEqual([]);
      });
    }
  });
}

test('two touch points pinch the time window around their center', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Native multi-touch gesture injection requires Chromium CDP');
  await visit(page, '/en/lab');
  await upload(page);
  const plot = page.locator('.lab__spectro-overlay');
  await plot.scrollIntoViewIfNeeded();
  const rect = (await plot.boundingBox())!;
  const x = Math.round(rect.x + rect.width / 2), y = Math.round(rect.y + rect.height / 2);
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x - 40, y, id: 0 }, { x: x + 40, y, id: 1 }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 80, y, id: 0 }, { x: x + 80, y, id: 1 }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  // Doubling the distance at t = 2 s makes the visible window [1 s, 3 s].
  const window = page.getByRole('slider', { name: 'Visible time window' });
  await expect.poll(async () => Math.abs(Number(await window.getAttribute('aria-valuenow')) - 1)).toBeLessThanOrEqual(0.01);
});

test('Lab distinguishes mid-spectrum cancellation from a silent file', async ({ page }) => {
  const [buffer] = wavPair();
  for (let offset = 44; offset < buffer.length; offset += 4) {
    buffer.writeInt16LE(-buffer.readInt16LE(offset), offset + 2);
  }
  await visit(page, '/en/lab');
  await upload(page, { name: 'opposite.wav', mimeType: 'audio/wav', buffer });
  const card = page.getByTestId('file-five');
  await expect(card.locator('.five__num').nth(0)).toContainText('LUFS');
  await expect(card.locator('.five__num').nth(2)).toHaveText('No measurable band');
  await expect(card).not.toContainText(/\bsilent\b/i);
  await page.getByRole('tab', { name: 'Spectrum' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Spectrum' })).toContainText('opposite signals can cancel');
});
