import { expect } from 'vitest';
import { readFileSync } from 'node:fs';

/** Absolute error over every entry. NaN or an unexpected length fails the assertion. */
export function closeArray(actual: ArrayLike<number>, expected: ArrayLike<number>, tolerance: number) {
  expect(actual.length).toBe(expected.length);
  let worst = 0;
  for (let i = 0; i < actual.length; i++) {
    worst = Math.max(worst, Math.abs(actual[i] - expected[i]));
  }
  expect(worst).toBeLessThanOrEqual(tolerance);
}

export function readSignal(name: string): Float32Array {
  const bytes = readFileSync(new URL('../../fixtures/golden/' + name, import.meta.url));
  return Float32Array.from({ length: bytes.length / 4 }, (_, i) => bytes.readFloatLE(i * 4));
}
