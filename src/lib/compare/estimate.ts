import type { DecodedAudio } from '../../contracts';
import { alignmentScratchBytes } from '../alignment/recording';

type Source = Pick<DecodedAudio, 'sampleRate' | 'channels' | 'frames'>;

const pcmBytes = ({ frames, channels }: Source) => frames * channels * 4;

/** Peak bytes a comparison allocates beside its inputs, for a pair that is already aligned. */
export function alignedCompareBytes(ref: Source, cand: Source): number {
  const candFrames = Math.round(cand.frames * ref.sampleRate / cand.sampleRate);
  // One copy for the worker, the resampled candidate, then two gained copies and the residual.
  return pcmBytes(ref) + pcmBytes(cand) +
    (cand.sampleRate === ref.sampleRate ? 0 : candFrames * ref.channels * 4) +
    Math.min(ref.frames, candFrames) * ref.channels * 12;
}

/** Peak bytes of a comparison that first finds the alignment. */
export function comparisonBytes(ref: Source, cand: Source): number {
  return Math.max(alignmentScratchBytes({ ...ref, sourceId: '' }, { ...cand, sourceId: '' }), alignedCompareBytes(ref, cand));
}

/**
 * Peak bytes to prepare and play a blind test: the comparison, then two prepared versions next to the four transport
 * slots (A, B and both hidden X assignments).
 */
export function blindTestBytes(ref: Source, cand: Source, playbackRate: number): number {
  const frames = Math.min(ref.frames, Math.round(cand.frames * ref.sampleRate / cand.sampleRate));
  const slot = Math.round(frames * playbackRate / ref.sampleRate) * ref.channels * 4;
  return Math.max(comparisonBytes(ref, cand), Math.max(frames * ref.channels * 8, 2 * slot) + 4 * slot);
}
