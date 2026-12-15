/**
 * Pure helpers for the Frequency Universe explorer: a decimated height grid for the
 * 3D landscape and measured "landmarks" used by the guided tour (note attacks, the
 * bass ridge, the loudest note and where the music gives way to the noise floor).
 * Everything is derived from the real STFT; nothing here is synthetic.
 */
import type { Spectrogram } from '../../contracts';

/* ---------- note names (tiny local helper; a shared src/lib/music/notes.ts may replace it) ---------- */
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
/** Nearest equal-tempered note (A4 = 440 Hz) and the offset from it in cents. */
export function nearestNote(hz: number): { name: string; cents: number; midi: number } | null {
  if (!(hz > 0) || !Number.isFinite(hz)) return null;
  const m = 69 + 12 * Math.log2(hz / 440);
  const midi = Math.round(m);
  if (midi < 0 || midi > 135) return null;
  return { name: `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`, cents: Math.round((m - midi) * 100), midi };
}

/* ---------- axis mapping shared by grid, picking and labels ---------- */
export interface FreqAxis { log: boolean; fMin: number; nyq: number }
/** Frequency at a normalised position u (0 = bottom/front, 1 = top/back). */
export function hzAt(u: number, a: FreqAxis): number {
  return a.log ? a.fMin * Math.pow(a.nyq / a.fMin, u) : u * a.nyq;
}
/** Normalised position of a frequency (inverse of hzAt), clamped to 0…1. */
export function uAt(hz: number, a: FreqAxis): number {
  const u = a.log ? Math.log(Math.max(hz, a.fMin) / a.fMin) / Math.log(a.nyq / a.fMin) : hz / a.nyq;
  return Math.max(0, Math.min(1, u));
}
const binOf = (spec: Spectrogram, hz: number) => Math.max(0, Math.min(spec.bins - 1, Math.round((hz / (spec.sampleRate / 2)) * (spec.bins - 1))));
const hzOf = (spec: Spectrogram, bin: number) => (bin / (spec.bins - 1)) * (spec.sampleRate / 2);
export const frameSeconds = (spec: Spectrogram, f: number) => spec.frameCentres[Math.max(0, Math.min(spec.frames - 1, f))] / spec.sampleRate;

/**
 * Max-hold decimation to nx × nz cells. Returns heights 0…1 (dbMin…dbMax) row-major [iz][ix],
 * iz = 0 is the lowest frequency. Max-hold keeps narrow partials and short attacks visible.
 */
export function heightGrid(spec: Spectrogram, nx: number, nz: number, axis: FreqAxis, dbMin: number, dbMax: number): Float32Array {
  const out = new Float32Array(nx * nz);
  const span = dbMax - dbMin;
  const lo = new Int32Array(nz), hi = new Int32Array(nz);
  for (let iz = 0; iz < nz; iz++) {
    lo[iz] = Math.max(axis.log ? 1 : 0, binOf(spec, hzAt(iz / nz, axis)));
    hi[iz] = Math.max(lo[iz], binOf(spec, hzAt((iz + 1) / nz, axis)));
  }
  for (let ix = 0; ix < nx; ix++) {
    const f0 = Math.floor((ix / nx) * spec.frames), f1 = Math.max(f0 + 1, Math.floor(((ix + 1) / nx) * spec.frames));
    for (let iz = 0; iz < nz; iz++) {
      let m = -Infinity;
      for (let f = f0; f < f1; f++) {
        const row = f * spec.bins;
        for (let b = lo[iz]; b <= hi[iz]; b++) { const v = spec.db[row + b]; if (v > m) m = v; }
      }
      out[iz * nx + ix] = Math.max(0, Math.min(1, (m - dbMin) / span));
    }
  }
  return out;
}

/** Spectrum of one frame resampled onto the nz frequency rows (heights 0…1), for the moving playhead slice. */
export function frameSlice(spec: Spectrogram, frame: number, nz: number, axis: FreqAxis, dbMin: number, dbMax: number, out = new Float32Array(nz)): Float32Array {
  const f = Math.max(0, Math.min(spec.frames - 1, frame)), row = f * spec.bins, span = dbMax - dbMin;
  for (let iz = 0; iz < nz; iz++) {
    const b0 = Math.max(axis.log ? 1 : 0, binOf(spec, hzAt(iz / nz, axis))), b1 = Math.max(b0, binOf(spec, hzAt((iz + 1) / nz, axis)));
    let m = -Infinity; for (let b = b0; b <= b1; b++) m = Math.max(m, spec.db[row + b]);
    out[iz] = Math.max(0, Math.min(1, (m - dbMin) / span));
  }
  return out;
}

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
