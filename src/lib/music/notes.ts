/**
 * Musical note names for frequencies. Pure, no DOM, no audio.
 *
 * Tuning: 12-tone equal temperament with A4 = 440 Hz (MIDI 69). Octave numbers follow scientific pitch
 * notation (C4 = middle C ≈ 261.63 Hz) in both languages: English uses letter names (A4, C♯5), Spanish uses
 * solfège (La4, Do♯5). Sharps only, written with the ♯ sign.
 *
 *   frequencyToNote(440)          → { name: 'A',  octave: 4, cents: 0,  exact: true,  midi: 69, noteHz: 440 }
 *   frequencyToNote(452, 'es')    → { name: 'La', octave: 4, cents: 47, exact: false, midi: 69, noteHz: 440 }
 *   describeFrequency(452, 'en')  → '452 Hz ≈ A4 +47 cents'
 *   describeFrequency(440, 'es')  → '440 Hz · La4'
 */
import type { Locale } from '../../contracts';
import { formatNumber, translate } from '../i18n';

export const A4_HZ = 440;
export const A4_MIDI = 69;
/** |cents| at or below this counts as "exactly that note" (±1 cent is far below what anyone can hear in a single tone). */
export const EXACT_CENTS = 1;

const NAMES: Record<Locale, readonly string[]> = {
  en: ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'],
  es: ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'],
};

export interface NoteInfo {
  /** Note name without octave, localized: 'A', 'C♯' (en) or 'La', 'Do♯' (es). */
  name: string;
  /** Scientific octave number (C4 = middle C). */
  octave: number;
  /** Signed deviation from the nearest note, in cents (1/100 semitone), range [−50, +50). Not rounded. */
  cents: number;
  /** True when |cents| ≤ EXACT_CENTS. */
  exact: boolean;
  /** MIDI number of the nearest note (A4 = 69). */
  midi: number;
  /** Exact 12-TET frequency of the nearest note, Hz. */
  noteHz: number;
}

/** 12-TET frequency of a (possibly fractional) MIDI note number. */
export function midiToFrequency(midi: number): number {
  return A4_HZ * Math.pow(2, (midi - A4_MIDI) / 12);
}

/** Fractional MIDI note number of a frequency (69 = A4 = 440 Hz). */
export function frequencyToMidi(hz: number): number {
  return A4_MIDI + 12 * Math.log2(hz / A4_HZ);
}

/** Nearest note to `hz` and how far off it is. Returns null for non-positive or non-finite input. */
export function frequencyToNote(hz: number, locale: Locale = 'en'): NoteInfo | null {
  if (!Number.isFinite(hz) || hz <= 0) return null;
  const m = frequencyToMidi(hz);
  const midi = Math.round(m);
  const cents = (m - midi) * 100;
  const pc = ((midi % 12) + 12) % 12;
  return { name: (NAMES[locale] ?? NAMES.en)[pc], octave: Math.floor(midi / 12) - 1, cents, exact: Math.abs(cents) <= EXACT_CENTS, midi, noteHz: midiToFrequency(midi) };
}

/** 'A4' / 'La4'. */
export function noteLabel(n: Pick<NoteInfo, 'name' | 'octave'>): string {
  return `${n.name}${n.octave}`;
}

/** Note part only: 'A4' when exact, otherwise '≈ A4 +47 cents' (localized, signed, rounded to whole cents). */
export function describeNote(hz: number, locale: Locale): string {
  const n = frequencyToNote(hz, locale);
  if (!n) return '';
  if (n.exact) return translate(locale, 'notes.exact', { note: noteLabel(n) });
  const c = Math.round(n.cents);
  const sign = c > 0 ? '+' : '−';
  return translate(locale, 'notes.approx', { note: noteLabel(n), cents: `${sign}${formatNumber(Math.abs(c), locale)}`, count: Math.abs(c) });
}

/** Full readout: '440 Hz · A4' or '452 Hz ≈ A4 +47 cents'. `hz` is rounded to whole hertz for display only. */
export function describeFrequency(hz: number, locale: Locale): string {
  const n = describeNote(hz, locale);
  const f = `${formatNumber(Math.round(hz), locale)} Hz`;
  if (!n) return f;
  return frequencyToNote(hz)!.exact ? `${f} · ${n}` : `${f} ${n}`;
}
