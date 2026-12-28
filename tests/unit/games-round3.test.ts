import { describe, expect, it } from 'vitest';
import { codecOptions } from '../../src/components/games/Games';
import { dailyStatus, triesOf, puzzleFor } from '../../src/components/games/daily-day';
import { dailyBestLine, dailyLine } from '../../src/components/games/daily-lines';
import { fullExcerpt, filteredExcerpt } from '../../src/components/games/daily-puzzle';
import type { PracticeRun } from '../../src/lib/engagement/practice';

const run = (level: string, score: number): PracticeRun => ({ game: 'daily', level, score, total: 4, at: `${level}T12:00:00Z` });

describe('one scale for the daily result', () => {
  it('turns the stored score into tries and back into one sentence', () => {
    expect([4, 3, 2, 1, 0].map((score) => triesOf(score))).toEqual([1, 2, 3, 4, null]);
    expect(dailyLine('en', 3)).toBe('Solved in 2 of 4 tries');
    expect(dailyLine('en', 0)).toBe('Not solved this time');
    expect(dailyLine('es', 4)).toBe('Acertaste en 1 de 4 intentos');
    expect(dailyBestLine('en', 4)).toBe('Best: solved in 1 of 4 tries');
  });
  it('reads the card state from the visitor’s own date and counts days played', () => {
    const today = '2026-12-16';
    expect(dailyStatus([], today)).toMatchObject({ state: 'new', days: 0 });
    expect(dailyStatus([run(today, 3), run('2026-12-15', 0)], today)).toEqual({ state: 'solved', tries: 2, days: 2 });
    expect(dailyStatus([run(today, 0)], today)).toMatchObject({ state: 'failed' });
    expect(dailyStatus([run('2026-12-15', 4)], today)).toMatchObject({ state: 'new', days: 1 });
  });
});

describe('the full sound', () => {
  it('stays under the clue peak limit', () => {
    const channel = Float32Array.from({ length: 48000 * 5 }, (_, i) => 3 * Math.sin(i / 20));
    const full = fullExcerpt([channel], 48000), clue = filteredExcerpt([channel], 48000, puzzleFor('2026-12-16').band.hz);
    expect(Math.max(...full.map(Math.abs))).toBeCloseTo(0.8, 5);
    expect(Math.max(...clue.map(Math.abs))).toBeCloseTo(0.8, 5);
    expect(full.length).toBe(48000 * 4);
  });
});

describe('Guess the codec options', () => {
  it('never offers two options of the same audible tier', () => {
    const tier = (c: string) => (['mp3-128', 'opus-64'].includes(c) ? 0 : ['aac-128', 'vorbis-q3'].includes(c) ? 1 : 2);
    for (const answer of ['mp3-128', 'mp3-320', 'aac-128', 'opus-64', 'opus-128', 'vorbis-q3']) {
      for (let i = 0; i < 20; i++) {
        const options = codecOptions(answer);
        expect(options).toHaveLength(3);
        expect(options).toContain(answer);
        expect(new Set(options.map(tier)).size).toBe(3);
      }
    }
  });
});
