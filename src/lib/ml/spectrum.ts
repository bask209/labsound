import { fftComplex } from '../dsp/fft.ts';
import { makeWindow } from '../dsp/window.ts';

/** Reuses work buffers. Consume the returned spectrum before calling again. */
export function spectrumReader(size: number) {
  const window = makeWindow('hann', size);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const power = new Float64Array(size / 2 + 1);
  return (signal: Float32Array, start: number) => {
    for (let i = 0; i < size; i++) re[i] = signal[start + i] * window[i];
    im.fill(0);
    fftComplex(re, im);
    for (let k = 0; k < power.length; k++) power[k] = re[k] ** 2 + im[k] ** 2;
    return { re, im, power };
  };
}
