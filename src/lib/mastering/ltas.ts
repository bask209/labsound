/**
 * Long-term average spectrum (LTAS) of the mid signal (L+R)/2: Hann-windowed frames (N = 4096, 50 % overlap),
 * power averaged in linear units, then expressed in dB re a full-scale sine (coherent-gain corrected, interior
 * bins doubled). Used to compare a master's tonal balance before and after processing; it is an average, so a
 * single transient or a short-lived effect does not show.
 */
import { fftComplex } from '../dsp/fft.ts';

const N = 4096;

export function ltasDb(ch: readonly Float32Array[], sampleRate: number, n = N): { freqs: Float64Array; db: Float64Array } {
  const len = ch[0].length, half = n / 2, w = new Float64Array(n);
  let cg = 0;
  for (let i = 0; i < n; i++) { w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n); cg += w[i]; }
  cg /= n;
  const re = new Float64Array(n), im = new Float64Array(n), acc = new Float64Array(half + 1);
  let frames = 0;
  for (let s = 0; s + n <= len; s += half) {
    for (let i = 0; i < n; i++) { let m = 0; for (const c of ch) m += c[s + i]; re[i] = (m / ch.length) * w[i]; im[i] = 0; }
    fftComplex(re, im);
    for (let k = 0; k <= half; k++) acc[k] += re[k] * re[k] + im[k] * im[k];
    frames++;
  }
  const freqs = new Float64Array(half + 1), db = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) {
    freqs[k] = (k * sampleRate) / n;
    const scale = (k === 0 || k === half ? 1 : 2) / (n * cg);
    const amp = Math.sqrt(acc[k] / Math.max(1, frames)) * scale;
    db[k] = Math.max(-160, 20 * Math.log10(amp || 1e-12));
  }
  return { freqs, db };
}
