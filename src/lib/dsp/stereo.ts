import type { TimeRange } from '../../contracts/index.ts';

type Samples = Float32Array | Float64Array;
export type PanLaw = 'linear' | 'constant-power' | '-4.5dB';

function checkPair(a: Samples, b: Samples): void {
  if (a.length !== b.length) throw new RangeError('Stereo channels must have the same length');
}

/** Amplitude-preserving mid and side convention, with the left channel positive on side. */
export function midSide(left: Samples, right: Samples): { mid: Float64Array; side: Float64Array } {
  checkPair(left, right);
  const mid = new Float64Array(left.length);
  const side = new Float64Array(left.length);
  for (let i = 0; i < left.length; i++) {
    mid[i] = (left[i] + right[i]) / 2;
    side[i] = (left[i] - right[i]) / 2;
  }
  return { mid, side };
}

export function fromMidSide(mid: Samples, side: Samples): { left: Float64Array; right: Float64Array } {
  checkPair(mid, side);
  const left = new Float64Array(mid.length);
  const right = new Float64Array(mid.length);
  for (let i = 0; i < mid.length; i++) {
    left[i] = mid[i] + side[i];
    right[i] = mid[i] - side[i];
  }
  return { left, right };
}

function moments() {
  return { meanL: 0, meanR: 0, sumLL: 0, sumRR: 0, sumLR: 0 };
}

function addPair(m: ReturnType<typeof moments>, left: number, right: number, count: number): void {
  const dl = left - m.meanL;
  const dr = right - m.meanR;
  const weight = (count - 1) / count;
  m.meanL += dl / count;
  m.meanR += dr / count;
  m.sumLL += dl * dl * weight;
  m.sumRR += dr * dr * weight;
  m.sumLR += dl * dr * weight;
}

function pearson(ll: number, rr: number, lr: number): number | null {
  if (!(ll > 0 && rr > 0)) return null;
  if (ll === rr && Math.abs(lr) === ll) return Math.sign(lr);
  return Math.max(-1, Math.min(1, lr / (Math.sqrt(ll) * Math.sqrt(rr))));
}

/** Pearson r over a half-open frame range. Constant or empty channels have undefined r. */
export function correlation(left: Samples, right: Samples, window?: Pick<TimeRange, 'start' | 'end'>): number | null {
  checkPair(left, right);
  const { start, end } = window ?? { start: 0, end: left.length };
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > left.length) {
    throw new RangeError('Invalid correlation range');
  }
  const m = moments();
  for (let i = start; i < end; i++) addPair(m, left[i], right[i], i - start + 1);
  return pearson(m.sumLL, m.sumRR, m.sumLR);
}

/** Pearson r for each full trailing window, with NaN for missing or undefined values. */
export function runningCorrelation(left: Samples, right: Samples, window: number): Float64Array {
  checkPair(left, right);
  if (!Number.isSafeInteger(window) || window < 1) throw new RangeError('Invalid correlation window size');
  const result = new Float64Array(left.length);
  result.fill(NaN, 0, window - 1);
  if (window > left.length) return result;

  // Each window spans at most two blocks. Merge centred moments from a suffix
  // of the previous block and a prefix of the current block, without removing
  // any samples from an accumulated covariance.
  const suffix = new Float64Array(window < left.length ? 5 * (window - 1) : 0);
  for (let base = 0; base < left.length; base += window) {
    if (base > 0) {
      const tail = moments();
      for (let count = 1; count < window; count++) {
        addPair(tail, left[base - count], right[base - count], count);
        const off = 5 * (count - 1);
        suffix[off] = tail.meanL;
        suffix[off + 1] = tail.meanR;
        suffix[off + 2] = tail.sumLL;
        suffix[off + 3] = tail.sumRR;
        suffix[off + 4] = tail.sumLR;
      }
    }
    const head = moments();
    const length = Math.min(window, left.length - base);
    for (let count = 1; count <= length; count++) {
      const i = base + count - 1;
      addPair(head, left[i], right[i], count);
      if (count === window) {
        result[i] = pearson(head.sumLL, head.sumRR, head.sumLR) ?? NaN;
      } else if (base > 0) {
        const remaining = window - count;
        const off = 5 * (remaining - 1);
        const dl = head.meanL - suffix[off];
        const dr = head.meanR - suffix[off + 1];
        const weight = count * (remaining / window);
        result[i] = pearson(
          head.sumLL + suffix[off + 2] + dl * dl * weight,
          head.sumRR + suffix[off + 3] + dr * dr * weight,
          head.sumLR + suffix[off + 4] + dl * dr * weight,
        ) ?? NaN;
      }
    }
  }
  return result;
}

/** Uniformly select original samples and rotate L/R by 45° so positive mid is up. */
export function vectorscopePoints(left: Samples, right: Samples, maxPoints: number): { x: Float64Array; y: Float64Array } {
  checkPair(left, right);
  if (!Number.isSafeInteger(maxPoints) || maxPoints < 0) throw new RangeError('Invalid vectorscope point count');
  const count = Math.min(left.length, maxPoints);
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const j = count === 1 ? 0 : Math.floor(i * (left.length - 1) / (count - 1));
    x[i] = (left[j] - right[j]) * Math.SQRT1_2;
    y[i] = (left[j] + right[j]) * Math.SQRT1_2;
  }
  return { x, y };
}

/** Pan from -1 (left) to +1 (right). The compromise is the geometric mean of the other two laws. */
export function panGains(p: number, law: PanLaw): { left: number; right: number } {
  if (!Number.isFinite(p) || p < -1 || p > 1) throw new RangeError('Invalid pan position');
  const right = (p + 1) / 2;
  const left = 1 - right;
  if (law === 'linear') return { left, right };
  const powerLeft = Math.sin(left * Math.PI / 2);
  const powerRight = Math.sin(right * Math.PI / 2);
  if (law === 'constant-power') return { left: powerLeft, right: powerRight };
  if (law === '-4.5dB') return { left: Math.sqrt(left * powerLeft), right: Math.sqrt(right * powerRight) };
  throw new RangeError('Unknown pan law');
}

export function monoFold(left: Samples, right: Samples): Float64Array {
  checkPair(left, right);
  return Float64Array.from(left, (sample, i) => (sample + right[i]) / 2);
}

/** Mono fold RMS relative to the root-sum-square of the two stereo channel RMS levels. */
export function monoCompatibilityDb(left: Samples, right: Samples): number | null {
  checkPair(left, right);
  let monoEnergy = 0;
  let stereoEnergy = 0;
  for (let i = 0; i < left.length; i++) {
    const l = left[i];
    const r = right[i];
    monoEnergy += ((l + r) / 2) ** 2;
    stereoEnergy += l * l + r * r;
  }
  return stereoEnergy === 0 ? null : 10 * Math.log10(monoEnergy / stereoEnergy);
}
