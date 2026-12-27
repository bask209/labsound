/**
 * Practice results of the casual games (engagement program, 2026-12-16). These are NOT formal
 * listening tests and are never mixed with ABX results. Stored only on this device, in
 * localStorage under `labsound.practice`, version 1, newest first, at most 200 runs:
 *   { v: 1, runs: [{ game, score, total, at, level? }] }
 * No audio, file names or answers per trial are stored. Delete all results and clearPractice() remove it.
 */
export const PRACTICE_KEY = 'labsound.practice';
/** Today's unfinished Sound of the Day tries (see games/daily-puzzle.ts); removed with the practice results. */
export const DAILY_KEY = 'labsound.daily';
export const PRACTICE_EVENT = 'labsound:practice';
export const PRACTICE_MAX = 200;

export interface PracticeRun {
  /** Game id, e.g. 'spot', 'codec', 'pitch', 'memory', 'volume', 'stereo', 'beyondcd', 'detective', 'daily'. */
  game: string;
  score: number;
  total: number;
  at: string;
  /** Optional difficulty or variant label id (short, no personal data). */
  level?: string;
}

const okId = (s: unknown, max = 40): s is string => typeof s === 'string' && s.length > 0 && s.length <= max && /^[a-z0-9._-]+$/i.test(s);
const okRun = (r: any): r is PracticeRun => !!r && okId(r.game) && Number.isInteger(r.total) && r.total > 0 && r.total <= 1000 &&
  Number.isInteger(r.score) && r.score >= 0 && r.score <= r.total && typeof r.at === 'string' && Number.isFinite(Date.parse(r.at)) &&
  (r.level === undefined || okId(r.level));

export function listPractice(): PracticeRun[] {
  try {
    const d = JSON.parse(localStorage.getItem(PRACTICE_KEY) ?? 'null');
    if (!d || d.v !== 1 || !Array.isArray(d.runs)) return [];
    return d.runs.filter(okRun).slice(0, PRACTICE_MAX).map(({ game, score, total, at, level }: PracticeRun) => ({ game, score, total, at, ...(level && { level }) }));
  } catch { return []; }
}

/** Best run for a game (highest score ratio, then most recent), optionally for one level. */
export function bestFor(game: string, level?: string, runs = listPractice()): PracticeRun | null {
  let best: PracticeRun | null = null;
  for (const r of runs) {
    if (r.game !== game || (level !== undefined && r.level !== level)) continue;
    if (!best || r.score / r.total > best.score / best.total) best = r;
  }
  return best;
}

/** Save a finished practice set. Reports whether it beat the previous best (same game and level). */
export function recordPractice(run: Omit<PracticeRun, 'at'> & { at?: string }): { saved: boolean; newBest: boolean; previousBest: PracticeRun | null } {
  const full: PracticeRun = { ...run, at: run.at ?? new Date().toISOString() };
  if (!okRun(full)) return { saved: false, newBest: false, previousBest: null };
  const runs = listPractice();
  const previousBest = bestFor(full.game, full.level, runs);
  const newBest = !!previousBest && full.score / full.total > previousBest.score / previousBest.total;
  let saved = true;
  try { localStorage.setItem(PRACTICE_KEY, JSON.stringify({ v: 1, runs: [full, ...runs].slice(0, PRACTICE_MAX) })); } catch { saved = false; }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PRACTICE_EVENT));
  return { saved, newBest, previousBest };
}

/** An unfinished Sound of the Day is stored data too, so it must be deletable. */
export function hasDailyTries(): boolean {
  try { return localStorage.getItem(DAILY_KEY) !== null; } catch { return false; }
}

export function clearPractice(): void {
  try { localStorage.removeItem(PRACTICE_KEY); localStorage.removeItem(DAILY_KEY); } catch { /* ignore */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PRACTICE_EVENT));
}
