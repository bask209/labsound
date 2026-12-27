import { describe, it, expect, vi } from 'vitest';
import { averageSpectrum, bandEdge } from '../../src/lib/dsp/avgspec';
import { stft } from '../../src/lib/dsp/stft';

describe('streaming averaged spectrum', () => {
  it('matches the former matrix reduction within 1e-6 dB across batches', () => {
    const sr = 48000, fftSize = 4096, hopSize = 1024;
    const x = Float32Array.from({ length: fftSize + 35 * hopSize + 17 }, (_, i) =>
      (0.4 + 0.15 * Math.sin(i / 5300)) * Math.sin(2 * Math.PI * 1100 * i / sr) + 0.01 * Math.sin(i * i / 51992));
    const matrix = stft(x, sr, { fftSize, hopSize, window: 'hann', scaling: 'amplitude', center: false, dbFloor: -200 });
    const spectrum = averageSpectrum(x, sr)!;
    expect(spectrum.frames).toBe(36);
    let error = 0;
    for (let b = 0; b < matrix.bins; b++) {
      let power = 0;
      for (let f = 0; f < matrix.frames; f++) power += 10 ** (matrix.db[f * matrix.bins + b] / 10);
      error = Math.max(error, Math.abs(spectrum.db[b] - 10 * Math.log10(power / 36 + 1e-30)));
      expect(spectrum.freqs[b]).toBe(b * sr / fftSize);
    }
    expect(error).toBeLessThanOrEqual(1e-6);
  });

  it('uses frame-sized allocations even for many overlapping frames', () => {
    const x = new Float32Array(4096 + 96 * 1024).fill(0.25);
    const Float32 = globalThis.Float32Array, Float64 = globalThis.Float64Array;
    const chunks: number[] = [];
    const observe = <T extends Float32ArrayConstructor | Float64ArrayConstructor>(ctor: T): T => new Proxy(ctor, {
      construct(target, args) {
        const result = Reflect.construct(target, args) as Float32Array | Float64Array;
        chunks.push(result.length);
        return result;
      },
    });
    vi.stubGlobal('Float32Array', observe(Float32));
    vi.stubGlobal('Float64Array', observe(Float64));
    try {
      const spectrum = averageSpectrum(x, 48000)!;
      expect(spectrum.frames).toBe(97);
      expect(spectrum.db[0]).toBeCloseTo(20 * Math.log10(0.25), 5);
      expect(Math.max(...chunks)).toBeLessThanOrEqual(4096);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe('bandEdge (closed-form fixtures)', () => {
  const sr = 48000;
  it('silence has no top frequency', () => {
    const s = averageSpectrum(new Float32Array(sr), sr)!; expect(bandEdge(s.freqs, s.db)).toBe(0);
  });
  it('two tones at 1 kHz (0 dB) and 15 kHz (−40 dB): edge at 15 kHz within one bin + window main lobe', () => {
    const x = Float32Array.from({ length: sr }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 1000 * i / sr) + 0.005 * Math.sin(2 * Math.PI * 15000 * i / sr));
    const s = averageSpectrum(x, sr)!; const e = bandEdge(s.freqs, s.db, 60);
    expect(Math.abs(e - 15000)).toBeLessThanOrEqual(2 * sr / 4096); // Hann main-lobe half-width = 2 bins
  });
  it('a −70 dB 15 kHz tone is below the 60 dB criterion: edge near 1 kHz', () => {
    const x = Float32Array.from({ length: sr }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 1000 * i / sr) + 0.00016 * Math.sin(2 * Math.PI * 15000 * i / sr));
    const s = averageSpectrum(x, sr)!; expect(bandEdge(s.freqs, s.db, 60)).toBeLessThan(1500);
  });
});
