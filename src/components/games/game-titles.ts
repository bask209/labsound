import type { Locale } from '../../contracts';
import { translate } from '../../lib/i18n';

/** Practice-game ids and the i18n keys of the titles the games hub shows for them (one source for hub-style names). */
export const GAME_TITLE_KEYS: Record<string, string> = {
  daily: 'engGames.dailyTitle',
  spot: 'spot.title',
  pitch: 'games.pitchTitle',
  codec: 'games.codecTitle',
  memory: 'games.memoryTitle',
  volume: 'volume.title',
  stereo: 'sdet.title',
  beyondcd: 'bcd.title',
  detective: 'cdet.title',
};

/** The real game title, as on the hub. Unknown ids (old or hand-edited data) fall back to the id itself. */
export function gameTitle(locale: Locale, id: string): string {
  const key = GAME_TITLE_KEYS[id];
  return key ? translate(locale, key) : id;
}
