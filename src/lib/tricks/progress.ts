/**
 * Which ear tricks were opened on this device: localStorage `labsound.tricks`, { v: 1, seen: [trick ids] }.
 * No answers are kept. Removed by Delete all results.
 */
import { TRICKS, type TrickId } from './sounds';

export const TRICKS_KEY = 'labsound.tricks';
export function seenTricks(): TrickId[] {
  try {
    const data = JSON.parse(localStorage.getItem(TRICKS_KEY) ?? 'null');
    return data?.v === 1 && Array.isArray(data.seen) ? TRICKS.filter((id) => data.seen.includes(id)) : [];
  } catch { return []; }
}
export function noteTrick(id: TrickId): TrickId[] {
  const seen = new Set([...seenTricks(), id]), list = TRICKS.filter((x) => seen.has(x));
  try { localStorage.setItem(TRICKS_KEY, JSON.stringify({ v: 1, seen: list })); } catch { /* not kept; the deck still works */ }
  return list;
}
export function clearTricks(): void {
  try { localStorage.removeItem(TRICKS_KEY); } catch { /* ignore */ }
}
