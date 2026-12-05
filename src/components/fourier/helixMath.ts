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
