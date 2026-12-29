import { describe, expect, it } from 'vitest';
import { compareInChunks } from '../../src/lib/worker-client/compare';
import { compare, comparisonReport } from '../../src/lib/compare/pipeline';
import { mulberry32 } from '../../src/lib/dsp/quantize';
import type { DecodedAudio } from '../../src/contracts';

function noise(n: number, seed: number) {
  const r = mulberry32(seed); const x = new Float32Array(n);
  // band-limited-ish: smoothed noise so true peak ≈ sample peak
  let p = 0; for (let i = 0; i < n; i++) { p = 0.7 * p + 0.3 * (r() * 2 - 1); x[i] = 0.3 * p; }
  return x;
}
const audio = (ch: Float32Array[], sr = 48000): DecodedAudio => ({ sourceId: 's', sampleRate: sr, channels: ch.length, frames: ch[0].length, float: ch, bitsPerSample: null });

describe('comparison pipeline (expected values from construction)', () => {
  it('includes all output channels and live input bytes in the resampling preflight', () => {
    const dimensions = (length: number) => ({ length, byteLength: length * 4 }) as Float32Array;
    const ref = audio(Array.from({ length: 8 }, () => dimensions(2 ** 24)), 192_000);
    const cand = audio(Array.from({ length: 8 }, () => dimensions(10_000_000)), 44_100);
    cand.float.map = () => { throw new Error('Channel allocation started before preflight'); };
    // Projected output alone is ~1.39 GB. Inputs plus output exceed 2 GiB.
    expect(() => compare(ref, cand)).toThrow('E_TOO_LARGE');
  });

  it('recovers an encoder-like delay and a −2.5 dB level offset, residual ≈ 0', () => {
    const sr = 48000, N = sr * 4, D = 1105, G = Math.pow(10, -2.5 / 20);
    const L = noise(N + D, 7), R = noise(N + D, 8);
    const ref = audio([L.slice(0, N), R.slice(0, N)]);
    // candidate = ref delayed by D samples (cand[n + D] = ref[n]) and attenuated by 2.5 dB
    const shift = (x: Float32Array) => { const y = new Float32Array(N + D); y.set(x.subarray(0, N), D); for (let i = 0; i < y.length; i++) y[i] *= G; return y; };
    const cand = audio([shift(ref.float[0]), shift(ref.float[1])]);
    const c = compare(ref, cand);
    expect(c.integerLag).toBe(D);
    expect(c.eligible).toBe(true);
    expect(c.overlap.frames).toBe(N);
    const net = (c.gain.gainsDb.cand ?? 0) - (c.gain.gainsDb.ref ?? 0);
    expect(net).toBeCloseTo(2.5, 2);
    expect(Math.abs(c.remeasured!.ref.integratedLufs! - c.remeasured!.cand.integratedLufs!)).toBeLessThanOrEqual(0.1);
    expect(c.residualRelDb!).toBeLessThan(-100);
    expect(c.remeasured!.ref.truePeakDbtp).toBeLessThanOrEqual(-1 + 0.01);
    expect(c.remeasured!.cand.truePeakDbtp).toBeLessThanOrEqual(-1 + 0.01);
  });

  it('keeps exact zero separate from finite and unavailable residuals', async () => {
    const input = audio([noise(48000, 42)]);
    for (const result of [compare(input, input), await compareInChunks(input, input, async () => {})]) {
      expect(comparisonReport(result, {})).toMatchObject({
        residualExactlyZero: true, residualRmsDb: null, residualRelDb: null,
      });
    }
  });

  it('refuses residuals for unrelated signals', () => {
    const N = 48000 * 2;
    const c = compare(audio([noise(N, 1), noise(N, 2)]), audio([noise(N, 3), noise(N, 4)]));
    expect(c.eligible).toBe(false);
    expect(c.residual).toBeNull();
  });
});
