import type { AlignmentResult, DecodedAudio } from '../../contracts';
import type { FileAudio } from '../audio/decode';
import { rangeFrames } from '../audio/pcm';

export const EXCERPT_SECONDS = 30;
/** Extra audio decoded on each side, so an aligned pair can still fill the excerpt when one file starts late. */
export const EXCERPT_MARGIN_SECONDS = 2;

/** Seconds on the first file's timeline. */
export interface Excerpt { startSeconds: number; seconds: number }

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

function part(audio: DecodedAudio, start: number, end: number): DecodedAudio {
  const { sourceId, sampleRate, channels, bitsPerSample, channelMask, float } = audio;
  return {
    sourceId, sampleRate, channels, bitsPerSample, channelMask, frames: end - start,
    float: float.map((channel) => channel.subarray(start, end)),
  };
}

/**
 * Cut the same moment from two aligned recordings. The cut is decided once, on the reference timeline, and applied to
 * the candidate through the whole-sample lag, so comparing the two parts trims them to one identical interval.
 * With different sample rates the candidate starts on a sample that both clocks share, plus room for the resampler,
 * and the returned alignment carries that offset. No samples are copied.
 */
export function cutAlignedPair(
  ref: DecodedAudio, cand: DecodedAudio, alignment: AlignmentResult, { startSeconds, seconds }: Excerpt,
): { ref: DecodedAudio; cand: DecodedAudio; alignment: AlignmentResult; excerpt: Excerpt } {
  const rate = ref.sampleRate, lag = Math.round(alignment.fineLag);
  const divisor = gcd(rate, cand.sampleRate);
  const refStep = rate / divisor, candStep = cand.sampleRate / divisor;
  const candFrames = Math.floor(cand.frames * rate / cand.sampleRate);
  const first = Math.max(0, -lag), last = Math.min(ref.frames, candFrames - lag);
  const length = Math.max(0, Math.min(last - first, Math.round(seconds * rate)));
  const start = Math.max(first, Math.min(last - length, Math.round(startSeconds * rate)));

  const resampled = refStep !== candStep;
  const pad = resampled ? Math.ceil(4096 / Math.min(refStep, candStep)) : 0;
  const block = Math.max(0, Math.floor((start + lag) / refStep) - pad);
  const blockEnd = Math.ceil((start + lag + length) / refStep) + pad;
  const offset = start + lag - block * refStep;
  return {
    ref: part(ref, start, start + length),
    cand: part(cand, block * candStep, Math.min(cand.frames, blockEnd * candStep)),
    alignment: {
      ...alignment, coarseLag: offset, fineLag: offset + (alignment.fineLag - lag),
      overlap: { start: 0, end: length, sampleRate: rate },
    },
    excerpt: { startSeconds: start / rate, seconds: length / rate },
  };
}

/**
 * The same stretch of two whole files, wide enough to line them up before cutting the excerpt. Both start at the same
 * second, so an offset measured between the parts is also the offset between the files. No samples are copied.
 */
export function excerptWindows(a: FileAudio, b: FileAudio, { startSeconds, seconds }: Excerpt): [FileAudio, FileAudio] {
  const window = seconds + 2 * EXCERPT_MARGIN_SECONDS;
  const shared = Math.min(a.frames / a.sampleRate, b.frames / b.sampleRate);
  const start = Math.max(0, Math.min(startSeconds - (a.excerpt?.startSeconds ?? 0) - EXCERPT_MARGIN_SECONDS, shared - window));
  const view = (audio: FileAudio): FileAudio => {
    const { start: from, frames } = rangeFrames({ startSeconds: start, seconds: window }, audio.frames, audio.sampleRate);
    if (frames === audio.frames) return audio;
    const { int: _, ...rest } = audio;
    return {
      ...rest, frames, float: audio.float.map((channel) => channel.subarray(from, from + frames)),
      excerpt: {
        startSeconds: (audio.excerpt?.startSeconds ?? 0) + from / audio.sampleRate,
        totalSeconds: audio.excerpt?.totalSeconds ?? audio.frames / audio.sampleRate,
      },
    };
  };
  return [view(a), view(b)];
}

/**
 * The shared part of two aligned recordings for listening, each with the second of its file where it starts.
 * With different sample rates the start of the second one is rounded to its nearest sample. No samples are copied.
 */
export function listeningPair(
  ref: DecodedAudio, cand: DecodedAudio, alignment: AlignmentResult, range?: Excerpt | null,
): [{ audio: DecodedAudio; offsetSec: number }, { audio: DecodedAudio; offsetSec: number }] | null {
  const rate = ref.sampleRate, ratio = cand.sampleRate / rate, lag = Math.round(alignment.fineLag);
  const first = Math.max(0, -lag, range ? Math.round(range.startSeconds * rate) : 0);
  const last = Math.min(ref.frames, Math.floor(cand.frames / ratio) - lag, range ? first + Math.round(range.seconds * rate) : Infinity);
  if (last - first < rate / 10) return null;
  const from = Math.round((first + lag) * ratio), to = Math.min(cand.frames, from + Math.floor((last - first) * ratio));
  return [{ audio: part(ref, first, last), offsetSec: first / rate }, { audio: part(cand, from, to), offsetSec: from / cand.sampleRate }];
}

/** m:ss or plain seconds; null when it is not a time. */
export function parseStart(value: string): number | null {
  const match = /^\s*(?:(\d+)\s*:\s*)?(\d+(?:[.,]\d+)?)\s*$/.exec(value);
  if (!match) return null;
  const seconds = Number(match[2].replace(',', '.'));
  if (match[1] !== undefined && seconds >= 60) return null;
  return Number(match[1] ?? 0) * 60 + seconds;
}

export function formatStart(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
