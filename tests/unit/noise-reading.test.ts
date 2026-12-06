import { expect, it } from 'vitest';
import { amplitudeSpectrumDb } from '../../src/lib/dsp/spectrum';
import { mulberry32 } from '../../src/lib/dsp/quantize';
import { makeWindow, enbwBins } from '../../src/lib/dsp/window';

// A periodic Hann is 1/2 − 1/2 cos(2πn/N), so Σw = N/2 and Σw² = 3N/8.
// Its spectrum is a sum of a rectangular window response and copies shifted by ±1 bin.
// Thus its first nulls are at ±2 bins. For an unshifted rectangular window they are at ±1.
it.each([
  { name: 'rectangular', firstNull: 1, enbw: 1 },
  { name: 'hann', firstNull: 2, enbw: 1.5 },
] as const)('$name first-null spacing and noise bandwidth match the window definition', ({ name, firstNull, enbw }) => {
  const window = makeWindow(name, 128);
  const sum = window.reduce((a, b) => a + b, 0);
  const response = (bins: number) => {
    let real = 0, imaginary = 0;
    for (const [n, value] of window.entries()) {
      const phase = 2 * Math.PI * bins * n / window.length;
      real += value * Math.cos(phase);
      imaginary += value * Math.sin(phase);
    }
    return Math.hypot(real, imaginary) / sum;
  };
  const grid = 64;
  for (let step = 0; step < firstNull * grid; step++) {
    expect(response(step / grid)).toBeGreaterThan(1e-12);
  }
  expect(response(firstNull)).toBeLessThan(1e-12);
  expect(response(-firstNull)).toBeLessThan(1e-12);
  expect(enbwBins(window)).toBeCloseTo(enbw, 12);
});

// Claim shown to users (Frequency Universe, Investigate): in the amplitude-scaled spectrum
// (full-scale sine on a bin = 0 dBFS), white noise reads below its sine-referenced RMS level
// 10·log10(2σ²) by 10·log10(N / (2·ENBW)). Derivation: E[|X_k|²] = σ²Σw²; reading² = 4σ²Σw²/(Σw)² = 4σ²·ENBW/N.
it('white-noise bin level vs RMS follows 10·log10(N/(2·ENBW)) (Hann and rectangular)', () => {
  for (const win of ['hann', 'rectangular'] as const) {
    const N = 2048, frames = 400, sigma = 0.1, r = mulberry32(7);
    // Gaussian via Box–Muller
    const g = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
    let acc = 0, count = 0;
    for (let f = 0; f < frames; f++) {
      const x = new Float64Array(N); for (let i = 0; i < N; i++) x[i] = sigma * g();
      const { db } = amplitudeSpectrumDb(x, 48000, { window: win, fftSize: N });
      for (let k = 10; k < N / 2 - 10; k++) { acc += Math.pow(10, db[k] / 10); count++; }
    }
    const readingDb = 10 * Math.log10(acc / count);
    const rmsSineRefDb = 10 * Math.log10(2 * sigma * sigma);
    const enbw = enbwBins(makeWindow(win, N));
    expect(rmsSineRefDb - readingDb).toBeCloseTo(10 * Math.log10(N / (2 * enbw)), 1);
  }
});
