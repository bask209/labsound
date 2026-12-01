import { onePoleWeight, validateStereo, type StereoAudio } from './audio.ts';

export const DEFAULT_RMS_WINDOW_MS = 10;

export interface CompressorOptions {
  detector: 'peak' | 'rms';
  thresholdDb: number;
  ratio: number;
  kneeDb: number;
  attackMs: number;
  releaseMs: number;
  makeupDb: number;
  /** Trailing RMS window, zero-padded at the start. Default 10 ms. */
  rmsWindowMs?: number;
}

function reductionDb(levelDb: number, thresholdDb: number, slope: number, kneeDb: number): number {
  const over = levelDb - thresholdDb;
  const halfKnee = kneeDb / 2;
  if (over <= -halfKnee) return 0;
  if (over >= halfKnee) return slope * over;
  const intoKnee = over + halfKnee;
  return slope * (intoKnee / kneeDb) * (intoKnee / 2);
}

/** Feed-forward compressor. Both channels receive the same gain. */
export function applyCompressor(audio: StereoAudio, options: CompressorOptions): StereoAudio {
  validateStereo(audio);
  const { thresholdDb, ratio, kneeDb, attackMs, releaseMs, makeupDb } = options;
  if (![thresholdDb, ratio, kneeDb, attackMs, releaseMs, makeupDb].every(Number.isFinite)
    || ratio < 1 || kneeDb < 0 || attackMs < 0 || releaseMs < 0) {
    throw new RangeError('Compressor needs finite settings, ratio at least 1 and nonnegative knee and times');
  }
  const { sampleRate, channels: [left, right] } = audio;
  const rms = options.detector === 'rms';
  const windowMs = options.rmsWindowMs ?? DEFAULT_RMS_WINDOW_MS;
  const windowFrames = Math.max(1, Math.round(windowMs / 1000 * sampleRate));
  if (rms && (!(windowMs > 0) || !Number.isSafeInteger(windowFrames))) {
    throw new RangeError('RMS window must have a positive duration and a representable frame count');
  }

  const attack = onePoleWeight(attackMs, sampleRate);
  const release = onePoleWeight(releaseMs, sampleRate);
  const slope = 1 / ratio - 1;
  const outLeft = new Float32Array(left.length);
  const outRight = new Float32Array(right.length);
  let leftEnergy = 0;
  let rightEnergy = 0;
  let smoothedDb = 0;
  for (let i = 0; i < left.length; i++) {
    const l = left[i];
    const r = right[i];
    let levelDb: number;
    if (rms) {
      const expired = i - windowFrames;
      leftEnergy += l * l - (expired < 0 ? 0 : left[expired] ** 2);
      rightEnergy += r * r - (expired < 0 ? 0 : right[expired] ** 2);
      levelDb = 10 * Math.log10(Math.max(0, leftEnergy, rightEnergy) / windowFrames);
    } else {
      levelDb = 20 * Math.log10(Math.max(Math.abs(l), Math.abs(r)));
    }
    const targetDb = reductionDb(levelDb, thresholdDb, slope, kneeDb);
    const weight = targetDb < smoothedDb ? attack : release;
    smoothedDb += (targetDb - smoothedDb) * weight;
    const gain = 10 ** ((smoothedDb + makeupDb) / 20);
    outLeft[i] = l * gain;
    outRight[i] = r * gain;
  }
  return { sampleRate, channels: [outLeft, outRight] };
}
