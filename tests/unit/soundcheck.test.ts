import { describe, expect, it } from 'vitest';
import { CHECK_TEXT } from '../../src/content/soundcheck';
import { fftReal } from '../../src/lib/dsp/fft';
import { bassUse, canTellPolarity, judgePolarity, judgeSides, nextFor, stereoUse, type Findings } from '../../src/lib/soundcheck/result';
import { BASS, carried, CLICKS, clicks, oneSide, pair, series, softNoise, STEP, TREBLE } from '../../src/lib/soundcheck/sounds';

const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const RATES = [16000, 44100, 48000, 96000];
/** Amplitude at one frequency, with no window: a window would hide a splash at the edges. */
function at(x: Float32Array, hz: number, rate: number) {
  let re = 0, im = 0;
  for (let i = 0; i < x.length; i++) { re += x[i] * Math.cos(2 * Math.PI * hz * i / rate); im += x[i] * Math.sin(2 * Math.PI * hz * i / rate); }
  return 2 * Math.hypot(re, im) / x.length;
}

describe('speaker check: the sounds', () => {
  it('are finite, quiet and start and end at silence, at every output rate', () => {
    for (const rate of RATES) {
      for (const [name, { left, right }] of Object.entries({ left: oneSide('left', rate), right: oneSide('right', rate), same: pair(false, rate), opposite: pair(true, rate), bass: series(BASS, 'bass', rate), treble: series(carried(TREBLE, rate), 'treble', rate), clicks: clicks(rate) })) {
        for (const x of right ? [left, right] : [left]) {
          expect(x.every(Number.isFinite), name).toBe(true);
          expect(peak(x), name).toBeLessThan(0.6); // the player takes off another 10 dB
          expect(Math.abs(x[0]) + Math.abs(x.at(-1)!), name).toBeLessThan(1e-3);
        }
      }
    }
  });
  it('one side sounds and the other is digital silence, with the same strength either way', () => {
    const left = oneSide('left', 48000), right = oneSide('right', 48000);
    expect(peak(left.right!)).toBe(0);
    expect(peak(right.left)).toBe(0);
    expect(rms(left.left)).toBeGreaterThan(0.03);
    expect(right.right).toEqual(left.left);
  });
  it('the pair differs only in the sign of the right side, and the opposite one adds up to nothing', () => {
    const same = pair(false, 48000), opposite = pair(true, 48000);
    expect(opposite.left).toEqual(same.left);
    expect(same.right).toEqual(same.left);
    expect(peak(opposite.left.map((v, i) => v + opposite.right![i]))).toBe(0);
  });
  it('the noise has bass to lose, little above 3 kHz, and the same level at every rate', () => {
    for (const rate of [44100, 48000]) {
      const x = softNoise(2, rate, 3), n = 65536, { re, im } = fftReal(Float64Array.from(x.subarray(0, n)));
      const band = (lo: number, hi: number) => { let sum = 0; for (let k = Math.ceil(lo * n / rate); k < hi * n / rate; k++) sum += re[k] ** 2 + im[k] ** 2; return sum; };
      const all = band(1, rate / 2);
      expect(band(40, 250) / all).toBeGreaterThan(0.3);
      expect(band(8000, rate / 2) / all).toBeLessThan(0.01);
      expect(band(1, 15) / all).toBeLessThan(0.02);
      expect(rms(x)).toBeCloseTo(0.1, 3);
    }
  });
  it('every tone is where it should be, at one level, with no audible splash from its edges', () => {
    for (const [kind, tones] of [['bass', BASS], ['treble', TREBLE]] as const) for (const rate of [44100, 48000]) {
      const { left } = series(tones, kind, rate), { every, sound, amp } = STEP[kind];
      tones.forEach((hz, k) => {
        const tone = left.subarray(Math.round(k * every * rate), Math.round((k * every + sound) * rate));
        const middle = tone.subarray(Math.round(0.25 * tone.length), Math.round(0.75 * tone.length));
        expect(rms(middle) * Math.SQRT2 / amp, `${hz} Hz`).toBeCloseTo(1, 1);
        expect(peak(tone)).toBeLessThanOrEqual(amp + 1e-6);
        // Three times as high (or anywhere low, for the high tones) there is next to nothing: what is heard is the tone itself.
        const elsewhere = kind === 'bass' ? hz * 3.3 : hz / 3.3;
        expect(20 * Math.log10(at(tone, elsewhere, rate) / at(tone, hz, rate)), `${hz} Hz`).toBeLessThan(-60);
      });
    }
  });
  it('nothing above 16 kHz, and only tones the output can carry', () => {
    expect(Math.max(...TREBLE)).toBe(16000);
    expect(carried(TREBLE, 44100)).toEqual([...TREBLE]);
    expect(carried(TREBLE, 16000)).toEqual([2000, 4000, 6000]);
    expect(carried(BASS, 8000)).toEqual([...BASS]);
  });
  it('clicks come at the announced moments, slower than three flashes a second', () => {
    const rate = 48000, { left } = clicks(rate);
    expect(1 / CLICKS.every).toBeLessThan(3);
    for (let k = 0; k < CLICKS.count; k++) {
      const from = Math.round((CLICKS.first + k * CLICKS.every) * rate);
      expect(peak(left.subarray(from - 2400, from))).toBe(0);
      expect(peak(left.subarray(from, from + 240))).toBeGreaterThan(0.2);
    }
  });
});

describe('speaker check: what the answers mean', () => {
  it('sides', () => {
    expect(judgeSides('left', 'right')).toBe('fine');
    expect(judgeSides('right', 'left')).toBe('swapped');
    expect(judgeSides('middle', 'middle')).toBe('mono');
    expect(judgeSides('left', 'left')).toBe('onePlace');
    expect(judgeSides('none', 'right')).toBe('leftSilent');
    expect(judgeSides('none', 'left')).toBe('leftSilent');
    expect(judgeSides('left', 'none')).toBe('rightSilent');
    expect(judgeSides('none', 'none')).toBe('silent');
    expect(judgeSides('left', 'middle')).toBe('unclear');
    expect((['fine', 'swapped', 'mono', 'onePlace', 'unclear'] as const).every(canTellPolarity)).toBe(true);
    expect((['leftSilent', 'rightSilent', 'silent'] as const).some(canTellPolarity)).toBe(false);
  });
  it('one wrong pick can be chance: only two in a row suggest a turned side', () => {
    expect(judgePolarity(['normal'])).toBe('fine');
    expect(judgePolarity(['opposite'])).toBeNull();
    expect(judgePolarity(['opposite', 'opposite'])).toBe('reversed');
    expect(judgePolarity(['opposite', 'normal'])).toBe('unsure');
    expect(judgePolarity(['one'], 'mono')).toBe('vanishes');
    // Both sides worked a moment ago, so the device does not add them up.
    expect(judgePolarity(['one'], 'fine')).toBe('unsure');
    expect(judgePolarity(['unsure'])).toBe('unsure');
  });
  it('repair first, then the best use of this setup', () => {
    const base: Findings = { setup: 'headphones', sides: 'fine', polarity: 'fine', bass: 40, treble: 14000, late: 'together' };
    expect(nextFor(base)).toBe('abx');
    expect(nextFor({ ...base, setup: 'speakers' })).toBe('stereo');
    expect(nextFor({ ...base, sides: 'mono' })).toBe('tricks');
    for (const broken of [{ sides: 'swapped' }, { sides: 'leftSilent' }, { polarity: 'reversed' }, { sides: 'unclear' }] as Partial<Findings>[]) expect(nextFor({ ...base, ...broken })).toBe('repair');
    expect(stereoUse({ ...base, polarity: 'unsure' })).toBe('fine');
    expect([30, 50, 70, 120, 150, null].map((bass) => bassUse({ ...base, bass }))).toEqual(['deep', 'deep', 'some', 'some', 'little', 'little']);
  });
});

describe('speaker check: words', () => {
  const shape = (x: unknown): unknown => typeof x === 'string' ? [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join()
    : Array.isArray(x) ? x.map(shape) : Object.fromEntries(Object.entries(x as object).map(([k, v]) => [k, shape(v)]));
  const texts = (x: unknown): string[] => typeof x === 'string' ? [x] : Object.values(x as object).flatMap(texts);
  it('both languages have the same texts and placeholders, none empty', () => {
    expect(shape(CHECK_TEXT.es)).toEqual(shape(CHECK_TEXT.en));
    for (const text of [...texts(CHECK_TEXT.en), ...texts(CHECK_TEXT.es)]) expect(text.trim()).not.toBe('');
  });
  it('never asks for more volume, a grade or a verdict on the equipment', () => {
    for (const text of texts(CHECK_TEXT)) expect(text).not.toMatch(/turn (it|the volume) up|raise the volume|sube el volumen|súbel|score|puntaje|excellent|excelente|poor|mala calidad/i);
  });
});
