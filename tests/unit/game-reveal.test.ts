import { describe, expect, it } from 'vitest';
import { amplify, differencePicture, levelsPicture, raisedPicture, safeBoostDb, scopePicture, subtract } from '../../src/lib/games/reveal';
import { applyMod } from '../../src/components/games/StereoDetective';

const RATE = 48000, N = RATE;
const tone = (hz: number, level: number, phase = 0) => Float32Array.from({ length: N }, (_, i) => level * Math.sin(2 * Math.PI * hz * i / RATE + phase));
const mix = (...parts: Float32Array[]) => Float32Array.from(parts[0], (_, i) => parts.reduce((sum, part) => sum + part[i], 0));
/** Spread of the dots across (x) and up (y). */
const spread = (map: Float32Array) => [0, 1].map((axis) => Math.sqrt(map.filter((_, i) => i % 2 === axis).reduce((sum, v) => sum + v * v, 0) / (map.length / 2)));

describe('the picture after the answer', () => {
  it('puts the difference where it was measured, and leaves the rest empty', () => {
    const picture = differencePicture([tone(2000, 0.3)], [tone(15000, 0.05)], RATE);
    if (picture.kind !== 'spectrum') throw new Error('expected a spectrum');
    const { cols, rows, layers: [original, difference] } = picture, middle = cols / 2;
    const loudestRow = (cells: Uint8Array) => { let best = 0; for (let r = 0; r < rows; r++) if (cells[r * cols + middle] > cells[best * cols + middle]) best = r; return best; };
    expect(Math.abs(loudestRow(original) - rows * (1 - 2000 / 20000))).toBeLessThanOrEqual(2);
    expect(Math.abs(loudestRow(difference) - rows * (1 - 15000 / 20000))).toBeLessThanOrEqual(2);
    // One shared scale: 15 dB weaker must look weaker.
    expect(Math.max(...difference)).toBeLessThan(Math.max(...original));
    expect(difference[(rows - 13) * cols + middle]).toBe(0);
  });

  it('raises a faint difference until it shows, whatever its level, and says by how much', () => {
    for (const level of [1e-2, 1e-3, 1e-4, 1e-5]) {
      const { picture, raisedDb } = raisedPicture([tone(2000, 0.3)], [tone(15000, level)], RATE);
      if (picture.kind !== 'spectrum') throw new Error('expected a spectrum');
      expect(raisedDb % 10).toBe(0);
      const below = 20 * Math.log10(0.3 / level) - raisedDb;
      expect(below).toBeGreaterThan(9); expect(below).toBeLessThan(21);
      expect(Math.max(...picture.layers[1])).toBeGreaterThan(180);
    }
  });

  it('draws nothing yellow when nothing changed', () => {
    const sound = [tone(500, 0.3), tone(900, 0.3)];
    const picture = differencePicture(sound, subtract(sound, sound), RATE);
    if (picture.kind !== 'spectrum') throw new Error('expected a spectrum');
    expect(Math.max(...picture.layers[1])).toBe(0);
  });

  it('never raises a difference near the level of the music or above -18 dBFS', () => {
    const music = [tone(440, 0.4)];
    for (const level of [1e-1, 1e-2, 1e-3, 1e-4, 1e-5, 1e-6]) {
      const difference = [tone(3000, level)], boost = safeBoostDb(music, difference), raised = amplify(difference, boost)[0];
      const peak = raised.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
      expect(boost % 10).toBe(0);
      expect(boost).toBeGreaterThanOrEqual(0);
      if (boost > 0) {
        expect(20 * Math.log10(peak)).toBeLessThanOrEqual(-18 + 1e-6);
        expect(20 * Math.log10(peak / 0.4)).toBeLessThanOrEqual(-22 + 1e-3);
      }
    }
    // A single loud spike limits the boost even when the average is tiny.
    const spike = new Float32Array(N); spike[100] = 0.1;
    expect(safeBoostDb(music, [spike])).toBe(0);
  });

  it('maps each stereo change to the shape the text describes', () => {
    // Off-centre on purpose: more on the left, so a swap is visible.
    const left = mix(tone(300, 0.4), tone(700, 0.1)), right = mix(tone(300, 0.2), tone(1100, 0.1));
    const map = (mod: Parameters<typeof applyMod>[2]) => {
      const picture = scopePicture([[left, right], applyMod(left, right, mod)], [0, 0]);
      if (picture.kind !== 'scope') throw new Error('expected maps');
      return picture.versions;
    };
    const [plain, swapped] = map('swap');
    for (let p = 0; p < plain.length; p += 2) { expect(swapped[p]).toBeCloseTo(-plain[p], 5); expect(swapped[p + 1]).toBeCloseTo(plain[p + 1], 5); }
    expect(spread(map('mono')[1])[0]).toBe(0);
    const [before, narrow] = map('narrow').map(spread);
    expect(narrow[0] / before[0]).toBeCloseTo(0.5, 1);
    expect(narrow[1] / before[1]).toBeCloseTo(1, 1);
    const [upright, sideways] = map('polarity').map(spread);
    expect(sideways[0]).toBeGreaterThan(sideways[1]);
    expect(upright[1]).toBeGreaterThan(upright[0]);
  });

  it('draws 1 dB as the true ratio between the two outlines', () => {
    const picture = levelsPicture([tone(100, 0.2), tone(130, 0.5)], 1);
    if (picture.kind !== 'levels') throw new Error('expected levels');
    expect(Math.max(...picture.loud)).toBeCloseTo(1, 5);
    picture.quiet.forEach((v, c) => expect(v / picture.loud[c]).toBeCloseTo(0.8913, 3));
  });
});
