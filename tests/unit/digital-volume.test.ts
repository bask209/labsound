import { describe, it, expect } from 'vitest';
import { digitalVolumePath } from '../../src/components/hardware/digitalVolumePath';

const sr = 48000;
const sine = Float32Array.from({ length: sr }, (_, i) => 0.999 * Math.sin((2 * Math.PI * 997.3 * i) / sr));

describe('digitalVolumePath', () => {
  it('16-bit TPDF at 0 dB: SNR of a full-scale sine ≈ 6.02·16 + 1.76 − 4.77 dB', () => {
    const snrDb = digitalVolumePath([sine], 0, 16, true).snrDb!;
    expect(Math.abs(snrDb - (6.02 * 16 + 1.76 - 4.77))).toBeLessThan(0.5);
  });
  it('every dB of software attenuation costs one dB of SNR', () => {
    const a = digitalVolumePath([sine], 0, 16, true).snrDb!, b = digitalVolumePath([sine], 48, 16, true).snrDb!;
    expect(Math.abs(a - b - 48)).toBeLessThan(0.5);
  });
  it('a 24-bit path at −48 dB still beats a 16-bit path at 0 dB', () => {
    expect(digitalVolumePath([sine], 48, 24, true).snrDb!).toBeGreaterThan(digitalVolumePath([sine], 0, 16, true).snrDb!);
  });
  it('identical samples give +∞ (no invented floor) and silence gives null (Astra A1)', () => {
    const q = Float32Array.from({ length: 4800 }, (_, i) => Math.round(0.5 * Math.sin(i / 7) * 2 ** 23) / 2 ** 23);
    expect(digitalVolumePath([q], 0, 24, false).snrDb).toBe(Infinity);
    expect(digitalVolumePath([new Float32Array(4800)], 0, 16, true).snrDb).toBeNull();
  });
});
