import { stft } from './stft';

/** Power-averaged Hann spectrum (N = 4096, hop 1024, no centring). dB re full-scale amplitude per bin. */
export function averageSpectrum(x: Float32Array, sr: number) {
  const cfg = { fftSize: 4096, hopSize: 1024, window: 'hann' as const, scaling: 'amplitude' as const, center: false, dbFloor: -200 };
  if (x.length < cfg.fftSize) return null;
  const s = stft(x, sr, cfg);
  const pow = new Float64Array(s.bins);
  for (let f = 0; f < s.frames; f++) for (let b = 0; b < s.bins; b++) pow[b] += Math.pow(10, s.db[f * s.bins + b] / 10);
  const freqs = new Float64Array(s.bins), db = new Float64Array(s.bins);
  for (let b = 0; b < s.bins; b++) { freqs[b] = (b * sr) / cfg.fftSize; db[b] = 10 * Math.log10(pow[b] / s.frames + 1e-30); }
  return { freqs, db, frames: s.frames, cfg };
}

/**
 * Upper band edge: the highest frequency whose averaged level is within `dropDb` of the spectrum's maximum
 * (ignoring DC). A descriptive heuristic, not a codec detector: band-limited recordings also have low edges.
 */
export function bandEdge(freqs: Float64Array, db: Float64Array, dropDb = 60): number {
  let max = -Infinity; for (let b = 1; b < db.length; b++) max = Math.max(max, db[b]);
  for (let b = db.length - 1; b > 0; b--) if (db[b] >= max - dropDb) return freqs[b];
  return 0;
}
