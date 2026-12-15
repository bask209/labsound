/**
 * Pure helpers shared by the homepage instruments (sound pad and hero wave): continuous harmonic counts,
 * exponential easing, pitch ↔ position mapping and a gentle snap-to-note magnet. No DOM, no audio.
 */
import { frequencyToMidi, midiToFrequency } from './notes';

/**
 * Weight (0…1) of harmonic slot `k` (1-based) when `count` harmonics are on, `count` being continuous.
 * Slot k is fully on when count ≥ k, off when count ≤ k − 1, and fades in between with a smoothstep,
 * so dragging through a harmonic boundary adds it gradually instead of stepping the waveform.
 */
export function slotWeight(k: number, count: number): number {
  const u = Math.max(0, Math.min(1, count - k + 1));
  return u * u * (3 - 2 * u);
}

/** Exponential approach of `cur` toward `target` over `dt` seconds with time constant `tau` (frame-rate independent). */
export function ease(cur: number, target: number, dt: number, tau: number): number {
  if (tau <= 0 || !Number.isFinite(dt)) return target;
  return target + (cur - target) * Math.exp(-Math.max(0, dt) / tau);
}

/** Band-limited sawtooth recipe, amplitude 1/n for harmonics 1…max, faded by a continuous `count`. */
export function sawAmps(count: number, max: number): number[] {
  const a: number[] = [];
  for (let n = 1; n <= max; n++) a.push(slotWeight(n, count) / n);
  return a;
}

/** Square-wave recipe over harmonics 1…maxN: odd n get 4/(πn), faded by a continuous count of odd harmonics. */
export function squareAmps(oddCount: number, maxN: number): number[] {
  const a: number[] = [];
  for (let n = 1; n <= maxN; n++) a.push(n % 2 ? slotWeight((n + 1) / 2, oddCount) * 4 / (Math.PI * n) : 0);
  return a;
}

/** Log-frequency mapping between a 0…1 position and [lo, hi] Hz. */
export function positionToHz(x: number, lo: number, hi: number): number {
  return lo * Math.pow(hi / lo, Math.max(0, Math.min(1, x)));
}
export function hzToPosition(hz: number, lo: number, hi: number): number {
  return Math.max(0, Math.min(1, Math.log(hz / lo) / Math.log(hi / lo)));
}

/**
 * Snap-to-note magnet. `strength` 0 leaves `hz` alone; 1 pulls it onto the nearest 12-TET note when it is
 * within `capture` semitones (default 0.35), with a smooth falloff to no pull at the half-way point between
 * notes, so the pitch never jumps from one note to the next.
 */
export function magnetHz(hz: number, strength: number, capture = 0.35): number {
  if (strength <= 0 || !(hz > 0)) return hz;
  const m = frequencyToMidi(hz), r = Math.round(m), d = m - r, ad = Math.abs(d);
  const fall = ad <= capture ? 1 : Math.max(0, 1 - (ad - capture) / (0.5 - capture));
  const pull = Math.min(1, strength) * fall * fall * (3 - 2 * fall);
  return midiToFrequency(r + d * (1 - pull));
}

/** Peak |x| over one period of Σ amps[n−1]·sin(nθ) (sampled at `points` phases; enough for ≤ 64 harmonics). */
export function peakOf(amps: readonly number[], points = 1024): number {
  let m = 0;
  for (let j = 0; j < points; j++) {
    const th = (2 * Math.PI * j) / points; let y = 0;
    for (let i = 0; i < amps.length; i++) if (amps[i]) y += amps[i] * Math.sin((i + 1) * th);
    m = Math.max(m, Math.abs(y));
  }
  return m;
}
