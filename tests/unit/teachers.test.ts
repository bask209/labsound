import { describe, it, expect } from 'vitest';
import { TEACHERS, LESSON_ROUTE, parts } from '../../src/content/teachers';
import { translate, LIVE_ROUTES } from '../../src/lib/i18n';
import { aliasFrequency } from '../../src/lib/dsp/sampling';
import { beatFrequency } from '../../src/lib/dsp/waves';
import { seriesCoefficients } from '../../src/lib/dsp/fourier';
import { fieldAt, findQuietSpot, C_AIR, W } from '../../src/components/waves/fieldPhysics';

const LOCALES = ['en', 'es'] as const;
const lesson = (l: 'en' | 'es', id: string) => TEACHERS[l].lessons.find((x) => x.id === id)!;
/** "?1,100 Hz" and "?0,42" as numbers. */
const num = (cell: string, l: 'en' | 'es') => {
  const s = cell.replace(/[?\s]|Hz/g, '');
  return Number(l === 'es' ? s.replace(',', '.') : s.replace(',', ''));
};

describe('lessons for teachers', () => {
  it.each(LOCALES)('%s: every named control exists, minutes add up, three to five questions', (l) => {
    for (const x of TEACHERS[l].lessons) {
      expect(LIVE_ROUTES.has(LESSON_ROUTE[x.id])).toBe(true);
      expect(x.steps.reduce((a, s) => a + s.min, 0)).toBe(x.minutes);
      expect(x.minutes).toBeGreaterThanOrEqual(20);
      expect(x.minutes).toBeLessThanOrEqual(40);
      expect(x.questions.length).toBeGreaterThanOrEqual(3);
      expect(x.questions.length).toBeLessThanOrEqual(5);
      for (const text of [...x.steps.flatMap((s) => s.p), ...x.tasks]) {
        for (const p of parts(text, (key) => translate(l, key))) if (typeof p !== 'string') expect(p.ui).not.toMatch(/[{}[\]]/);
      }
      for (const s of x.supports) expect(new URL(s.url).protocol).toBe('https:');
    }
  });

  it('both languages teach the same lessons with the same controls and times', () => {
    const shape = (l: 'en' | 'es') => TEACHERS[l].lessons.map((x) => [x.id, x.minutes, x.steps.map((s) => [s.min, ...s.p.join().match(/\[\[[\w.]+\]\]/g) ?? []]), x.table.rows.length, x.questions.map((q) => q.lines)]);
    expect(shape('es')).toEqual(shape('en'));
  });

  it.each(LOCALES)('%s: table answers match the calculations the rooms use', (l) => {
    for (const [b, five, one] of lesson(l, 'waves').table.rows) {
      const beats = beatFrequency({ f: 440, a: 1, phase: 0 }, { f: num(b, l), a: 1, phase: 0 });
      expect([num(five, l), num(one, l)]).toEqual([5 * beats, beats]);
    }
    const square = seriesCoefficients('square', 9);
    const recipe = lesson(l, 'fourier').table.rows;
    expect(recipe).toHaveLength(square.length);
    recipe.forEach(([n, f, a], i) => {
      expect(Number(n)).toBe(square[i].n);
      expect(num(f, l)).toBe(220 * square[i].n);
      expect(Math.abs(num(a, l) - square[i].amp)).toBeLessThan(0.006);
    });
    for (const [played, heard] of lesson(l, 'microscope').table.rows) expect(num(heard, l)).toBe(aliasFrequency(num(played, l), 8000));
  });

  it('numbers given in the answers', () => {
    // Waves: half a wave of extra path is quiet, a whole one is loud again.
    const s1 = { x: 2.6, y: 1.3 }, s2 = { x: 2.6, y: 3.7 }, ear = { x: 6.2, y: 2.5 };
    const spot = findQuietSpot(ear, s1, s2, 343, [1, 1], [0, 0], W)!.point;
    const far = (p: { x: number; y: number }) => Math.hypot(spot.x - p.x, spot.y - p.y);
    expect(C_AIR / 343).toBeCloseTo(1, 3);
    expect(Math.abs(far(s1) - far(s2))).toBeCloseTo(0.5, 2);
    const loud = (f: number) => { const c = fieldAt(spot, s1, s2, f, [1, 1], [0, 0]); return Math.hypot(c.re, c.im); };
    expect(loud(686) / loud(343)).toBeGreaterThan(10);
    expect(beatFrequency({ f: 440, a: 1, phase: 0 }, { f: 437, a: 1, phase: 0 })).toBe(3);
    // Harmonics: the triangle's third is a ninth of its first, the square's a third.
    const third = (s: 'triangle' | 'square') => { const c = seriesCoefficients(s, 3); return c[1].amp / c[0].amp; };
    expect(third('triangle')).toBeCloseTo(1 / 9, 6);
    expect(third('square')).toBeCloseTo(1 / 3, 6);
    // Sampling.
    expect(aliasFrequency(6500, 8000)).toBe(1500);
    expect(44100 / 2).toBe(22050);
    expect([44100 * 16 * 2 * 60, 44100 * 16 * 2 * 60 / 8]).toEqual([84_672_000, 10_584_000]);
  });
});
