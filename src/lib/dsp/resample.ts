import { kaiserSinc, sincDot } from './sinc.ts';
import { guardBytes } from '../audio/pcm';

interface PolyphaseFilter {
  radius: number;
  phases: Float64Array[];
  interpolated: boolean;
}

const filterCache = new Map<string, PolyphaseFilter>();
const maxBankCoefficients = 2 ** 18;

interface ResamplePlan {
  length: number;
  down: number;
  up: number;
  radius: number;
  capacity: number;
}

function gcd(a: number, b: number): number {
  while (b !== 0) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return a;
}

/** Validate the rate pair and peak buffer sizes without allocating sample or filter data. */
export function planResample(
  frames: number,
  fromRate: number,
  toRate: number,
  { channels = 1, liveBytes = frames * channels * 4, quality = 'high' }:
  { channels?: number; liveBytes?: number; quality?: 'high' | 'medium' } = {},
): ResamplePlan {
  if (!Number.isSafeInteger(fromRate) || !Number.isSafeInteger(toRate) || fromRate <= 0 || toRate <= 0) {
    throw new RangeError('Resampling rates must be positive integers');
  }
  if (!Number.isSafeInteger(frames) || frames < 0 || !Number.isSafeInteger(channels) || channels < 1) {
    throw new RangeError('Invalid resampling dimensions');
  }
  guardBytes(liveBytes);
  const length = Math.round(frames * toRate / fromRate);
  const sampleBytes = liveBytes + length * channels * 4;
  guardBytes(sampleBytes);
  if (fromRate === toRate) return { length, down: 1, up: 1, radius: 0, capacity: 1 };

  const divisor = gcd(fromRate, toRate);
  const down = fromRate / divisor, up = toRate / divisor;
  const scale = Math.min(1, up / down);
  const radius = Math.ceil((quality === 'high' ? 92 : 40) / scale);
  const taps = 2 * radius + 1;
  const capacity = Math.min(1024, Math.floor(maxBankCoefficients / taps));
  if (capacity < 2 && up > capacity) throw new RangeError('Resampling ratio requires too many taps');
  if (length > 0) guardBytes(sampleBytes + Math.min(up, capacity) * taps * 8);
  return { length, down, up, radius, capacity };
}

function filterFor({ down, up, radius, capacity }: ResamplePlan, high: boolean): PolyphaseFilter {
  const key = `${down}/${up}/${high}`;
  const cached = filterCache.get(key);
  if (cached) return cached;

  const scale = Math.min(1, up / down);
  const cutoff = (high ? 0.475 : 0.45) * scale;
  const beta = high ? 11.5 : 7.5;
  const interpolated = up > capacity;
  const phaseCount = interpolated ? capacity - 1 : up;
  const phases = Array.from({ length: interpolated ? capacity : phaseCount }, (_, i) =>
    kaiserSinc(radius, cutoff, beta, i / phaseCount));
  const filter = { radius, phases, interpolated };

  if (filterCache.size >= 4) {
    const oldest = filterCache.keys().next();
    if (!oldest.done) filterCache.delete(oldest.value);
  }
  filterCache.set(key, filter);
  return filter;
}

const BATCH_FRAMES = 2 ** 15;

/** Resample one channel, yielding the completed fraction so a worker can report progress and be cancelled. */
export function* resampleBatches(
  x: Float32Array,
  fromRate: number,
  toRate: number,
  opts?: { quality?: 'high' | 'medium' },
): Generator<number, Float32Array, void> {
  const plan = planResample(x.length, fromRate, toRate, opts);
  if (fromRate === toRate) return x.slice();
  const output = new Float32Array(plan.length);
  if (output.length === 0) return output;
  const filter = filterFor(plan, opts?.quality !== 'medium');
  for (let start = 0; start < output.length; start += BATCH_FRAMES) {
    if (start > 0) yield start / output.length;
    resampleRange(x, plan, filter, output, start, Math.min(start + BATCH_FRAMES, output.length));
  }
  return output;
}

export function resample(
  x: Float32Array,
  fromRate: number,
  toRate: number,
  opts?: { quality?: 'high' | 'medium' },
): Float32Array {
  const batches = resampleBatches(x, fromRate, toRate, opts);
  let step = batches.next();
  while (!step.done) step = batches.next();
  return step.value;
}

function resampleRange(
  x: Float32Array, { down, up }: ResamplePlan, { radius, phases, interpolated }: PolyphaseFilter,
  output: Float32Array, start: number, end: number,
): void {
  const step = Math.floor(down / up);
  const remainder = down % up;
  let position = Math.floor(start * down / up);
  let phase = start * down - position * up;
  for (let i = start; i < end; i++) {
    const first = position - radius;
    if (interpolated) {
      const gridPosition = phase / up * (phases.length - 1);
      const lower = Math.floor(gridPosition);
      const mix = gridPosition - lower;
      const a = sincDot(x, first, phases[lower]);
      output[i] = mix === 0 ? a : a + mix * (sincDot(x, first, phases[lower + 1]) - a);
    } else {
      output[i] = sincDot(x, first, phases[phase]);
    }
    position += step;
    if (phase >= up - remainder) {
      phase -= up - remainder;
      position++;
    } else {
      phase += remainder;
    }
  }
}
