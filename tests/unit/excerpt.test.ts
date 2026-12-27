import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FileAudio } from '../../src/lib/audio/decode';
import { rangeFrames, sliceAudio } from '../../src/lib/audio/pcm';
import { decodeFlac } from '../../src/lib/audio/flac';
import { parseWav } from '../../src/lib/audio/wav';
import { alignRecording } from '../../src/lib/alignment/recording';
import { cutAlignedPair, excerptWindows, formatStart, listeningPair, parseStart } from '../../src/lib/compare/excerpt';
import { mulberry32 } from '../../src/lib/dsp/quantize';
import { resample } from '../../src/lib/dsp/resample';
import { AnalysisClient } from '../../src/lib/worker-client';

// The worker's code on this thread: the same path the Lab and the blind test use.
const client = new AnalysisClient({ workerFactory: () => { throw new Error('no worker'); } });

const rate = 48_000;
const file = (float: Float32Array[], sampleRate = rate): FileAudio => ({
  sourceId: 's', sampleRate, channels: float.length, frames: float[0].length, float, bitsPerSample: null, descriptor: {},
}) as unknown as FileAudio;

/** Program-like noise whose level changes over time, so the aligner has something to hold on to. */
function programme(seconds: number, seed = 5): Float32Array {
  const random = mulberry32(seed);
  let low = 0;
  return Float32Array.from({ length: seconds * rate }, (_, i) => {
    low += 0.25 * ((random() - 0.5) - low);
    return low * (0.4 + 0.3 * Math.sin(i / rate * 5) * Math.sin(i / rate * 1.3));
  });
}

describe('cutting the same excerpt from two files', () => {
  const lead = 1_234;
  const source = programme(20);
  const later = new Float32Array(source.length + lead);
  later.set(source, lead);

  it.each([[true], [false]])('takes identical samples from an offset copy (delayed copy second: %s)', async (second) => {
    const [a, b] = second ? [file([source]), file([later])] : [file([later]), file([source])];
    const { alignment } = alignRecording(a, b);
    expect(Math.round(alignment.fineLag)).toBe(second ? lead : -lead);
    const cut = cutAlignedPair(a, b, alignment, { startSeconds: 8, seconds: 5 });
    expect(cut.excerpt).toEqual({ startSeconds: 8, seconds: 5 });
    const result = await client.compare(cut.ref, cut.cand, { prealigned: cut.alignment });
    expect(result.overlap.frames).toBe(5 * rate);
    expect(result.ref[0]).toEqual(a.float[0].slice(8 * rate, 13 * rate));
    expect(result.cand[0]).toEqual(result.ref[0]);
  });

  it('keeps the start inside the shared part and shortens nothing it can keep', () => {
    const a = file([source]), b = file([later]);
    const { alignment } = alignRecording(a, b);
    expect(cutAlignedPair(a, b, alignment, { startSeconds: 500, seconds: 5 }).excerpt).toEqual({ startSeconds: 15, seconds: 5 });
    expect(cutAlignedPair(a, b, alignment, { startSeconds: 0, seconds: 90 }).excerpt).toEqual({ startSeconds: 0, seconds: 20 });
  });

  it('measures the same excerpt as the whole comparison when the sample rates differ', async () => {
    const a = file([source]), b = file([resample(later, rate, 44_100)], 44_100);
    const { alignment } = alignRecording(a, b);
    const whole = await client.compare(a, b, { prealigned: alignment });
    const cut = cutAlignedPair(a, b, alignment, { startSeconds: 8, seconds: 5 });
    const part = await client.compare(cut.ref, cut.cand, { prealigned: cut.alignment });
    expect(part.overlap.frames).toBe(5 * rate);
    // Overlap of the whole pair starts at the reference's first sample.
    const same = whole.cand[0].subarray(8 * rate, 13 * rate);
    let worst = 0;
    for (let i = 0; i < same.length; i++) worst = Math.max(worst, Math.abs(same[i] - part.cand[0][i]));
    expect(worst).toBeLessThan(1e-6);
    expect(Math.abs(part.residualRelDb! - whole.residualRelDb!)).toBeLessThan(1);
  });

  it('reads both files from the same second before the final cut', () => {
    const [a, b] = excerptWindows(file([source]), file([later]), { startSeconds: 8, seconds: 5 });
    expect([a.excerpt?.startSeconds, b.excerpt?.startSeconds]).toEqual([6, 6]);
    expect([a.frames, b.frames]).toEqual([9 * rate, 9 * rate]);
    expect(a.float[0].buffer).toBe(source.buffer);
    expect(excerptWindows(file([source]), file([later]), { startSeconds: 19, seconds: 5 })[1].excerpt?.startSeconds).toBe(11);
  });

  it('lines up the two versions for listening', () => {
    const pair = listeningPair(file([source]), file([later]), alignRecording(file([source]), file([later])).alignment)!;
    expect(pair[1].offsetSec).toBeCloseTo(lead / rate, 9);
    expect(pair[0].audio.float[0].slice(0, 100)).toEqual(pair[1].audio.float[0].slice(0, 100));
    expect(pair[0].audio.frames).toBe(pair[1].audio.frames);
  });
});

describe('opening part of a file', () => {
  function wav(samples: Int16Array) {
    const bytes = new Uint8Array(44 + samples.length * 2), view = new DataView(bytes.buffer);
    const tag = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
    tag(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); tag(8, 'WAVEfmt '); view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 8000, true); view.setUint32(28, 16000, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true); tag(36, 'data'); view.setUint32(40, samples.length * 2, true);
    new Int16Array(bytes.buffer, 44).set(samples);
    return bytes;
  }
  const bytes = wav(Int16Array.from({ length: 80_000 }, (_, i) => (i * 7) % 30_000));

  it('equals the same samples of the whole file and keeps the whole length in the description', () => {
    const whole = parseWav(bytes), part = parseWav(bytes, undefined, { startSeconds: 2, seconds: 3 });
    expect(part.int![0]).toEqual(whole.int![0].slice(16_000, 40_000));
    expect(part.excerpt).toEqual({ startSeconds: 2, totalSeconds: 10 });
    expect(part.descriptor.durationSeconds).toBe(10);
    expect(sliceAudio(whole, { startSeconds: 2, seconds: 3 }).float[0]).toEqual(part.float[0]);
    expect(whole.excerpt).toBeUndefined();
  });

  it('keeps only the asked part of a FLAC, still checked against the whole file’s MD5', () => {
    const flac = new Uint8Array(readFileSync('public/audio/castanets-transients/master.flac'));
    const whole = decodeFlac(flac), part = decodeFlac(flac, { range: { startSeconds: 1.3, seconds: 0.9 } });
    const from = Math.round(1.3 * whole.sampleRate), to = from + Math.round(0.9 * whole.sampleRate);
    expect(part.float.map((c) => c.length)).toEqual(whole.float.map(() => to - from));
    part.int!.forEach((channel, c) => expect(channel).toEqual(whole.int![c].slice(from, to)));
    expect(part.descriptor.frames).toBe(whole.frames);
    expect(part.descriptor.checksum).toBe('verified');
    const damaged = flac.slice(); damaged[damaged.length - 40] ^= 1; // outside the part
    expect(() => decodeFlac(damaged, { range: { startSeconds: 1.3, seconds: 0.9 } })).toThrow();
  });

  it('moves a start near the end earlier, and is not an excerpt when all of it fits', () => {
    expect(rangeFrames({ startSeconds: 9, seconds: 3 }, 80_000, 8000)).toEqual({ start: 56_000, frames: 24_000 });
    expect(parseWav(bytes, undefined, { startSeconds: 4, seconds: 30 }).excerpt).toBeUndefined();
  });
});

it.each([['1:30', 90], ['0:05', 5], ['75', 75], ['2,5', 2.5], [' 10 : 00 ', 600], ['1:75', null], ['', null], ['abc', null], ['-3', null]])('reads the start %j as %j', (text, seconds) => {
  expect(parseStart(text)).toBe(seconds);
});
it('writes a start as minutes and seconds', () => { expect(formatStart(65)).toBe('1:05'); });
