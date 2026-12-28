import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FOOLED, TRICK_ROOM, TRICK_TEXT } from '../../src/content/tricks';
import { fftReal } from '../../src/lib/dsp/fft';
import { makePicture } from '../../src/lib/tricks/pictures';
import { clearTricks, noteTrick, seenTricks, TRICKS_KEY } from '../../src/lib/tricks/progress';
import { BEATS, clickRate, COVER, EAR_LEADS, FS, HOLES, LEVEL_DB, makeSound, PEAK, TRICKS, type Part } from '../../src/lib/tricks/sounds';

const piano = Float32Array.from({ length: 4 * FS }, (_, i) => Math.exp(-(i % FS) / 9000) * Math.sin(i * 0.05));
const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
const cut = (x: Float32Array, from: number, to: number) => x.slice(Math.round(from * FS), Math.round(to * FS));
/** Strength at one frequency (single-bin transform with a Hann window), as an amplitude. */
function at(x: Float32Array, hz: number) {
  let re = 0, im = 0;
  for (let i = 0; i < x.length; i++) { const w = 1 - Math.cos(2 * Math.PI * i / x.length); re += x[i] * w * Math.cos(2 * Math.PI * hz * i / FS); im += x[i] * w * Math.sin(2 * Math.PI * hz * i / FS); }
  return 2 * Math.hypot(re, im) / x.length;
}
const db = (ratio: number) => 20 * Math.log10(ratio);

describe('ear tricks: the sounds are what the reveal says', () => {
  it('every part is finite, safe, faded at both ends and equally loud', () => {
    for (const id of TRICKS) for (const part of ['trick', 'apart'] as Part[]) {
      const { left, right } = makeSound(id, part, piano), channels = left === right ? [left] : [left, right];
      let loudest = 0;
      for (let from = 0; from + 0.4 * FS <= left.length; from += Math.round(0.1 * FS)) {
        loudest = Math.max(loudest, channels.reduce((sum, x) => sum + rms(x.subarray(from, from + Math.round(0.4 * FS))) ** 2, 0) / channels.length);
      }
      for (const x of channels) {
        expect(x.every(Number.isFinite), id).toBe(true);
        expect(x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), id).toBeLessThanOrEqual(PEAK + 1e-6);
        expect(Math.abs(x[0]) + Math.abs(x.at(-1)!), id).toBeLessThan(0.02);
      }
      expect(10 * Math.log10(loudest), `${id}.${part}`).toBeLessThan(LEVEL_DB + 0.6);
      expect(10 * Math.log10(loudest), `${id}.${part}`).toBeGreaterThan(LEVEL_DB - 9); // peaks can hold a part back
    }
  });
  it('what is played is exactly the sum of the coloured layers', () => {
    for (const id of TRICKS) {
      const { left, right, layers: [a, b] } = makeSound(id, 'trick', piano);
      if (left !== right) { expect([a, b]).toEqual([left, right]); continue; }
      for (let i = 0; i < left.length; i += 97) expect(left[i]).toBeCloseTo(a[i] + (b?.[i] ?? 0), 5);
    }
  });
  it('clicks: 3 a second at first, 180 at the end; the other way round when slowed down', () => {
    expect(clickRate(0)).toBe(3);
    expect(clickRate(6)).toBeCloseTo(180);
    const { left } = makeSound('clicks', 'trick'), slow = makeSound('clicks', 'apart').left;
    expect(at(cut(left, 5.6, 6.6), 900)).toBeGreaterThan(20 * at(cut(left, 5.6, 6.6), 990)); // 900 = 5 x 180, 990 lies between two harmonics
    expect(at(cut(slow, 0.2, 1.2), 900)).toBeGreaterThan(20 * at(cut(slow, 0.2, 1.2), 990));
    expect(rms(cut(slow, 6, 6.7))).toBeLessThan(rms(cut(slow, 0.2, 0.9)) / 2); // only a few clicks left
  });
  it('hole: the whistle is silent in all six holes, and the noise there is strong enough to hide it', () => {
    const { layers: [noise, whistle] } = makeSound('hole', 'trick');
    for (let g = 0; g < HOLES.count; g++) {
      const from = HOLES.first + g * HOLES.every;
      expect(rms(cut(whistle!, from + 0.001, from + HOLES.length - 0.001))).toBeLessThan(1e-6);
      expect(rms(cut(noise, from + 0.01, from + HOLES.length - 0.01))).toBeGreaterThan(2 * rms(cut(whistle!, 0.2, 0.7)));
    }
    expect(rms(makeSound('hole', 'apart').layers[0])).toBe(0);
  });
  it('smile: the whistle goes down, then up', () => {
    const { layers: [, lips] } = makeSound('smile', 'trick');
    const pitch = (t: number) => { const n = 4096, { re, im } = fftReal(Float64Array.from(lips!.subarray(Math.round(t * FS), Math.round(t * FS) + n))); let best = 0; for (let k = 1; k < n / 2; k++) if (Math.hypot(re[k], im[k]) > Math.hypot(re[best], im[best])) best = k; return best * FS / n; };
    const [start, middle, end] = [1.4, 2.15, 2.9].map(pitch);
    expect(middle).toBeLessThan(start - 500);
    expect(middle).toBeLessThan(end - 500);
  });
  it('beats: two steady tones, one when muted', () => {
    const { layers: [a, b], left } = makeSound('beats', 'trick'), slices = Array.from({ length: 30 }, (_, k) => cut(left, 0.5 + k * 0.1, 0.52 + k * 0.1));
    for (const x of [a, b!]) expect(db(rms(cut(x, 0.5, 1)) / rms(cut(x, 3, 3.5)))).toBeCloseTo(0, 1);
    expect(Math.max(...slices.map(rms)) / Math.min(...slices.map(rms))).toBeGreaterThan(4);
    expect(BEATS.b - BEATS.a).toBe(4);
    expect(rms(makeSound('beats', 'apart').layers[1]!)).toBe(0);
  });
  it('masking: the beeps keep one level while the noise covers them', () => {
    const { layers: [noise, beeps] } = makeSound('masking', 'trick'), level = (k: number) => rms(cut(beeps!, 0.1 + k * COVER.every, 0.23 + k * COVER.every));
    for (const k of [6, 9, 12]) expect(db(level(k) / level(0))).toBeCloseTo(0, 1);
    // A critical band near 1500 Hz is about 200 Hz wide and holds a quarter of this 800 Hz of noise.
    expect(db(rms(cut(noise, 2, 3.5)) / 2 / level(0))).toBeGreaterThan(8);
  });
  it('missing: no energy at the two lowest tones the second time', () => {
    const { left } = makeSound('missing', 'trick');
    for (const h of [1, 2]) expect(db(at(cut(left, 2.85, 3.3), 261.63 * h) / at(cut(left, 0.05, 0.5), 261.63 * h))).toBeLessThan(-45);
    expect(at(cut(left, 2.85, 3.3), 261.63 * 3)).toBeGreaterThan(0.01);
  });
  it('endless: the end sounds as high as the start', () => {
    const { left } = makeSound('endless', 'trick');
    const centre = (from: number) => { const { re, im } = fftReal(Float64Array.from(left.subarray(from, from + 32768))); let sum = 0, all = 0; for (let k = 20; k < 12000; k++) { const p = re[k] ** 2 + im[k] ** 2; sum += p * Math.log2(k); all += p; } return sum / all; };
    // 9 seconds later every voice is exactly two octaves up, and the whole is where it was.
    expect(Math.abs(centre(FS) - centre(FS * 10))).toBeLessThan(0.05);
  });
  it('ears: equal strength, and at most 0.64 ms apart', () => {
    const { left, right } = makeSound('ears', 'trick');
    expect(db(rms(left) / rms(right))).toBeCloseTo(0, 5);
    expect(Math.max(...EAR_LEADS) / FS).toBeLessThan(0.00064);
    expect(makeSound('ears', 'apart').left).toEqual(right);
  });
  it('every trick but the pair on the circle has a picture with something in it', () => {
    for (const id of TRICKS) {
      const picture = makePicture(id, makeSound(id, 'trick', piano));
      if (id === 'tritone') { expect(picture).toBeNull(); continue; }
      const cells = picture!.kind === 'spectrum' ? picture!.layers[0] : picture!.lanes[0];
      expect(cells.some((v) => Math.abs(v) > 0.3), id).toBe(true);
    }
  });
});

describe('ear tricks: words and progress', () => {
  it('both languages have every text, short questions and answers', () => {
    for (const { tricks, sets } of Object.values(TRICK_TEXT)) {
      expect(Object.keys(tricks).sort()).toEqual([...TRICKS].sort());
      expect(sets).toHaveLength(5);
      for (const [id, { ask, answers }] of Object.entries(tricks)) {
        expect(ask.split(' ').length, id).toBeLessThanOrEqual(9);
        for (const a of answers) expect(a.split(' ').length, id).toBeLessThanOrEqual(4);
      }
    }
    expect(Object.keys(TRICK_ROOM).sort()).toEqual([...TRICKS].sort());
    expect(FOOLED.tritone).toBeUndefined(); // it has no right answer
  });
  const store = new Map<string, string>();
  beforeEach(() => { store.clear(); vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) }); });
  afterEach(() => vi.unstubAllGlobals());
  it('keeps only which tricks were opened, and forgets them on request', () => {
    noteTrick('hole'); noteTrick('clicks'); noteTrick('hole');
    expect(seenTricks()).toEqual(['clicks', 'hole']);
    expect(JSON.parse(store.get(TRICKS_KEY)!)).toEqual({ v: 1, seen: ['clicks', 'hole'] });
    store.set(TRICKS_KEY, '{"v":1,"seen":["clicks","<img>"]}');
    expect(seenTricks()).toEqual(['clicks']);
    clearTricks();
    expect(store.size).toBe(0);
  });
});
