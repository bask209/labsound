/**
 * The largest magnitude a signal reaches between its samples, on a 4x or 8x grid.
 *
 * Same windowed-sinc interpolation as evaluating every phase at every sample, with two shortcuts that do not change
 * the answer:
 * 1. A block is skipped when even the worst case (tap magnitudes times the largest nearby samples) stays below the
 *    peak already found.
 * 2. Phases p and 1 - p use mirrored taps, so both come from one pass over the sums and differences of mirrored
 *    samples: the larger of |E + O| and |E - O| is |E| + |O|.
 */
import { kaiserSinc } from '../dsp/sinc.ts';

const RADIUS = 32;
const BLOCK = 8;
/** Blocks a filter can touch around the block of its centre sample. */
const REACH = 1 + 2 * Math.ceil(RADIUS / BLOCK);
/** Rounding in the bound must never skip a real peak. */
const SAFETY = 1 + 1e-9;

interface Pair { even: Float64Array; odd: Float64Array; /** Bound weights: BLOCK rows of REACH. */ bySample: Float64Array; byBlock: Float64Array }

function createPairs(factor: 4 | 8): Pair[] {
  return Array.from({ length: factor / 2 }, (_, n) => {
    const taps = kaiserSinc(RADIUS, 0.5, 8.6, (n + 1) / factor);
    const even = new Float64Array(RADIUS), odd = new Float64Array(RADIUS);
    for (let k = 0; k < RADIUS; k++) {
      even[k] = (taps[k + 1] + taps[2 * RADIUS - k]) / 2;
      odd[k] = (taps[k + 1] - taps[2 * RADIUS - k]) / 2;
    }
    const bySample = new Float64Array(BLOCK * REACH), byBlock = new Float64Array(REACH);
    for (let r = 0; r < BLOCK; r++) {
      const direct = new Float64Array(REACH), mirrored = new Float64Array(REACH);
      for (let j = 1; j <= 2 * RADIUS; j++) {
        const block = Math.floor((r + j - RADIUS) / BLOCK) + RADIUS / BLOCK;
        direct[block] += Math.abs(taps[j]);
        mirrored[block] += Math.abs(taps[2 * RADIUS + 1 - j]);
      }
      for (let b = 0; b < REACH; b++) {
        bySample[r * REACH + b] = Math.max(direct[b], mirrored[b]) * SAFETY;
        byBlock[b] = Math.max(byBlock[b], bySample[r * REACH + b]);
      }
    }
    return { even, odd, bySample, byBlock };
  });
}

const cache: Partial<Record<4 | 8, Pair[]>> = {};

/** Peak of `x` between samples for centres in [from, to), reading only [start, end); never below `floor`. */
export function truePeakIn(x: Float32Array, factor: 4 | 8, from: number, to: number, start: number, end: number, floor: number): number {
  const pairs = cache[factor] ??= createPairs(factor);
  let peak = floor;
  const blocks = Math.ceil((to - from) / BLOCK);
  const loud = new Float64Array(blocks + REACH);
  for (let b = 0; b < loud.length; b++) {
    const at = from - RADIUS + b * BLOCK;
    let most = 0;
    for (let i = Math.max(start, at), stop = Math.min(end, at + BLOCK); i < stop; i++) { const v = Math.abs(x[i]); if (v > most) most = v; }
    loud[b] = most;
  }
  for (let b = 0; b < blocks; b++) {
    for (const { even, odd, bySample, byBlock } of pairs) {
      let bound = 0;
      for (let n = 0; n < REACH; n++) bound += byBlock[n] * loud[b + n];
      if (bound <= peak) continue;
      const first = from + b * BLOCK;
      for (let i = first, stop = Math.min(to, first + BLOCK); i < stop; i++) {
        const row = (i - first) * REACH;
        bound = 0;
        for (let n = 0; n < REACH; n++) bound += bySample[row + n] * loud[b + n];
        if (bound <= peak) continue;
        const lo = i - RADIUS + 1, hi = i + RADIUS;
        let e = 0, o = 0;
        if (lo >= start && hi < end) {
          for (let k = 0; k < RADIUS; k++) { const p = x[lo + k], q = x[hi - k]; e += even[k] * (p + q); o += odd[k] * (p - q); }
        } else {
          for (let k = 0; k < RADIUS; k++) {
            const p = lo + k >= start && lo + k < end ? x[lo + k] : 0, q = hi - k >= start && hi - k < end ? x[hi - k] : 0;
            e += even[k] * (p + q); o += odd[k] * (p - q);
          }
        }
        const v = Math.abs(e) + Math.abs(o);
        if (v > peak) peak = v;
      }
    }
  }
  return peak;
}
