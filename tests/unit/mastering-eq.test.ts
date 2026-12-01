import { describe, expect, it } from 'vitest';
import { applyEq, designBiquad } from '../../src/lib/mastering/index.ts';

describe('RBJ EQ', () => {
  it('matches the simplified peaking coefficients at one-quarter of the sample rate', () => {
    // At w0 = pi/2, sin = 1 and cos = 0. Choose Q = 1/2 and A = 2.
    const coefficients = designBiquad(48_000, {
      type: 'peaking', frequencyHz: 12_000, gainDb: 40 * Math.log10(2), q: 0.5,
    });
    const expected = [2, 0, -2 / 3, 0, 1 / 3];
    for (const [i, value] of coefficients.entries()) {
      expect(Math.abs(value - expected[i])).toBeLessThan(1e-14);
    }
  });

  it.each([
    { type: 'low-shelf', gainDb: 12, sampleRate: 44_100 },
    { type: 'peaking', gainDb: -9, sampleRate: 48_000 },
    { type: 'high-shelf', gainDb: -12, sampleRate: 96_000 },
  ] as const)('has the closed-form $type gains at DC, f0 and Nyquist', ({
    type, gainDb, sampleRate,
  }) => {
    const frequencyHz = sampleRate / 8;
    const options = { type, frequencyHz, gainDb };
    const frames = 4096;
    const toleranceDb = 2e-5;
    // Shelves reach half the configured dB gain at f0. Peaking reaches all of it.
    const responses = [
      { cyclesPerFrame: 0, expectedDb: type === 'low-shelf' ? gainDb : 0 },
      { cyclesPerFrame: 1 / 8, expectedDb: type === 'peaking' ? gainDb : gainDb / 2 },
      { cyclesPerFrame: 1 / 2, expectedDb: type === 'high-shelf' ? gainDb : 0 },
    ];
    for (const { cyclesPerFrame, expectedDb } of responses) {
      const input = Float32Array.from({ length: frames }, (_, i) =>
        0.125 * Math.cos(2 * Math.PI * cyclesPerFrame * i));
      const [left, right] = applyEq({
        sampleRate, channels: [input, new Float32Array(frames)],
      }, options).channels;
      // Discard the transient and compare RMS over complete cycles.
      let inputEnergy = 0;
      let outputEnergy = 0;
      for (let i = frames / 2; i < frames; i++) {
        inputEnergy += input[i] ** 2;
        outputEnergy += left[i] ** 2;
      }
      expect(Math.abs(10 * Math.log10(outputEnergy / inputEnergy) - expectedDb)).toBeLessThan(toleranceDb);
      expect(right.every(sample => sample === 0)).toBe(true);
      expect(input[0]).toBe(0.125);
    }
  });

  it('rejects a shelf result outside the Float32 sample range', () => {
    const input = new Float32Array(64).fill(2 ** 127);
    // The +12 dB shelf's DC gain exceeds 2×, which takes this input above 2^128.
    expect(() => applyEq({ sampleRate: 48_000, channels: [input, new Float32Array(64)] }, {
      type: 'low-shelf', frequencyHz: 1_000, gainDb: 12,
    })).toThrowError(new RangeError('Gain exceeds the Float32 sample range'));
  });
});
