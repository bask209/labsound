/**
 * Axis mapping and decimated height grids for the Frequency Universe explorer.
 */
import type { Locale, Spectrogram } from '../../contracts';
import { frequencyToNote, noteLabel } from '../../lib/music/notes';

/* ---------- note names: the site-wide localized helper (A4 / La4), never a local table ---------- */
/** Nearest equal-tempered note (A4 = 440 Hz), localized name with octave, and the offset from it in whole cents. */
export function nearestNote(hz: number, locale: Locale = 'en'): { name: string; cents: number; midi: number } | null {
  const n = frequencyToNote(hz, locale);
  if (!n || n.midi < 0 || n.midi > 135) return null;
  return { name: noteLabel(n), cents: Math.round(n.cents) || 0, midi: n.midi };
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
export const binOf = (spec: Spectrogram, hz: number) => Math.max(0, Math.min(spec.bins - 1, Math.round((hz / (spec.sampleRate / 2)) * (spec.bins - 1))));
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
