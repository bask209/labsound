import { fftPlan, fftRadix2 } from './fft-core.ts';

export function fftComplex(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  if (im.length !== n) throw new RangeError('FFT arrays must have equal lengths');
  const plan = fftPlan(n);
  const { reverse } = plan;

  for (let i = 0; i < n; i++) {
    const j = reverse[i];
    if (j <= i) continue;
    const real = re[i];
    const imag = im[i];
    re[i] = re[j];
    im[i] = im[j];
    re[j] = real;
    im[j] = imag;
  }

  fftRadix2(re, im, plan, inverse);
}

export function fftReal(input: Float64Array | Float32Array): { re: Float64Array; im: Float64Array } {
  const re = new Float64Array(input);
  const im = new Float64Array(input.length);
  fftComplex(re, im);
  return { re, im };
}

export function ifftReal(re: Float64Array, im: Float64Array): Float64Array {
  const output = re.slice();
  fftComplex(output, im.slice(), true);
  return output;
}
