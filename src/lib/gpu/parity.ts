import type { AlignmentResult, AnalysisConfig, Spectrogram } from '../../contracts';
import type { FftResult, GpuCompute, GpuOptions } from './index';

export const PARITY_LIMITS = {
  fftRelative: 2e-6,
  stftStrongRelative: 1e-4,
  stftQuietRelative: 2e-2,
  stftFloorRelativeToPeak: 2e-12,
  fineLagSamples: 5e-9,
  correlation: 5e-8,
} as const;

export type ParityCompute = Pick<GpuCompute, 'fftReal' | 'stft' | 'estimateLag'>;
export const PROBE_RATE = 48000;
export const PROBE_CONFIG: AnalysisConfig = {
  fftSize: 1024, hopSize: 1024, window: 'rectangular', scaling: 'amplitude', center: false, dbFloor: -200,
};

export function fftProbe(size: number): Float32Array {
  const input = new Float32Array(size);
  input[17] = 1;
  input[size - 23] = -0.375;
  return input;
}

export function stftProbe(): Float32Array {
  const n = PROBE_CONFIG.fftSize;
  return Float32Array.from({ length: n }, (_, i) => {
    const phase = 2 * Math.PI * i / n;
    return 0.17 + 0.11 * (-1) ** i + 0.5 * Math.cos(13 * phase)
      + 0.0007 * Math.sin(29 * phase) + 0.0000055 * Math.cos(51 * phase);
  });
}

export function lagProbe() {
  const ref = Float32Array.from({ length: 384 }, (_, i) => ((i * i * 29 + i * 31) % 251 - 125) / 128);
  const lag = 17;
  const cand = new Float32Array(ref.length + lag).fill(0.25);
  cand.set(ref.map((value) => 0.25 - 0.5 * value), lag);
  return { ref, cand, lag };
}

function finite(error: number): number | null {
  return Number.isFinite(error) ? error : null;
}

export function fftError(actual: FftResult, reference: FftResult): number | null {
  const n = reference.re.length;
  if (actual.re.length !== n || actual.im.length !== n) return null;
  let peak = 0, error = 0;
  for (let i = 0; i < n; i++) {
    peak = Math.max(peak, Math.hypot(reference.re[i], reference.im[i]));
    error = Math.max(error, Math.hypot(actual.re[i] - reference.re[i], actual.im[i] - reference.im[i]));
  }
  return finite(peak ? error / peak : error);
}

export function stftError(actual: Spectrogram, reference: Spectrogram) {
  let strong = 0, quiet = 0, floor = 0;
  const { frames, bins, frameCentres, db } = reference;
  if (actual.frames !== frames || actual.bins !== bins || actual.sampleRate !== reference.sampleRate
    || actual.db.length !== db.length || actual.frameCentres.length !== frames
    || !frameCentres.every((centre, i) => centre === actual.frameCentres[i])) return null;
  for (let frame = 0; frame < frames; frame++) {
    const start = frame * bins;
    let peakDb = -Infinity;
    for (let i = start; i < start + bins; i++) peakDb = Math.max(peakDb, db[i]);
    for (let i = start; i < start + bins; i++) {
      if (!Number.isFinite(actual.db[i]) || !Number.isFinite(db[i])) return null;
      const relativeDb = db[i] - peakDb;
      const power = 10 ** (relativeDb / 10);
      const error = Math.abs(10 ** ((actual.db[i] - peakDb) / 10) - power);
      if (relativeDb > -60) strong = Math.max(strong, error / power);
      else if (relativeDb >= -100) quiet = Math.max(quiet, error / power);
      else floor = Math.max(floor, error);
    }
  }
  return { strong: finite(strong), quiet: finite(quiet), floor: finite(floor) };
}

export function lagError(actual: AlignmentResult, reference: AlignmentResult) {
  return {
    coarseMatches: actual.coarseLag === reference.coarseLag,
    polarityMatches: actual.polarityInverted === reference.polarityInverted,
    fine: finite(Math.abs(actual.fineLag - reference.fineLag)),
    correlation: finite(Math.abs(actual.peakCorrelation - reference.peakCorrelation)),
  };
}

export interface ParityErrors {
  fft: number | null;
  stft: ReturnType<typeof stftError>;
  lag: ReturnType<typeof lagError> | null;
}

export function within(error: number | null, limit: number): boolean {
  return error !== null && error <= limit;
}

export function parityPass({ fft, stft, lag }: ParityErrors): boolean {
  return within(fft, PARITY_LIMITS.fftRelative) && !!stft && !!lag
    && within(stft.strong, PARITY_LIMITS.stftStrongRelative)
    && within(stft.quiet, PARITY_LIMITS.stftQuietRelative)
    && within(stft.floor, PARITY_LIMITS.stftFloorRelativeToPeak)
    && lag.coarseMatches && lag.polarityMatches && within(lag.fine, PARITY_LIMITS.fineLagSamples)
    && lag.correlation !== null && lag.correlation < PARITY_LIMITS.correlation;
}

export async function runParity(compute: ParityCompute, signal: AbortSignal): Promise<ParityErrors> {
  const cpu: GpuOptions = { backend: 'cpu', signal };
  let ranOnGpu = false;
  const gpu: GpuOptions = { backend: 'gpu', signal, onMetrics: (metrics) => { ranOnGpu = metrics.backend === 'gpu'; } };
  const input = fftProbe(PROBE_CONFIG.fftSize);
  const cpuFft = await compute.fftReal(input, cpu);
  const result = await compute.fftReal(input, gpu);
  const fft = ranOnGpu ? fftError(result, cpuFft) : null;

  const frame = stftProbe();
  const cpuStft = await compute.stft(frame, PROBE_RATE, PROBE_CONFIG, cpu);
  const gpuStft = await compute.stft(frame, PROBE_RATE, PROBE_CONFIG, gpu);
  const stft = ranOnGpu ? stftError(gpuStft, cpuStft) : null;

  const { ref, cand } = lagProbe();
  const maxLagSamples = 30;
  const cpuLag = await compute.estimateLag(ref, cand, PROBE_RATE, { ...cpu, maxLagSamples });
  const gpuLag = await compute.estimateLag(ref, cand, PROBE_RATE, { ...gpu, maxLagSamples });
  const lag = ranOnGpu ? lagError(gpuLag, cpuLag) : null;
  return { fft, stft, lag };
}

/** One display-sized STFT on each backend. A GPU is only worth using for display if it is not slower. */
export interface SpeedCheck { cpuMs: number; gpuMs: number }
export const SPEED_SLACK = { ratio: 1.5, ms: 20 } as const;

export async function compareSpeed(compute: Pick<GpuCompute, 'stft'>, signal: AbortSignal): Promise<SpeedCheck> {
  const frame = Float32Array.from({ length: 64 * PROBE_CONFIG.fftSize }, (_, i) => Math.sin(i * 0.37) * 0.5 + ((i * 7919) % 101 - 50) / 500);
  const time = async (backend: 'cpu' | 'gpu') => {
    const start = performance.now();
    await compute.stft(frame, PROBE_RATE, PROBE_CONFIG, { backend, signal });
    return performance.now() - start;
  };
  const cpuMs = await time('cpu');
  const gpuMs = Math.min(await time('gpu'), await time('gpu')); // best of two: ignore one-off scheduling noise
  return { cpuMs, gpuMs };
}

export function gpuTooSlow({ cpuMs, gpuMs }: SpeedCheck): boolean {
  return gpuMs > SPEED_SLACK.ratio * cpuMs + SPEED_SLACK.ms;
}
