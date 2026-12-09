import { describe, expect, it } from 'vitest';
import { aliasFrequency, quantizationStats, reconstructSinc, sampleAnalytic, snrIdeal, zeroOrderHold } from '../../src/lib/dsp/sampling';

describe('sampling and reconstruction', () => {
  it.each([
    [0, 0], [12000, 12000], [24000, 24000], [30000, 18000], [47000, 1000],
    [48000, 0], [72000, 24000], [99000, 3000], [-47000, 1000],
  ])('folds %d Hz to %d Hz at 48 kHz', (frequency, expected) => {
    expect(aliasFrequency(frequency, 48000)).toBe(expected);
  });

  it('samples on a shifted clock and uses half-open staircase intervals', () => {
    const samples = sampleAnalytic((t) => t, 8, 2, 3);
    expect(samples).toEqual(Float64Array.of(2, 2.125, 2.25));
    expect(zeroOrderHold(samples, 8, [-0.01, 0, 0.0625, 0.125, 0.249, 0.25, 0.375]))
      .toEqual(Float64Array.of(0, 2, 2, 2.125, 2.125, 2.25, 0));
  });

  it('preserves cardinal sample values and follows a shifted impulse sinc', () => {
    const samples = Float64Array.of(0, 1, 0, 0);
    const { values, errorEstimate } = reconstructSinc(samples, 8, [0, 1 / 8, 2 / 8, 7 / 16], {
      kernel: 'ideal-truncated', halfWidth: 4,
    });
    expect(Array.from(values.slice(0, 3))).toEqual([0, 1, 0]);
    // At 3.5 samples the impulse at index 1 is 2.5 samples away. The short kernel excludes it.
    expect(values[3]).toBeCloseTo(2 / (5 * Math.PI), 15);
    expect(errorEstimate[3]).toBeCloseTo(2 / (5 * Math.PI), 15);
  });

  it('reconstructs a band-limited analytic multitone inside a finite record', () => {
    const fs = 48000;
    const tone = (t: number) => 0.4 * Math.sin(2 * Math.PI * 5317 * t + 0.2) +
      0.25 * Math.cos(2 * Math.PI * 17829 * t - 0.3) + 0.125;
    const samples = sampleAnalytic(tone, fs, 0, 256);
    const times = Float64Array.from({ length: 512 }, (_, i) => (32.11 + i * 0.373) / fs);
    const { values } = reconstructSinc(samples, fs, times, { kernel: 'kaiser', halfWidth: 32 });
    const maxError = Math.max(...values.map((value, i) => Math.abs(value - tone(times[i]))));
    expect(maxError).toBeLessThan(1e-3);
  });
});

describe('quantization statistics', () => {
  it.each([['none', 1 / 12], ['tpdf', 1 / 4]] as const)('matches the %s noise variance model', (dither, model) => {
    let state = 0x43617665;
    const input = Float64Array.from({ length: 32768 }, () => {
      // Xorshift32 is independent of the quantizer's random number generator.
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 2 ** 32 - 0.5;
    });
    const step = 2 ** -7;
    const { mean, variance, histogram } = quantizationStats(input, 8, { dither, seed: 892 });
    expect(Math.abs(mean!) / step).toBeLessThan(0.01);
    expect(Math.abs(variance! / (model * step ** 2) - 1)).toBeLessThan(0.02);
    expect(histogram.underflow + histogram.overflow).toBe(0);
    expect(histogram.counts.reduce((a, b) => a + b)).toBe(input.length);
  });

  function sine(peak: number): Float64Array {
    return Float64Array.from({ length: 32768 }, (_, i) => peak * Math.sin(2 * Math.PI * 997.3 * i / 48000 + 0.123));
  }

  function measuredSnr(input: Float64Array, output: Float64Array): number {
    const signalEnergy = input.reduce((sum, value) => sum + value ** 2, 0);
    const noiseEnergy = output.reduce((sum, value, i) => sum + (value - input[i]) ** 2, 0);
    return 10 * Math.log10(signalEnergy / noiseEnergy);
  }

  it.each([8, 12, 16])('matches symmetric full-scale sine SNR at %d bits with and without TPDF', (bits) => {
    // A signed PCM grid has one more negative code than positive codes.
    const input = sine(1 - 2 ** (1 - bits));
    const ideal = 10 * Math.log10(6 * 2 ** (2 * (bits - 1)));
    expect(Math.abs(snrIdeal(bits) - ideal)).toBeLessThan(0.02);
    for (const dither of ['none', 'tpdf'] as const) {
      const { y } = quantizationStats(input, bits, dither);
      const expected = ideal - (dither === 'tpdf' ? 10 * Math.log10(3) : 0);
      expect(Math.abs(measuredSnr(input, y) - expected)).toBeLessThan(0.5);
    }
  });

  it('includes the effect of the positive rail on a unit-peak 8-bit sine', () => {
    const input = sine(1);
    // Independent midpoint integration over 100,000 sine phases with code limits [-128, 127].
    expect(Math.abs(measuredSnr(input, quantizationStats(input, 8, 'none').y) - 49.11890721)).toBeLessThan(0.05);
  });

  it('reports signed error, normalised frequency, dBFS and clipping tails', () => {
    const result = quantizationStats(new Float64Array(4).fill(-0.125), 3, 'none');
    expect(result.mean).toBe(0.125);
    expect(result.variance).toBe(0);
    expect(result.histogram.counts[20]).toBe(4);
    expect(result.spectrum.freqs).toEqual(Float64Array.of(0, 0.25, 0.5));
    expect(result.spectrum.db[0]).toBeCloseTo(-18.06179974, 7);
    expect(Array.from(result.spectrum.db.slice(1))).toEqual([-200, -200]);
    const clipped = quantizationStats(Float64Array.of(-2, 2), 8, 'none').histogram;
    expect([clipped.underflow, clipped.overflow]).toEqual([1, 1]);
    expect(quantizationStats(new Float64Array(), 16, 'none')).toMatchObject({ mean: null, variance: null });
  });
});
