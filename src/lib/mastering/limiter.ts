import { DB_FLOOR } from '../../contracts/index.ts';
import { kaiserSinc, sincDot } from '../dsp/sinc.ts';
import { measureLoudness, truePeakOversamplingFactor } from '../loudness/bs1770.ts';
import { onePoleWeight, validateStereo, type StereoAudio } from './audio.ts';

export const DEFAULT_LOOK_AHEAD_MS = 5;
export const DEFAULT_RELEASE_MS = 50;

export interface TruePeakLimiterOptions {
  ceilingDbtp: number;
  /** Default 5 ms. */
  lookAheadMs?: number;
  /** Default 50 ms. */
  releaseMs?: number;
}

export interface TruePeakLimiterResult {
  audio: StereoAudio;
  lookAheadFrames: number;
  /** Whole-render gain correction after measuring the gain-shaped samples. */
  postAttenuationDb: number;
}

// Keep the look-ahead detector aligned with the estimator in bs1770.ts.
// The public meter exposes the file maximum, rather than peaks by frame.
const radius = 32;
const createPeakFilters = (factor: number) =>
  Array.from({ length: factor - 1 }, (_, i) => kaiserSinc(radius, 0.5, 8.6, (i + 1) / factor));
const peakFilters = { 4: createPeakFilters(4), 8: createPeakFilters(8) };

function framePeak(
  left: Float32Array, right: Float32Array, frame: number, filters: Float64Array[],
): number {
  let peak = Math.max(Math.abs(left[frame]), Math.abs(right[frame]));
  for (const taps of filters) {
    const first = frame - radius;
    peak = Math.max(peak, Math.abs(sincDot(left, first, taps)), Math.abs(sincDot(right, first, taps)));
  }
  return peak;
}

export function limitTruePeak(audio: StereoAudio, options: TruePeakLimiterOptions): TruePeakLimiterResult {
  validateStereo(audio);
  const { ceilingDbtp, lookAheadMs = DEFAULT_LOOK_AHEAD_MS, releaseMs = DEFAULT_RELEASE_MS } = options;
  if (!(ceilingDbtp >= DB_FLOOR && ceilingDbtp <= 0)
    || ![lookAheadMs, releaseMs].every(value => Number.isFinite(value) && value >= 0)) {
    throw new RangeError(`Limiter needs a ceiling between ${DB_FLOOR} and 0 dBTP and finite nonnegative times`);
  }

  const { sampleRate, channels: [left, right] } = audio;
  const length = left.length;
  const lookAheadFrames = Math.min(Math.max(0, length - 1), Math.round(lookAheadMs / 1000 * sampleRate));
  const width = lookAheadFrames + 1;
  const ceiling = 10 ** (ceilingDbtp / 20);
  const release = onePoleWeight(releaseMs, sampleRate);
  const filters = peakFilters[truePeakOversamplingFactor(sampleRate)];
  const output = [new Float32Array(length), new Float32Array(length)] as const;

  // A monotone queue supplies the maximum of each forward-looking window.
  const peakFrames = new Float64Array(width);
  const peaks = new Float64Array(width);
  let head = 0;
  let size = 0;
  let next = 0;
  const history = new Float64Array(width);
  let gainSum = 0;
  let gain = 1;
  let changed = false;
  for (let frame = 0; frame < length; frame++) {
    if (size > 0 && peakFrames[head] < frame) {
      head = (head + 1) % width;
      size--;
    }
    for (; next < length && next <= frame + lookAheadFrames; next++) {
      const peak = framePeak(left, right, next, filters);
      while (size > 0 && peaks[(head + size - 1) % width] <= peak) size--;
      const tail = (head + size) % width;
      peakFrames[tail] = next;
      peaks[tail] = peak;
      size++;
    }
    const cap = Math.min(1, ceiling / peaks[head]);
    if (frame === 0) {
      history.fill(cap);
      gainSum = cap * width;
    }
    // Every forward window in the trailing average includes this frame.
    // The average rounds off the attack while respecting its local gain cap.
    const slot = frame % width;
    gainSum += cap - history[slot];
    history[slot] = cap;
    const target = Math.max(0, Math.min(1, gainSum / width));
    gain = Math.min(target, gain + (target - gain) * release);
    output[0][frame] = left[frame] * gain;
    output[1][frame] = right[frame] * gain;
    changed ||= gain < 1;
  }

  // Varying the sample gains changes how sinc taps sum. Check the actual
  // Float32 render and correct any overshoot with one uniform attenuation.
  const measured = measureLoudness([...output], sampleRate).truePeakDbtp;
  let postAttenuationDb = 0;
  if (measured > ceilingDbtp) {
    // The meter's FIR phases have L1 norms below 3. Reserve 2^-20 of the
    // ceiling to cover Float32 rounding when scaling the samples again.
    const scale = 10 ** ((ceilingDbtp - measured) / 20) * (1 - 2 ** -20);
    for (const channel of output) {
      for (let i = 0; i < length; i++) channel[i] *= scale;
    }
    postAttenuationDb = 20 * Math.log10(scale);
    changed = true;
  }
  return { audio: changed ? { sampleRate, channels: output } : audio, lookAheadFrames, postAttenuationDb };
}
