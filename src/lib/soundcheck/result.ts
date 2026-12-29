/** What the answers of the speaker check add up to. Pure rules: no score, only which conclusions the answers allow. */
export type Place = 'left' | 'right' | 'middle' | 'none';
export type Sides = 'fine' | 'swapped' | 'mono' | 'onePlace' | 'leftSilent' | 'rightSilent' | 'silent' | 'unclear';
export type Polarity = 'fine' | 'reversed' | 'vanishes' | 'unsure';
export type Late = 'together' | 'late' | 'unsure';
export type Setup = 'headphones' | 'speakers' | 'device';
export interface Findings {
  setup: Setup;
  sides?: Sides;
  /** Missing when the sides step showed that it could not tell anything. */
  polarity?: Polarity;
  /** Last tone heard, in Hz. Null: none of them. */
  bass?: number | null;
  treble?: number | null;
  /** The highest tone this output could carry. */
  trebleTop?: number;
  late?: Late;
  /** How far the visitor moved the flash until it met the click. */
  lateMs?: number;
}

/** `sentLeft`: where the sound of the left channel was heard, and the same for the right one. */
export function judgeSides(sentLeft: Place, sentRight: Place): Sides {
  if (sentLeft === 'none' && sentRight === 'none') return 'silent';
  if (sentLeft === 'none') return 'leftSilent';
  if (sentRight === 'none') return 'rightSilent';
  if (sentLeft === 'left' && sentRight === 'right') return 'fine';
  if (sentLeft === 'right' && sentRight === 'left') return 'swapped';
  if (sentLeft === 'middle' && sentRight === 'middle') return 'mono';
  return sentLeft === sentRight ? 'onePlace' : 'unclear';
}
/** With one side silent, two copies in and out of step sound alike, so that step is left out. */
export const canTellPolarity = (sides?: Sides) => sides !== 'leftSilent' && sides !== 'rightSilent' && sides !== 'silent';

export type PairAnswer = 'normal' | 'opposite' | 'one' | 'unsure';
/**
 * Picking the wrong one of two happens by chance half the time: only twice in a row counts. Null: ask once more.
 * A sound that vanished was erased by adding both sides only if the sides step also found them mixed into one.
 */
export function judgePolarity(answers: readonly PairAnswer[], sides?: Sides): Polarity | null {
  const last = answers[answers.length - 1];
  if (last === 'one') return sides === 'mono' || sides === 'onePlace' ? 'vanishes' : 'unsure';
  if (last === 'unsure') return 'unsure';
  if (answers.length === 1) return last === 'normal' ? 'fine' : null;
  return last === 'opposite' ? 'reversed' : 'unsure';
}

export type StereoUse = 'fine' | 'swapped' | 'reversed' | 'mono' | 'half' | 'unclear';
export function stereoUse({ sides, polarity }: Findings): StereoUse {
  if (sides === 'leftSilent' || sides === 'rightSilent') return 'half';
  if (sides === 'mono' || sides === 'onePlace') return 'mono';
  if (sides === 'swapped') return 'swapped';
  if (sides !== 'fine') return 'unclear';
  return polarity === 'reversed' ? 'reversed' : 'fine';
}
export type BassUse = 'deep' | 'some' | 'little';
export const bassUse = ({ bass }: Findings): BassUse => (!bass || bass > 120 ? 'little' : bass > 50 ? 'some' : 'deep');

/** The one thing to do next. Something to repair comes first; then what this setup is good for. */
export type Next = 'repair' | 'abx' | 'stereo' | 'tricks';
export function nextFor(f: Findings): Next {
  const stereo = stereoUse(f);
  if (stereo === 'swapped' || stereo === 'reversed' || stereo === 'half' || stereo === 'unclear') return 'repair';
  if (stereo === 'mono') return 'tricks';
  return f.setup === 'headphones' ? 'abx' : 'stereo';
}
