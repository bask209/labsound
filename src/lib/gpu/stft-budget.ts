import { LabSoundError, type AnalysisConfig } from '../../contracts/index.ts';
import { admit, deviceBudget, estimateStftBytes } from '../memory/budget.ts';
import { COMPLEX_BYTES, MAX_GPU_FFT, MIN_GPU_FFT, TILE_BYTES } from './device.ts';
import type { GpuBackend } from './options.ts';

export function validateSize(n: number): void {
  if (!Number.isInteger(n) || n < 1 || n > 2 ** 31 || (n & (n - 1)) !== 0) {
    throw new RangeError('FFT size must be a positive power of two');
  }
}

export function admitStft(input: Float32Array, sampleRate: number, config: AnalysisConfig,
  backend: GpuBackend | undefined, workerCopy = false, workspaceBytes = 0): number {
  const { fftSize, hopSize, center } = config;
  if (!Number.isSafeInteger(hopSize) || hopSize <= 0) throw new RangeError('Invalid STFT hop size');
  validateSize(fftSize);
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new RangeError('Invalid sample rate');

  const copies = workerCopy ? 2 : 1;
  // Structured clone copies a view's entire backing buffer.
  const inputBytes = input.buffer.byteLength * copies;
  const budget = deviceBudget();
  const frameCount = (length: number, hop: number, size: number) =>
    Math.max(0, 1 + Math.floor((length - (center ? 0 : size)) / hop));
  const estimate = (length: number, hop: number, size: number, backingBytes: number) => {
    const base = estimateStftBytes(length, { fftSize: size, hopSize: hop, center });
    if (backend === 'cpu' || size < MIN_GPU_FFT || size > MAX_GPU_FFT) return base - length * 8 + backingBytes;
    const tileFrames = Math.min(frameCount(length, hop, size), TILE_BYTES / (size * COMPLEX_BYTES));
    // Packed input plus two FFT buffers; output, staging and the copied readback.
    const tileBytes = tileFrames * (3 * COMPLEX_BYTES * (size + size / 2 + 1) + 8);
    return base - length * 8 + backingBytes + tileBytes;
  };
  const size = workspaceBytes + estimate(input.length, hopSize, fftSize, inputBytes);
  if (admit(size, budget).status === 'ok') return frameCount(input.length, hopSize, fftSize);

  let low = hopSize;
  let high = Math.max(hopSize, input.length - (center ? 0 : fftSize) + 1);
  if (admit(workspaceBytes + estimate(input.length, high, fftSize, inputBytes), budget).status === 'ok') {
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (admit(workspaceBytes + estimate(input.length, mid, fftSize, inputBytes), budget).status === 'ok') high = mid;
      else low = mid + 1;
    }
    throw new LabSoundError('E_TOO_LARGE', { size, minHopSize: low });
  }

  // An excerpt must have its own backing buffer. If one frame cannot fit,
  // give the excerpt limit together with the FFT size it requires.
  let excerptFftSize = fftSize;
  const excerptFits = (frames: number) =>
    admit(workspaceBytes + estimate(frames, hopSize, excerptFftSize, frames * 4 * copies), budget).status === 'ok';
  while (excerptFftSize > 1 && !excerptFits(center ? 1 : excerptFftSize)) excerptFftSize /= 2;
  low = 0;
  high = input.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (excerptFits(mid)) low = mid;
    else high = mid - 1;
  }
  const params: Record<string, number> = { size, maxInputFrames: low, maxDurationSeconds: low / sampleRate };
  if (excerptFftSize !== fftSize) params.maxFftSize = excerptFftSize;
  throw new LabSoundError('E_TOO_LARGE', params);
}
