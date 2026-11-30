import { it } from 'vitest';
import { quantize, mulberry32 } from '../../src/lib/dsp/quantize';
import cases from '../../fixtures/golden/quantize.json';
import tpdf from '../../fixtures/golden/dither.json';
import { closeArray } from './check';

it.each(cases)('$id codes, ties, clipping and reconstruction abs=$absTol', f => {
  const q = quantize(Float64Array.from(f.x), f.bits, { dither: 'none' });
  closeArray(q.codes, f.codes, f.absTol);
  closeArray(q.y, f.y, f.absTol);
});

it.each(tpdf)('$id seeded codes abs=$exactTol, μ ±$meanTol, d/e variances ±$dVarianceTol/$eVarianceTol', f => {
  const rng = mulberry32(f.seed);
  closeArray(f.draws.map(() => rng()), f.draws, f.exactTol);
  const noise = mulberry32(f.seed);
  const q = quantize(new Float64Array(f.n), f.bits, { dither: 'tpdf', seed: f.seed });
  closeArray(q.codes.subarray(0, f.firstCodes.length), f.firstCodes, f.exactTol);
  let sumD = 0, sumD2 = 0, sumE = 0, sumE2 = 0;
  for (let i = 0; i < f.n; i++) {
    const d = noise() + noise() - 1;
    const e = q.y[i] * 2 ** (f.bits - 1);
    sumD += d;
    sumD2 += d * d;
    sumE += e;
    sumE2 += e * e;
  }
  const dMean = sumD / f.n, eMean = sumE / f.n;
  closeArray([dMean, eMean], [f.mean, f.mean], f.meanTol);
  closeArray([sumD2 / f.n - dMean ** 2], [f.varianceD], f.dVarianceTol);
  closeArray([sumE2 / f.n - eMean ** 2], [f.varianceE], f.eVarianceTol);
});
