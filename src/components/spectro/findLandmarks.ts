import type { Spectrogram } from '../../contracts';
import { binOf, frameSeconds } from './landmarks';

const hzOf = (spec: Spectrogram, bin: number) => (bin / (spec.bins - 1)) * (spec.sampleRate / 2);

export interface Landmarks {
  /** Strongest note attack (largest rise in broadband level between frames). */
  onset: { t: number; strength: number } | null;
  /** All clear attacks, strongest first (at least 150 ms apart). */
  onsets: number[];
  /** Strongest sustained low-frequency band (30–300 Hz) and the moment it is loudest. */
  bass: { hz: number; t: number } | null;
  /** Loudest spectral peak between 200 Hz and 2 kHz (above the bass region, so it names a melody note). */
  peak: { hz: number; t: number; db: number } | null;
  /** Approximate frequency above which the long-term spectrum sits near the recording's noise floor. */
  noiseAboveHz: number | null;
}

/** Measured landmarks for the tour. Robust to silence (returns nulls rather than inventing features). */
export function findLandmarks(spec: Spectrogram): Landmarks {
  const { frames, bins, db } = spec;
  const nyq = spec.sampleRate / 2;
  if (frames < 3 || bins < 16) return { onset: null, onsets: [], bass: null, peak: null, noiseAboveHz: null };

  // 1. Onsets: half-wave rectified spectral flux (dB rises, capped) over 150 Hz–8 kHz.
  const b0 = binOf(spec, 150), b1 = binOf(spec, Math.min(8000, nyq * 0.9));
  const flux = new Float64Array(frames);
  for (let f = 1; f < frames; f++) {
    let s = 0; const r = f * bins, p = (f - 1) * bins;
    for (let b = b0; b <= b1; b++) { const d = db[r + b] - db[p + b]; if (d > 0) s += Math.min(d, 30); }
    flux[f] = s / (b1 - b0 + 1);
  }
  const sorted = Array.from(flux).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const gapFrames = Math.max(1, Math.round((0.15 * spec.sampleRate) / spec.config.hopSize));
  const edge = Math.round(0.03 * frames);
  const candidates = Array.from(flux, (v, f) => ({ f, v })).filter(({ f, v }) => f > edge && f < frames - edge && v > median * 2.2 + 1 && v >= flux[f - 1] && v >= (flux[f + 1] ?? 0)).sort((a, b) => b.v - a.v);
  const picked: { f: number; v: number }[] = [];
  for (const c of candidates) if (picked.every((p) => Math.abs(p.f - c.f) >= gapFrames)) { picked.push(c); if (picked.length >= 24) break; }
  const onsets = picked.map((p) => frameSeconds(spec, p.f));
  const onset = picked[0] ? { t: frameSeconds(spec, picked[0].f), strength: picked[0].v } : null;

  // Long-term mean power per bin (linear average → dB).
  const mean = new Float64Array(bins);
  for (let f = 0; f < frames; f++) { const r = f * bins; for (let b = 0; b < bins; b++) mean[b] += 10 ** (db[r + b] / 10); }
  for (let b = 0; b < bins; b++) mean[b] = 10 * Math.log10(mean[b] / frames + 1e-30);

  // 2. Bass ridge: the loudest long-term bin in 30–300 Hz, if it stands clearly above the floor.
  let bass: Landmarks['bass'] = null;
  {
    let best = -Infinity, bb = -1;
    for (let b = Math.max(1, binOf(spec, 30)); b <= binOf(spec, 300); b++) if (mean[b] > best) { best = mean[b]; bb = b; }
    if (bb > 0 && best > -90) {
      let bf = 0, bv = -Infinity;
      for (let f = 0; f < frames; f++) if (db[f * bins + bb] > bv) { bv = db[f * bins + bb]; bf = f; }
      bass = { hz: hzOf(spec, bb), t: frameSeconds(spec, bf) };
    }
  }

  // 3. Loudest peak 200 Hz–2 kHz anywhere in the clip.
  let peak: Landmarks['peak'] = null;
  {
    const lo = binOf(spec, 200), hi = binOf(spec, 2000);
    let bv = -Infinity, bf = 0, bb = 0;
    for (let f = 0; f < frames; f++) { const r = f * bins; for (let b = lo; b <= hi; b++) if (db[r + b] > bv) { bv = db[r + b]; bf = f; bb = b; } }
    if (bv > -90) peak = { hz: hzOf(spec, bb), t: frameSeconds(spec, bf), db: bv };
  }

  // 4. Noise region: smooth the long-term spectrum over ±1/6 octave, take the floor as the
  //    median of the top 15 % of the band, and find the lowest frequency (≥ 2 kHz) above which
  //    the spectrum never rises more than 8 dB over that floor.
  let noiseAboveHz: number | null = null;
  {
    const smooth = new Float64Array(bins);
    for (let b = 1; b < bins; b++) {
      const lo = Math.max(1, Math.floor(b / 1.122)), hi = Math.min(bins - 1, Math.ceil(b * 1.122));
      let s = 0; for (let k = lo; k <= hi; k++) s += 10 ** (mean[k] / 10);
      smooth[b] = 10 * Math.log10(s / (hi - lo + 1));
    }
    const top = Array.from(smooth.subarray(Math.floor(bins * 0.85))).sort((a, b) => a - b);
    const floor = top[Math.floor(top.length / 2)];
    const loudest = Math.max(...Array.from(smooth.subarray(1)));
    if (loudest - floor > 25) {
      let edge = bins - 1;
      for (let b = bins - 1; b >= binOf(spec, 2000); b--) { if (smooth[b] > floor + 8) break; edge = b; }
      const hz = hzOf(spec, edge);
      if (hz < nyq * 0.85 && hz >= 2000) noiseAboveHz = hz;
    }
  }
  return { onset, onsets, bass, peak, noiseAboveHz };
}
