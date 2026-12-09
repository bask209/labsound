import { describe, it, expect } from 'vitest';
import { applyMod } from '../../src/components/games/StereoDetective';

describe('stereo detective modifications (closed form)', () => {
  const L = Float32Array.from([0.5, -0.25, 0.125]), R = Float32Array.from([0.25, 0.5, -0.125]);
  it('swap, mono, polarity and 50 % width do exactly what they claim', () => {
    expect(Array.from(applyMod(L, R, 'swap')[0])).toEqual(Array.from(R));
    const [ml, mr] = applyMod(L, R, 'mono'); expect(Array.from(ml)).toEqual(Array.from(mr)); expect(ml[0]).toBeCloseTo(0.375, 7);
    expect(Array.from(applyMod(L, R, 'polarity')[1])).toEqual(Array.from(R, (v) => -v));
    const [nl, nr] = applyMod(L, R, 'narrow');
    for (let i = 0; i < 3; i++) { expect((nl[i] + nr[i]) / 2).toBeCloseTo((L[i] + R[i]) / 2, 7); expect((nl[i] - nr[i]) / 2).toBeCloseTo((L[i] - R[i]) / 4, 7); }
  });
});
