import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fftReal } from '../../src/lib/dsp/fft.ts';
import { decimationStages } from '../../src/lib/dsd/fir.ts';
import { createDeltaSigma, decimateToPcm, deltaSigma, densityTrace, dsdSpectrum, parseDff, parseDsf,
  type DsdBitSource, type DsdPcmRate, type DsdRate } from '../../src/lib/dsd/index.ts';

const sine = parseDsf(readFileSync(new URL('../../public/audio/dsd/sine-1khz.dsf', import.meta.url)));
const nativeRates = [2822400, 5644800, 11289600, 22579200] as const satisfies readonly DsdRate[];
const pcmRates = [88200, 176400, 352800] as const satisfies readonly DsdPcmRate[];

function source(length: number, sample: (i: number) => number): DsdBitSource {
  return { length, readBits: (start, count) => Uint8Array.from({ length: count }, (_, i) => sample(i + start)) };
}

describe('one-bit analysis and models', () => {
  it('counts ones with unaligned chunk boundaries and a short final window', () => {
    expect(Array.from(densityTrace(Uint8Array.of(0, 0, 0, 0, 1, 1, 1, 1, 1, 0), 4))).toEqual([0, 1, 0.5]);
    const bits = source(65538, (i) => i % 2);
    expect(Array.from(densityTrace(bits, 65537))).toEqual([Math.fround(32768 / 65537), 1]);
    expect(() => densityTrace(Uint8Array.of(2), 1)).toThrow(RangeError);
  });

  it('uses bipolar 1.0 peak and does not double DC or Nyquist', () => {
    const n = 256;
    const dc = dsdSpectrum(new Uint8Array(n).fill(1), sine.sampleRate, n);
    const alternating = dsdSpectrum(source(n, (i) => i % 2), sine.sampleRate, n);
    expect(dc.db[0]).toBeCloseTo(0, 12);
    expect(alternating.db[n / 2]).toBeCloseTo(0, 12);
    expect(alternating.freqs[n / 2]).toBe(1411200);
    expect(alternating.db[0]).toBeLessThan(-190);
    expect(() => dsdSpectrum(new Uint8Array(7), 2822400, 8)).toThrow(RangeError);
  });

  it('measures the real raw ultrasonic noise rise in the DSD64 sine', () => {
    const { freqs, db } = dsdSpectrum(sine.channelBits(0), sine.sampleRate, 2 ** 17);
    const meanPower = (lo: number, hi: number) => {
      let sum = 0;
      let bins = 0;
      for (let i = 0; i < freqs.length; i++) {
        if (freqs[i] >= lo && freqs[i] <= hi) {
          sum += 10 ** (db[i] / 10);
          bins++;
        }
      }
      return sum / bins;
    };
    const riseDb = 10 * Math.log10(meanPower(200000, 500000) / meanPower(5000, 20000));
    expect(riseDb).toBeGreaterThan(30);
    console.log(`DSD64 raw mean bin power rise (200–500 kHz vs 5–20 kHz): ${riseDb.toFixed(2)} dB`);
  });

  it('models first-order idle bits, linear oversampling and known steady-state pulse densities', () => {
    expect(Array.from(deltaSigma([0, 0], 1, 4))).toEqual([1, 0, 1, 0, 1, 0, 1, 0]);
    expect(Array.from(deltaSigma([-0.5, 0.5], 1, 4))).toEqual([0, 1, 0, 1, 1, 0, 1, 1]);
    for (const order of [1, 2] as const) {
      for (const value of [-0.5, 0.25, 0.5]) {
        const bits = deltaSigma([value], order, 65536);
        expect(densityTrace(bits, bits.length)[0]).toBeCloseTo((1 + value) / 2, 4);
      }
    }
    expect(() => deltaSigma([0, 0.51], 1, 1)).toThrow(RangeError);
    expect(() => createDeltaSigma(2)(NaN)).toThrow(RangeError);
  });
});

// Closed-form symmetric FIR response, with each frequency folded before the next stage.
function response(fs: DsdRate, target: DsdPcmRate, frequency: number): number {
  let rate: number = fs;
  let pass = 1;
  for (const { taps, down } of decimationStages(fs, target)) {
    const center = (taps.length - 1) / 2;
    let gain = taps[center];
    for (let i = 1; i <= center; i++) gain += 2 * taps[center + i] * Math.cos(2 * Math.PI * i * frequency / rate);
    pass *= gain;
    rate /= down;
    frequency = Math.abs(frequency - rate * Math.round(frequency / rate));
  }
  const width = 2 * Math.floor(target / 10) + 1;
  const angle = Math.PI * frequency / target;
  const dcRemoval = frequency === 0 ? 0 : 1 - (Math.sin(width * angle) / (width * Math.sin(angle))) ** 2;
  return Math.abs(pass) * dcRemoval;
}

describe('DSD to PCM', () => {
  it.each(nativeRates)('meets 20 Hz–20 kHz passband and 30 kHz stopband gates at %i Hz', (fs) => {
    for (const target of pcmRates) {
      let passError = 0;
      let stopPeak = 0;
      for (let f = 20; f <= 20000; f += f < 100 ? 1 : 20) {
        passError = Math.max(passError, Math.abs(20 * Math.log10(response(fs, target, f))));
      }
      for (let f = 30000; f <= 40000; f += 20) {
        stopPeak = Math.max(stopPeak, response(fs, target, f));
      }
      for (let i = 0; i <= 8192; i++) {
        const f = 30000 + (fs / 2 - 30000) * i / 8192;
        stopPeak = Math.max(stopPeak, response(fs, target, f));
      }
      expect(passError).toBeLessThanOrEqual(0.1);
      expect(stopPeak).toBeLessThanOrEqual(1e-5);
      console.log(`${fs} → ${target}: ${passError.toFixed(5)} dB max passband error, ${(20 * Math.log10(stopPeak)).toFixed(2)} dB stopband peak (grid)`);
    }
  });

  it.each(pcmRates)('preserves a 1 kHz tone and measures in-band SNR at %i Hz', (rate) => {
    const pcm = decimateToPcm(sine.channelBits(0), sine.sampleRate, rate);
    expect(pcm).toHaveLength(rate);
    const peak = 0.25 * 2 * 10 ** (-12 / 20);
    const begin = rate / 4;
    const length = rate / 2;
    const n = 2 ** Math.ceil(Math.log2(length));
    const error = new Float64Array(n);
    const reference = new Float64Array(n);
    const crossings: number[] = [];
    let projection = 0;
    for (let i = 0; i < length; i++) {
      const frame = begin + i;
      const expected = Math.sin(2 * Math.PI * 1000 * frame / rate);
      const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / length);
      const sample = pcm[frame];
      reference[i] = peak * expected * window;
      error[i] = (sample - peak * expected) * window;
      projection += sample * expected;
      if (pcm[frame - 1] < 0 && sample >= 0) {
        crossings.push(frame - sample / (sample - pcm[frame - 1]));
      }
    }
    const amplitude = 2 * projection / length;
    const frequency = (crossings.length - 1) * rate / (crossings.at(-1)! - crossings[0]);
    const power = (input: Float64Array) => {
      const { re, im } = fftReal(input);
      let sum = 0;
      for (let k = Math.ceil(20 * n / rate); k <= Math.floor(20000 * n / rate); k++) sum += re[k] ** 2 + im[k] ** 2;
      return sum;
    };
    const snr = 10 * Math.log10(power(reference) / power(error));
    expect(Math.abs(20 * Math.log10(amplitude / peak))).toBeLessThan(0.05);
    expect(Math.abs(frequency - 1000)).toBeLessThan(0.05);
    expect(snr).toBeGreaterThan(45);
    console.log(`${rate} Hz PCM: ${frequency.toFixed(5)} Hz, ${amplitude.toFixed(8)} peak, ${snr.toFixed(2)} dB in-band SNR incl. distortion`);
  });

  it.each([94, 80, 24])('rejects a one-bit square wave with period %i above 30 kHz by at least 100 dB', (period) => {
    const bitSource = source(sine.sampleRate, (i) => Number(i % period < period / 2));
    const inputRms = 1;
    const gain = 2 * 10 ** (-12 / 20);
    for (const rate of pcmRates) {
      const pcm = decimateToPcm(bitSource, sine.sampleRate, rate, { startFrame: rate / 4, frameCount: rate / 2 });
      const rms = Math.sqrt(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length);
      const relativeDb = 20 * Math.log10(rms / (gain * inputRms));
      expect(relativeDb).toBeLessThanOrEqual(-100);
      console.log(`${sine.sampleRate / period} Hz raw → ${rate} Hz PCM: ${relativeDb.toFixed(2)} dB residual RMS (gain accounted for)`);
    }
  });

  it('bounds reads at DSD512, removes DC, honours output ranges and checks headroom', () => {
    let maxRead = 0;
    const largest = source(22579200 * 60, () => 1);
    const read = largest.readBits;
    largest.readBits = (start, count) => {
      maxRead = Math.max(maxRead, count);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(start + count).toBeLessThanOrEqual(largest.length);
      return read(start, count);
    };
    const dc = decimateToPcm(largest, 22579200, 88200, { startFrame: 300000, frameCount: 10 });
    expect(maxRead).toBeLessThan(2 ** 20);
    expect(dc).toHaveLength(10);
    for (const sample of dc) expect(Math.abs(sample)).toBeLessThan(1e-10);
    expect(() => decimateToPcm(largest, 22579200, 88200)).toThrow(expect.objectContaining({ code: 'E_TOO_LARGE' }));
    expect(() => decimateToPcm(largest, 22579200, 88200, { signal: AbortSignal.abort(), frameCount: 10 }))
      .toThrow(expect.objectContaining({ code: 'E_CANCELLED' }));
    expect(() => decimateToPcm(sine.channelBits(0), sine.sampleRate, 88200, { startFrame: 88200, frameCount: 1 }))
      .toThrow(RangeError);
    const square = source(sine.sampleRate, (i) => Number(i % 28224 < 14112));
    expect(() => decimateToPcm(square, sine.sampleRate, 88200, { frameCount: 100, headroomDb: 0 }))
      .toThrow(expect.objectContaining({ code: 'E_DECODE_FAILED' }));
  });

  it('keeps filtered audio time-aligned and consistent between selected ranges and full input', () => {
    const opts = { startFrame: 20001, frameCount: 5203 };
    const full = decimateToPcm(sine.channelBits(0), sine.sampleRate, 88200);
    const part = decimateToPcm(sine.channelBits(0), sine.sampleRate, 88200, opts);
    for (let i = 0; i < part.length; i++) expect(Math.abs(part[i] - full[opts.startFrame + i])).toBeLessThan(2e-8);
    const dff = parseDff(readFileSync(new URL('../../public/audio/dsd/sine-1khz.dff', import.meta.url)));
    expect(decimateToPcm(dff.channelBits(0), dff.sampleRate, 88200, opts)).toEqual(part);
  });
});
