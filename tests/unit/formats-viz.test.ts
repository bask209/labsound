import { describe, expect, it } from 'vitest';
import type { Spectrogram } from '../../src/contracts';
import { stft } from '../../src/lib/dsp/stft';
import { findLandmarks } from '../../src/components/spectro/findLandmarks';
import { heightGrid, hzAt, nearestNote, uAt, frameSlice } from '../../src/components/spectro/landmarks';
import { noteLabel, regionPeak, tourSteps } from '../../src/components/spectro/SpectroExplorer';
import { clampSel, measuredSnr } from '../../src/components/lossless/PcmStaircase';
import { bestK, predictAt, riceCode, zigzag } from '../../src/components/lossless/PredictionLens';
import { bark, lensStats, maskingCurve, spread } from '../../src/components/lossy/CodecLens';
import { densityRun } from '../../src/components/dsd/DensityScope';
import { snrIdeal } from '../../src/lib/dsp/sampling';

const FS = 48_000;
/** 3 s: a steady 110 Hz bass + harmonics, a 660 Hz note struck at 1.5 s, faint noise. */
function synth(): Float32Array {
  const x = new Float32Array(FS * 3);
  let seed = 1;
  for (let i = 0; i < x.length; i++) {
    const t = i / FS;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    let v = 0.3 * Math.sin(2 * Math.PI * 110 * t) + 1e-5 * ((seed / 2 ** 32) * 2 - 1);
    if (t >= 1.5) { const env = Math.exp(-(t - 1.5) * 3); for (let h = 1; h <= 4; h++) v += (0.25 / h) * env * Math.sin(2 * Math.PI * 660 * h * t); }
    x[i] = v;
  }
  return x;
}
const spec: Spectrogram = stft(synth(), FS, { fftSize: 4096, hopSize: 512, window: 'hann', scaling: 'amplitude', center: true, dbFloor: -200 });

describe('PCM staircase selection (review #15)', () => {
  it('keeps the selected sample inside the samples on screen when the density drops', () => {
    expect(clampSel(60, 3 * 2 + 1)).toBe(6); // 32 → 3 samples per cycle over two cycles: 7 samples
    expect(clampSel(3, 7)).toBe(3);
    expect(clampSel(-2, 7)).toBe(0);
  });
});

describe('Frequency Universe explorer helpers', () => {
  it('names notes with cents', () => {
    expect(nearestNote(440)).toMatchObject({ name: 'A4', cents: 0 });
    expect(nearestNote(261.63)?.name).toBe('C4');
    expect(nearestNote(445)?.cents).toBe(20);
    expect(nearestNote(0)).toBeNull();
  });
  it('uses the shared localized note names (Spanish solfège), the same as the rest of the site (review #14)', () => {
    expect(nearestNote(440, 'es')).toMatchObject({ name: 'La4', cents: 0 });
    expect(nearestNote(277.18, 'es')?.name).toBe('Do♯4');
    expect(nearestNote(392, 'es')?.name).toBe('Sol4');
    expect(noteLabel(440, 'es')).toBe('La4');
    expect(noteLabel(445, 'es')).toBe('La4 +20 cents');
    expect(noteLabel(440, 'en')).toBe('A4');
  });
  it('maps frequency to the log axis and back', () => {
    const axis = { log: true, fMin: 20, nyq: 24_000 };
    for (const f of [20, 100, 1000, 15_000]) expect(hzAt(uAt(f, axis), axis)).toBeCloseTo(f, 6);
    expect(uAt(10, axis)).toBe(0);
  });
  it('finds the attack, the bass ridge and the loudest note in a known signal', () => {
    const lm = findLandmarks(spec);
    expect(lm.onset!.t).toBeGreaterThan(1.4);
    expect(lm.onset!.t).toBeLessThan(1.6);
    expect(Math.abs(lm.bass!.hz - 110)).toBeLessThan(12);
    expect(Math.abs(lm.peak!.hz - 660)).toBeLessThan(12);
  });
  it('builds a 0…1 max-hold height grid and a playhead slice', () => {
    const axis = { log: true, fMin: 20, nyq: 24_000 };
    const g = heightGrid(spec, 100, 80, axis, -100, 0);
    expect(g.length).toBe(8000);
    expect(Math.max(...g)).toBeLessThanOrEqual(1);
    expect(Math.min(...g)).toBeGreaterThanOrEqual(0);
    const row = Math.round(uAt(110, axis) * 80);
    expect(g[row * 100 + 10]).toBeGreaterThan(0.7); // the bass is loud everywhere
    expect(frameSlice(spec, 10, 80, axis, -100, 0)[row]).toBeGreaterThan(0.7);
    expect(regionPeak(g, 100, 80, { t0: 0, t1: 1, u0: 0, u1: 1 })).toBe(Math.max(...g));
  });
  it('tour steps include only landmarks that exist, ending with the visitor in control', () => {
    const axis = { log: true, fMin: 20, nyq: 24_000 };
    const ids = tourSteps(findLandmarks(spec), 3, axis, true, 'en').map((s) => s.id);
    expect(ids[0]).toBe('flat');
    expect(ids[1]).toBe('rise');
    expect(ids).toContain('onset');
    expect(ids).toContain('bass');
    expect(ids.at(-1)).toBe('yours');
    const silent = tourSteps({ onset: null, onsets: [], bass: null, peak: null, noiseAboveHz: null }, 3, axis, false, 'en').map((s) => s.id);
    expect(silent).toEqual(['flat', 'rise', 'yours']);
  });
});

describe('PCM ladder', () => {
  it('measured SNR of the quantised tone tracks 6.02·N + 1.76 dB within the expected margin', () => {
    for (const bits of [4, 8, 12, 16]) {
      const { snr } = measuredSnr(bits, false);
      // A −0.7 dBFS sine reads about 0.7 dB below the full-scale formula; allow for correlated error at low bit depths.
      expect(Math.abs(snr - (snrIdeal(bits) - 0.72))).toBeLessThan(bits <= 4 ? 3 : 1);
    }
  });
  it('dither trades a little SNR for noise that no longer follows the signal', () => {
    expect(measuredSnr(8, true).snr).toBeLessThan(measuredSnr(8, false).snr);
  });
});

describe('FLAC prediction lens', () => {
  it('fixed predictors are exact for polynomials of lower order', () => {
    const x = Array.from({ length: 10 }, (_, n) => 3 * n * n - 2 * n + 7);
    expect(predictAt(x, 5, 3)).toBe(x[5]);
    expect(predictAt(x, 5, 1)).toBe(x[4]);
  });
  it('Rice codes: zigzag mapping, unary quotient and k remainder bits', () => {
    expect([0, -1, 1, -2, 2].map(zigzag)).toEqual([0, 1, 2, 3, 4]);
    expect(riceCode(-10121, 13)).toMatchObject({ bits: 1 + 13 + Math.floor(20241 / 8192) });
    const c = riceCode(5, 2); // zigzag 10 → q 2, r 2
    expect(c.unary).toBe('001');
    expect(c.rem).toBe('10');
    expect(bestK([0, 0, 0, 0])).toBe(0);
    expect(bestK([1000, -1000, 900, -950])).toBeGreaterThan(8);
  });
});

describe('codec lens', () => {
  it('uses the standard Bark and spreading shapes', () => {
    expect(bark(1000)).toBeCloseTo(8.5, 0);
    expect(spread(0)).toBeCloseTo(0, 0);
    expect(spread(-2)).toBeLessThan(spread(2)); // steeper towards lower frequencies
  });
  it('a loud tone raises the masking sketch around it', () => {
    const freqs = Float64Array.from({ length: 2049 }, (_, i) => (i * 24_000) / 2048);
    const db = Float64Array.from(freqs, (f) => (Math.abs(f - 1000) < 15 ? -10 : -110));
    const m = maskingCurve(freqs, db);
    const at = (f: number) => m[Math.round((f / 24_000) * 2048)];
    expect(at(1100)).toBeGreaterThan(at(8000));
    expect(at(1000)).toBeLessThan(-10);
  });
  it('counts dropped bins and the highest kept frequency', () => {
    const freqs = [0, 1000, 2000, 3000, 4000];
    const s = lensStats(freqs, [-50, -50, -50, -50, -50], [-50, -50, -52, -90, -95]);
    expect(s.droppedShare).toBeCloseTo(0.5, 6);
    expect(s.cutoffHz).toBe(2000);
  });
});

describe('DSD density scope', () => {
  it('the share of ones follows the input level and the moving average rebuilds it', () => {
    const r = densityRun(0.4, 256, 2, 256 * 8 + 32);
    let ones = 0; for (const b of r.bits) ones += b;
    expect(ones / r.bits.length).toBeCloseTo(0.5, 1);
    // Near a positive peak (quarter period) the local average is clearly positive and close to the input.
    const i = 256 * 4 + 64 + 16; // peak + half the averaging delay
    expect(r.avg[i]).toBeGreaterThan(0.25);
    expect(Math.abs(r.avg[i] - 0.4)).toBeLessThan(0.15);
  });
});
