import { describe, it, expect } from 'vitest';
import { makeCdVersion } from '../../src/components/games/cdVersion';

const tone = (f: number, a = 0.5, n = 48000) => Float32Array.from({ length: n }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / 48000));
const relDb = (ref: Float32Array, cd: Float32Array, from = 2000, to = ref.length - 2000) => {
  let se = 0, ss = 0; for (let i = from; i < to; i++) { const d = cd[i] - ref[i]; se += d * d; ss += ref[i] * ref[i]; }
  return 10 * Math.log10(se / ss);
};

describe('Beyond CD processing (tolerances fixed before measuring)', () => {
  it('a 1 kHz tone survives CD specification: difference set by 16-bit TPDF noise, not by the resamplers', () => {
    const { ref, cd } = makeCdVersion(tone(1000), 48000, 1);
    // Theory: TPDF error variance = Δ²/4 with Δ = 2^-15 → 1.86e-10; tone power = (0.5·10^(-1/20))²/2 = 0.0993
    // → −87.3 dB. Accept −89…−84 dB (resampler passband error must stay well below the dither floor).
    const d = relDb(ref, cd);
    expect(d).toBeLessThan(-84); expect(d).toBeGreaterThan(-89);
  });
  it('a 22.5 kHz tone (above CD Nyquist 22.05 kHz) is removed: difference ≈ 0 dB', () => {
    const { ref, cd } = makeCdVersion(tone(22500), 48000, 2);
    expect(relDb(ref, cd)).toBeGreaterThan(-1);
    expect(relDb(ref, cd)).toBeLessThan(1);
  });
  it('keeps length and timing (no added delay)', () => {
    const x = tone(440); const { ref, cd } = makeCdVersion(x, 48000, 3);
    expect(cd.length).toBe(ref.length);
    let best = 0, bestLag = 99;
    for (let lag = -5; lag <= 5; lag++) { let s = 0; for (let i = 1000; i < 47000; i++) s += ref[i] * cd[i + lag]; if (s > best) { best = s; bestLag = lag; } }
    expect(bestLag).toBe(0);
  });
});
