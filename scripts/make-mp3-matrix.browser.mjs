// Verify native-rate Web Audio and LabSound output against FFmpeg without a server.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chromium, firefox } from '@playwright/test';
import { build } from 'esbuild';

const engines = {
  chromium: {
    type: chromium,
    options: { args: [
      '--single-process', '--no-zygote', '--disable-gpu', '--disable-component-update',
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ] },
  },
  firefox: {
    type: firefox,
    options: { firefoxUserPrefs: {
      'dom.ipc.processCount': 1,
      'media.utility-process.enabled': false,
      'media.rdd-process.enabled': false,
    } },
  },
};
const engine = process.argv[2];
assert(Object.hasOwn(engines, engine), 'Specify chromium or firefox.');

const fixtures = JSON.parse(readFileSync('fixtures/media/mp3-matrix/manifest.json')).fixtures.map((file) => ({
  ...file, path: `fixtures/media/mp3-matrix/${file.name}`,
  skip: file.ffprobe.startSkip, discard: file.ffprobe.endDiscard,
}));
const catalog = JSON.parse(readFileSync('public/audio/manifest.json'));
for (const { id, source, variants } of catalog.clips) {
  for (const file of variants.filter(({ codec }) => codec === 'mp3')) {
    const skip = file.decodedDelayFrames;
    const discard = file.decodedPaddingFrames;
    fixtures.push({
      ...file, name: `${id}/${file.id}`, tag: true, path: `public${file.url}`,
      rawFrames: source.frames + skip + discard, skip, discard,
    });
  }
}

function rawDecode({ path, channels, rawFrames }) {
  const bytes = execFileSync('ffmpeg', [
    '-v', 'error', '-nostdin', '-cpucount', '1', '-threads', '1', '-filter_threads', '1',
    '-flags2', '+skip_manual', '-i', path, '-c:a', 'pcm_f32le', '-f', 'f32le', 'pipe:1',
  ], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024 });
  assert.equal(bytes.length, rawFrames * channels * 4);
  return Float32Array.from({ length: rawFrames }, (_, i) => bytes.readFloatLE(i * channels * 4));
}

function anchorFor(raw, frames) {
  // Pick a window with energy so quiet introductions do not dominate lag estimation.
  if (frames <= 8192) return 0;
  let anchor = 0;
  let energy = 0;
  for (let start = 0; start + 8192 < frames; start += 4096) {
    let power = 0;
    for (let i = start; i < start + 4096; i++) power += raw[i] ** 2;
    if (power > energy) {
      anchor = start;
      energy = power;
    }
  }
  return anchor;
}

function assertPcmOffset(raw, samples, anchor, expected, label) {
  // Search around the expected origin to distinguish zero lag from a close match.
  // Different browser decoders may round Float32 samples differently.
  let best = { skip: -1, score: -Infinity };
  for (let skip = expected - 1152; skip <= expected + 1152; skip++) {
    const start = Math.max(0, -anchor - skip);
    const end = Math.min(samples.length, raw.length - anchor - skip);
    if (end - start < 384) continue;
    let referencePower = 0;
    let samplePower = 0;
    let product = 0;
    for (let i = start; i < end; i++) {
      const x = raw[anchor + skip + i];
      const y = samples[i];
      referencePower += x * x;
      samplePower += y * y;
      product += x * y;
    }
    const score = product / Math.sqrt(referencePower * samplePower);
    if (score > best.score) best = { skip, score };
  }
  assert.equal(best.skip, expected, `${label} offset from FFmpeg's raw decode`);
  assert(best.score >= 0.999, `${label} correlation ${best.score}`);
}

const { outputFiles: [bundle] } = await build({
  entryPoints: ['src/lib/audio/decode.ts'],
  format: 'iife', globalName: 'LabSound', bundle: true, write: false,
});
const { type, options } = engines[engine];
const browser = await type.launch({ timeout: 10000, ...options });
try {
  const page = await browser.newPage();
  const url = 'http://localhost/mp3-matrix';
  await page.route('**/*', (route) => route.request().url() === url
    ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>MP3 matrix</title>' })
    : route.abort());
  await page.goto(url, { timeout: 10000 });
  await page.addScriptTag({ content: bundle.text });
  console.log(`${engine} ${browser.version()}`);

  for (const file of fixtures) {
    const { name, channels, sampleRate, rawFrames, tag, skip, discard } = file;
    const raw = rawDecode(file);
    const anchor = anchorFor(raw, rawFrames - skip - discard);
    const base64 = readFileSync(file.path).toString('base64');
    const { web, app } = await page.evaluate(async ({ base64, channels, sampleRate, anchor }) => {
      const measure = async () => {
        const context = new OfflineAudioContext(channels, 1, sampleRate);
        const input = Uint8Array.fromBase64(base64);
        const decoded = await context.decodeAudioData(input.slice().buffer);
        const audio = await LabSound.decodeFile(input, context);
        return {
          web: { frames: decoded.length, samples: Array.from(decoded.getChannelData(0).subarray(anchor, anchor + 4096)) },
          app: { frames: audio.frames, removed: audio.descriptor.delayRemoved, samples: Array.from(audio.float[0].subarray(anchor, anchor + 4096)) },
        };
      };
      return Promise.race([measure(), new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Audio decode exceeded 10 seconds')), 10000))]);
    }, { base64, channels, sampleRate, anchor });

    const synthesis = tag && engine === 'firefox' ? 529 : 0;
    const browserSkip = engine === 'firefox' ? synthesis : skip;
    const browserDiscard = engine === 'firefox' ? 0 : discard;
    assert.equal(web.frames, rawFrames - browserSkip - browserDiscard, `${name} Web Audio length`);
    assertPcmOffset(raw, web.samples, anchor, browserSkip, `${name} Web Audio`);

    const ambiguous = synthesis > 0 && discard === synthesis;
    const appSkip = ambiguous ? browserSkip : skip;
    assert.equal(app.frames, ambiguous ? web.frames : rawFrames - skip - discard, `${name} LabSound length`);
    assert.equal(app.removed, Boolean(tag) && !ambiguous, `${name} LabSound delayRemoved`);
    assertPcmOffset(raw, app.samples, anchor, appSkip, `${name} LabSound`);
    console.log(`${name} • Web Audio ${web.frames} frames, head ${browserSkip}, tail ${browserDiscard} • LabSound ${app.frames} frames, head ${appSkip}, delayRemoved ${app.removed}`);
  }
  console.log(`${fixtures.length}/${fixtures.length} cases passed.`);
} finally {
  await browser.close();
}
