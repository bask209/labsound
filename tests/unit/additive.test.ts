import { describe, expect, it } from 'vitest';
import { ease, hzToPosition, magnetHz, peakOf, positionToHz, sawAmps, slotWeight, squareAmps } from '../../src/lib/music/additive.ts';
import { frequencyToMidi } from '../../src/lib/music/notes.ts';

describe('homepage instrument helpers', () => {
  it('slotWeight fades a harmonic in smoothly across one unit of count', () => {
    expect(slotWeight(3, 2)).toBe(0); expect(slotWeight(3, 3)).toBe(1); expect(slotWeight(3, 2.5)).toBeCloseTo(0.5, 9);
    for (let c = 1; c < 4; c += 0.01) expect(slotWeight(3, c + 0.01) - slotWeight(3, c)).toBeGreaterThanOrEqual(0);
  });
  it('ease is frame-rate independent', () => {
    let a = 0; for (let i = 0; i < 4; i++) a = ease(a, 1, 0.01, 0.05);
    expect(a).toBeCloseTo(ease(0, 1, 0.04, 0.05), 12);
    expect(ease(0, 1, 0.1, 0)).toBe(1);
  });
  it('recipes follow 1/n (saw) and 4/(πn) on odd n (square)', () => {
    expect(sawAmps(3, 5)).toEqual([1, 1 / 2, 1 / 3, 0, 0]);
    const sq = squareAmps(2, 7);
    expect(sq[0]).toBeCloseTo(4 / Math.PI); expect(sq[1]).toBe(0); expect(sq[2]).toBeCloseTo(4 / (3 * Math.PI)); expect(sq[4]).toBe(0);
  });
  it('position ↔ Hz is logarithmic and invertible', () => {
    expect(positionToHz(0.5, 110, 880)).toBeCloseTo(311.127, 2);
    expect(hzToPosition(positionToHz(0.37, 110, 880), 110, 880)).toBeCloseTo(0.37, 12);
  });
  it('magnet pulls onto the note near it, never jumps, and does nothing at strength 0', () => {
    expect(magnetHz(452, 0)).toBe(452);
    expect(magnetHz(445, 1)).toBeCloseTo(440, 9);
    let prev = frequencyToMidi(magnetHz(440, 1));
    for (let c = 0; c <= 200; c += 0.5) { // sweep two semitones in half-cent steps: monotonic, no gaps over 15 cents
      const m = frequencyToMidi(magnetHz(440 * 2 ** (c / 1200), 1));
      expect(m).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(m - prev).toBeLessThan(0.15);
      prev = m;
    }
  });
  it('peakOf finds the Gibbs overshoot of a square wave', () => {
    expect(peakOf([1])).toBeCloseTo(1, 5);
    expect(peakOf(squareAmps(25, 49))).toBeGreaterThan(1.15);
  });
});
