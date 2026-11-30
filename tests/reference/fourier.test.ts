import { it } from 'vitest';
import { seriesCoefficients, synthesize } from '../../src/lib/dsp/fourier';
import cases from '../../fixtures/golden/fourier.json';
import { closeArray } from './check';

it.each(cases)('$id canonical coefficients and band-limited samples abs=$absTol', f => {
  // Omitted and zero-amplitude harmonics both express a vanishing coefficient.
  const partials = seriesCoefficients(f.shape as Parameters<typeof seriesCoefficients>[0], f.harmonics);
  const nonzero = partials.filter(p => p.amp !== 0).sort((a, b) => a.n - b.n);
  closeArray(nonzero.map(p => p.n), f.n, 0);
  closeArray(nonzero.map(p => p.amp), f.amp, f.absTol);
  // Compare radians modulo 2π so equivalent phase origins pass.
  closeArray(nonzero.map((p,i) => Math.atan2(Math.sin(p.phase - f.phase[i]), Math.cos(p.phase - f.phase[i]))),
    f.n.map(() => 0), f.absTol);
  const goldenPartials = f.n.map((n,i) => ({ n, amp: f.amp[i], phase: f.phase[i] }));
  closeArray(synthesize(goldenPartials, f.f0, f.fs, f.length), f.samples, f.absTol);
});
