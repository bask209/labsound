import { expect, it } from 'vitest';
import { harmonicAngle, mixTime } from '../../src/components/fourier/helixMath';

it('places harmonic n at its analytical phase at the worklet position', () => {
  const n = { n: 3, amp: 0.5, phase: Math.PI / 6 };
  // At 8000 Hz, 10 frames is 1/800 s. A 200 Hz fundamental has made a quarter turn.
  const t = mixTime(10, 8000);
  expect(t).toBe(0.00125);
  const angle = harmonicAngle(n, 200, t);
  expect(angle).toBeCloseTo(5 * Math.PI / 3, 13);
  expect(n.amp * Math.cos(angle)).toBeCloseTo(1 / 4, 13);
  expect(n.amp * Math.sin(angle)).toBeCloseTo(-Math.sqrt(3) / 4, 13);
});

it('returns to the same complex point after one harmonic period', () => {
  const n = { n: 5, amp: 0.25, phase: -Math.PI / 2 };
  const angle = harmonicAngle(n, 220, 1 / 1100);
  expect(angle).toBeCloseTo(3 * Math.PI / 2, 13);
  expect(n.amp * Math.sin(angle)).toBeCloseTo(-0.25, 13);
});
