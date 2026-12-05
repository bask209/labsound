import { quantize } from './quantize.ts';
import { kaiserSinc } from './sinc.ts';
import { amplitudeSpectrumDb } from './spectrum.ts';

type Samples = Float32Array | Float64Array;

export interface ReconstructionOptions {
  kernel: 'ideal-truncated' | 'kaiser';
  halfWidth: number;
}

export type QuantizationDither = 'none' | 'tpdf';

function checkRate(fs: number): void {
  if (!Number.isFinite(fs) || fs <= 0) throw new RangeError('Invalid sample rate');
}

/** Fold a real sinusoid's frequency into the first Nyquist interval, in Hz. */
export function aliasFrequency(f: number, fs: number): number {
  checkRate(fs);
  if (!Number.isFinite(f)) throw new RangeError('Invalid frequency');
  const remainder = Math.abs(f) % fs;
  return Math.min(remainder, fs - remainder);
}

/** Sample at t0 + i/fs seconds, with the first value taken at t0. */
export function sampleAnalytic(fn: (t: number) => number, fs: number, t0: number, n: number): Float64Array {
  checkRate(fs);
  if (!Number.isFinite(t0) || !Number.isSafeInteger(n) || n < 0) throw new RangeError('Invalid sample grid');
  return Float64Array.from({ length: n }, (_, i) => fn(t0 + i / fs));
}

function samplePosition(time: number, fs: number): number {
  const position = time * fs;
  if (!Number.isFinite(position)) throw new RangeError('Invalid reconstruction time');
  const nearest = Math.round(position);
  // A time obtained by dividing a grid index by fs can round below the index.
  return time === nearest / fs ? nearest : position;
}

function interpolated(samples: Samples, position: number, radius: number, kaiser: boolean): number {
  if (!samples.length || position < -radius || position > samples.length - 1 + radius) return 0;
  const center = Math.floor(position);
  const taps = kaiser ? kaiserSinc(radius, 0.5, 8.6, position - center) : undefined;
  const first = center - radius;
  const lo = Math.max(0, Math.ceil(position - radius));
  const hi = Math.min(samples.length - 1, center + radius);
  let sum = 0;
  for (let i = lo; i <= hi; i++) {
    const distance = position - i;
    const weight = taps ? taps[i - first] : Math.sin(Math.PI * distance) / (Math.PI * distance);
    sum += samples[i] * weight;
  }
  return sum;
}

/** Finite Whittaker–Shannon interpolation on a zero-extended grid starting at t=0. */
export function reconstructSinc(
  samples: Samples,
  fs: number,
  tPoints: ArrayLike<number>,
  opts: ReconstructionOptions = { kernel: 'kaiser', halfWidth: 32 },
): { values: Float64Array; errorEstimate: Float64Array } {
  checkRate(fs);
  const { kernel, halfWidth } = opts;
  if (!Number.isSafeInteger(halfWidth) || halfWidth < 1 || (kernel !== 'ideal-truncated' && kernel !== 'kaiser')) {
    throw new RangeError('Invalid reconstruction kernel');
  }
  const values = new Float64Array(tPoints.length);
  const errorEstimate = new Float64Array(tPoints.length);
  const comparisonWidth = halfWidth === 1 ? 2 : Math.floor(halfWidth / 2);
  for (let i = 0; i < tPoints.length; i++) {
    const position = samplePosition(tPoints[i], fs);
    if (Number.isInteger(position)) {
      values[i] = samples[position] ?? 0;
      continue;
    }
    values[i] = interpolated(samples, position, halfWidth, kernel === 'kaiser');
    // Compare kernel widths to show sensitivity to truncation.
    errorEstimate[i] = Math.abs(values[i] - interpolated(samples, position, comparisonWidth, kernel === 'kaiser'));
  }
  return { values, errorEstimate };
}

/** Staircase comparison only. DAC reconstruction uses a band-limited filter. */
export function zeroOrderHold(samples: Samples, fs: number, tPoints: ArrayLike<number>): Float64Array {
  checkRate(fs);
  return Float64Array.from(tPoints, (time) => samples[Math.floor(samplePosition(time, fs))] ?? 0);
}

/** Full-scale sine, uniform uncorrelated rounding noise and no dither, in dB. */
export function snrIdeal(bits: number): number {
  if (!Number.isInteger(bits) || bits < 1 || bits > 32) throw new RangeError('Invalid PCM bit depth');
  return 6.02 * bits + 1.76;
}

/** Error is reconstructed minus original, including any error from clipping. */
export function quantizationStats(
  x: Float64Array,
  bits: number,
  dither: QuantizationDither | { dither: QuantizationDither; seed?: number },
): {
  codes: Int32Array;
  y: Float64Array;
  mean: number | null;
  variance: number | null;
  histogram: { edges: Float64Array; counts: Float64Array; underflow: number; overflow: number };
  spectrum: { freqs: Float64Array; db: Float64Array };
} {
  const { codes, y } = quantize(x, bits, typeof dither === 'string' ? { dither } : dither);
  const errors = new Float64Array(x.length);
  const step = 2 ** (1 - bits);
  const counts = new Float64Array(32);
  const edges = Float64Array.from({ length: counts.length + 1 }, (_, i) => (i / 8 - 2) * step);
  let underflow = 0;
  let overflow = 0;
  let mean = 0;
  let m2 = 0;
  for (let i = 0; i < errors.length; i++) {
    const error = y[i] - x[i];
    if (!Number.isFinite(error)) throw new RangeError('Invalid quantization input');
    errors[i] = error;
    const delta = error - mean;
    mean += delta / (i + 1);
    m2 += delta * (error - mean);
    const bin = Math.floor((error / step + 2) * 8);
    if (bin < 0) underflow++;
    else if (bin >= counts.length) overflow++;
    else counts[bin]++;
  }
  return {
    codes, y, mean: errors.length ? mean : null, variance: errors.length ? m2 / errors.length : null,
    histogram: { edges, counts, underflow, overflow },
    // There is no sample rate argument, so frequency is in cycles per sample.
    spectrum: amplitudeSpectrumDb(errors, 1, { window: 'rectangular' }),
  };
}
