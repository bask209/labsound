import { DAILY_KEY, type PracticeRun } from '../../lib/engagement/practice';
import { BANDS, DURATIONS, type Band, utcDate } from './daily-day';
import { ramp } from '../../lib/state/synth';

export * from './daily-day';
const DAY_MS = 86_400_000;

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

function mixExcerpt(channels: Float32Array[], sampleRate: number) {
  const length = Math.min(channels[0].length, DURATIONS[3] * sampleRate);
  const audio = new Float32Array(length);
  for (const channel of channels) {
    for (let i = 0; i < length; i++) audio[i] += channel[i] / channels.length;
  }
  return audio;
}

/** The clue's peak limit: every excerpt, filtered or not, ends at this peak. */
function limitPeak(audio: Float32Array) {
  let peak = 0;
  for (const value of audio) peak = Math.max(peak, Math.abs(value));
  if (peak > 0) for (let i = 0; i < audio.length; i++) audio[i] *= 0.8 / peak;
  return audio;
}

/** The same excerpt with nothing taken out, for hearing the payoff after the result. */
export function fullExcerpt(channels: Float32Array[], sampleRate: number) {
  return limitPeak(mixExcerpt(channels, sampleRate));
}

/** A short, band-filtered excerpt from the library, normalized once across all four clues. */
export function filteredExcerpt(channels: Float32Array[], sampleRate: number, hz: number) {
  const audio = mixExcerpt(channels, sampleRate);
  const length = audio.length;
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
  return limitPeak(audio);
}

export function clueSamples(full: Float32Array, sampleRate: number, attempt: number) {
  return ramp(full.slice(0, Math.round(DURATIONS[attempt] * sampleRate)), sampleRate, 25);
}
