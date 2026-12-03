import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { build } from 'esbuild';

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
