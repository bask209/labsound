import { AxeBuilder } from '@axe-core/playwright';
import { chromium, firefox, webkit } from 'playwright';
import { cpus, platform, release } from 'node:os';

const trials = Number(process.env.UISDK_TRIALS ?? 10);
if (!Number.isInteger(trials) || trials < 10) throw new Error('Use at least 10 trials.');
const port = Number(process.env.PW_PORT ?? 47896);
const baseURL = `http://127.0.0.1:${port}`;
const variants = ['d', 'b', 'c'];
const viewport = { width: 1280, height: 900 };
const devices = ['chromium', 'firefox', 'webkit'];
const browserRuns = {};

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function open(page, variant, mode = 'load') {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const response = await page.goto(`${baseURL}/dev/uisdk/${variant}/${mode}`);
  if (!response?.ok()) throw new Error(`Prototype route returned ${response?.status()}`);
  await page.locator('[data-audio-ready="true"]').waitFor();
  return errors;
}

async function center(locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Interactive element is outside the layout');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function timeInput(page) {
  const handle = page.getByRole('separator', { name: 'Library files' });
  async function keyUpdate(locator, key, stateSelector, attribute, expected) {
    await locator.focus();
    await locator.evaluate((el, { stateSelector, attribute }) => {
      const state = document.querySelector(stateSelector);
      window.measureKeyUpdate = new Promise((resolve) => {
        el.addEventListener('keydown', () => {
          const start = performance.now();
          const observer = new MutationObserver(() => {
            observer.disconnect();
            resolve(performance.now() - start);
          });
          observer.observe(state, { attributes: true, attributeFilter: [attribute] });
        }, { capture: true, once: true });
      });
    }, { stateSelector, attribute });
    await page.keyboard.press(key);
    await page.waitForFunction(({ stateSelector, attribute, expected }) => document.querySelector(stateSelector)
      ?.getAttribute(attribute) === expected, { stateSelector, attribute, expected });
    return page.evaluate(() => window.measureKeyUpdate);
  }
  const initialWidth = Number(await handle.getAttribute('aria-valuenow'));
  const keyToDomMs = await keyUpdate(handle, 'ArrowRight', '[aria-controls="pane-left"]',
    'aria-valuenow', String(initialWidth + 1));
  const viewportKeyToDomMs = await keyUpdate(page.getByRole('region', { name: 'Spectrogram viewport' }),
    '=', '.plot', 'data-zoom', '1.25');
  const pickerKeyToDomMs = await keyUpdate(page.getByRole('combobox', { name: 'Playback device (mock)' }),
    'u', '[data-device]', 'data-device', 'usb');

  const { x, y } = await center(handle);
  await page.mouse.move(x, y);
  await handle.evaluate((el) => {
    window.measureDrag = new Promise((resolve) => {
      const frames = [];
      let previous = null;
      let frameId;
      function frame(now) {
        if (previous !== null) frames.push(now - previous);
        previous = now;
        frameId = requestAnimationFrame(frame);
      }
      el.addEventListener('pointerdown', () => {
        frameId = requestAnimationFrame(frame);
        document.addEventListener('pointerup', () => {
          cancelAnimationFrame(frameId);
          resolve(frames);
        }, { capture: true, once: true });
      }, { capture: true, once: true });
    });
  });
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 18 });
  await page.mouse.up();
  const dragFrameMs = await page.evaluate(() => window.measureDrag);
  if (!dragFrameMs.length || Number(await handle.getAttribute('aria-valuenow')) <= initialWidth + 1) {
    throw new Error('Drag did not produce frames and a width change.');
  }
  return { keyToDomMs, viewportKeyToDomMs, pickerKeyToDomMs, dragFrameMs, dragMedianMs: median(dragFrameMs) };
}

async function stressAudio(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const plot = page.getByRole('region', { name: 'Spectrogram viewport' });
  const splitter = page.getByRole('separator', { name: 'Library files' });
  const transport = page.locator('[data-transport]');
  await page.getByRole('button', { name: 'Play library clip' }).click();
  await page.locator('[data-transport="playing"]').waitFor();
  if (!await transport.getAttribute('data-underruns')) throw new Error('No engine underrun counter.');
  const readState = () => transport.evaluate((el) => ({
    status: el.dataset.transport,
    frames: Number(el.dataset.frames),
    underruns: Number(el.dataset.underruns),
    evidence: el.dataset.underrunEvidence,
  }));
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-transport]');
    return Number(el?.getAttribute('data-frames')) > 0 && el?.hasAttribute('data-underrun-evidence');
  });
  const start = await readState();
  const startAt = performance.now();
  let cycles = 0;
  while (performance.now() - startAt < 10_000) {
    const viewportPoint = await center(plot);
    await page.mouse.move(viewportPoint.x, viewportPoint.y);
    await page.mouse.wheel(0, cycles % 2 ? 40 : -55);
    await page.mouse.down();
    await page.mouse.move(viewportPoint.x + 20, viewportPoint.y + 12, { steps: 5 });
    await page.mouse.up();
    const handle = await center(splitter);
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x + (cycles % 2 ? -8 : 8), handle.y, { steps: 5 });
    await page.mouse.up();
    cycles++;
  }
  const elapsedMs = performance.now() - startAt;
  const end = await readState();
  if (end.status !== 'playing' || end.frames === start.frames || errors.length) {
    throw new Error(`Playback stress inconclusive: ${JSON.stringify({ start, end, errors })}`);
  }
  await page.getByRole('button', { name: 'Pause library clip' }).click();
  await page.locator('[data-transport="paused"]').waitFor();
  const underruns = start.evidence === 'measured' && end.evidence === 'measured'
    ? end.underruns - start.underruns : null;
  return { elapsedMs, cycles, start, end, underruns };
}

async function scan(page, name, popupOpen) {
  if (popupOpen) {
    await page.getByRole('combobox', { name: 'Playback device (mock)' }).press('Space');
    await page.getByRole('listbox').waitFor();
  }
  const aria = await page.getByRole('main').ariaSnapshot();
  const axe = new AxeBuilder({ page });
  // Firefox headless crashes in the default partial-run path on this host.
  if (name === 'firefox') axe.setLegacyMode();
  try {
    const { violations } = await axe.analyze();
    return { aria, axeViolations: violations.map(({ id, impact, nodes }) => ({
      id, impact, targets: nodes.map(({ target }) => target),
    })) };
  } catch (error) {
    process.exitCode = 1;
    return { aria, axeError: error.message };
  }
}

async function hydration(page, variant, mode) {
  const errors = await open(page, variant, mode);
  return page.locator('astro-island').evaluate((el, errors) => ({
    client: el.getAttribute('client'),
    hydrated: !el.hasAttribute('ssr'),
    mountMs: performance.getEntriesByName('labsound-uisdk-hydrated')[0]?.startTime ?? null,
    errors,
  }), errors);
}

async function withPage(browser, visit) {
  const context = await browser.newContext({ viewport });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    return await visit(page);
  } finally {
    await context.close();
  }
}

for (const name of devices) {
  let browser;
  try {
    browser = await { chromium, firefox, webkit }[name].launch(name === 'chromium'
      ? { args: ['--enable-precise-memory-info'] } : {});
  } catch (error) {
    browserRuns[name] = { launchError: error.message };
    if (name !== 'webkit') process.exitCode = 1;
    continue;
  }
  const browserResult = { version: browser.version(), variants: {} };
  browserRuns[name] = browserResult;
  try {
    for (let trial = 0; trial < trials; trial++) {
      for (const variant of [...variants.slice(trial % 3), ...variants.slice(0, trial % 3)]) {
        const result = browserResult.variants[variant] ??= { trials: [] };
        const context = await browser.newContext({ viewport });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(8000);
          const errors = await open(page, variant);
          const init = await page.evaluate(() => ({
            mountMs: performance.getEntriesByName('labsound-uisdk-hydrated')[0]?.startTime ?? null,
            readyMs: performance.getEntriesByName('labsound-uisdk-audio-ready')[0]?.startTime ?? null,
            jsHeapBytes: performance.memory?.usedJSHeapSize ?? null,
          }));
          const sample = { ...init, ...await timeInput(page) };
          if (errors.length || init.mountMs === null || init.readyMs === null) throw new Error(JSON.stringify({ errors, init }));
          result.trials.push(sample);
          process.stderr.write(`${name} ${variant} trial ${trial + 1}/${trials}\n`);
        } finally {
          await context.close();
        }
      }
    }
    for (const variant of variants) {
      const result = browserResult.variants[variant];
      result.median = Object.fromEntries(['mountMs', 'readyMs', 'jsHeapBytes', 'keyToDomMs',
        'viewportKeyToDomMs', 'pickerKeyToDomMs', 'dragMedianMs']
        .map((key) => {
          const samples = result.trials.map((trial) => trial[key]).filter((value) => value !== null);
          return [key, samples.length ? median(samples) : null];
        }));
      result.accessibility = { open: null };
      for (const state of variant === 'd' ? ['closed'] : ['closed', 'open']) {
        result.accessibility[state] = await withPage(browser, async (page) => {
          await open(page, variant);
          return scan(page, name, state === 'open');
        });
      }
      result.audio = await withPage(browser, async (page) => {
        await open(page, variant);
        return stressAudio(page);
      });
      result.hydration = {};
      for (const mode of ['idle', 'visible']) {
        result.hydration[mode] = await withPage(browser, (page) => hydration(page, variant, mode));
      }
      process.stderr.write(`${name} ${variant} accessibility, audio and hydration collected\n`);
    }
  } catch (error) {
    browserResult.measurementError = error.stack;
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

console.log(JSON.stringify({
  environment: { platform: platform(), release: release(), cpu: cpus()[0]?.model, node: process.version, viewport, headless: true },
  trialCount: trials,
  browserRuns,
}, null, 2));
