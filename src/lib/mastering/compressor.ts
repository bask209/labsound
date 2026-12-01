import { onePoleWeight, toFiniteFloat32, validateStereo, type StereoAudio } from './audio.ts';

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

class CompensatedSum {
  private sum = 0;
  private correction = 0;

  add(value: number): void {
    const next = this.sum + value;
    // Neumaier summation also handles terms larger than the running sum.
    this.correction += Math.abs(this.sum) >= Math.abs(value)
      ? (this.sum - next) + value
      : (value - next) + this.sum;
    this.sum = next;
  }

  get total(): number {
    return this.sum + this.correction;
  }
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
  const leftEnergy = new CompensatedSum();
  const rightEnergy = new CompensatedSum();
  let smoothedDb = 0;
  for (let i = 0; i < left.length; i++) {
    const l = left[i];
    const r = right[i];
    let levelDb: number;
    if (rms) {
      const expired = i - windowFrames;
      // Accumulate arrivals and evictions separately so their difference cannot erase a quiet sample.
      leftEnergy.add(l * l);
      rightEnergy.add(r * r);
      if (expired >= 0) {
        leftEnergy.add(-(left[expired] ** 2));
        rightEnergy.add(-(right[expired] ** 2));
      }
      levelDb = 10 * Math.log10(Math.max(0, leftEnergy.total, rightEnergy.total) / windowFrames);
    } else {
      levelDb = 20 * Math.log10(Math.max(Math.abs(l), Math.abs(r)));
    }
    const targetDb = reductionDb(levelDb, thresholdDb, slope, kneeDb);
    const weight = targetDb < smoothedDb ? attack : release;
    smoothedDb += (targetDb - smoothedDb) * weight;
    const gain = 10 ** ((smoothedDb + makeupDb) / 20);
    outLeft[i] = toFiniteFloat32(l * gain);
    outRight[i] = toFiniteFloat32(r * gain);
  }
  return { sampleRate, channels: [outLeft, outRight] };
}
