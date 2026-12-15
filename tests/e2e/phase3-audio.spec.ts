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
        // WebKitGTK can leave decodeAudioData unsettled for these containers; record that instead of hanging.
        const audio = await Promise.race([
          context.decodeAudioData(Uint8Array.from(bytes).buffer),
          new Promise<never>((_, reject) => setTimeout(() => reject(new DOMException('decodeAudioData did not settle', 'TimeoutError')), 10_000)),
        ]);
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
    if (result.error) expect(result.error).toBe(result.error === 'TimeoutError' && info.project.name.startsWith('webkit') ? 'TimeoutError' : 'EncodingError');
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
  // Encodes MP3 + Opus, analyses, imports 90 s and draws 3D at once; shared CI runners need 37–60 s+.
  test.setTimeout(120_000);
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
    // LABSOUND_THROTTLE=<n> slows the page's CPU n× to reproduce loaded CI runners locally (Chromium only).
    if (process.env.LABSOUND_THROTTLE && info.project.name === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.LABSOUND_THROTTLE) });
    }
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
    expect(result.seekLanded).toBe(true); // the one seek moved playback to where it was asked to go
    if (graphics !== 'unavailable') expect(result.renderedFrames).toBeGreaterThan(0);
    expect(result.encoded.mp3).toBeGreaterThan(0);
    if (result.encoded.opus === null && result.encoded.opusFailure) {
      // Known WebKit limitation under investigation: Opus probes as supported at 48 kHz but refuses this source.
      expect(info.project.name).toMatch(/^webkit/);
      info.annotations.push({ type: 'opus-refused', description: result.encoded.opusFailure });
    } else if (result.encoded.opus === null) expect(result.encoded.opusReason).toMatch(/^(webcodecs-unavailable|config-unsupported)$/);
    else expect(result.encoded.opus).toBeGreaterThan(0);
    expect(result.spectrogramFrames).toBe(6001);
    expect(result.importFrames).toBe(4320000);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

for (const labels of [
  {
    locale: 'en', url: '/en/audio-quality', run: 'Check my audio path',
    section: 'Optional USB DAC and interface check',
    connected: 'I connected an external DAC or audio interface.',
    export: 'Download hardware observations (JSON)', limits: 'require independent measurement',
  },
  {
    locale: 'es', url: '/es/calidad-de-audio', run: 'Revisar mi ruta de audio',
    section: 'Comprobación opcional de un DAC USB o una interfaz',
    connected: 'Conecté un DAC externo o una interfaz de audio.',
    export: 'Descargar observaciones del equipo (JSON)', limits: 'requieren medición independiente',
  },
]) {
  test(`phase3 audio optional hardware observations in ${labels.locale}`, async ({ page }) => {
    const response = await page.goto(labels.url);
    expect(response?.headers()['permissions-policy']).toContain('microphone=()');
    const hardware = page.getByRole('region', { name: labels.section });
    const connected = hardware.getByRole('checkbox', { name: labels.connected });
    const exportButton = hardware.getByRole('button', { name: labels.export });
    await expect(connected).not.toBeChecked();
    await expect(exportButton).toHaveCount(0);
    await expect(hardware).toContainText(labels.limits);
    await hardware.getByRole('button', { name: labels.run }).click();
    await connected.check();
    const received = page.waitForEvent('download');
    await exportButton.click();
    const download = await received;
    expect(download.suggestedFilename()).toBe('labsound-audio-hardware.json');
    const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
    expect(exported.schema).toBe(1);
    expect(exported.contextSampleRateHz.evidence).toBe('reported');
    expect(exported.contextSampleRateHz.value).toBeGreaterThan(0);
    expect(exported.contextOutputChannels.evidence).toBe('reported');
    expect(exported.contextOutputChannels.value).toBeGreaterThan(0);
    expect(exported.connectedExternalInterface).toEqual({ value: true, evidence: 'user-confirmed' });
    expect(exported.physicalDacSampleRateHz).toEqual({ value: null, evidence: 'unavailable' });
    expect(exported.physicalBitTransparency).toEqual({ value: null, evidence: 'unavailable' });
  });
}

test('phase3 audio applies an explicitly chosen output to the shared context', async ({ page }) => {
  // Exercise the browser API boundary with one synthetic device. The context
  // still runs normally and supplies its own sample rate and channels.
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'selectAudioOutput', { value: undefined });
    Object.defineProperty(navigator.mediaDevices, 'enumerateDevices', { value: async () => [
      { kind: 'audiooutput', deviceId: 'test-output', label: 'Test USB interface' },
    ] });
    Object.defineProperty(AudioContext.prototype, 'setSinkId', { value: async function (this: AudioContext, id: string) {
      Object.defineProperty(this, 'sinkId', { value: id, configurable: true });
    } });
  });
  await page.goto('/en/audio-quality');
  const hardware = page.getByRole('region', { name: 'Optional USB DAC and interface check' });
  await hardware.getByRole('button', { name: 'Choose output device' }).click();
  await hardware.getByRole('combobox').selectOption({ label: 'Test USB interface' });
  await hardware.getByRole('button', { name: 'Use this output' }).click();
  await expect(page.locator('.qc__table')).toContainText('Test USB interface');
  const received = page.waitForEvent('download');
  await hardware.getByRole('button', { name: 'Download hardware observations (JSON)' }).click();
  const exported = JSON.parse(await readFile(await (await received).path(), 'utf8'));
  expect(exported.browserOutput).toEqual({ value: 'selected', label: 'Test USB interface', evidence: 'reported' });
  expect(JSON.stringify(exported)).not.toContain('test-output');
  await hardware.getByRole('combobox').selectOption({ label: 'System default' });
  await hardware.getByRole('button', { name: 'Use this output' }).click();
  await expect(page.locator('.qc__table')).toContainText('System default');
});
