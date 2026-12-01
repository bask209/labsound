import { LabSoundError } from '../../contracts/index.ts';
import { MAX_BIT_WINDOW } from './bits.ts';

export type DeltaSigmaOrder = 1 | 2;

/** Stateful educational error-feedback model. Input is already at the 1-bit clock. */
export function createDeltaSigma(order: DeltaSigmaOrder): (sample: number) => 0 | 1 {
  let error = 0;
  if (order === 1) {
    return (sample) => {
      checkSample(sample);
      const v = sample - error;
      const bit = v >= 0 ? 1 : 0;
      error = (2 * bit - 1) - v;
      return bit;
    };
  }
  if (order !== 2) throw new RangeError('Unsupported delta-sigma model order');

  // NTF = (1 − z⁻¹)² / (1 − 0.75 z⁻¹)². Feedback filters the quantizer error by NTF − 1.
  let previousError = 0;
  let feedback = 0;
  let previousFeedback = 0;
  return (sample) => {
    checkSample(sample);
    const nextFeedback = 1.5 * feedback - 0.5625 * previousFeedback - 0.5 * error + 0.4375 * previousError;
    const v = sample + nextFeedback;
    const bit = v >= 0 ? 1 : 0;
    previousFeedback = feedback;
    feedback = nextFeedback;
    previousError = error;
    error = (2 * bit - 1) - v;
    return bit;
  };
}

function checkSample(sample: number): void {
  if (!Number.isFinite(sample) || Math.abs(sample) > 0.5) {
    throw new RangeError('Delta-sigma model input must be finite and in [−0.5, 0.5]');
  }
}

/** Linearly interpolate to the output clock, holding the final sample through its last interval. */
export function deltaSigma(x: ArrayLike<number>, order: DeltaSigmaOrder, osr: number): Uint8Array {
  if (!Number.isSafeInteger(osr) || osr < 1) throw new RangeError('Invalid delta-sigma oversampling ratio');
  if (!Number.isSafeInteger(x.length) || x.length < 0) throw new RangeError('Invalid delta-sigma input length');
  if (x.length > Math.floor(MAX_BIT_WINDOW / osr)) throw new LabSoundError('E_TOO_LARGE');
  const next = createDeltaSigma(order);
  const bits = new Uint8Array(x.length * osr);
  let left = x[0];
  if (x.length) checkSample(left);
  for (let i = 0; i < x.length; i++) {
    const right = i + 1 < x.length ? x[i + 1] : left;
    checkSample(right);
    const start = i * osr;
    for (let phase = 0; phase < osr; phase++) bits[start + phase] = next(left + (right - left) * (phase / osr));
    left = right;
  }
  return bits;
}
