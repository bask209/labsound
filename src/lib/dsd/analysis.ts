import { LabSoundError } from '../../contracts/index.ts';
import { amplitudeSpectrumDb } from '../dsp/spectrum.ts';
import { asBipolar, checkRange, MAX_BIT_WINDOW, readBits, type DsdBits } from './bits.ts';

const READ_SIZE = 65536;
const MAX_FFT_SIZE = 2 ** 18;

/** Mean fraction of ones in each non-overlapping window, including a short last window. */
export function densityTrace(bits: DsdBits, window: number): Float32Array {
  if (!Number.isSafeInteger(window) || window < 1) throw new RangeError('Invalid DSD density window');
  checkRange(bits.length, 0, bits.length);
  const length = Math.ceil(bits.length / window);
  if (length > MAX_BIT_WINDOW) throw new LabSoundError('E_TOO_LARGE');
  const density = new Float32Array(length);
  let index = 0;
  let size = 0;
  let ones = 0;
  for (let start = 0; start < bits.length; start += READ_SIZE) {
    const chunk = readBits(bits, start, Math.min(READ_SIZE, bits.length - start));
    for (const bit of chunk) {
      if (bit > 1) throw new RangeError('DSD samples must be 0 or 1');
      ones += bit;
      if (++size === window) {
        density[index++] = ones / size;
        size = 0;
        ones = 0;
      }
    }
  }
  if (size) density[index] = ones / size;
  return density;
}

/** One Hann-windowed frame in amplitude dB re 1.0 peak after 0 → −1 and 1 → +1. */
export function dsdSpectrum(bits: DsdBits, fs: number, fftSize: number): { freqs: Float64Array; db: Float64Array } {
  if (!Number.isFinite(fs) || fs <= 0) throw new RangeError('Invalid DSD analysis rate');
  if (!Number.isInteger(fftSize) || fftSize < 4 || fftSize > MAX_FFT_SIZE || (fftSize & (fftSize - 1)) !== 0) {
    throw new RangeError('DSD FFT size must be a power of two from 4 to 262144');
  }
  checkRange(bits.length, 0, fftSize);
  const x = Float64Array.from(readBits(bits, 0, fftSize), asBipolar);
  return amplitudeSpectrumDb(x, fs, { window: 'hann', fftSize });
}
