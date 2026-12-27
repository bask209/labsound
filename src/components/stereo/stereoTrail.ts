import type { DecodedAudio } from '../../contracts';
import { correlation, monoCompatibilityDb } from '../../lib/dsp/stereo';
import type { RoomPosition } from '../spatial/useRoomLoop';

export type StereoParams = { w: number; b: number; inv: boolean; mono: boolean };
export const TRAIL_SIZE = 1024;

export function processStereo(source: Pick<DecodedAudio, 'sampleRate' | 'frames' | 'float'>, p: StereoParams) {
  const left = new Float32Array(source.frames), right = new Float32Array(source.frames);
  const [inL, inR = inL] = source.float;
  const a = (1 + p.w) / 2, c = (1 - p.w) / 2, s = p.inv ? -1 : 1;
  const gainL = Math.min(1, 1 - p.b), gainR = Math.min(1, 1 + p.b);
  for (let i = 0; i < source.frames; i++) {
    const l = inL[i], r = inR[i];
    left[i] = gainL * (a * l + c * r);
    right[i] = s * gainR * (c * l + a * r);
  }
  const mono = monoCompatibilityDb(left, right);
  if (p.mono) for (let i = 0; i < source.frames; i++) left[i] = right[i] = (left[i] + right[i]) / 2;
  const audio: DecodedAudio = {
    sourceId: 'stereo-stage', sampleRate: source.sampleRate, frames: source.frames,
    channels: 2, float: [left, right], bitsPerSample: null,
  };
  return { audio, mono, corr: correlation(left, right) };
}

export function trailStart(audio: DecodedAudio, position?: Pick<RoomPosition, 'positionFrames' | 'contextRate'>) {
  const count = Math.min(audio.frames, TRAIL_SIZE);
  if (!position || !position.contextRate) return Math.max(0, Math.floor((audio.frames - count) / 2));
  const cursor = Math.round(position.positionFrames * audio.sampleRate / position.contextRate);
  return wrapFrame(cursor - count, audio.frames);
}

export const wrapFrame = (frame: number, frames: number) => ((frame % frames) + frames) % frames;

export function readSample(audio: DecodedAudio, frame: number) {
  const left = audio.float[0][frame], right = audio.float[1][frame];
  return { frame, sampleRate: audio.sampleRate, left, right, mid: (left + right) / 2, side: (left - right) / 2 };
}

export type StereoSample = ReturnType<typeof readSample>;

export function stereoCsv(audio: DecodedAudio, start: number) {
  const count = Math.min(audio.frames, TRAIL_SIZE);
  const rows = ['clip_frame,clip_time_seconds,offset_seconds,left,right,mid,side'];
  for (let i = 0; i < count; i++) {
    const { frame, sampleRate, left, right, mid, side } = readSample(audio, wrapFrame(start + i, audio.frames));
    rows.push(`${frame},${frame / sampleRate},${i / sampleRate},${left},${right},${mid},${side}`);
  }
  return rows.join('\n');
}
