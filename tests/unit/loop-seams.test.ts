import { expect, it } from 'vitest';
import { sampleTones } from '../../src/lib/dsp/waves';

it('a one-second Wave Room tone at a whole number of hertz ends where it began', () => {
  const fs = 48000, one = sampleTones({ f: 441, a: 1, phase: 1 }, { f: 1759, a: 0.7, phase: 2 }, fs, fs + 3);
  for (const x of [one.A, one.B, one.S]) for (const i of [0, 1, 2]) expect(Math.abs(x[fs + i] - x[i])).toBeLessThan(1e-6);
});
