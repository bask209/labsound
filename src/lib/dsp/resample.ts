import { kaiserSinc, sincDot } from './sinc.ts';

interface PolyphaseFilter {
  radius: number;
  phases: Float64Array[];
  interpolated: boolean;
}

const filterCache = new Map<string, PolyphaseFilter>();
const maxBankCoefficients = 2 ** 18;

function gcd(a: number, b: number): number {
  while (b !== 0) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return a;
}

function filterFor(down: number, up: number, high: boolean): PolyphaseFilter {
  const key = `${down}/${up}/${high}`;
  const cached = filterCache.get(key);
  if (cached) return cached;

  const scale = Math.min(1, up / down);
  const radius = Math.ceil((high ? 92 : 40) / scale);
  const cutoff = (high ? 0.475 : 0.45) * scale;
  const beta = high ? 11.5 : 7.5;
  const capacity = Math.min(1024, Math.floor(maxBankCoefficients / (2 * radius + 1)));
  if (capacity < 2 && up > capacity) throw new RangeError('Resampling ratio requires too many taps');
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

export function resample(
  x: Float32Array,
  fromRate: number,
  toRate: number,
  opts?: { quality?: 'high' | 'medium' },
): Float32Array {
  if (!Number.isSafeInteger(fromRate) || !Number.isSafeInteger(toRate) || fromRate <= 0 || toRate <= 0) {
    throw new RangeError('Resampling rates must be positive integers');
  }
  if (fromRate === toRate) return x.slice();
  const output = new Float32Array(Math.round(x.length * toRate / fromRate));
  if (output.length === 0) return output;

  const divisor = gcd(fromRate, toRate);
  const down = fromRate / divisor;
  const up = toRate / divisor;
  const { radius, phases, interpolated } = filterFor(down, up, opts?.quality !== 'medium');
  const step = Math.floor(down / up);
  const remainder = down % up;
  let position = 0;
  let phase = 0;
  for (let i = 0; i < output.length; i++) {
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
  return output;
}
