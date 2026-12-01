import type { LoudnessReport, ProcessingRecord } from '../../contracts/index.ts';
import { measureLoudness } from '../loudness/bs1770.ts';
import { validateStereo, type StereoAudio } from './audio.ts';
import { applyClipper, type ClipperOptions } from './clipper.ts';
import { applyCompressor, DEFAULT_RMS_WINDOW_MS, type CompressorOptions } from './compressor.ts';
import { applyEq, type BiquadOptions } from './eq.ts';
import { limitTruePeak, DEFAULT_LOOK_AHEAD_MS, DEFAULT_RELEASE_MS, type TruePeakLimiterOptions } from './limiter.ts';

export type { StereoAudio } from './audio.ts';
export { applyClipper, type ClipperOptions, type ClipperResult } from './clipper.ts';
export { applyCompressor, type CompressorOptions } from './compressor.ts';
export { applyEq, designBiquad, type BiquadCoefficients, type BiquadOptions } from './eq.ts';
export { limitTruePeak, type TruePeakLimiterOptions, type TruePeakLimiterResult } from './limiter.ts';

export type MasteringStage = { bypass?: boolean } & (
  | { kind: 'gain'; options: { gainDb: number } }
  | { kind: 'eq'; options: BiquadOptions }
  | { kind: 'compressor'; options: CompressorOptions }
  | { kind: 'limiter'; options: TruePeakLimiterOptions }
  | { kind: 'clipper'; options: ClipperOptions }
);

export interface GainStagingMeasurement extends LoudnessReport {
  /** True peak minus integrated loudness, in dB. */
  plrDb: number | null;
  /** Count of sample magnitudes strictly above full scale, across both channels. */
  clippedSampleCount: number;
}

export interface MasteringResult {
  audio: StereoAudio;
  records: ProcessingRecord[];
  gainStaging: { input: GainStagingMeasurement; output: GainStagingMeasurement };
}

export function applyGain(audio: StereoAudio, gainDb: number): StereoAudio {
  validateStereo(audio);
  const gain = 10 ** (gainDb / 20);
  if (!Number.isFinite(gain) || gain === 0) throw new RangeError('Linear gain must be finite and positive');
  if (gainDb === 0) return audio;
  const scale = (channel: Float32Array) => channel.map(sample => {
    const scaled = Math.fround(sample * gain);
    if (!Number.isFinite(scaled)) throw new RangeError('Gain exceeds the Float32 sample range');
    return scaled;
  });
  return { sampleRate: audio.sampleRate, channels: [scale(audio.channels[0]), scale(audio.channels[1])] };
}

export function measureGainStaging(audio: StereoAudio): GainStagingMeasurement {
  validateStereo(audio);
  let clippedSampleCount = 0;
  for (const channel of audio.channels) {
    for (const sample of channel) {
      if (!Number.isFinite(sample)) throw new RangeError('Gain staging requires finite PCM samples');
      if (Math.abs(sample) > 1) clippedSampleCount++;
    }
  }
  const report = measureLoudness([...audio.channels], audio.sampleRate);
  const plrDb = report.integratedLufs === null ? null : report.truePeakDbtp - report.integratedLufs;
  return { ...report, plrDb, clippedSampleCount };
}

/** Render an ordered experimental chain without changing the source PCM. */
export function master(chain: readonly MasteringStage[], audio: StereoAudio): MasteringResult {
  const input = measureGainStaging(audio);
  let output = audio;
  const records: ProcessingRecord[] = [];
  for (const { bypass, kind, options } of chain) {
    if (bypass) continue;
    let params: ProcessingRecord['params'];
    switch (kind) {
      case 'gain':
        output = applyGain(output, options.gainDb);
        params = { gainDb: options.gainDb };
        break;
      case 'eq': {
        output = applyEq(output, options);
        const { type, frequencyHz, gainDb } = options;
        params = options.type === 'peaking'
          ? { type, frequencyHz, gainDb, q: options.q ?? 1 }
          : { type, frequencyHz, gainDb, slope: options.slope ?? 1 };
        break;
      }
      case 'compressor': {
        output = applyCompressor(output, options);
        const { detector, thresholdDb, ratio, kneeDb, attackMs, releaseMs, makeupDb } = options;
        params = { detector, thresholdDb, ratio, kneeDb, attackMs, releaseMs, makeupDb };
        if (detector === 'rms') params.rmsWindowMs = options.rmsWindowMs ?? DEFAULT_RMS_WINDOW_MS;
        break;
      }
      case 'limiter': {
        const { audio, lookAheadFrames, postAttenuationDb } = limitTruePeak(output, options);
        const { ceilingDbtp, lookAheadMs = DEFAULT_LOOK_AHEAD_MS, releaseMs = DEFAULT_RELEASE_MS } = options;
        output = audio;
        params = { ceilingDbtp, lookAheadMs, releaseMs, lookAheadFrames, postAttenuationDb };
        break;
      }
      case 'clipper': {
        const clipped = applyClipper(output, options);
        output = clipped.audio;
        const { type, thresholdDbfs } = options;
        params = { type, thresholdDbfs, affectedSampleCount: clipped.affectedSampleCount };
        break;
      }
    }
    records.push({
      kind: kind === 'gain' ? 'gain' : 'effect',
      params,
      method: `labsound.mastering.${kind}@1`,
      appliedTo: 'both',
      mode: 'experimental',
    });
  }
  return {
    audio: output,
    records,
    gainStaging: { input, output: output === audio ? input : measureGainStaging(output) },
  };
}
