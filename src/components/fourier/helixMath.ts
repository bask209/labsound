export interface Harmonic {
  n: number;
  amp: number;
  phase: number;
}

export function harmonicAngle(partial: Harmonic, f0: number, seconds: number): number {
  return 2 * Math.PI * partial.n * f0 * seconds + partial.phase;
}

export function mixTime(positionFrames: number, contextRate: number): number {
  return positionFrames / contextRate;
}

/** Angle of harmonic n at visual time `periods` (measured in periods of the fundamental). */
export function angleAtPeriods(partial: Harmonic, periods: number): number {
  return 2 * Math.PI * partial.n * periods + partial.phase;
}

/** Value of the mix x(t) = Σ aₙ sin(2π n t + φₙ) at `periods` of the fundamental. */
export function sumAt(partials: readonly Harmonic[], periods: number): number {
  let y = 0;
  for (const p of partials) y += p.amp * Math.sin(angleAtPeriods(p, periods));
  return y;
}

/**
 * Tip-to-tail phasor chain at a given time. Point 0 is the origin; point i+1 is the tip of
 * phasor i. Coordinates are mathematical (x = real, y = imaginary, y up), in amplitude units.
 */
export function phasorChain(partials: readonly Harmonic[], periods: number): { x: number; y: number }[] {
  const out = [{ x: 0, y: 0 }];
  let x = 0, y = 0;
  for (const p of partials) {
    const a = angleAtPeriods(p, periods);
    x += p.amp * Math.cos(a);
    y += p.amp * Math.sin(a);
    out.push({ x, y });
  }
  return out;
}

/** Wrap an angle to (−π, π]. */
export function wrapPhase(a: number): number {
  const w = a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
  return w <= -Math.PI ? w + 2 * Math.PI : w;
}

/**
 * Inverse of the phasor drawing: dragging the tip of harmonic n to a vector (dx, dy) from its
 * centre (mathematical orientation, y up) at time `periods` sets this amplitude and phase.
 */
export function editFromDrag(n: number, dx: number, dy: number, periods: number, maxAmp: number): { amp: number; phase: number } {
  const amp = Math.min(maxAmp, Math.hypot(dx, dy));
  const angle = Math.atan2(dy, dx);
  return { amp, phase: wrapPhase(angle - 2 * Math.PI * n * periods) };
}
