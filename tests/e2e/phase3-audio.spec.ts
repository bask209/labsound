import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { build } from 'esbuild';
import { build as viteBuild } from 'vite';

const manifestPath = new URL('../../fixtures/media/native-lossless/manifest.json', import.meta.url);
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as typeof import('../../fixtures/media/native-lossless/manifest.json');
const files = Object.entries(manifest).map(([name, reference]) => ({
  name, reference, bytes: readFileSync(new URL(`../../fixtures/media/native-lossless/${name}`, import.meta.url)),
}));

test('phase3 audio browser-native ALAC and WavPack capability', async ({ page, browser }, info) => {
  const results = await page.evaluate(async (fixtures) => {
    return Promise.all(fixtures.map(async ({ name, reference, bytes }) => {
      const { rate, channels } = reference;
      const context = new OfflineAudioContext(channels, 1, rate);
      try {
        const audio = await context.decodeAudioData(Uint8Array.from(bytes).buffer);
        return { name, rate: audio.sampleRate, channels: audio.numberOfChannels, frames: audio.length };
      } catch (error) {
        return { name, error: (error as DOMException).name };
      }
    }));
  }, files.map(({ name, reference, bytes }) => ({ name, reference, bytes: [...bytes] })));
  const report = { project: info.project.name, version: browser.version(), results };
  await info.attach('browser-native-lossless.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
  console.log(JSON.stringify(report));
  for (let i = 0; i < files.length; i++) {
    const { rate, channels, frames } = files[i].reference;
    const result = results[i];
    if (result.error) expect(result.error).toBe('EncodingError');
    else expect(result).toMatchObject({ rate, channels, frames });
  }
});

test('phase3 audio Lab imports 24-bit 96 kHz ALAC and WavPack', async ({ page }) => {
  await page.goto('/en/lab');
  await page.locator('.wf--files').click();
  await expect(page.locator('.lab__drop')).toContainText('WavPack');
  await page.locator('.lab input[type=file]').setInputFiles(files
    .filter(({ name }) => name === 'alac-24-2ch-96000.m4a' || name === 'wavpack-packed-24-2ch-96000.wv')
    .map(({ name, bytes }) => ({ name, buffer: bytes, mimeType: 'application/octet-stream' })));
  const items = page.locator('.lab__list .lab__pick');
  await expect(items.filter({ hasText: /ALAC.*96/ })).toBeVisible();
  await expect(items.filter({ hasText: /WAVPACK.*96/ })).toBeVisible();
  for (const codec of ['ALAC', 'WAVPACK']) {
    await items.filter({ hasText: codec }).click();
    await expect(page.locator('.lab__table')).toContainText('LabSound (ts-native)');
    await expect(page.locator('.lab__table tr').filter({ hasText: /Bit depth/i })).toContainText('24');
  }
});

test('phase3 audio digital null at the browser destination', async ({ page, browser }, info) => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('./audio-harness/null.ts', import.meta.url))],
    bundle: true, write: false, format: 'esm', define: { 'import.meta.env.BASE_URL': '"/"' },
    logLevel: 'silent',
  });
  await page.route('**/__phase3/null', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>Audio graph capture</title><button>Start</button>',
  }));
  await page.route('**/__phase3/null.js', (route) => route.fulfill({
    contentType: 'text/javascript', body: outputFiles[0].text,
  }));
  await page.goto('/__phase3/null');
  await page.getByRole('button', { name: 'Start' }).click();
  const results = await page.evaluate(async (captureSource) => {
    const url = '/__phase3/null.js';
    return (await import(url) as typeof import('./audio-harness/null')).runNullTests(captureSource);
  }, readFileSync(new URL('./audio-harness/capture.js', import.meta.url), 'utf8'));
  const report = { project: info.project.name, version: browser.version(), results };
  await info.attach('null-tests.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
  console.log(JSON.stringify(report));
  expect(results.map((result) => result.underruns)).toEqual([0, 0, 0, 0, 0]);
  for (const result of results) {
    if (result.scenario === 'unity' || result.scenario === 'loop') expect(result.peak, result.scenario).toBe(0);
    else expect(result.peak, result.scenario).toBeLessThanOrEqual(result.scenario === 'resample' ? 2e-6 : 2 ** -24);
  }
});

test('phase3 audio continuity during concurrent Lab and Frequency Universe work', async ({ page, browser }, info) => {
  const output = await mkdtemp(join(tmpdir(), 'labsound-load-'));
  try {
    await viteBuild({
      configFile: false, publicDir: false, logLevel: 'error', cacheDir: join(output, 'cache'),
      worker: { format: 'es' },
      build: {
        outDir: output, modulePreload: false, assetsInlineLimit: 0,
        rollupOptions: {
          input: fileURLToPath(new URL('./audio-harness/load.ts', import.meta.url)),
          preserveEntrySignatures: 'strict',
          output: { entryFileNames: 'load.js' },
        },
      },
    });
    await page.route('**/__phase3/load', (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Playback under load</title><style>.spectro__3d,.spectro__canvas{width:620px;height:260px}input[type=range]{width:240px}</style>'
        + '<div id="player"></div><label>Volume <input id="volume" type="range" min="-60" max="-6" value="-18"></label><div id="view"></div>',
    }));
    await page.route(/\/(?:load\.js|assets\/[\w.-]+\.(?:js|wasm))$/, async (route) => {
      const path = new URL(route.request().url()).pathname;
      await route.fulfill({
        contentType: path.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
        body: await readFile(join(output, path.slice(1))),
      });
    });
    await page.goto('/__phase3/load');
    await page.evaluate(async () => {
      const url = '/load.js';
      await (await import(url) as typeof import('./audio-harness/load')).prepare();
    });
    await expect(page.locator('#view .spectro__loading')).toHaveCount(0);
    const view = page.getByRole('button', { name: '3D landscape' });
    await view.click();
    const canvas = page.locator('.spectro__3d canvas');
    await expect.poll(async () => await canvas.count() > 0 || await view.isDisabled()).toBe(true);
    const plot = await canvas.count() ? await canvas.boundingBox() : null;
    await page.locator('.clip-player__play').click();
    await expect(page.locator('.clip-player__play')).toHaveAttribute('aria-pressed', 'true');
    const volume = (await page.locator('#volume').boundingBox())!;
    const seekInput = page.locator('.clip-player__seek');
    const seek = (await seekInput.boundingBox())!;
    await page.mouse.move(volume.x + volume.width * 0.77, volume.y + volume.height / 2);
    await page.mouse.down();
    const run = page.evaluate(async () => {
      const url = '/load.js';
      return (await import(url) as typeof import('./audio-harness/load')).runLoad();
    });
    // The real range inputs emit user interaction events while compute workers run.
    await page.mouse.move(volume.x + volume.width * 0.62, volume.y + volume.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.mouse.move(seek.x + seek.width * 0.32, seek.y + seek.height / 2);
    await page.mouse.down();
    await page.mouse.move(seek.x + seek.width * 0.44, seek.y + seek.height / 2, { steps: 5 });
    await page.mouse.up();
    if (plot) {
      await page.mouse.move(plot.x + 90, plot.y + 90);
      await page.mouse.down();
      await page.mouse.move(plot.x + 150, plot.y + 115, { steps: 4 });
      await page.mouse.up();
    }
    const result = await run;
    const caption = await page.locator('.spectro__caption').innerText();
    const graphics = plot ? (/3D view uses (WebGPU|WebGL 2 \(fallback\))/.exec(caption)?.[1] ?? '3D') : 'unavailable';
    const report = { project: info.project.name, version: browser.version(), graphics, ...result };
    console.log(JSON.stringify(report));
    await info.attach('playback-continuity.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
    expect(result.errorCode).toBeUndefined();
    expect(result.underruns).toBe(0);
    expect(result.positionReports).toBeGreaterThan(8);
    expect(result.positionRegressions).toBe(0);
    expect(result.overlapMs).toBeGreaterThan(0);
    expect(result.sliderEvents).toBeGreaterThan(0);
    expect(result.seekValues).toHaveLength(1);
    expect(result.seekValues[0]).toBeGreaterThan(380);
    expect(result.forwardPositionJumps).toBeGreaterThan(0);
    if (graphics !== 'unavailable') expect(result.renderedFrames).toBeGreaterThan(0);
    expect(result.encoded.mp3).toBeGreaterThan(0);
    if (result.encoded.opus === null) expect(result.encoded.opusReason).toMatch(/^(webcodecs-unavailable|config-unsupported)$/);
    else expect(result.encoded.opus).toBeGreaterThan(0);
    expect(result.spectrogramFrames).toBe(6001);
    expect(result.importFrames).toBe(4320000);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});
