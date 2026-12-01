import { expect, it } from 'vitest';
import { planResample, resample } from '../../src/lib/dsp/resample.ts';

function tone(rate: number, hz: number): Float32Array {
  return Float32Array.from({ length: Math.round(1.08 * rate) }, (_, i) =>
    Math.cos(2 * Math.PI * hz * i / rate + 0.31));
}

function measure(x: Float32Array, rate: number, hz: number): [number, number] {
  const start = Math.round(0.04 * rate);
  let re = 0;
  let im = 0;
  let energy = 0;
  for (let i = start; i < start + rate; i++) {
    const angle = 2 * Math.PI * hz * i / rate + 0.31;
    re += x[i] * Math.cos(angle);
    im -= x[i] * Math.sin(angle);
    energy += x[i] ** 2;
  }
  return [2 * Math.hypot(re, im) / rate, Math.sqrt(2 * energy / rate)];
}

it('budgets resampling from dimensions and rejects unsupported rate pairs before allocation', () => {
  // One second at 44.1 kHz becomes one second at 192 kHz.
  expect(planResample(44_100, 44_100, 192_000, { channels: 8 }).length).toBe(192_000);
  expect(() => planResample(2 ** 24, 44_100, 192_000, { channels: 8 })).toThrow('E_TOO_LARGE');
  expect(() => planResample(1, 0, 48_000)).toThrow(RangeError);
  expect(() => planResample(1_000_000, 1_000_000, 1)).toThrow('too many taps');
  const oversizedInput = {
    length: 2 ** 29,
    slice() { throw new Error('Copy started before preflight'); },
  } as unknown as Float32Array;
  expect(() => resample(oversizedInput, 48_000, 48_000)).toThrow('E_TOO_LARGE');
});

it.each([[44100, 48000], [48000, 44100], [96000, 48000], [192000, 48000]])(
  '%i → %i Hz meets the passband and stopband sine tests', (from, to) => {
    const minRate = Math.min(from, to);
    let peakRippleDb = 0;
    let weakestRejectionDb = -Infinity;
    for (const fraction of [0.01, 0.2, 0.4, 0.445, 0.45]) {
      const hz = Math.round(fraction * minRate);
      const output = resample(tone(from, hz), from, to);
      const [amplitude] = measure(output, to, hz);
      const db = 20 * Math.log10(amplitude);
      peakRippleDb = Math.max(peakRippleDb, Math.abs(db));
      expect(Math.abs(db), `passband ${hz} Hz (${db} dB)`).toBeLessThanOrEqual(0.01);
    }
    if (from > to) {
      for (const fraction of [0.5, 0.505, 0.53]) {
        const hz = Math.round(fraction * minRate);
        const output = resample(tone(from, hz), from, to);
        const [, amplitude] = measure(output, to, hz);
        const db = 20 * Math.log10(amplitude);
        weakestRejectionDb = Math.max(weakestRejectionDb, db);
        expect(db, `alias of ${hz} Hz`).toBeLessThanOrEqual(-100);
      }
    } else {
      for (const fraction of [0.45, 0.47, 0.495]) {
        const hz = Math.round(fraction * minRate);
        const output = resample(tone(from, hz), from, to);
        const imageHz = from - hz;
        const [amplitude] = measure(output, to, imageHz);
        const db = 20 * Math.log10(amplitude);
        weakestRejectionDb = Math.max(weakestRejectionDb, db);
        expect(db, `image at ${imageHz} Hz`).toBeLessThanOrEqual(-100);
      }
    }
    if (process.env.LABSOUND_ENGINE_METRICS === '1') {
      console.info('SRC tone response', { from, to, peakRippleDb, weakestRejectionDb });
    }
  },
);

it('rounds the output length, preserves DC away from boundaries and compensates delay', () => {
  const constant = new Float32Array(2049).fill(0.5);
  const unchanged = resample(constant, 44100, 44100);
  expect(unchanged).toEqual(constant);
  expect(unchanged).not.toBe(constant);
  const output = resample(constant, 44100, 48000, { quality: 'medium' });
  expect(output.length).toBe(Math.round(2049 * 48000 / 44100));
  expect(output.subarray(200, 1900).every(value => value === 0.5)).toBe(true);
  const impulse = new Float32Array(2000);
  impulse[147 * 4] = 1;
  const shifted = resample(impulse, 44100, 48000);
  const maximum = shifted.reduce((best, value, index) => value > shifted[best] ? index : best, 0);
  expect(maximum).toBe(160 * 4);
  for (let i = 1; i < 90; i++) expect(shifted[maximum - i]).toBeCloseTo(shifted[maximum + i], 7);
});

it('resamples a ratio with many phases and preserves a known tone in phase', () => {
  const from = 44101;
  const to = 48001;
  const frequency = 5000;
  const output = resample(tone(from, frequency), from, to);
  expect(output.length).toBe(Math.round(Math.round(1.08 * from) * to / from));
  for (let i = 200; i < output.length - 200; i += 173) {
    expect(output[i]).toBeCloseTo(Math.cos(2 * Math.PI * frequency * i / to + 0.31), 4);
  }
});
