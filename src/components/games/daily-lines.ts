import type { Locale } from '../../contracts';
import { translate } from '../../lib/i18n';
import { DURATIONS, triesOf } from './daily-day';

/** "Solved in 2 of 4 tries" or "Not solved this time". Stored scores stay as they are (4 minus tries before the hit). */
export function dailyLine(locale: Locale, score: number, total = DURATIONS.length): string {
  const tries = triesOf(score, total);
  return translate(locale, tries ? 'engGames.dailyTries' : 'engGames.dailyFailed', { n: tries ?? 0, total });
}

/** The same result as a personal best: "Best: solved in 2 of 4 tries". */
export function dailyBestLine(locale: Locale, score: number, total = DURATIONS.length): string {
  const tries = triesOf(score, total);
  return translate(locale, tries ? 'engGames.dailyBest' : 'engGames.dailyBestNone', { n: tries ?? 0, total });
}
