import { describe, expect, it } from 'vitest';
import type { Spectrogram } from '../../src/contracts';
import { differenceReadout, differenceSpectrogram, poolSpectroPixel } from '../../src/components/spectro/difference';

function spectrum(levels: number[]): Spectrogram {
  return {
    config: { fftSize: 8, hopSize: 4, window: 'hann', scaling: 'amplitude', center: true, dbFloor: -200 },
    sampleRate: 48_000, frames: 1, bins: levels.length,
    frameCentres: Float64Array.of(0), db: Float32Array.from(levels),
  };
}

describe('spectral differences', () => {
  it('keeps an exact bin, marks two floored bins unavailable and preserves one-sided bounds', () => {
    const master = spectrum([-140, -100, -150, -40, -50]);
    const encoded = spectrum([-130, -150, -100, -41.25, -50]);
    const delta = differenceSpectrogram(master, encoded, -120);
    expect(Array.from(delta.db)).toEqual([NaN, -20, 20, -1.25, 0]);
    expect(Array.from(delta.bounds)).toEqual([0, -1, 1, 0, 0]);
    expect(differenceReadout(delta.db[0], delta.bounds[0], 'en')).toBe('unavailable');
    expect(differenceReadout(delta.db[1], delta.bounds[1], 'en')).toBe('≤ −20.0 dB');
    expect(differenceReadout(delta.db[2], delta.bounds[2], 'es')).toBe('≥ 20,0 dB');
    expect(differenceReadout(delta.db[3], delta.bounds[3], 'en')).toBe('−1.3 dB');
  });

  it('rounds bounds outward so a displayed inequality still holds', () => {
    expect(differenceReadout(-20.06, -1, 'en')).toBe('≤ −20.0 dB');
    expect(differenceReadout(20.06, 1, 'en')).toBe('≥ 20.0 dB');
  });

  it('pools the largest magnitude with its sign and breaks ties by first bin', () => {
    for (const [values, expected] of [
      [[-24, 0, 1], -24], [[24, 0, -1], 24], [[-24, 24], -24], [[24, -24], 24],
      [[NaN, 0], 0], [[NaN, NaN], NaN],
    ] as [number[], number][]) {
      expect(poolSpectroPixel(spectrum(values), 0, 0, 0, values.length - 1, true)).toBe(expected);
    }
    expect(poolSpectroPixel(spectrum([-24, 0, 1]), 0, 0, 0, 2, false)).toBe(1);
  });
});
