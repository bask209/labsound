import { MAX_GPU_FFT } from './device';
import type { FftResult, GpuCompute, GpuOptions } from './index';

export async function diagnosticFft(
  compute: Pick<GpuCompute, 'fftReal' | 'fftRealBatch'>, input: Float32Array, options: GpuOptions,
): Promise<FftResult> {
  const n = input.length;
  if (n <= MAX_GPU_FFT) return compute.fftReal(input, options);

  // Transform the decimated subsequences on the GPU and merge with Float64 twiddles on the CPU.
  const radix = n / MAX_GPU_FFT;
  const packed = new Float32Array(n);
  for (let part = 0; part < radix; part++) {
    for (let i = 0; i < MAX_GPU_FFT; i++) packed[part * MAX_GPU_FFT + i] = input[i * radix + part];
  }
  const spectra = await compute.fftRealBatch(packed, MAX_GPU_FFT, options);
  options.signal?.throwIfAborted();
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const bin = k % MAX_GPU_FFT;
    re[k] = spectra.re[bin];
    im[k] = spectra.im[bin];
    for (let part = 1; part < radix; part++) {
      const index = part * MAX_GPU_FFT + bin;
      const phase = -2 * Math.PI * ((k * part) % n) / n;
      const cos = Math.cos(phase), sin = Math.sin(phase);
      re[k] += spectra.re[index] * cos - spectra.im[index] * sin;
      im[k] += spectra.re[index] * sin + spectra.im[index] * cos;
    }
  }
  return { re, im };
}
