/**
 * The proof behind each trick: a picture computed from the samples that are played.
 * 'spectrum' shows time against frequency, 'wave' the signal itself, 'circle' the two notes of the tritone pair.
 */
import { fftPlan, fftRadix2 } from '../dsp/fft-core';
import { BEATS, FS, GALLOP, SMILE, type Sound, type TrickId } from './sounds';

export type Picture =
  /** One byte per cell and layer, row 0 at the top (highest frequency). Both layers share one scale. */
  | { kind: 'spectrum'; cols: number; rows: number; layers: Uint8Array[] }
  /** Lanes of low/high pairs per column, -1..1. `span` is the part of the sound a lane shows, 0..1. */
  | { kind: 'wave'; cols: number; lanes: Float32Array[]; span: [number, number] };

export interface View { lo: number; hi: number; log: boolean; fft: number; range: number; own?: true }
const VIEWS: Partial<Record<TrickId, View>> = {
  clicks: { lo: 90, hi: 4000, log: true, fft: 2048, range: 40 },
  hole: { lo: 350, hi: 2900, log: true, fft: 2048, range: 26 },
  smile: { lo: SMILE.lo - 250, hi: SMILE.hi + 250, log: false, fft: 2048, range: 30, own: true },
  endless: { lo: 45, hi: 11000, log: true, fft: 8192, range: 34 },
  masking: { lo: 230, hi: 2600, log: true, fft: 2048, range: 34, own: true },
  missing: { lo: 200, hi: 3700, log: true, fft: 4096, range: 32 },
  gallop: { lo: GALLOP.low * 0.8, hi: GALLOP.low * 2.6, log: true, fft: 2048, range: 20 },
  scale: { lo: 235, hi: 580, log: true, fft: 4096, range: 16 },
};
const COLS = 600, ROWS = 240;

/** Level in dB per cell, row 0 at the top (highest frequency). */
export function spectrum(x: Float32Array, { lo, hi, log, fft }: Omit<View, 'range'>, rate = FS, cols = COLS, rows = ROWS): Float32Array {
  const out = new Float32Array(cols * rows), re = new Float64Array(fft), im = new Float64Array(fft);
  const plan = fftPlan(fft), power = new Float64Array(fft / 2 + 1), hann = Float64Array.from(re, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / fft));
  const edges = Float64Array.from({ length: rows + 1 }, (_, r) => { const f = 1 - r / rows; return (log ? lo * (hi / lo) ** f : lo + f * (hi - lo)) * fft / rate; });
  for (let c = 0; c < cols; c++) {
    const start = Math.round((c + 0.5) / cols * x.length - fft / 2);
    im.fill(0);
    for (let i = 0; i < fft; i++) re[plan.reverse[i]] = (x[start + i] ?? 0) * hann[i];
    fftRadix2(re, im, plan, false);
    for (let k = 0; k < power.length; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    for (let r = 0; r < rows; r++) {
      const at = (edges[r] + edges[r + 1]) / 2, k = Math.floor(at);
      let p = power[k] + (at - k) * (power[k + 1] - power[k]);
      for (let j = Math.ceil(edges[r + 1]); j <= edges[r]; j++) p = Math.max(p, power[j]);
      out[r * cols + c] = 10 * Math.log10(p + 1e-12);
    }
  }
  return out;
}
const top = (x: Float32Array) => { let max = -Infinity; for (const v of x) if (v > max) max = v; return max; };

function lane(x: Float32Array, from: number, length: number, peak: number) {
  const pairs = new Float32Array(COLS * 2);
  for (let c = 0; c < COLS; c++) {
    const a = from + c * length / COLS;
    let lo = Infinity, hi = -Infinity;
    if (length < COLS * 2) { const i = Math.floor(a); lo = hi = (x[i] ?? 0) + (a - i) * ((x[i + 1] ?? 0) - (x[i] ?? 0)); }
    else for (let i = Math.floor(a); i <= a + length / COLS; i++) { const v = x[i] ?? 0; if (v < lo) lo = v; if (v > hi) hi = v; }
    pairs[c * 2] = lo / peak; pairs[c * 2 + 1] = hi / peak;
  }
  return pairs;
}
const loudest = (...all: Float32Array[]) => { let max = 1e-9; for (const x of all) for (const v of x) max = Math.max(max, Math.abs(v)); return max; };

/** Null for the tritone pair: its two notes are drawn on a circle instead. */
export function makePicture(id: TrickId, { left, right, layers }: Sound): Picture | null {
  if (id === 'tritone') return null;
  const view = VIEWS[id];
  const parts = layers.filter((x): x is Float32Array => !!x);
  if (view) {
    const all = parts.map((x) => spectrum(x, view)), shared = Math.max(...all.map(top));
    // `own`: the quiet ingredient gets its own scale, or it would be drawn too faint to find.
    return { kind: 'spectrum', cols: COLS, rows: ROWS, layers: all.map((x) => {
      const max = view.own && top(x) > shared - 60 ? top(x) : shared;
      return Uint8Array.from(x, (v) => 255 * Math.max(0, 1 + (v - max) / view.range));
    }) };
  }
  if (id === 'ears') {
    // The first knock, 6 ms of it, one lane per ear.
    const from = Math.round(0.0985 * FS), n = Math.round(0.006 * FS), peak = loudest(left.subarray(from, from + n), right.subarray(from, from + n));
    return { kind: 'wave', cols: COLS, lanes: [left, right].map((x) => lane(x, from, n, peak)), span: [from / left.length, (from + n) / left.length] };
  }
  const lanes = id === 'beats' ? [...parts, left] : [left];
  const from = id === 'beats' ? Math.round(0.5 * FS) : 0, n = id === 'beats' ? Math.round(6 * FS / (BEATS.b - BEATS.a) * 2) : left.length;
  return { kind: 'wave', cols: COLS, lanes: lanes.map((x) => lane(x, from, n, loudest(left))), span: [from / left.length, (from + n) / left.length] };
}
