/** Planar stereo PCM at its original sample rate. Samples may exceed full scale. */
export interface StereoAudio {
  readonly sampleRate: number;
  readonly channels: readonly [Float32Array, Float32Array];
}

export function validateSampleRate(sampleRate: number): void {
  if (!Number.isSafeInteger(sampleRate) || sampleRate <= 0) {
    throw new RangeError('Sample rate must be a positive integer');
  }
}

export function validateStereo(audio: StereoAudio): void {
  validateSampleRate(audio.sampleRate);
  if (audio.channels.length !== 2 || audio.channels[0].length !== audio.channels[1].length) {
    throw new RangeError('Mastering requires two equal-length channels');
  }
}

export function toFiniteFloat32(sample: number): number {
  const rounded = Math.fround(sample);
  if (!Number.isFinite(rounded)) throw new RangeError('Gain exceeds the Float32 sample range');
  return rounded;
}

export function onePoleWeight(milliseconds: number, sampleRate: number): number {
  return milliseconds === 0 ? 1 : -Math.expm1(-1 / (milliseconds / 1000 * sampleRate));
}
