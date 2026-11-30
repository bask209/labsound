import type { AlignmentResult } from '../../contracts/index.ts';
import { fftComplex } from '../dsp/fft.ts';
import { kaiserSinc, sincDot } from '../dsp/sinc.ts';

// Pearson normalisation uses the mean and variance of the actual overlap at
// each lag. Moving its endpoints costs O(length + lag window) and O(1) space.
function movingMoments(x: Float32Array, baseline: number) {
  let start = 0;
  let end = 0;
  let sum = 0;
  let squares = 0;
  return (lo: number, hi: number) => {
    while (end < hi) {
      const value = x[end++] - baseline;
      sum += value;
      squares += value * value;
    }
    while (start > lo) {
      const value = x[--start] - baseline;
      sum += value;
      squares += value * value;
    }
    while (end > hi) {
      const value = x[--end] - baseline;
      sum -= value;
      squares -= value * value;
    }
    while (start < lo) {
      const value = x[start++] - baseline;
      sum -= value;
      squares -= value * value;
    }
    return { sum, variance: squares - sum * sum / (hi - lo) };
  };
}

function mean(x: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += x[i];
  return sum / x.length;
}

function correlation(
  ref: Float32Array, cand: Float32Array, limit: number, refMean: number, candMean: number,
): Float64Array {
  // Padding by the requested lag prevents circular wraparound within that lag.
  const size = 2 ** Math.ceil(Math.log2(Math.max(ref.length, cand.length) + limit));
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let i = 0; i < ref.length; i++) re[i] = ref[i] - refMean;
  for (let i = 0; i < cand.length; i++) im[i] = cand[i] - candMean;
  fftComplex(re, im);

  // Extract both real-input DFTs from the packed transform and form conj(R) C.
  const half = size / 2;
  re[0] *= im[0];
  re[half] *= im[half];
  im[0] = im[half] = 0;
  for (let k = 1; k < half; k++) {
    const mirror = size - k;
    const ar = (re[k] + re[mirror]) / 2;
    const ai = (im[k] - im[mirror]) / 2;
    const br = (im[k] + im[mirror]) / 2;
    const bi = (re[mirror] - re[k]) / 2;
    re[k] = re[mirror] = ar * br + ai * bi;
    im[k] = ar * bi - ai * br;
    im[mirror] = -im[k];
  }
  fftComplex(re, im, true);
  return re;
}

export function estimateLag(
  ref: Float32Array,
  cand: Float32Array,
  sampleRate: number,
  opts?: { maxLagSamples?: number },
): AlignmentResult {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new RangeError('Invalid sample rate');
  const requested = opts?.maxLagSamples ?? Math.round(sampleRate);
  if (!Number.isSafeInteger(requested) || requested < 0) throw new RangeError('Invalid maximum lag');

  const shorter = Math.min(ref.length, cand.length);
  const minOverlap = Math.min(shorter, Math.max(32, Math.ceil(shorter / 2)));
  const first = 0 - Math.min(requested, ref.length - minOverlap);
  const last = Math.min(requested, cand.length - minOverlap);
  const limit = Math.max(-first, last);
  const result: AlignmentResult = {
    method: 'labsound.align.xcorr@1',
    referenceId: 'ref',
    candidateId: 'cand',
    sampleRate,
    coarseLag: 0,
    fineLag: 0,
    lagUncertainty: limit,
    driftPpm: null,
    overlap: { start: 0, end: shorter, sampleRate },
    peakCorrelation: 0,
    polarityInverted: false,
    channelsSwapped: false,
    confidence: 0,
    status: 'uncertain',
    reasonCodes: [],
    transformations: [],
  };
  if (shorter < 3) {
    result.reasonCodes.push('align.reason.insufficientOverlap');
    return result;
  }

  const refMean = mean(ref);
  const candMean = mean(cand);
  const refMoments = movingMoments(ref, refMean);
  const candMoments = movingMoments(cand, candMean);
  const raw = correlation(ref, cand, limit, refMean, candMean);
  const scores = new Float64Array(last - first + 1);
  const silentVariance = 1e-16;
  let peak = -1;
  let best = 0;
  let bestOverlap = 0;
  for (let lag = first; lag <= last; lag++) {
    const lo = Math.max(0, -lag);
    const hi = Math.min(ref.length, cand.length - lag);
    const count = hi - lo;
    const a = refMoments(lo, hi);
    const b = candMoments(lo + lag, hi + lag);
    if (Math.min(a.variance, b.variance) <= count * silentVariance) {
      scores[lag - first] = NaN;
      continue;
    }
    const dot = raw[lag < 0 ? raw.length + lag : lag];
    const coefficient = (dot - a.sum * b.sum / count) / Math.sqrt(a.variance * b.variance);
    const score = Math.max(-1, Math.min(1, coefficient));
    scores[lag - first] = score;
    const magnitude = Math.abs(score);
    if (magnitude > peak || (magnitude === peak && Math.abs(lag) < Math.abs(best))) {
      peak = magnitude;
      best = lag;
      bestOverlap = count;
    }
  }

  if (peak < 0) {
    result.reasonCodes.push('align.reason.silent');
    return result;
  }

  const index = best - first;
  const polarity = Math.sign(scores[index]);
  const left = polarity * scores[index - 1];
  const right = polarity * scores[index + 1];
  const curvature = 2 * peak - left - right;
  const offset = curvature > 0 && peak < 1 - 1e-12 ? (right - left) / (2 * curvature) : 0;
  const fine = best + offset;
  let second = 0;
  let secondIndex = index;
  for (let i = 0; i < scores.length; i++) {
    if (Math.abs(i - index) <= 1) continue;
    const magnitude = Math.abs(scores[i]);
    if (magnitude > second && magnitude >= (Math.abs(scores[i - 1]) || 0)
      && magnitude >= (Math.abs(scores[i + 1]) || 0)) {
      second = magnitude;
      secondIndex = i;
    }
  }

  const ambiguous = second > 0 && peak < 1.05 * second;
  const boundary = requested > 0 && (index === 0 || index === scores.length - 1);
  const correlationNoise = Math.sqrt(Math.max(0, 1 - peak * peak) / bestOverlap);
  let uncertainty = curvature > 0 ? Math.max(0.05, Math.sqrt(2 * correlationNoise / curvature)) : 0.5;
  if (ambiguous) uncertainty = Math.max(uncertainty, Math.abs(secondIndex - index));

  result.coarseLag = best;
  result.fineLag = fine;
  result.lagUncertainty = uncertainty;
  result.overlap.start = Math.max(0, Math.ceil(-fine));
  result.overlap.end = Math.min(ref.length, Math.ceil(cand.length - fine));
  result.peakCorrelation = scores[index];
  result.polarityInverted = polarity < 0;
  result.confidence = peak * (second ? Math.min(1, (peak / second - 1) / 0.1) : 1);
  if (peak < 0.35) {
    result.status = 'incompatible';
    result.reasonCodes.push('align.reason.lowCorrelation');
  } else {
    if (ambiguous) result.reasonCodes.push('align.reason.periodic');
    if (boundary) result.reasonCodes.push('align.reason.searchBoundary');
    if (peak < 0.7) result.reasonCodes.push('align.reason.lowCorrelation');
    if (!result.reasonCodes.length) result.status = 'aligned-provenance-unknown';
  }
  return result;
}

export function applyLag(x: Float32Array, lag: number): Float32Array {
  if (!Number.isFinite(lag)) throw new RangeError('Invalid lag');
  const result = new Float32Array(x.length);
  const shift = -lag;
  if (Number.isInteger(shift)) {
    const start = Math.max(0, -shift);
    const end = Math.min(x.length, x.length - shift);
    if (start < end) result.set(x.subarray(start + shift, end + shift), start);
    return result;
  }

  const base = Math.floor(shift);
  const radius = 32;
  const taps = kaiserSinc(radius, 0.5, 8.6, shift - base);
  for (let i = 0; i < result.length; i++) result[i] = sincDot(x, i + base - radius, taps);
  return result;
}
