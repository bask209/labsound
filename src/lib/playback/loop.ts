import type { DecodedAudio } from '../../contracts';
import type { PlaybackEngine } from './engine';

/** Repeat a short excerpt, smoothed at the seam. Every loaded side has to reach the end of the loop. */
export function loopExcerpt(engine: PlaybackEngine, sides: Pick<DecodedAudio, 'frames' | 'sampleRate'>[]): void {
  const rate = engine.diagnostics().contextRate.value!;
  const end = Math.min(...sides.map(({ frames, sampleRate }) => Math.floor(frames * rate / sampleRate)));
  engine.setLoop({ start: 0, end, sampleRate: rate }, 'click-reduced');
}
