/**
 * What the upper band edge can and cannot say in Codec Detective. A case has one named answer only if exactly one
 * offered suspect fits the measured edges; if several fit, "insufficient evidence" is the answer.
 */
import { shuffle } from './random';

/** Where our own encodes of full-range recordings end, in kHz (measured with averageSpectrum + bandEdge, 60 dB down). */
export const CUTS: Record<string, [number, number]> = {
  'mp3-128': [15.5, 17],
  'aac-128': [17.5, 19],
  'vorbis-q3': [17.2, 18.5],
  'mp3-320': [20, 21],
  'opus-64': [20, 21],
};
export const SUSPECTS = ['flac', ...Object.keys(CUTS)];
/** Codecs that share their cutoff with another suspect: the edge cannot tell these pairs apart. */
export const TWINS = ['aac-128', 'vorbis-q3', 'mp3-320', 'opus-64'];
/**
 * Recordings that reach beyond every cutoff above. Quieter ones (piano, choir) are not dealt: their 60 dB edge stays
 * put while the chart still shows the codec cutting the noise floor, so the readout and the picture would disagree.
 */
export const FULL_RANGE = ['brushed-cymbals', 'plucked-guitar', 'synth-pulse', 'castanets-transients', 'jazz-trio'];
/** Its master ends near 20.5 kHz: enough for a clear case, too close to the highest cutoffs for a pair. */
export const NEARLY_FULL = 'jazz-revolution-void';

const tenth = (khz: number) => Math.round(khz * 10) / 10;

/** Could this suspect leave the mystery's edge, given the master's? Edges in kHz, compared as shown (one decimal). */
export function fits(suspect: string, mystery: number, master: number): boolean {
  const e = tenth(mystery), cut = CUTS[suspect];
  return cut ? e >= cut[0] && e <= cut[1] : Math.abs(e - tenth(master)) <= 0.5;
}

/** Three suspects including the real one: only it fits (clear), or it and one other do. Null if this evidence cannot do it. */
export function dealSuspects(codec: string, mystery: number, master: number, clear: boolean): string[] | null {
  if (!fits(codec, mystery, master)) return null;
  const others = shuffle(SUSPECTS.filter((id) => id !== codec));
  const like = others.filter((id) => fits(id, mystery, master)), unlike = others.filter((id) => !fits(id, mystery, master));
  const chosen = clear ? unlike.slice(0, 2) : [...like.slice(0, 1), ...unlike.slice(0, 1)];
  return chosen.length === 2 ? shuffle([codec, ...chosen]) : null;
}

/** Five cases in random order: three or four clear ones, and one or two that cannot be decided. */
export function dealKinds(): boolean[] {
  return shuffle([true, true, true, false, shuffle([true, false])[0]]);
}
