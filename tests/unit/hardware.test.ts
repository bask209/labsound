import { expect, it } from 'vitest';
import { requiredVoltage } from '../../src/components/hardware/HardwareRoom';
it('headphone voltage from sensitivity (hand-computed values)', () => {
  // 100 dB SPL/mW, 32 Ω, 100 dB SPL target -> 1 mW -> V = sqrt(1e-3·32) = 0.178885 V
  const a = requiredVoltage(100, 'mW', 32, 100); expect(a.mw).toBeCloseTo(1, 12); expect(a.v).toBeCloseTo(0.1788854382, 9);
  // +10 dB needs 10× power
  expect(requiredVoltage(100, 'mW', 32, 110).mw).toBeCloseTo(10, 10);
  // 110 dB SPL/V at 110 dB -> 1 V; into 300 Ω = 3.333 mW
  const b = requiredVoltage(110, 'V', 300, 110); expect(b.v).toBeCloseTo(1, 12); expect(b.mw).toBeCloseTo(3.3333333, 6);
});
