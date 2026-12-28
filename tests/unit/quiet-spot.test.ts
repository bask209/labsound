import { describe, expect, it } from 'vitest';
import { findQuietSpot, dipAt, QUIET_DB, W, H } from '../../src/components/waves/fieldPhysics';

const s1 = { x: 2.6, y: 1.3 }, s2 = { x: 2.6, y: 3.7 }, ear = { x: 6.2, y: 2.5 };
const A: [number, number] = [1, 1];

describe('findQuietSpot', () => {
  for (const f of [100, 343, 600, 1000, 1500]) for (const opp of [false, true]) {
    it(`finds a true dip at ${f} Hz, ${opp ? 'opposite' : 'same'} polarity`, () => {
      const ph: [number, number] = [0, opp ? Math.PI : 0];
      const r = findQuietSpot(ear, s1, s2, f, A, ph);
      // 100 Hz in phase: the cancelling path difference (1.7 m) only occurs far outside the stage, so "none" is the honest answer
      if (f === 100 && !opp) { expect(r).toBeNull(); return; }
      expect(r).not.toBeNull();
      expect(dipAt(r!.point, s1, s2, f, A, ph)).toBeLessThanOrEqual(QUIET_DB);
      expect(r!.point.x).toBeGreaterThanOrEqual(0.1); expect(r!.point.x).toBeLessThanOrEqual(W - 0.1);
      expect(r!.point.y).toBeGreaterThanOrEqual(0.1); expect(r!.point.y).toBeLessThanOrEqual(H - 0.1);
    });
  }
  it('works for moved speakers', () => {
    const a = { x: 1, y: 4 }, b = { x: 5, y: 1 };
    const r = findQuietSpot({ x: 7, y: 4 }, a, b, 800, A, [0, 0]);
    expect(r && dipAt(r.point, a, b, 800, A, [0, 0])).toBeLessThanOrEqual(QUIET_DB);
  });
  it('returns the listener when already quiet', () => {
    const r = findQuietSpot(ear, s1, s2, 343, A, [0, Math.PI])!;
    expect(findQuietSpot(r.point, s1, s2, 343, A, [0, Math.PI])!.point).toEqual(r.point);
  });
  it('says so when no point is quiet enough (one silent speaker leaves nothing to cancel)', () => {
    expect(findQuietSpot(ear, s1, s2, 343, [1, 0], [0, 0])).toBeNull();
  });
});
