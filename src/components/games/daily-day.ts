import { DAILY_KEY, listPractice, type PracticeRun } from '../../lib/engagement/practice';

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

/** Tries used, 1 to 4, or null when the puzzle was not solved. One scale for every place a result is shown. */
export function triesOf(score: number, total = DURATIONS.length): number | null {
  return score > 0 ? total - score + 1 : null;
}

/** What the daily card shows: a chip for today (local date) and how many days have been played. Local storage only. */
export function dailyStatus(runs: PracticeRun[] = listPractice(), day = localDate()) {
  const mine = runs.filter((run) => run.game === 'daily' && run.level && run.total === DURATIONS.length);
  const done = mine.find((run) => run.level === day);
  const open = done ? [] : readTries(day);
  return {
    state: done ? (done.score > 0 ? 'solved' : 'failed') : open.length ? 'open' : 'new',
    tries: done ? triesOf(done.score) ?? 0 : open.length + 1,
    days: new Set(mine.map((run) => run.level)).size,
  } as const;
}

