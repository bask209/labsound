import { describe, expect, it } from 'vitest';
import {
  correlation, fromMidSide, midSide, monoCompatibilityDb, monoFold, panGains, runningCorrelation, vectorscopePoints,
} from '../../src/lib/dsp/stereo';

describe('stereo coordinates and panning', () => {
  it('uses the half-sum and half-difference convention with exact Float64 PCM recovery', () => {
    const left = Float64Array.of(1, -0.5, -1, 1 - 2 ** -31);
    const right = Float64Array.of(0.5, 1, -1, -1);
    const { mid, side } = midSide(left, right);
    expect(mid).toEqual(Float64Array.of(0.75, 0.25, -1, -(2 ** -32)));
    expect(side).toEqual(Float64Array.of(0.25, -0.75, 0, 1 - 2 ** -32));
    expect(fromMidSide(mid, side)).toEqual({ left, right });
  });

  it('uses straight-line and equal-power pans and an intermediate geometric mean', () => {
    for (const p of [-1, -0.7, -0.2, 0, 0.2, 0.7, 1]) {
      const linear = panGains(p, 'linear');
      const power = panGains(p, 'constant-power');
      const compromise = panGains(p, '-4.5dB');
      expect(linear.left + linear.right).toBe(1);
      expect(power.left ** 2 + power.right ** 2).toBeCloseTo(1, 15);
      expect(panGains(-p, '-4.5dB').right).toBeCloseTo(compromise.left, 15);
    }
    for (const law of ['linear', 'constant-power', '-4.5dB'] as const) {
      expect(panGains(-1, law)).toEqual({ left: 1, right: 0 });
      expect(panGains(1, law)).toEqual({ left: 0, right: 1 });
    }
    expect(20 * Math.log10(panGains(0, '-4.5dB').left)).toBeCloseTo(-4.515449935, 8);
  });

  it('decimates deterministically and rotates mono upright and inverted stereo sideways', () => {
    const left = Float32Array.of(1, 100, 1, 100, 0);
    const right = Float32Array.of(1, 100, -1, 100, 0);
    const { x, y } = vectorscopePoints(left, right, 3);
    expect(x).toEqual(Float64Array.of(0, Math.sqrt(2), 0));
    expect(y).toEqual(Float64Array.of(Math.sqrt(2), 0, 0));
    expect(vectorscopePoints(left, right, 1).y).toEqual(Float64Array.of(Math.sqrt(2)));
    expect(vectorscopePoints(left, right, 0).y).toHaveLength(0);
  });

  it('reports the fold ratio against the sum of stereo channel powers', () => {
    const left = Float32Array.of(-1, 1, 0, 0);
    const inverted = Float32Array.of(1, -1, 0, 0);
    const right = Float32Array.of(0, 0, -1, 1);
    const silence = new Float32Array(4);
    expect(monoFold(left, right)).toEqual(Float64Array.of(-0.5, 0.5, -0.5, 0.5));
    expect(monoCompatibilityDb(left, left)).toBeCloseTo(-3.0102999566, 9);
    expect(monoCompatibilityDb(left, right)).toBeCloseTo(-6.0205999133, 9);
    expect(monoCompatibilityDb(left, inverted)).toBe(-Infinity);
    expect(monoCompatibilityDb(silence, silence)).toBeNull();
  });
});

describe('Pearson stereo correlation', () => {
  it('reads zero at zero lag for a sine and its quarter-period-delayed copy', () => {
    const period = 48; // 1 kHz at 48 kHz. Use whole periods so both means are zero.
    const tone = (i: number) => Math.sin(2 * Math.PI * i / period);
    const left = Float64Array.from({ length: 10 * period }, (_, i) => tone(i));
    const right = Float64Array.from(left, (_, i) => tone(i - period / 4));
    // Sine and cosine are orthogonal over a whole number of periods.
    expect(correlation(left, right)).toBeCloseTo(0, 12);
  });

  it('distinguishes identical, inverted, and constant channels', () => {
    const left = Float64Array.of(-1, 1, 0, 0.5);
    expect(correlation(left, left)).toBe(1);
    expect(correlation(left, left.map((value) => -value))).toBe(-1);
    expect(correlation(left, new Float64Array(4).fill(1))).toBeNull();
    expect(correlation(left, left, { start: 1, end: 1 })).toBeNull();
  });

  it('finds independent seeded noise within four nominal standard errors of zero', () => {
    const n = 16384;
    const noise = (seed: number) => Float64Array.from({ length: n }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32 - 0.5;
    });
    expect(Math.abs(correlation(noise(69), noise(214319))!)).toBeLessThan(4 / Math.sqrt(n));
  });

  it('matches direct centred moments in full trailing windows, across block boundaries', () => {
    const left = Float64Array.of(9, 3, 0, 0, 0, 0, 0, 1, 5, 1, 0, 1).map((value) => value + 10000);
    const right = Float64Array.of(0, 2, 1, 2, 1, 1, 3, 5, 2, 1, 4, 1).map((value) => value - 10000);
    const actual = runningCorrelation(left, right, 4);
    expect(actual.slice(0, 3)).toEqual(Float64Array.of(NaN, NaN, NaN));
    for (let end = 4; end <= left.length; end++) {
      const start = end - 4;
      const demean = (channel: Float64Array) => {
        const region = channel.slice(start, end);
        const mean = region.reduce((a, b) => a + b) / region.length;
        return region.map((value) => value - mean);
      };
      const l = demean(left);
      const r = demean(right);
      const denom = Math.hypot(...l) * Math.hypot(...r);
      if (denom === 0) {
        expect(actual[end - 1]).toBeNaN();
        expect(correlation(left, right, { start, end })).toBeNull();
      } else {
        const expected = l.reduce((sum, value, i) => sum + value * r[i], 0) / denom;
        expect(actual[end - 1]).toBeCloseTo(expected, 11);
        expect(correlation(left, right, { start, end })).toBeCloseTo(expected, 11);
      }
    }
    expect(runningCorrelation(left, right, 1).every(Number.isNaN)).toBe(true);
    expect(runningCorrelation(left, right, 100).every(Number.isNaN)).toBe(true);
  });
});
