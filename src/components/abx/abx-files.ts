import { LabSoundError, type AlignmentResult, type DecodedAudio } from '../../contracts';
import type { FileAudio } from '../../lib/audio/decode';
import type { Comparison } from '../../lib/compare/pipeline';
import { blindTestBytes } from '../../lib/compare/estimate';
import { cutAlignedPair, EXCERPT_MARGIN_SECONDS, EXCERPT_SECONDS, type Excerpt } from '../../lib/compare/excerpt';
import { estimateDecodeBytes, requireBudget } from '../../lib/memory/budget';
import type { AnalysisClient } from '../../lib/worker-client';

export interface PrepareOptions {
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
  /** Seconds on the first file's own timeline. */
  excerpt?: Excerpt | null;
}

export interface PreparedPair { comparison: Comparison; excerpt: Excerpt | null }

/** Compare two aligned files whole, or only at the excerpt, cut from both at the same aligned moment. */
export async function compareAligned(
  client: Pick<AnalysisClient, 'compare'>, reference: FileAudio, candidate: FileAudio, alignment: AlignmentResult,
  workspaceBytes: number, { signal, onProgress, excerpt }: PrepareOptions = {},
): Promise<PreparedPair> {
  const offset = reference.excerpt?.startSeconds ?? 0;
  const cut = excerpt && cutAlignedPair(reference, candidate, alignment, { ...excerpt, startSeconds: excerpt.startSeconds - offset });
  const comparison = await client.compare(cut?.ref ?? reference, cut?.cand ?? candidate, {
    workspaceBytes, prealigned: cut?.alignment ?? alignment, signal, onProgress,
  });
  const part = cut?.excerpt ?? (reference.excerpt && { startSeconds: 0, seconds: reference.frames / reference.sampleRate });
  // Whole microseconds, so a resumed run compares equal to the stored one.
  return { comparison, excerpt: part ? { startSeconds: Math.round((offset + part.startSeconds) * 1e6) / 1e6, seconds: part.seconds } : null };
}

/** Align the visitor's two files, then compare them. */
export async function prepareStandaloneComparison(
  client: Pick<AnalysisClient, 'matching' | 'compare'>, reference: FileAudio, candidate: FileAudio,
  workspaceBytes: number, options: PrepareOptions = {},
): Promise<PreparedPair> {
  const { signal, onProgress } = options;
  const match = await client.matching(reference, candidate, {
    workspaceBytes, signal, onProgress: (fraction) => onProgress?.(0.4 * fraction),
  });
  if (match.condition !== 'stable') throw new LabSoundError('E_ALIGNMENT_UNCERTAIN');
  return compareAligned(client, reference, candidate, match.alignment, workspaceBytes, {
    ...options, onProgress: (fraction) => onProgress?.(0.4 + 0.6 * fraction),
  });
}

/** Refuse a pair that cannot fit before spending time on it. */
export function admitBlindTest(reference: DecodedAudio, candidate: DecodedAudio, playbackRate: number, workspaceBytes: number, excerpt?: Excerpt | null): void {
  const bound = (audio: DecodedAudio) => excerpt
    ? { ...audio, frames: Math.min(audio.frames, Math.ceil((excerpt.seconds + 2 * EXCERPT_MARGIN_SECONDS) * audio.sampleRate)) } : audio;
  requireBudget(workspaceBytes + blindTestBytes(bound(reference), bound(candidate), playbackRate));
}

/** Admit rereading both files in picker order before offering a recovery that needs to release whole PCM. */
export function admitRereadExcerpt(inputs: [FileAudio, FileAudio], playbackRate: number, workspaceBytes: number): void {
  const seconds = EXCERPT_SECONDS + 2 * EXCERPT_MARGIN_SECONDS;
  const limited = inputs.map(audio => ({ ...audio, frames: Math.min(audio.frames, seconds * audio.sampleRate) }));
  for (const audio of limited) {
    const descriptor = audio.descriptor;
    const ranged = ['wav', 'rf64', 'aiff', 'flac'].includes(descriptor.container);
    const durationSeconds = ranged ? audio.frames / audio.sampleRate : descriptor.durationSeconds;
    requireBudget(estimateDecodeBytes({ ...descriptor, durationSeconds, workspaceBytes }));
    workspaceBytes += audio.frames * audio.channels * Float32Array.BYTES_PER_ELEMENT;
  }
  admitBlindTest(limited[0], limited[1], playbackRate, workspaceBytes);
}

export function retainedAbxPcmBytes(views: ArrayBufferView[]): number {
  const buffers = new Set(views.map(view => view.buffer));
  let bytes = 0;
  for (const buffer of buffers) bytes += buffer.byteLength;
  return bytes;
}

export async function decodeStandaloneFile(
  client: Pick<AnalysisClient, 'decode'>,
  file: Pick<File, 'size' | 'arrayBuffer'>,
  workspaceBytes: () => number,
  excerpt?: Excerpt | null,
): Promise<FileAudio> {
  const { decodeLocalFile } = await import('../../lib/audio/decode');
  const range = excerpt ? {
    startSeconds: excerpt.startSeconds - EXCERPT_MARGIN_SECONDS, seconds: excerpt.seconds + 2 * EXCERPT_MARGIN_SECONDS,
  } : undefined;
  const { int: _, ...audio } = await decodeLocalFile({
    size: file.size,
    arrayBuffer: () => {
      requireBudget(workspaceBytes() + file.size * 2);
      return file.arrayBuffer();
    },
  }, bytes => client.decode(bytes, { workspaceBytes: workspaceBytes(), ...(range && { range }) }));
  // The test plays and compares Float32 samples; the exact integers would only double the memory kept.
  return audio;
}

export function admitAbxPlayback(
  frames: number, channels: number, sourceRate: number, playbackRate: number, workspaceBytes: number,
): number {
  const slotBytes = Math.round(frames * (playbackRate / sourceRate)) * channels * Float32Array.BYTES_PER_ELEMENT;
  // The blind transport has four independent worklet slots: A, B and both hidden X assignments.
  requireBudget(workspaceBytes + 4 * slotBytes);
  return slotBytes;
}
