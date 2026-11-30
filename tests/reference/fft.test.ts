import { it } from 'vitest';
import { fftReal, fftComplex, ifftReal } from '../../src/lib/dsp/fft';
import cases from '../../fixtures/golden/fft.json';
import { closeArray } from './check';

it.each(cases)('$id NumPy full DFT abs=$absTol, inverse abs=$inverseTol', f => {
  const x = f.f32 ? Float32Array.from(f.re) : Float64Array.from(f.re);
  const real = fftReal(x);
  closeArray(real.re, f.realRe, f.absTol);
  closeArray(real.im, f.realIm, f.absTol);
  closeArray(ifftReal(Float64Array.from(f.realRe), Float64Array.from(f.realIm)), f.re, f.inverseTol);

  const re = Float64Array.from(f.re), im = Float64Array.from(f.im);
  fftComplex(re, im);
  closeArray(re, f.complexRe, f.absTol);
  closeArray(im, f.complexIm, f.absTol);
  const xr = Float64Array.from(f.complexRe), xi = Float64Array.from(f.complexIm);
  fftComplex(xr, xi, true);
  closeArray(xr, f.re, f.inverseTol);
  closeArray(xi, f.im, f.inverseTol);
});
