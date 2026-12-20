import { describe, expect, it } from 'vitest';
import { attackGain } from '../../src/lib/music/voice';

describe('additive voice release level', () => {
  const peak = 10 ** (-24 / 20);

  it('starts a release during attack from the interpolated gain', () => {
    expect(attackGain(0, peak)).toBe(0);
    expect(attackGain(0.003, peak)).toBeCloseTo(peak / 10);
    expect(attackGain(0.015, peak)).toBeCloseTo(peak / 2);
  });

  it('never extrapolates beyond the initial or settled level', () => {
    expect(attackGain(-0.01, peak)).toBe(0);
    expect(attackGain(0.03, peak)).toBe(peak);
    expect(attackGain(1, peak)).toBe(peak);
  });
});
