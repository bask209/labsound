import { DAILY_KEY, type PracticeRun } from '../../lib/engagement/practice';
import { ramp } from '../../lib/state/synth';

export const DURATIONS = [0.5, 1, 2, 4] as const;
export const BANDS = [
  { id: 'bass', hz: 150 },
  { id: 'lowMid', hz: 420 },
  { id: 'mid', hz: 1100 },
  { id: 'highMid', hz: 3000 },
  { id: 'treble', hz: 7200 },
] as const;
export type Band = typeof BANDS[number]['id'];
const CLIPS = ['castanets-transients', 'brushed-cymbals', 'plucked-guitar', 'piano-nocturne'] as const;
const DAY_MS = 86_400_000;

/** The visitor's own calendar day: a new puzzle at their midnight, the same one for everyone on that date. */
export function localDate(date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Calendar arithmetic on YYYY-MM-DD values, free of daylight-saving jumps. */
export function utcDate(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function puzzleFor(day: string) {
  // Hash the calendar date, using a fixed catalogue so locale and device don't affect the puzzle.
  let seed = 2166136261;
  for (const char of day) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  const index = seed >>> 0;
  return { band: BANDS[index % BANDS.length], clip: CLIPS[Math.floor(index / BANDS.length) % CLIPS.length] };
}

/** Wrong tries of an unfinished puzzle, so a reload resumes at the same try. Anything unexpected counts as no tries. */
export function readTries(day: string): Band[] {
  try {
    const saved = JSON.parse(localStorage.getItem(DAILY_KEY) ?? 'null');
    if (saved?.v !== 1 || saved.day !== day || !Array.isArray(saved.tries)) return [];
    const wrong = BANDS.map(({ id }) => id).filter((id) => id !== puzzleFor(day).band.id);
    const tries: Band[] = saved.tries;
    const valid = tries.length < DURATIONS.length && new Set(tries).size === tries.length && tries.every((id) => wrong.includes(id));
    return valid ? [...tries] : [];
  } catch { return []; }
}

/** One day at a time; a finished puzzle lives in the practice results, so its tries are dropped. */
export function saveTries(day: string, tries: Band[]): void {
  try {
    if (tries.length) localStorage.setItem(DAILY_KEY, JSON.stringify({ v: 1, day, tries }));
    else localStorage.removeItem(DAILY_KEY);
  } catch { /* storage blocked or full: the puzzle still works for this visit */ }
}

export function archiveDays(today: string, runs: PracticeRun[]): string[] {
  const midnight = Date.parse(today);
  const recent = Array.from({ length: 7 }, (_, i) => utcDate(new Date(midnight - (i + 1) * DAY_MS)));
  const played = runs.flatMap(({ game, level }) =>
    game === 'daily' && level && /^\d{4}-\d{2}-\d{2}$/.test(level) && level < today ? [level] : []);
  return [...new Set([...recent, ...played])].sort().reverse();
}

export function resultGrid(score: number): string {
  return DURATIONS.map((_, i) => {
    const correctAt = DURATIONS.length - score;
    return i < correctAt ? '🟥' : i === correctAt ? '🟩' : '⬜';
  }).join('');
}

/** A short, band-filtered excerpt from the library, normalized once across all four clues. */
export function filteredExcerpt(channels: Float32Array[], sampleRate: number, hz: number) {
  const length = Math.min(channels[0].length, DURATIONS[3] * sampleRate);
  const audio = new Float32Array(length);
  for (const channel of channels) {
    for (let i = 0; i < length; i++) audio[i] += channel[i] / channels.length;
  }
  // Two cascaded constant-peak-gain bandpass sections isolate the clue's audible register.
  const omega = 2 * Math.PI * hz / sampleRate;
  const alpha = Math.sin(omega) / (2 * 1.3);
  const b = alpha / (1 + alpha);
  const a1 = -2 * Math.cos(omega) / (1 + alpha);
  const a2 = (1 - alpha) / (1 + alpha);
  for (let section = 0; section < 2; section++) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < length; i++) {
      const x = audio[i];
      const y = b * (x - x2) - a1 * y1 - a2 * y2;
      audio[i] = y;
      x2 = x1; x1 = x;
      y2 = y1; y1 = y;
    }
  }
  let peak = 0;
  for (const value of audio) peak = Math.max(peak, Math.abs(value));
  if (peak > 0) for (let i = 0; i < audio.length; i++) audio[i] *= 0.8 / peak;
  return audio;
}

export function clueSamples(full: Float32Array, sampleRate: number, attempt: number) {
  return ramp(full.slice(0, Math.round(DURATIONS[attempt] * sampleRate)), sampleRate, 25);
}
