import { LabSoundError } from '../../contracts/index.ts';
import { MAX_BIT_WINDOW } from './bits.ts';

export type DeltaSigmaOrder = 1 | 2;
export type NoiseShapingOrder = 1 | 2 | 3 | 4 | 5;

/** Stateful educational error-feedback model. Input is already at the 1-bit clock. */
export function createDeltaSigma(order: DeltaSigmaOrder): (sample: number) => 0 | 1 {
  if (order !== 1 && order !== 2) throw new RangeError('Unsupported delta-sigma model order');
  return createNoiseShapingModulator(order);
}

/** Higher orders and threshold dither for the noise-shaping measurement. */
export function createNoiseShapingModulator(order: NoiseShapingOrder, thresholdDither?: () => number): (sample: number) => 0 | 1 {
  let error = 0;
  const quantize = (v: number) => v + (thresholdDither?.() ?? 0) >= 0 ? 1 : 0;
  if (order === 1) {
    return (sample) => {
      checkSample(sample);
      const v = sample - error;
      const bit = quantize(v);
      error = (2 * bit - 1) - v;
      return bit;
    };
  }
  if (order !== 2) {
    const pole = { 3: 0.82, 4: 0.85, 5: 0.88 }[order];
    if (!pole) throw new RangeError('Unsupported delta-sigma model order');
    // Cascade identical sections of H(z) = (1 − z⁻¹) / (1 − pole·z⁻¹).
    // The direct term is 1. Its removal leaves only prior error in the quantizer feedback.
    const states = new Float64Array(order);
    const scale = 1 - pole;
    return (sample) => {
      checkSample(sample);
      let feedback = 0;
      for (const state of states) feedback -= scale * state;
      const v = sample + feedback;
      const bit = quantize(v);
      let input = 2 * bit - 1 - v;
      for (let i = 0; i < states.length; i++) {
        const old = states[i];
        states[i] = pole * old + input;
        input -= scale * old;
      }
      if (!Number.isFinite(input) || Math.abs(v) > 4) throw new RangeError('Delta-sigma overload');
      return bit;
    };
  }

  // NTF = (1 − z⁻¹)² / (1 − 0.75 z⁻¹)². Feedback filters the quantizer error by NTF − 1.
  let previousError = 0;
  let feedback = 0;
  let previousFeedback = 0;
  return (sample) => {
    checkSample(sample);
    const nextFeedback = 1.5 * feedback - 0.5625 * previousFeedback - 0.5 * error + 0.4375 * previousError;
    const v = sample + nextFeedback;
    const bit = quantize(v);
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
