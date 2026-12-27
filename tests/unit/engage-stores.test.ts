import { beforeEach, describe, expect, it, vi } from 'vitest';

// Minimal localStorage and window for the two on-device stores (node environment).
class MemStorage { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, String(v)); } removeItem(k: string) { this.m.delete(k); } }
beforeEach(() => {
  vi.stubGlobal('localStorage', new MemStorage());
  vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage }));
  vi.stubGlobal('CustomEvent', class extends Event { detail: unknown; constructor(t: string, i?: { detail?: unknown }) { super(t); this.detail = i?.detail; } });
});

describe('museum passport (progress)', async () => {
  const P = await import('../../src/lib/engagement/progress');
  it('stamps a room once, counts stamps and finds the next room in museum order', () => {
    expect(P.stampCount()).toBe(0);
    expect(P.nextUnstamped()).toBe('exhibit.waves');
    expect(P.stampRoom('exhibit.waves', new Date('2026-12-16T10:00:00Z'))).toBe(true);
    expect(P.stampRoom('exhibit.waves')).toBe(false);
    expect(P.stampCount()).toBe(1);
    expect(P.nextUnstamped()).toBe('exhibit.fourier');
    P.noteVisit('exhibit.fourier', new Date('2026-12-16T10:05:00Z'));
    expect(P.getProgress().last).toEqual({ id: 'exhibit.fourier', at: '2026-12-16T10:05:00.000Z' });
    P.clearProgress();
    expect(P.stampCount()).toBe(0);
  });
  it('suggests the next unstamped room after the current one, then wraps, never backwards first', () => {
    for (const id of ['exhibit.dsd', 'exhibit.loudness'] as const) P.stampRoom(id);
    expect(P.nextUnstampedAfter('exhibit.dsd')).toBe('exhibit.perception');
    P.stampRoom('exhibit.hardware');
    expect(P.nextUnstampedAfter('exhibit.hardware')).toBe('exhibit.waves');
    expect(P.nextUnstampedAfter('exhibit.waves', undefined, ['exhibit.waves', 'exhibit.dsd'])).toBe('exhibit.waves');
    expect(P.nextUnstampedAfter('exhibit.dsd', undefined, ['exhibit.dsd', 'exhibit.loudness'])).toBeNull();
  });
  it('ignores malformed or foreign data instead of trusting it', () => {
    localStorage.setItem(P.PROGRESS_KEY, JSON.stringify({ v: 1, stamps: { 'exhibit.waves': 'not a date', '__proto__': '2026-01-01', 'exhibit.dsd': '2026-12-01T00:00:00Z' }, last: { id: 'x'.repeat(200), at: 'nope' } }));
    expect(P.getProgress()).toEqual({ v: 1, stamps: { 'exhibit.dsd': '2026-12-01T00:00:00Z' } });
    localStorage.setItem(P.PROGRESS_KEY, '{broken');
    expect(P.getProgress()).toEqual({ v: 1, stamps: {} });
  });
});

describe('practice results (casual games)', async () => {
  const R = await import('../../src/lib/engagement/practice');
  it('records runs newest first and flags a new personal best per game and level', () => {
    expect(R.recordPractice({ game: 'spot', score: 3, total: 5, level: 'easy' })).toMatchObject({ saved: true, newBest: false, previousBest: null });
    expect(R.recordPractice({ game: 'spot', score: 4, total: 5, level: 'easy' })).toMatchObject({ newBest: true, previousBest: { score: 3 } });
    expect(R.recordPractice({ game: 'spot', score: 1, total: 5, level: 'hard' })).toMatchObject({ newBest: false, previousBest: null });
    expect(R.listPractice().map((r) => r.score)).toEqual([1, 4, 3]);
    expect(R.bestFor('spot', 'easy')).toMatchObject({ score: 4 });
  });
  it('refuses impossible scores and odd ids, and caps the history', () => {
    expect(R.recordPractice({ game: 'spot', score: 6, total: 5 }).saved).toBe(false);
    expect(R.recordPractice({ game: '<b>x</b>', score: 1, total: 5 }).saved).toBe(false);
    for (let i = 0; i < R.PRACTICE_MAX + 20; i++) R.recordPractice({ game: 'memory', score: i % 6, total: 5 + (i % 6 > 5 ? 1 : 0) + 1 });
    expect(R.listPractice()).toHaveLength(R.PRACTICE_MAX);
    R.clearPractice();
    expect(R.listPractice()).toEqual([]);
  });
});
