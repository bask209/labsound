import { GAMES } from '../../lib/games-meta';
import { listPractice } from '../../lib/engagement/practice';

/** The next hub game with no finished set on this device; when all are played, simply the next in the hub. */
export function nextGame(current: string, runs = listPractice()) {
  const at = GAMES.findIndex((game) => game.key === current);
  const order = [...GAMES.slice(at + 1), ...GAMES.slice(0, Math.max(0, at))];
  return order.find((game) => !runs.some((run) => run.game === game.key)) ?? order[0];
}
