import { expect, it } from 'vitest';
import type { DecodedAudio } from '../../src/contracts';
import { processStereo, readSample, stereoCsv, trailStart } from '../../src/components/stereo/stereoTrail';

const audio: DecodedAudio = { sourceId: 'fixture', sampleRate: 48000, frames: 3, channels: 2,
  float: [Float32Array.of(0.5, -0.25, 0.125), Float32Array.of(0.5, -0.25, -0.125)], bitsPerSample: null };

it('preserves mono and anti-phase planes with the expected mid and side values', () => {
  const p = { w: 1, b: 0, inv: false, mono: false };
  const stereo = processStereo(audio, p).audio;
  expect(readSample(stereo, 0)).toMatchObject({ left: 0.5, right: 0.5, mid: 0.5, side: 0 });
  expect(readSample(stereo, 2)).toMatchObject({ left: 0.125, right: -0.125, mid: 0, side: 0.125 });
  const anti = processStereo(audio, { ...p, inv: true }).audio;
  expect(readSample(anti, 0)).toMatchObject({ left: 0.5, right: -0.5, mid: 0, side: 0.5 });
  const mono = processStereo(audio, { ...p, w: 0 }).audio;
  expect(readSample(mono, 2)).toMatchObject({ left: 0, right: 0, mid: 0, side: 0 });
  const narrowed = processStereo(audio, { ...p, w: 0, inv: true });
  expect(narrowed.corr).toBeCloseTo(-1, 14);
  expect(readSample(narrowed.audio, 1)).toMatchObject({ left: -0.25, right: 0.25, mid: 0, side: -0.25 });
});

it('maps the engine sample rate to clip frames and wraps a trailing loop window', () => {
  const signal = { ...audio, frames: 48000 };
  // 221 frames at 44.1 kHz advances 241 clip samples. The trailing 1024
  // samples start near the end of the one-second clip on the previous loop.
  expect(trailStart(signal, { positionFrames: 221, contextRate: 44100 })).toBe(47217);
  expect(trailStart(signal)).toBe(23488);
  expect(stereoCsv(audio, 2).split('\n').slice(1).map((row) => Number(row.split(',')[0]))).toEqual([2, 0, 1]);
});
