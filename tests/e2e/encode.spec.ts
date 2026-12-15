import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { build } from 'vite';
import type { CodecCapability, EncodeCodec } from '../../src/lib/encode/types';

interface RoundTrip {
  bytes: number;
  frames: number;
  sourceFrames: number;
  sampleRate: number;
  channels: number;
  lag: number;
  eligible: boolean;
  mismatch: number;
  expectedDelay?: number;
  padding?: number;
  progress: number[];
}

declare global {
  interface Window {
    encoderCapabilities(): Promise<CodecCapability[]>;
    encoderRoundTrip(codec: EncodeCodec): Promise<RoundTrip>;
    encoderCancel(): Promise<{ code: string; progress: number[]; sourceIntact: boolean }>;
  }
}

// Bundle the public API and its real Vite workers while Workflow B is being wired into the UI.
const origin = 'http://localhost';
const harness = `
  import { capabilities, encodeVariant } from '/src/lib/encode/index.ts';
  import { decodeFile } from '/src/lib/audio/decode.ts';
  import { compare } from '/src/lib/compare/pipeline.ts';

  const sampleRate = 48000;
  const frames = 3 * sampleRate;
  const channels = [0, 1].map(c => Float32Array.from({ length: frames }, (_, i) => {
    const t = i / sampleRate;
    const gain = Math.min(1, i / 1200, (frames - i) / 1200) * (0.7 + 0.3 * Math.sin(2 * Math.PI * 1.7 * t));
    return gain * (0.34 * Math.sin(2 * Math.PI * ((331 + 97 * c) * t + 185 * t * t))
      + 0.11 * Math.sin(2 * Math.PI * ((803 + 113 * c) * t + 61 * t * t)));
  }));
  const source = { channels: 2, sampleRate, frames, float: channels };
  window.encoderCapabilities = capabilities;
  window.encoderRoundTrip = async codec => {
    const progress = [];
    const encoded = await encodeVariant({ sampleRate, channels }, { codec }, { onProgress: value => progress.push(value) });
    const decoded = await decodeFile(encoded.bytes);
    const comparison = compare(source, decoded);
    const remeasured = comparison.remeasured;
    return {
      bytes: encoded.bytes.length, frames: decoded.frames, sourceFrames: frames,
      sampleRate: decoded.sampleRate, channels: decoded.channels, lag: comparison.alignment.fineLag,
      eligible: comparison.eligible, progress, expectedDelay: encoded.expectedDelay, padding: encoded.padding,
      mismatch: remeasured ? Math.abs(remeasured.ref.integratedLufs - remeasured.cand.integratedLufs) : Infinity,
    };
  };
  window.encoderCancel = async () => {
    const controller = new AbortController();
    const progress = [];
    try {
      await encodeVariant({ sampleRate, channels }, { codec: 'vorbis' }, {
        signal: controller.signal,
        onProgress(value) {
          progress.push(value);
          if (value > 0) controller.abort();
        },
      });
      throw new Error('Encode finished after abort');
    } catch (error) {
      return { code: error.code, progress, sourceIntact: channels.every(channel => channel.length === frames) };
    }
  };
`;

let output: string;
test.beforeAll(async () => {
  output = await mkdtemp(join(tmpdir(), 'labsound-encode-browser-'));
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    cacheDir: join(output, 'cache'),
    worker: { format: 'es' },
    build: {
      outDir: output,
      modulePreload: false,
      minify: false,
      rollupOptions: { input: 'encode-harness', output: { entryFileNames: 'encode-harness.js' } },
    },
    plugins: [{
      name: 'encode-harness',
      resolveId(id) {
        if (id === 'encode-harness') return '\0encode-harness';
      },
      load(id) {
        if (id === '\0encode-harness') return harness;
      },
    }],
  });
});

test.afterAll(async () => {
  if (output) await rm(output, { recursive: true, force: true });
});

test.beforeEach(async ({ page }) => {
  await page.route(`${origin}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') {
      await route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Encode round trip</title><script type="module" src="/encode-harness.js"></script>',
      });
    } else if (/^\/(encode-harness\.js|assets\/[\w.-]+\.(js|wasm))$/.test(path)) {
      await route.fulfill({
        contentType: path.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
        body: await readFile(join(output, path.slice(1))),
      });
    } else {
      await route.fulfill({ status: 404 });
    }
  });
  await page.goto(origin);
  await page.waitForFunction(() => typeof window.encoderCapabilities === 'function');
});

for (const codec of ['mp3', 'vorbis', 'opus', 'aac', 'flac'] as const) {
  test(`${codec} round-trips through decode, alignment and loudness`, async ({ page }, info) => {
    // Playwright's Linux WebKit (GStreamer WebCodecs) passes the probe below but fails the real Opus encode with
    // E_UNSUPPORTED_CODEC; the Lab reports that error to the visitor. Tracked in docs/review/BROWSER_COMPAT.md.
    test.fixme(codec === 'opus' && info.project.name.startsWith('webkit'), 'Linux WebKit: Opus encode fails after a passing probe');
    const available = await page.evaluate(() => window.encoderCapabilities());
    const capability = available.find((entry) => entry.codec === codec);
    expect(capability).toBeDefined();
    if (codec === 'opus' || codec === 'aac') {
      expect(capability!.reason).not.toBe('probe-failed');
      const native = await page.evaluate(async (codec) => {
        // Probe in a dedicated worker, the same realm in which encoding runs.
        const source = `onmessage = async ({ data: codec }) => {
          if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
            postMessage('webcodecs-unavailable');
            return;
          }
          const opus = codec === 'opus';
          const { supported, config } = await AudioEncoder.isConfigSupported({
            codec: opus ? 'opus' : 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000,
            bitrateMode: opus ? 'variable' : 'constant',
            ...(opus ? { opus: { frameDuration: 20000, format: 'opus' } } : { aac: { format: 'aac' } }),
          });
          if (!supported) {
            postMessage('config-unsupported');
            return;
          }
          let packets = 0;
          let description = false;
          let failure;
          const encoder = new AudioEncoder({
            output(_chunk, metadata) {
              packets++;
              description ||= Boolean(metadata?.decoderConfig?.description?.byteLength);
            },
            error(error) { failure = error; },
          });
          const audio = new AudioData({
            format: 'f32', numberOfFrames: 4800, numberOfChannels: 2, sampleRate: 48000,
            timestamp: 0, data: new Float32Array(9600),
          });
          try {
            encoder.configure(config);
            encoder.encode(audio);
            await encoder.flush();
          } catch (error) {
            failure ??= error;
          } finally {
            audio.close();
            if (encoder.state !== 'closed') encoder.close();
          }
          if (failure) postMessage('encode-error:' + failure.name);
          else if (!packets) postMessage('encode-no-output');
          else if (!description) postMessage('encode-no-decoder-description');
          else postMessage('supported');
        };`;
        const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
        const worker = new Worker(url);
        try {
          return await new Promise<string>((resolve, reject) => {
            worker.onmessage = ({ data }) => resolve(data);
            worker.onerror = (event) => reject(new Error(event.message));
            worker.postMessage(codec);
          });
        } finally {
          worker.terminate();
          URL.revokeObjectURL(url);
        }
      }, codec);
      const advertisesSupport = native !== 'webcodecs-unavailable' && native !== 'config-unsupported';
      expect(capability?.supported).toBe(advertisesSupport);
      if (!advertisesSupport) expect(capability?.reason).toBe(native);
      if (advertisesSupport && native !== 'supported') {
        await expect(page.evaluate((codec) => window.encoderRoundTrip(codec), codec)).rejects.toThrow('E_UNSUPPORTED_CODEC');
      }
      test.skip(native !== 'supported', `Browser worker WebCodecs ${codec}: ${native}`);
    }
    expect(capability!.supported).toBe(true);
    const { progress, ...result } = await page.evaluate((codec) => window.encoderRoundTrip(codec), codec);
    await info.attach(`${codec}-roundtrip.json`, { contentType: 'application/json', body: JSON.stringify(result, null, 2) });
    console.log(codec, JSON.stringify(result));
    expect(result.bytes).toBeGreaterThan(0);
    expect(result.sampleRate).toBe(48000);
    expect(result.channels).toBe(2);
    expect(result.eligible).toBe(true);
    expect(result.mismatch).toBeLessThanOrEqual(0.1);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
    expect(progress.every((p, i) => i === 0 || p > progress[i - 1])).toBe(true);
    if (codec === 'aac' && result.expectedDelay === undefined) {
      // A native backend may omit priming information. Keep the measured lag in the evidence.
      expect(Math.abs(result.lag)).toBeLessThan(4096);
    } else {
      // Linux WebKit's Ogg Vorbis decoder ignores the final granule trim by one frame (144,001 for 144,000).
      const endTrimSlack = codec === 'vorbis' && info.project.name.startsWith('webkit') ? 1 : 0;
      expect(Math.abs(result.frames - result.sourceFrames)).toBeLessThanOrEqual(endTrimSlack);
      expect(Math.abs(result.lag)).toBeLessThan(0.5);
    }
  });
}

test('probing avoids WASM downloads and abort releases an active worker', async ({ page }) => {
  const wasm: string[] = [];
  page.on('request', (request) => { if (request.url().endsWith('.wasm')) wasm.push(request.url()); });
  await page.evaluate(() => window.encoderCapabilities());
  expect(wasm).toHaveLength(0);
  const result = await page.evaluate(() => window.encoderCancel());
  expect(wasm).toHaveLength(1);
  expect(result.code).toBe('E_CANCELLED');
  expect(result.sourceIntact).toBe(true);
  expect(result.progress[0]).toBe(0);
  expect(result.progress.at(-1)).toBeGreaterThan(0);
  expect(result.progress.at(-1)).toBeLessThan(1);
});
