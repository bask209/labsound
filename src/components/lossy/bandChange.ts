import { fftReal } from '../../lib/dsp/fft';

export interface BandChange { lowDb: number; highDb: number; most: 'low' | 'high' }

const FRAME = 4096;

/**
 * How much the encoded copy differs from the original in the low and the high part of the spectrum,
 * as the difference signal's level relative to the original's level in the same band (dB, closer to 0 = changed more).
 * Lows: 60 Hz to 2 kHz. Highs: 6 kHz to 16 kHz. Measured on up to 24 evenly spread Hann frames of the mid signals.
 */
export function bandChange(ref: Float32Array, residual: Float32Array, sampleRate: number, refGainDb = 0): BandChange | null {
  const n = Math.min(ref.length, residual.length);
  if (n < FRAME) return null;
  const bin = (hz: number) => Math.max(1, Math.round((hz * FRAME) / sampleRate));
  const bands = { low: [bin(60), bin(2000)], high: [bin(6000), Math.min(FRAME / 2 - 1, bin(16000))] } as const;
  const win = new Float64Array(FRAME);
  for (let i = 0; i < FRAME; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1));
  const frames = Math.min(24, Math.floor(n / FRAME));
  const energy = { ref: { low: 0, high: 0 }, res: { low: 0, high: 0 } };
  const frame = new Float64Array(FRAME);
  const add = (src: Float32Array, start: number, into: { low: number; high: number }) => {
    for (let i = 0; i < FRAME; i++) frame[i] = src[start + i] * win[i];
    const { re, im } = fftReal(frame);
    for (const k of ['low', 'high'] as const) for (let b = bands[k][0]; b <= bands[k][1]; b++) into[k] += re[b] * re[b] + im[b] * im[b];
  };
  for (let f = 0; f < frames; f++) {
    const start = Math.floor(((n - FRAME) * f) / Math.max(1, frames - 1));
    add(ref, start, energy.ref); add(residual, start, energy.res);
  }
  const db = (r: number, e: number) => 10 * Math.log10(Math.max(e, 1e-30) / Math.max(r * 10 ** (refGainDb / 10), 1e-30));
  const lowDb = db(energy.ref.low, energy.res.low), highDb = db(energy.ref.high, energy.res.high);
  if (!Number.isFinite(lowDb) || !Number.isFinite(highDb)) return null;
  return { lowDb, highDb, most: highDb > lowDb ? 'high' : 'low' };
}
