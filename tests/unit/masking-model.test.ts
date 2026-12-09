import { describe, it, expect } from 'vitest';
import { bark, spreading, modelThreshold } from '../../src/components/perception/MaskingMap';

describe('masking model (illustrative)', () => {
  it('Bark scale: 1 kHz ≈ 8.5 Bark, 4 kHz ≈ 17.3 Bark', () => {
    expect(bark(1000)).toBeCloseTo(8.51, 1);
    expect(bark(4000)).toBeCloseTo(17.3, 0);
  });
  it('Schroeder spreading peaks near 0 dB at dz = 0 and slopes ≈ +25 dB/Bark below, −10 dB/Bark above', () => {
    expect(Math.abs(spreading(0))).toBeLessThan(0.5);
    expect(spreading(-3) - spreading(-4)).toBeGreaterThan(20);
    expect(spreading(3) - spreading(4)).toBeGreaterThan(8);
    expect(spreading(3) - spreading(4)).toBeLessThan(11);
  });
  it('upward spread of masking: one octave above masks more than one octave below', () => {
    expect(modelThreshold(2000)).toBeGreaterThan(modelThreshold(500));
  });
});
