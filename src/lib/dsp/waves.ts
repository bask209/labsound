/** Two-tone superposition used by the Wave Room (closed form, Float64). */
export interface Tone { f: number; a: number; phase: number } // Hz, linear amplitude, radians

export function tone(t: number, w: Tone): number { return w.a * Math.sin(2 * Math.PI * w.f * t + w.phase); }

/** Sample A, B and A+B at `fs` over `n` samples starting at t=0. */
export function sampleTones(a: Tone, b: Tone, fs: number, n: number) {
  const A = new Float64Array(n), B = new Float64Array(n), S = new Float64Array(n);
  for (let i = 0; i < n; i++) { const t = i / fs; A[i] = tone(t, a); B[i] = tone(t, b); S[i] = A[i] + B[i]; }
  return { A, B, S };
}

export const beatFrequency = (a: Tone, b: Tone) => Math.abs(a.f - b.f);

/** Envelope of A+B for equal amplitudes: |2A cos(π(f1−f2)t − φ/2)| where φ = φB − φA. */
export function equalAmpEnvelope(a: Tone, b: Tone, t: number): number {
  return Math.abs(2 * a.a * Math.cos(Math.PI * (a.f - b.f) * t - (b.phase - a.phase) / 2));
}

/** Wavelength in metres for an acoustic wave at speed c (default 343 m/s, air at 20 °C). */
export const wavelength = (f: number, c = 343) => c / f;
