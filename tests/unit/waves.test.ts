import { describe, expect, it } from 'vitest';
import { sampleTones, beatFrequency, equalAmpEnvelope, wavelength } from '../../src/lib/dsp/waves';

describe('Wave Room math (independent identities)', () => {
  it('sum equals the product-to-sum identity for equal amplitudes', () => {
    const a = { f: 440, a: 0.5, phase: 0.3 }, b = { f: 444, a: 0.5, phase: 1.1 };
    const { S } = sampleTones(a, b, 48000, 48000);
    for (const i of [0, 1, 777, 12000, 47999]) {
      const t = i / 48000, phi = b.phase - a.phase;
      const expected = 2 * a.a * Math.cos(Math.PI * (a.f - b.f) * t - phi / 2) * Math.sin(Math.PI * (a.f + b.f) * t + (a.phase + b.phase) / 2);
      expect(S[i]).toBeCloseTo(expected, 12);
      expect(Math.abs(S[i])).toBeLessThanOrEqual(equalAmpEnvelope(a, b, t) + 1e-12);
    }
    expect(beatFrequency(a, b)).toBe(4);
  });
  it('opposite phase cancels exactly (to float precision)', () => {
    const { S } = sampleTones({ f: 300, a: 0.7, phase: 0 }, { f: 300, a: 0.7, phase: Math.PI }, 48000, 4800);
    expect(Math.max(...S.map(Math.abs))).toBeLessThan(1e-12);
  });
  it('wavelength in air at 343 m/s', () => { expect(wavelength(343)).toBe(1); expect(wavelength(20)).toBeCloseTo(17.15, 10); });
});
