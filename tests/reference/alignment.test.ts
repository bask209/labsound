import { it, expect } from 'vitest';
import { estimateLag, applyLag } from '../../src/lib/alignment/xcorr';
import cases from '../../fixtures/golden/alignment.json';
import { closeArray, readSignal } from './check';

it.each(cases)('$id coarse abs=$coarseTol, fine ±$fineTol samples, residual RMS ratio ≤$nullRmsRatioTol', f => {
  const a = readSignal(f.ref), b = readSignal(f.cand);
  const r = estimateLag(a, b, f.fs, { maxLagSamples: f.maxLag });
  expect(r.referenceId).toBe('ref');
  expect(r.candidateId).toBe('cand');
  expect(r.sampleRate).toBe(f.fs);
  expect(r.status).toBe(f.status);
  if (f.lag === null || f.coarse === null || f.gain === null) return;
  closeArray([r.coarseLag], [f.coarse], f.coarseTol);
  closeArray([r.fineLag], [f.lag], f.fineTol);
  expect(r.polarityInverted).toBe(f.gain < 0);
  // Isolate applyLag from estimateLag error by supplying the injected delay.
  const aligned = applyLag(b, -f.lag);
  let signal = 0, error = 0;
  for (let i = f.maxLag; i < a.length - f.maxLag; i++) {
    signal += a[i] ** 2;
    error += (aligned[i] / f.gain - a[i]) ** 2;
  }
  expect(Math.sqrt(error / signal)).toBeLessThanOrEqual(f.nullRmsRatioTol);
});
