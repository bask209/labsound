import { describe, expect, it } from 'vitest';
import { amplitudeSpectrumDb, coherentGain, enbwBins, fftComplex, fftReal, ifftReal,
  makeWindow, mulberry32, quantize, seriesCoefficients, stft, synthesize } from '../../src/lib/dsp/index.ts';
import type { WindowName } from '../../src/contracts/index.ts';

function directDft(re: ArrayLike<number>, im: ArrayLike<number>, k: number): [number, number] {
  let real = 0;
  let imaginary = 0;
  for (let j = 0; j < re.length; j++) {
    const angle = -2 * Math.PI * j * k / re.length;
    real += re[j] * Math.cos(angle) - im[j] * Math.sin(angle);
    imaginary += im[j] * Math.cos(angle) + re[j] * Math.sin(angle);
  }
  return [real, imaginary];
}

describe('FFT and windows', () => {
  it.each([1, 2, 4, 8, 32])('matches the direct DFT and inverse for N=%i', n => {
    const inputRe = Float64Array.from({ length: n }, (_, i) => Math.sin(i ** 2) - 0.1);
    const inputIm = Float64Array.from({ length: n }, (_, i) => Math.cos(0.62 * i));
    const re = inputRe.slice();
    const im = inputIm.slice();
    fftComplex(re, im);
    const realResult = fftReal(inputRe);
    for (let k = 0; k < n; k++) {
      const [r, q] = directDft(inputRe, inputIm, k);
      const [realOnly, imagOnly] = directDft(inputRe, new Float64Array(n), k);
      expect(re[k]).toBeCloseTo(r, 11);
      expect(im[k]).toBeCloseTo(q, 11);
      expect(realResult.re[k]).toBeCloseTo(realOnly, 11);
      expect(realResult.im[k]).toBeCloseTo(imagOnly, 11);
    }
    const recovered = ifftReal(re, im);
    fftComplex(re, im, true);
    for (let i = 0; i < n; i++) {
      expect(recovered[i]).toBeCloseTo(inputRe[i], 13);
      expect(re[i]).toBeCloseTo(inputRe[i], 13);
      expect(im[i]).toBeCloseTo(inputIm[i], 13);
    }
  });

  it('rejects unsupported FFT lengths', () => {
    expect(() => fftReal(new Float32Array(3))).toThrow(RangeError);
    expect(() => fftComplex(new Float64Array(2), new Float64Array(3))).toThrow(RangeError);
  });

  it('uses DFT-even and symmetric definitions and exact Hann gains', () => {
    expect(Array.from(makeWindow('hann', 4, false))).toEqual([
      0, expect.closeTo(0.75, 14), expect.closeTo(0.75, 14), 0,
    ]);
    const periodic = makeWindow('hann', 4);
    expect(Array.from(periodic)).toEqual([0, expect.closeTo(0.5, 14), 1, expect.closeTo(0.5, 14)]);
    expect(coherentGain(periodic)).toBeCloseTo(1 / 2, 14);
    expect(enbwBins(periodic)).toBeCloseTo(3 / 2, 14);
    // Orthogonality of the cosine terms gives the Hamming sum of squares.
    const hamming = makeWindow('hamming', 64);
    expect(enbwBins(hamming)).toBeCloseTo(1 + 0.46 ** 2 / (2 * 0.54 ** 2), 14);
    expect(Array.from(makeWindow('blackman', 1, false))).toEqual([1]);
  });
});

describe('one-sided analysis', () => {
  const windows: WindowName[] = ['rectangular', 'hann', 'hamming', 'blackman', 'blackman-harris', 'flattop'];
  it.each(windows)('recovers full scale and the bin frequency with %s', window => {
    const n = 256;
    const k = 19;
    const x = Float64Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * k * i / n + 0.1));
    const s = amplitudeSpectrumDb(x, 48000, { window });
    expect(s.db[k]).toBeCloseTo(0, 11);
    expect(s.freqs[k]).toBe(48000 * k / n);
    expect(s.freqs.length).toBe(n / 2 + 1);
  });

  it('does not double DC or Nyquist and uses the requested log floor', () => {
    const x = Float64Array.from({ length: 32 }, (_, i) => 0.5 + 0.25 * (-1) ** i);
    const { db } = amplitudeSpectrumDb(x, 32000, { window: 'rectangular', dbFloor: -123 });
    expect(db[0]).toBeCloseTo(20 * Math.log10(0.5), 13);
    expect(db[16]).toBeCloseTo(20 * Math.log10(0.25), 13);
    expect(db[1]).toBe(-123);
  });

  it('follows coherent-gain scaling even when the two spectral lobes overlap', () => {
    const n = 64;
    const x = Float64Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * i / n));
    const { db } = amplitudeSpectrumDb(x, 48000, { window: 'blackman' });
    // cos(2ωt)·sin(ωt) contributes -0.5·sin(ωt) to the fundamental.
    expect(db[1]).toBeCloseTo(20 * Math.log10((0.42 - 0.08 / 2) / 0.42), 12);
  });

  it.each([true, false])('frames centred=%s match the direct windowed DFT', center => {
    const n = 16;
    const hop = 7;
    const input = Float32Array.from({ length: 31 }, (_, i) => Math.cos(i * 0.4) + 0.05 * Math.sin(i ** 2));
    const s = stft(input, 44100, {
      fftSize: n, hopSize: hop, window: 'hann', scaling: 'amplitude', center, dbFloor: -140,
    });
    const starts = center ? [-8, -1, 6, 13, 20] : [0, 7, 14];
    expect(s.frames).toBe(starts.length);
    expect([...s.frameCentres]).toEqual(starts.map(start => start + 8));
    for (const [frame, start] of starts.entries()) {
      const samples = Array.from({ length: n }, (_, j) => (input[start + j] ?? 0) * Math.sin(Math.PI * j / n) ** 2);
      for (let k = 0; k <= n / 2; k++) {
        const [real, imag] = directDft(samples, new Float64Array(n), k);
        const factor = k === 0 || k === n / 2 ? 1 : 2;
        const amplitude = Math.hypot(real, imag) * factor / (n / 2);
        expect(s.db[frame * s.bins + k]).toBeCloseTo(Math.max(-140, 20 * Math.log10(amplitude)), 4);
      }
    }
  });

  it('PSD integrates to the window-weighted mean square and uses Hz', () => {
    const n = 64;
    const sampleRate = 32000;
    const x = Float32Array.from({ length: n }, (_, i) => 0.5 + Math.sin(2 * Math.PI * 4 * i / n));
    const { db, frames } = stft(x, sampleRate, {
      fftSize: n, hopSize: n, window: 'rectangular', scaling: 'psd', center: false, dbFloor: -200,
    });
    expect(frames).toBe(1);
    expect(db[0]).toBeCloseTo(10 * Math.log10(0.25 / (sampleRate / n)), 5);
    expect(db[4]).toBeCloseTo(10 * Math.log10(0.5 / (sampleRate / n)), 5);
    expect(db.reduce((sum, value) => sum + 10 ** (value / 10) * sampleRate / n, 0)).toBeCloseTo(0.75, 6);
  });
});

describe('synthesis and PCM quantization', () => {
  it('matches the analytic triangle harmonics and omits above-Nyquist content', () => {
    const triangle = seriesCoefficients('triangle', 7);
    expect(triangle.map(p => p.n)).toEqual([1, 3, 5, 7]);
    expect(triangle.map(p => p.phase)).toEqual([0, Math.PI, 0, Math.PI]);
    expect(triangle[1].amp).toBeCloseTo(8 / (9 * Math.PI ** 2), 14);
    const saw = seriesCoefficients('sawtooth', 7);
    const output = synthesize(saw, 400, 2000, 11);
    for (let i = 0; i < output.length; i++) {
      const angle = 2 * Math.PI * 400 * i / 2000;
      expect(output[i]).toBeCloseTo((2 * Math.sin(angle) - Math.sin(2 * angle)) / Math.PI, 14);
    }
    expect(seriesCoefficients('square', 4)).toEqual([
      { n: 1, amp: 4 / Math.PI, phase: 0 }, { n: 3, amp: 4 / (3 * Math.PI), phase: 0 },
    ]);
  });

  it('rounds ties toward +∞ and saturates the signed PCM limits', () => {
    const { codes, y } = quantize(Float64Array.of(-2, -1, -0.375, 0, 0.375, 1, 2), 3);
    expect([...codes]).toEqual([-4, -4, -1, 0, 2, 3, 3]);
    expect([...y]).toEqual([-1, -1, -0.25, 0, 0.5, 0.75, 0.75]);
    expect([...quantize(Float64Array.of(-1, 1), 32).codes]).toEqual([-2147483648, 2147483647]);
  });

  it('matches a modular integer PRNG reference for seeded TPDF', () => {
    const mask = (1n << 32n) - 1n;
    let state = 1234n;
    const reference = () => {
      state = (state + 0x6D2B79F5n) & mask;
      let z = ((state ^ (state >> 15n)) * (state | 1n)) & mask;
      z ^= (z + (z ^ (z >> 7n)) * (z | 61n)) & mask;
      return Number(z ^ (z >> 14n)) / 2 ** 32;
    };
    const generator = mulberry32(1234);
    const expected = Array.from({ length: 128 }, () => {
      const a = reference();
      const b = reference();
      expect(generator()).toBe(a);
      expect(generator()).toBe(b);
      return Math.floor(a + b - 0.5);
    });
    expect([...quantize(new Float64Array(128), 16, { dither: 'tpdf', seed: 1234 }).codes]).toEqual(expected);
  });
});
