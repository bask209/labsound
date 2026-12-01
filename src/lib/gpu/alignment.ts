import type { AlignmentResult } from '../../contracts/index.ts';
import { MAX_GPU_FFT, MIN_GPU_FFT, type GpuDevice } from './device.ts';
import { CpuRequired, yieldTask, type GpuMetrics } from './options.ts';

const SILENT_VARIANCE = 1e-16;
const SCORE_MARGIN = 1e-5;

export function lagRange(ref: Float32Array, cand: Float32Array, sampleRate: number, maxLagSamples?: number) {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new RangeError('Invalid sample rate');
  const requested = maxLagSamples ?? Math.round(sampleRate);
  if (!Number.isSafeInteger(requested) || requested < 0) throw new RangeError('Invalid maximum lag');
  const shorter = Math.min(ref.length, cand.length);
  const overlap = Math.min(shorter, Math.max(32, Math.ceil(shorter / 2)));
  return { requested, first: -Math.min(requested, ref.length - overlap), last: Math.min(requested, cand.length - overlap) };
}

type Range = ReturnType<typeof lagRange>;
const fftSize = (n: number) => Math.max(MIN_GPU_FFT, 2 ** Math.ceil(Math.log2(n)));

export function correlationPlan(ref: Float32Array, cand: Float32Array, { first, last }: Range) {
  if (Math.min(ref.length, cand.length) < 3) return;
  const full = fftSize(Math.max(ref.length, cand.length) + Math.max(-first, last));
  if (full <= MAX_GPU_FFT) return { size: full, block: ref.length, single: true, tiles: 1 };

  // Pair disjoint reference blocks with their overlapping candidate bands.
  // 2*block + (last-first) - 1 samples suffice for linear correlation.
  const block = Math.floor((MAX_GPU_FFT - (last - first) + 1) / 2);
  if (block < 2048) return;
  const tiles = Math.ceil(Math.min(ref.length, cand.length - first) / block);
  return { size: MAX_GPU_FFT, block, single: false, tiles };
}

function baseline(x: Float32Array) {
  let mean = 0;
  for (const sample of x) mean += sample;
  mean /= x.length;
  let norm = 0;
  let energy = 0;
  for (const sample of x) {
    const value = sample - mean;
    norm = Math.max(norm, Math.abs(value));
    energy += value * value;
  }
  return { mean, norm, energy: energy / (norm * norm) };
}

function moments(x: Float32Array, mean: number, scale: number) {
  let start = 0;
  let end = 0;
  let sum = 0;
  let squares = 0;
  return (lo: number, hi: number) => {
    while (end < hi) {
      const value = (x[end++] - mean) / scale;
      sum += value;
      squares += value * value;
    }
    while (start > lo) {
      const value = (x[--start] - mean) / scale;
      sum += value;
      squares += value * value;
    }
    while (start < lo) {
      const value = (x[start++] - mean) / scale;
      sum -= value;
      squares -= value * value;
    }
    while (end > hi) {
      const value = (x[--end] - mean) / scale;
      sum -= value;
      squares -= value * value;
    }
    return { sum, variance: squares - sum * sum / (hi - lo) };
  };
}

export async function gpuEstimateLag(
  gpu: Pick<GpuDevice, 'transform'>, ref: Float32Array, cand: Float32Array, sampleRate: number, range: Range,
  plan: NonNullable<ReturnType<typeof correlationPlan>>, metrics: GpuMetrics, signal?: AbortSignal, measure = false,
): Promise<AlignmentResult> {
  const fallback = () => { throw new CpuRequired('Correlation needs Float64 peak adjudication'); };
  const { first, last } = range;
  const count = last - first + 1;
  const a = baseline(ref);
  const b = baseline(cand);
  if (!Number.isFinite(a.norm) || !Number.isFinite(b.norm) || a.norm === 0 || b.norm === 0) return fallback();
  const raw = new Float64Array(count);
  const input = new Float32Array(2 * plan.size);
  for (let tile = 0; tile < plan.tiles; tile++) {
    signal?.throwIfAborted();
    const start = tile * plan.block;
    const end = Math.min(ref.length, start + plan.block);
    const from = plan.single ? 0 : Math.max(0, start + first);
    const to = plan.single ? cand.length : Math.min(cand.length, end + last);
    input.fill(0);
    for (let i = start; i < end; i++) input[2 * (i - start)] = (ref[i] - a.mean) / a.norm;
    for (let i = from; i < to; i++) input[2 * (i - from) + 1] = (cand[i] - b.mean) / b.norm;
    const dots = await gpu.transform(plan.size, input, {
      kind: 'correlation', batches: 1, first: first + start - from, count,
      negativeSupport: plan.single ? -first : end - start - 1,
    }, metrics, signal, measure);
    for (let i = 0; i < count; i++) raw[i] += dots[2 * i];
  }

  // Match xcorr.ts: Pearson on the actual overlap, absolute peak for
  // polarity, local runner-up for ambiguity, then parabolic interpolation.
  const am = moments(ref, a.mean, a.norm);
  const bm = moments(cand, b.mean, b.norm);
  const scores = new Float64Array(count);
  let peak = -1;
  let index = 0;
  let bestOverlap = 0;
  let unreliable = false;
  for (let lag = first; lag <= last; lag++) {
    const lo = Math.max(0, -lag);
    const hi = Math.min(ref.length, cand.length - lag);
    const overlap = hi - lo;
    const r = am(lo, hi);
    const c = bm(lo + lag, hi + lag);
    const i = lag - first;
    if (Math.min(r.variance * a.norm ** 2, c.variance * b.norm ** 2) <= overlap * SILENT_VARIANCE) {
      scores[i] = NaN;
      continue;
    }
    const denominator = Math.sqrt(r.variance * c.variance);
    if (Math.sqrt(a.energy * b.energy) > 4 * denominator) unreliable = true;
    const score = (raw[i] - r.sum * c.sum / overlap) / denominator;
    scores[i] = Math.max(-1, Math.min(1, score));
    if (Math.abs(scores[i]) > peak) {
      peak = Math.abs(scores[i]);
      index = i;
      bestOverlap = overlap;
    }
    if (i % 4096 === 4095) await yieldTask(signal);
  }
  if (unreliable || !Number.isFinite(peak) || peak < 0 || Math.abs(peak - 0.35) < SCORE_MARGIN
    || Math.abs(peak - 0.7) < SCORE_MARGIN) return fallback();

  let second = 0;
  let secondIndex = index;
  for (let i = 0; i < scores.length; i++) {
    if (i === index) continue;
    const magnitude = Math.abs(scores[i]);
    if (peak - magnitude < SCORE_MARGIN) return fallback();
    if (Math.abs(i - index) > 1 && magnitude > second && magnitude >= (Math.abs(scores[i - 1]) || 0)
      && magnitude >= (Math.abs(scores[i + 1]) || 0)) {
      second = magnitude;
      secondIndex = i;
    }
  }
  if (second > 0 && peak - 1.05 * second < 4 * SCORE_MARGIN) return fallback();

  const exact = (lag: number) => {
    const lo = Math.max(0, -lag);
    const hi = Math.min(ref.length, cand.length - lag);
    const overlap = hi - lo;
    let sumA = 0;
    let sumB = 0;
    let squareA = 0;
    let squareB = 0;
    let dot = 0;
    for (let i = lo; i < hi; i++) {
      const x = (ref[i] - a.mean) / a.norm;
      const y = (cand[i + lag] - b.mean) / b.norm;
      sumA += x;
      sumB += y;
      squareA += x * x;
      squareB += y * y;
      dot += x * y;
    }
    const varianceA = squareA - sumA * sumA / overlap;
    const varianceB = squareB - sumB * sumB / overlap;
    const r = (dot - sumA * sumB / overlap) / Math.sqrt(varianceA * varianceB);
    return Math.max(-1, Math.min(1, r));
  };

  const best = first + index;
  const score = exact(best);
  peak = Math.abs(score);
  const polarity = Math.sign(score);
  const left = index > 0 && Number.isFinite(scores[index - 1]) ? polarity * exact(best - 1) : NaN;
  const right = index + 1 < count && Number.isFinite(scores[index + 1]) ? polarity * exact(best + 1) : NaN;
  if (second > 0) second = Math.abs(exact(first + secondIndex));
  const curvature = 2 * peak - left - right;
  const fine = best + (curvature > 0 && peak < 1 - 1e-12 ? (right - left) / (2 * curvature) : 0);
  const noise = Math.sqrt(Math.max(0, 1 - peak * peak) / bestOverlap);
  const uncertainty = curvature > 0 ? Math.max(0.05, Math.sqrt(2 * noise / curvature)) : 0.5;
  const reasonCodes: string[] = [];
  if (peak >= 0.35 && range.requested > 0 && (index === 0 || index === count - 1)) reasonCodes.push('align.reason.searchBoundary');
  if (peak < 0.7) reasonCodes.push('align.reason.lowCorrelation');

  return {
    method: 'labsound.align.xcorr@1', referenceId: 'ref', candidateId: 'cand', sampleRate,
    coarseLag: best, fineLag: fine, lagUncertainty: uncertainty, driftPpm: null,
    overlap: { start: Math.max(0, Math.ceil(-fine)), end: Math.min(ref.length, Math.ceil(cand.length - fine)), sampleRate },
    peakCorrelation: score, polarityInverted: polarity < 0, channelsSwapped: false,
    confidence: peak * (second ? Math.min(1, (peak / second - 1) / 0.1) : 1),
    status: peak < 0.35 ? 'incompatible' : reasonCodes.length ? 'uncertain' : 'aligned-provenance-unknown',
    reasonCodes, transformations: [],
  };
}
