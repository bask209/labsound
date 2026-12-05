import { LabSoundError, type AnalysisConfig, type SourceDescriptor } from '../../contracts';

const MIB = 2 ** 20;
const GIB = 2 ** 30;
const LOCAL_FILE_LIMIT = 512 * MIB; // Match the local input limit in audio/decode.ts.
const DEFAULT_BUDGET = 256 * MIB;

export type DecodeDescriptor = Pick<SourceDescriptor, 'durationSeconds' | 'sampleRate' | 'channels'> &
  Partial<Pick<SourceDescriptor, 'bitsPerSample' | 'byteLength' | 'codec'>> & { workspaceBytes?: number };

/** Estimate live typed-array bytes for decode with a retained caller input. */
export function estimateDecodeBytes(descriptor: DecodeDescriptor): number {
  const { durationSeconds, sampleRate, channels, codec, bitsPerSample, workspaceBytes = 0 } = descriptor;
  if (!Number.isFinite(durationSeconds) || durationSeconds < 0 || !Number.isSafeInteger(sampleRate) || sampleRate < 1 ||
      !Number.isSafeInteger(channels) || channels < 1 || !Number.isSafeInteger(workspaceBytes) || workspaceBytes < 0 ||
      (bitsPerSample != null && (!Number.isSafeInteger(bitsPerSample) || bitsPerSample < 1 || bitsPerSample > 64))) {
    return Infinity;
  }

  const dsd = codec === 'dsd';
  // The separate DSD file worker produces 88.2 kHz Float32 PCM from packed native bits.
  const frames = Math.ceil(durationSeconds * (dsd ? 88200 : sampleRate));
  const samples = frames * channels;
  const pcm = samples * 4;
  const sourceBytes = descriptor.byteLength ?? (dsd ? Math.ceil(durationSeconds * sampleRate / 8) * channels : 0);
  if (!Number.isSafeInteger(sourceBytes) || sourceBytes < 0) return Infinity;

  let total: number;
  if (dsd) {
    // Caller buffer, queued copy and worker clone, plus one decimation chunk and filter scratch.
    total = sourceBytes * 3 + pcm + Math.min(frames, 2 ** 22) * 4 + 16 * MIB;
  } else if (codec === 'pcm_float') {
    total = sourceBytes * 3 + pcm;
  } else if (codec === 'mp3' || codec === 'aac' || codec === 'opus' || codec === 'vorbis') {
    // Web Audio holds its AudioBuffer while copying to planar output, with room for priming/padding.
    total = sourceBytes * 2 + pcm + Math.max(sourceBytes, pcm + 8192 * channels * 8);
  } else {
    const integer = samples * 4;
    const hash = samples * Math.ceil((bitsPerSample ?? 32) / 8) * 2;
    const frameWorkspace = codec === 'pcm_int' ? 0 : integer + 65535 * channels * 8;
    total = sourceBytes * 2 + pcm + integer + Math.max(sourceBytes, hash, frameWorkspace);
  }
  total += workspaceBytes;
  return Number.isSafeInteger(total) ? total : Infinity;
}

type StftGeometry = Pick<AnalysisConfig, 'fftSize' | 'hopSize' | 'center'>;

/** Input and worker copy, frame-major Float32 dB, Float64 centres, and bounded FFT scratch. */
export function estimateStftBytes(inputFrames: number, { fftSize, hopSize, center }: StftGeometry): number {
  if (!Number.isSafeInteger(inputFrames) || inputFrames < 0 || !Number.isSafeInteger(hopSize) || hopSize < 1 ||
      !Number.isSafeInteger(fftSize) || fftSize < 1 || !Number.isInteger(Math.log2(fftSize))) return Infinity;
  const frames = Math.max(0, 1 + Math.floor((inputFrames - (center ? 0 : fftSize)) / hopSize));
  const bins = Math.floor(fftSize / 2) + 1;
  const bytes = inputFrames * 8 + frames * (bins * 4 + 8) + fftSize * 64;
  return Number.isSafeInteger(bytes) ? bytes : Infinity;
}

export interface DeviceBudget {
  bytes: number;
  source: 'reported' | 'default';
}

/** Reserve at most one eighth of reported memory and keep the local-file ceiling. */
export function deviceBudget(): DeviceBudget {
  const gib = (globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined)?.deviceMemory;
  if (typeof gib === 'number' && Number.isFinite(gib) && gib > 0) {
    return { bytes: Math.floor(Math.min(LOCAL_FILE_LIMIT, gib * GIB / 8)), source: 'reported' };
  }
  return { bytes: DEFAULT_BUDGET, source: 'default' };
}

export type Admission =
  | { status: 'ok'; reason: 'within-budget' }
  | { status: 'needs-excerpt'; reason: 'unknown-size' | 'device-budget' };

export function admit(estimate: number, budget = deviceBudget()): Admission {
  if (!Number.isSafeInteger(estimate) || estimate < 0) return { status: 'needs-excerpt', reason: 'unknown-size' };
  if (estimate > budget.bytes) return { status: 'needs-excerpt', reason: 'device-budget' };
  return { status: 'ok', reason: 'within-budget' };
}

export function requireBudget(bytes: number): void {
  if (admit(bytes).status !== 'ok') throw new LabSoundError('E_TOO_LARGE', { size: bytes });
}
