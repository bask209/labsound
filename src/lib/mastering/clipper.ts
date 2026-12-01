import { DB_FLOOR } from '../../contracts/index.ts';
import { validateStereo, type StereoAudio } from './audio.ts';

export interface ClipperOptions {
  type: 'hard' | 'soft';
  thresholdDbfs: number;
}

export interface ClipperResult {
  audio: StereoAudio;
  /** Samples past the onset of the transfer curve, across both channels. */
  affectedSampleCount: number;
}

export function applyClipper(audio: StereoAudio, options: ClipperOptions): ClipperResult {
  validateStereo(audio);
  const { type, thresholdDbfs } = options;
  if (!(thresholdDbfs >= DB_FLOOR && thresholdDbfs <= 0)) {
    throw new RangeError(`Clipper needs a threshold between ${DB_FLOOR} and 0 dBFS`);
  }
  const threshold = 10 ** (thresholdDbfs / 20);
  const onset = type === 'soft' ? threshold * 0.5 : threshold;
  let affectedSampleCount = 0;
  const clip = (input: Float32Array) => input.map(sample => {
    const magnitude = Math.abs(sample);
    if (magnitude <= onset) return sample;
    affectedSampleCount++;
    if (type === 'hard') return Math.sign(sample) * threshold;
    // Quadratic knee with unit slope at T/2 and zero slope at 3T/2.
    const distance = Math.max(0, 1.5 - magnitude / threshold);
    return Math.sign(sample) * threshold * (1 - distance ** 2 / 2);
  });
  const channels = [clip(audio.channels[0]), clip(audio.channels[1])] as const;
  return { audio: affectedSampleCount === 0 ? audio : { sampleRate: audio.sampleRate, channels }, affectedSampleCount };
}
