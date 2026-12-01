import { describe, expect, it } from 'vitest';
import type { GainDecision, Spectrogram } from '../../src/contracts';
import { differenceReadout, differenceSpectrogram, poolSpectroPixel } from '../../src/components/spectro/difference';
import { frameAtTime, framesInPixel, plotExtent, visibleBin } from '../../src/components/spectro/coordinates';
import { comparisonSpectrograms } from '../../src/components/lossy/LossyCompare';
import { DEFAULT_SPECTRO } from '../../src/components/spectro/SpectroView';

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

describe('spectrogram coordinates', () => {
  const spec = {
    ...spectrum([0, 0, 0]),
    frames: 3, frameCentres: Float64Array.of(0, 512, 1024),
    db: Float32Array.of(-100, -100, -100, -100, -12, -100, -100, -100, -100),
  };
  const duration = 1500 / 48_000;

  it('shows an isolated transient under the cursor and pools across its centre boundary', () => {
    const extent = plotExtent(spec, duration);
    const boundary = 256 / 48_000;
    expect(frameAtTime(spec, boundary - 1e-9)).toBe(0);
    expect(frameAtTime(spec, boundary)).toBe(1);
    expect(framesInPixel(spec, 16, 100, extent)).toEqual([0, 0]);
    expect(framesInPixel(spec, 17, 100, extent)).toEqual([0, 1]);
    const [first, last] = framesInPixel(spec, 30, 100, extent);
    expect([first, last]).toEqual([1, 1]);
    expect(frameAtTime(spec, 30.5 / 100 * extent)).toBe(1);
    expect(poolSpectroPixel(spec, first, last, 1, 1, false)).toBe(-12);
    expect(framesInPixel(spec, 0, 3, 3 * boundary)).toEqual([0, 0]);
  });

  it('extends the final frame to the source end and gives a lone frame finite extent', () => {
    expect(plotExtent(spec, duration)).toBe(0.03125);
    expect(framesInPixel(spec, 99, 100, duration)).toEqual([2, 2]);
    expect(frameAtTime(spec, duration)).toBe(2);
    const lone = spectrum([-12]);
    const loneExtent = plotExtent(lone, 300 / 48_000);
    expect(loneExtent).toBe(0.00625);
    expect(frameAtTime(lone, loneExtent)).toBe(0);
    expect(plotExtent(lone, 0)).toBeGreaterThan(0);
  });

  it('selects bin 1 at the lower log edge and allows DC on the linear axis', () => {
    const bins = { ...spec, bins: 129 };
    expect(visibleBin(bins, 20, true)).toBe(1);
    expect(visibleBin(bins, 20, false)).toBe(0);
    expect(visibleBin(bins, 187.5, true)).toBe(1);
  });
});

it('uses the final gains on both source spectra and the already-gained residual', () => {
  const constant = (amplitude: number) => new Float32Array(16).fill(amplitude);
  const gain: GainDecision = {
    referenceId: 'ref', status: 'matched', gainsDb: { ref: 20 * Math.log10(0.5), cand: 20 * Math.log10(0.25) },
    commonAttenuationDb: 20 * Math.log10(0.5), residualMismatchLu: 0, headroomDbtp: -1, reasonCodes: [],
  };
  const settings = { ...DEFAULT_SPECTRO, fftSize: 8, hop: 4 };
  const { specA, specB, specR } = comparisonSpectrograms({
    ref: [constant(0.5), constant(0.25)], cand: [constant(0.5), constant(0.5)],
    residual: [constant(0.125), constant(0)], sampleRate: 48_000, gain,
  }, settings);
  // A full centred frame of a constant has DC amplitude equal to the constant.
  const dc = 2 * (settings.fftSize / 2 + 1);
  expect(specA.db[dc]).toBeCloseTo(20 * Math.log10(0.1875), 5);
  expect(specB.db[dc]).toBeCloseTo(20 * Math.log10(0.125), 5);
  expect(specR?.db[dc]).toBeCloseTo(20 * Math.log10(0.0625), 5);
});
