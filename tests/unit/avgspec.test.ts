import { describe, it, expect } from 'vitest';
import { averageSpectrum, bandEdge } from '../../src/lib/dsp/avgspec';

describe('bandEdge (closed-form fixtures)', () => {
  const sr = 48000;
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
