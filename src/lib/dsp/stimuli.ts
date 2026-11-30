/** Psychoacoustic stimuli for the Human Perception room. All peak-normalised to ≤ 1; level is set by the player. */
import { mulberry32 } from './quantize';

export function toneSamples(f: number, fs: number, ms: number): Float32Array {
  const n = Math.round((ms / 1000) * fs), x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = Math.sin((2 * Math.PI * f * i) / fs);
  return x;
}

/**
 * White noise low-passed by a linear-phase windowed-sinc FIR (Blackman window, 511 taps):
 * transition ≈ 5.5·fs/N ≈ 0.5 kHz at 48 kHz, stopband ≥ ~70 dB, so content above fc + 0.5 kHz
 * is far below the passband. Peak-normalised to 1.
 */
export function lowpassNoise(fs: number, ms: number, fc: number, seed: number, taps = 511, normalize = true): Float32Array {
  const n = Math.round((ms / 1000) * fs), r = mulberry32(seed), M = taps - 1;
  const h = new Float64Array(taps);
  let sum = 0;
  for (let k = 0; k < taps; k++) {
    const m = k - M / 2, wc = (2 * Math.PI * fc) / fs;
    const sinc = m === 0 ? wc / Math.PI : Math.sin(wc * m) / (Math.PI * m);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * k) / M) + 0.08 * Math.cos((4 * Math.PI * k) / M);
    h[k] = sinc * w; sum += h[k];
  }
  for (let k = 0; k < taps; k++) h[k] /= sum; // unity DC gain
  const white = new Float64Array(n + M);
  for (let i = 0; i < white.length; i++) white[i] = r() * 2 - 1;
  const x = new Float32Array(n);
  let peak = 0;
  for (let i = 0; i < n; i++) { let acc = 0; for (let k = 0; k < taps; k++) acc += h[k] * white[i + M - k]; x[i] = acc; peak = Math.max(peak, Math.abs(acc)); }
  if (normalize) for (let i = 0; i < n; i++) x[i] /= peak || 1;
  return x;
}

/** Insert a silent gap of `gapMs` centred in x with 1 ms cosine ramps on both edges. */
export function withGap(x: Float32Array, fs: number, gapMs: number): Float32Array {
  const y = x.slice(), g = Math.round((gapMs / 1000) * fs), r = Math.max(1, Math.round(0.001 * fs));
  const start = Math.floor((y.length - g) / 2);
  for (let i = 0; i < r; i++) { const w = 0.5 + 0.5 * Math.cos((Math.PI * (i + 1)) / r); y[start - r + i] *= w; y[start + g + r - 1 - i] *= w; }
  for (let i = start; i < start + g; i++) y[i] = 0;
  return y;
}

/** Concatenate segments with silent gaps (ms). */
export function sequence(fs: number, parts: Float32Array[], isiMs: number): Float32Array {
  const isi = Math.round((isiMs / 1000) * fs);
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0) + isi * (parts.length - 1));
  let o = 0; parts.forEach((p, i) => { out.set(p, o); o += p.length + (i < parts.length - 1 ? isi : 0); });
  return out;
}
