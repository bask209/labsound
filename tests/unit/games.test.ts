import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dealKinds, dealSuspects, fits, FULL_RANGE, NEARLY_FULL, SUSPECTS, TWINS } from '../../src/components/games/evidence';
import { CONNECTION, failureCode } from '../../src/components/games/failure';
import { nextGame } from '../../src/components/games/next-game';
import { drawClip, shuffle } from '../../src/components/games/random';
import { puzzleFor, readTries, saveTries } from '../../src/components/games/daily-puzzle';
import { clearPractice, DAILY_KEY } from '../../src/lib/engagement/practice';
import { LabSoundError } from '../../src/contracts';

// Upper band edges (kHz) measured on the shipped files: flac, mp3-128, mp3-320, aac-128, opus-64, vorbis-q3.
const EDGES: Record<string, number[]> = {
  'brushed-cymbals': [24, 16.8, 20.6, 18.7, 20.6, 18.4], 'plucked-guitar': [24, 16.7, 20.5, 18.5, 20.5, 18.4],
  'synth-pulse': [24, 15.8, 20.2, 17.8, 20, 17.3], 'castanets-transients': [24, 16.6, 20.4, 18.1, 20.2, 18.1],
  'jazz-trio': [24, 16.7, 20.5, 18.3, 20.4, 18.4], [NEARLY_FULL]: [20.5, 16.7, 20.3, 18.1, 20.1, 18.1],
};
const ORDER = ['flac', 'mp3-128', 'mp3-320', 'aac-128', 'opus-64', 'vorbis-q3'];

describe('codec detective evidence', () => {
  it('a clear case leaves exactly one fitting suspect, for every codec on every recording dealt', () => {
    for (const [clip, edges] of Object.entries(EDGES)) for (const codec of SUSPECTS) {
      const mystery = edges[ORDER.indexOf(codec)];
      for (let i = 0; i < 20; i++) {
        const suspects = dealSuspects(codec, mystery, edges[0], true);
        expect(suspects, `${clip} ${codec}`).toHaveLength(3);
        expect(suspects!.filter((id) => fits(id, mystery, edges[0]))).toEqual([codec]);
      }
    }
  });
  it('an insufficient case offers exactly two suspects that share the edge, the real one among them', () => {
    let dealt = 0;
    for (const clip of FULL_RANGE) for (const codec of TWINS) {
      const [master] = EDGES[clip], mystery = EDGES[clip][ORDER.indexOf(codec)];
      const suspects = dealSuspects(codec, mystery, master, false);
      if (!suspects) continue; // this pair happens to be measurably apart on this recording
      dealt++;
      const alike = suspects.filter((id) => fits(id, mystery, master));
      expect(alike).toHaveLength(2);
      expect(alike).toContain(codec);
      expect(alike).not.toContain('flac');
    }
    expect(dealt).toBeGreaterThanOrEqual(15);
  });
  it('mixes one or two insufficient cases into five, at any position including the first', () => {
    const first = new Set<boolean>();
    for (let i = 0; i < 200; i++) {
      const kinds = dealKinds();
      expect(kinds).toHaveLength(5);
      expect([1, 2]).toContain(kinds.filter((clear) => !clear).length);
      first.add(kinds[0]);
    }
    expect(first.size).toBe(2);
  });
});

describe('random draws', () => {
  it('never repeats a clip or a piece in a row, and still reaches every clip', () => {
    const clips = ['a', 'b', 'orchestra-figaro-musopen', 'trumpet-figaro-stem'].map((id) => ({ id }));
    const seen = new Set<string>();
    let previous = '';
    for (let i = 0; i < 500; i++) {
      const { id } = drawClip(clips, previous);
      expect(id).not.toBe(previous);
      expect(id.includes('figaro') && previous.includes('figaro')).toBe(false);
      seen.add(previous = id);
    }
    expect(seen.size).toBe(4);
    expect(drawClip([{ id: 'only' }], 'only').id).toBe('only');
  });
  it('shuffles without favouring a position', () => {
    const counts = [0, 0, 0];
    for (let i = 0; i < 6000; i++) counts[shuffle(['answer', 'b', 'c']).indexOf('answer')]++;
    for (const n of counts) expect(Math.abs(n - 2000)).toBeLessThan(250); // about 7 standard deviations
  });
});

describe('failed rounds', () => {
  it('tells a lost connection from a real decode error', () => {
    vi.stubGlobal('navigator', { onLine: true });
    for (const message of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed', 'Failed to fetch dynamically imported module: /_astro/x.js', 'network error']) {
      expect(failureCode(new TypeError(message)), message).toBe(CONNECTION);
    }
    expect(failureCode(new Error('fetch 503'))).toBe(CONNECTION);
    expect(failureCode(new Error('manifest'))).toBe(CONNECTION);
    expect(failureCode(new LabSoundError('E_DECODE_FAILED'))).toBe('E_DECODE_FAILED');
    expect(failureCode(new LabSoundError('E_CHECKSUM_MISMATCH'))).toBe('E_CHECKSUM_MISMATCH');
    expect(failureCode(new TypeError('x is undefined'))).toBe('E_DECODE_FAILED');
    vi.stubGlobal('navigator', { onLine: false });
    expect(failureCode(new LabSoundError('E_DECODE_FAILED'))).toBe(CONNECTION);
    expect(failureCode({ code: 'E_NO_AUDIO_CONTEXT' })).toBe('E_NO_AUDIO_CONTEXT');
  });
});

describe('next game', () => {
  const run = (game: string) => ({ game, score: 1, total: 5, at: '2026-12-16T00:00:00Z' });
  it('names the next unplayed game, wrapping, and never the current one', () => {
    expect(nextGame('daily', []).key).toBe('spot');
    expect(nextGame('codec', [run('memory')]).key).toBe('volume');
    expect(nextGame('detective', [run('daily')]).key).toBe('spot');
    const all = ['daily', 'spot', 'pitch', 'codec', 'memory', 'volume', 'stereo', 'beyondcd', 'detective'].map(run);
    expect(nextGame('spot', all).key).toBe('pitch');
  });
});

describe('Sound of the Day tries', () => {
  const day = '2026-12-16'; // the band is bass
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  });
  it('resumes the same day only', () => {
    expect(puzzleFor(day).band.id).toBe('bass');
    saveTries(day, ['mid', 'treble']);
    expect(readTries(day)).toEqual(['mid', 'treble']);
    expect(readTries('2026-12-17')).toEqual([]);
    saveTries(day, []);
    expect(store.has(DAILY_KEY)).toBe(false);
  });
  it('ignores corrupt or impossible notes', () => {
    for (const text of ['{broken', 'null', '[]', '{"v":2,"day":"2026-12-16","tries":["mid"]}',
      ...[['bass'], ['mid', 'mid'], ['nope'], [1], ['lowMid', 'mid', 'highMid', 'treble']].map((tries) => JSON.stringify({ v: 1, day, tries }))]) {
      store.set(DAILY_KEY, text);
      expect(readTries(day), text).toEqual([]);
    }
  });
  it('tolerates blocked storage and is removed with the practice results', () => {
    saveTries(day, ['mid']);
    clearPractice();
    expect(store.has(DAILY_KEY)).toBe(false);
    const blocked = () => { throw new Error('blocked'); };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
    expect(() => saveTries(day, ['mid'])).not.toThrow();
    expect(readTries(day)).toEqual([]);
  });
});
