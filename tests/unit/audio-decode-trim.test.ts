import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import catalog from '../../public/audio/manifest.json';
import matrix from '../../fixtures/media/mp3-matrix/manifest.json';
import { decodeFile } from '../../src/lib/audio/decode';
import { probeLossy } from '../../src/lib/audio/probe';

// FFprobe puts 529 samples of synthesis latency in the leading skip.
// Firefox Web Audio applies that part of the skip on the tested tagged files.
const synthesis = 529;

function ffmpegPcm(file: string, channels: number, raw = false): Float32Array[] {
  const bytes = execFileSync('ffmpeg', [
    '-v', 'error', '-nostdin', '-cpucount', '1', '-threads', '1', '-filter_threads', '1',
    ...(raw ? ['-flags2', '+skip_manual'] : []), '-i', file,
    '-c:a', 'pcm_f32le', '-f', 'f32le', 'pipe:1',
  ], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024 });
  return Array.from({ length: channels }, (_, channel) =>
    Float32Array.from({ length: bytes.length / (4 * channels) }, (_, frame) =>
      bytes.readFloatLE(4 * (frame * channels + channel))));
}

function slicePcm(pcm: Float32Array[], start: number, end?: number) {
  return pcm.map((channel) => channel.subarray(start, end));
}

function mockDecode(bytes: Uint8Array, sampleRate: number, pcm: Float32Array[]) {
  vi.stubGlobal('OfflineAudioContext', class {
    readonly sampleRate = sampleRate;

    async decodeAudioData() {
      return {
        sampleRate, length: pcm[0].length, numberOfChannels: pcm.length,
        getChannelData: (c: number) => pcm[c],
      };
    }
  });
  return decodeFile(bytes);
}

function expectPcm(actual: Float32Array[], expected: Float32Array[]) {
  // Exact equality at every index checks both interval endpoints and zero lag.
  expect(actual).toHaveLength(expected.length);
  expected.forEach((pcm, channel) => {
    const samples = actual[channel];
    expect(samples).toHaveLength(pcm.length);
    expect(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)
      .equals(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength))).toBe(true);
  });
}

afterEach(() => vi.unstubAllGlobals());

const builtins = catalog.clips.flatMap(({ source, variants }) => variants
  .filter((variant) => variant.codec === 'mp3')
  .map((variant) => ({
    ...variant, frames: source.frames, file: `public${variant.url}`, url: variant.url,
  })));

it.each(builtins)('$url aligns output from Chromium and Firefox with FFmpeg', async (entry) => {
  // The catalog records FFprobe's skip/discard values, which include the
  // synthesis adjustment. Their sum plus the master length is the coded length.
  const { file, sampleRate, channels, frames, decodedDelayFrames, decodedPaddingFrames } = entry;
  const rawFrames = frames + decodedDelayFrames! + decodedPaddingFrames!;
  const raw = ffmpegPcm(file, channels, true);
  const reference = ffmpegPcm(file, channels);
  const bytes = readFileSync(file);
  expect(raw[0]).toHaveLength(rawFrames);
  expect(reference[0]).toHaveLength(frames);

  const chromium = await mockDecode(bytes, sampleRate, reference);
  const firefox = await mockDecode(bytes, sampleRate, slicePcm(raw, synthesis));
  for (const audio of [chromium, firefox]) {
    expect(audio.descriptor).toMatchObject({
      frames, sampleRate, durationSeconds: frames / sampleRate, delayRemoved: true,
      encoderDelay: { value: decodedDelayFrames! - synthesis, evidence: 'reported' },
      encoderPadding: { value: decodedPaddingFrames! + synthesis, evidence: 'reported' },
    });
    expectPcm(audio.float, reference);
  }
});

const fixturePath = (name: string) => `fixtures/media/mp3-matrix/${name}`;

it.each(matrix.fixtures)('$name uses declared timing only when the output identifies the trim', async (entry) => {
  const { name, sampleRate, channels, rawFrames, tag, decodedFrames, ffprobe } = entry;
  const file = fixturePath(name);
  const bytes = readFileSync(file);
  const raw = ffmpegPcm(file, channels, true);
  const reference = ffmpegPcm(file, channels);
  expect(raw[0]).toHaveLength(rawFrames);
  expect(reference[0]).toHaveLength(decodedFrames);
  expect(probeLossy(bytes)).toMatchObject({
    sampleRate, channels, rawFrames, encoderDelay: tag?.encoderDelay ?? null, encoderPadding: tag?.encoderPadding ?? null,
  });

  const chromium = await mockDecode(bytes, sampleRate, reference);
  expect(chromium.descriptor.delayRemoved).toBe(tag !== null);
  expectPcm(chromium.float, reference);

  const firefoxPcm = tag ? slicePcm(raw, synthesis) : raw;
  const firefox = await mockDecode(bytes, sampleRate, firefoxPcm);
  const ambiguous = tag !== null && ffprobe.endDiscard === synthesis;
  expect(firefox.descriptor.delayRemoved).toBe(tag !== null && !ambiguous);
  expectPcm(firefox.float, ambiguous ? firefoxPcm : reference);
});

const shortCbr = matrix.fixtures.find(({ name }) => name === '44100-short-cbr-tagged.mp3')!;

it('requires a matching frame count before asserting delay removal', async () => {
  const { name, sampleRate, channels, ffprobe, rawFrames } = shortCbr;
  const file = fixturePath(name);
  const bytes = readFileSync(file);
  const raw = ffmpegPcm(file, channels, true);
  const reference = ffmpegPcm(file, channels);
  const knownOutputs = [
    raw,
    slicePcm(raw, ffprobe.startSkip),
    slicePcm(raw, 0, rawFrames - ffprobe.endDiscard),
  ];
  for (const pcm of knownOutputs) {
    const audio = await mockDecode(bytes, sampleRate, pcm);
    expect(audio.descriptor.delayRemoved).toBe(true);
    expectPcm(audio.float, reference);
  }

  const unknown = slicePcm(raw, 0, rawFrames - 1);
  const audio = await mockDecode(bytes, sampleRate, unknown);
  expect(audio.descriptor.delayRemoved).toBe(false);
  expectPcm(audio.float, unknown);
});

it('trims synthesis latency and trailing padding without claiming encoder delay removal when delay is zero', async () => {
  const { name, sampleRate, channels, rawFrames, tag, ffprobe } = shortCbr;
  const file = fixturePath(name);
  const bytes = readFileSync(file);
  const timingStart = bytes.indexOf(tag!.encoder) + 21;
  expect(bytes.subarray(timingStart, timingStart + 3).toString('hex')).toBe(tag!.timingHex);
  // Set the high 12 bits of the timing field to zero and preserve the lower 12.
  bytes.writeUIntBE(tag!.encoderPadding, timingStart, 3);

  const raw = ffmpegPcm(file, channels, true);
  const audio = await mockDecode(bytes, sampleRate, raw);
  expect(audio.descriptor).toMatchObject({
    encoderDelay: { value: 0, evidence: 'reported' },
    delayRemoved: false,
  });
  expectPcm(audio.float, slicePcm(raw, synthesis, rawFrames - ffprobe.endDiscard));
});
