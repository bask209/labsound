import { describe, expect, it } from 'vitest';
import type { DecodedAudio } from '../../src/contracts';
import { compare } from '../../src/lib/compare/pipeline';
import { decideGain, measureLoudness, MATCH_TOLERANCE_LU, refineGain } from '../../src/lib/loudness/bs1770';

/**
 * Astra 6.3 audit H4: gating made integrated loudness non-linear in gain, so decideGain alone could
 * report a perfect match while the gained files differed by several LU.
 */
const SR = 48000;

function noise(seed: number, n: number) {
  let s = seed >>> 0;
  return Float32Array.from({ length: n }, () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 31 - 1;
  });
}
const gained = (x: Float32Array, db: number) => x.map((v) => v * 10 ** (db / 20));
const lufs = (x: Float32Array) => measureLoudness([x], SR).integratedLufs!;

/** Loud first second, a tail 9 dB quieter: on the quiet copy the tail falls under the −70 LUFS absolute gate. */
function pair() {
  const base = noise(7, 2 * SR);
  for (let i = SR; i < base.length; i++) base[i] *= 10 ** (-9 / 20);
  const ref = gained(base, -20 - lufs(base));
  const cand = gained(ref, -46);
  return { ref, cand };
}
const audio = (ch: Float32Array): DecodedAudio =>
  ({ sourceId: 'x', sampleRate: SR, channels: 1, frames: ch.length, float: [ch], bitsPerSample: 32 } as DecodedAudio);

describe('verified level matching (H4)', () => {
  it('decideGain alone leaves a real mismatch on this pair', () => {
    const { ref, cand } = pair();
    const d = decideGain({ ref: measureLoudness([ref], SR), cand: measureLoudness([cand], SR) }, 'ref');
    const after = Math.abs(lufs(gained(ref, d.gainsDb.ref)) - lufs(gained(cand, d.gainsDb.cand)));
    expect(d.residualMismatchLu).toBe(0);
    expect(after).toBeGreaterThan(1);
  });

  it('refineGain brings the gained pair within tolerance and records the measured residual', () => {
    const { ref, cand } = pair();
    const d = decideGain({ ref: measureLoudness([ref], SR), cand: measureLoudness([cand], SR) }, 'ref', { maxTruePeakDbtp: -1 });
    const measure = (g: Record<string, number>) => ({
      ref: measureLoudness([gained(ref, g.ref)], SR), cand: measureLoudness([gained(cand, g.cand)], SR),
    });
    const r = refineGain(d, measure(d.gainsDb), measure, { maxTruePeakDbtp: -1 });
    expect(r.changed).toBe(true);
    expect(r.decision.status).not.toBe('refused');
    expect(r.decision.residualMismatchLu).toBeLessThanOrEqual(MATCH_TOLERANCE_LU);
    const check = Math.abs(lufs(gained(ref, r.decision.gainsDb.ref)) - lufs(gained(cand, r.decision.gainsDb.cand)));
    expect(check).toBeLessThanOrEqual(MATCH_TOLERANCE_LU);
    expect(Math.max(r.reports.ref.truePeakDbtp, r.reports.cand.truePeakDbtp)).toBeLessThanOrEqual(-1 + 1e-6);
  });

  it('refuses when the mismatch cannot be closed', () => {
    const { ref, cand } = pair();
    const d = decideGain({ ref: measureLoudness([ref], SR), cand: measureLoudness([cand], SR) }, 'ref');
    const stuck = () => ({ ref: measureLoudness([ref], SR), cand: measureLoudness([gained(ref, -3)], SR) });
    const r = refineGain(d, stuck(), stuck);
    expect(r.decision.status).toBe('refused');
    expect(r.decision.reasonCodes).toContain('loudness.reason.residualMismatch');
    expect(r.decision.residualMismatchLu).toBeGreaterThan(MATCH_TOLERANCE_LU);
  });

  it('the comparison pipeline reports the verified gains', () => {
    const { ref, cand } = pair();
    const c = compare(audio(ref), audio(cand));
    expect(c.gain.status).not.toBe('refused');
    expect(c.gain.residualMismatchLu).toBeLessThanOrEqual(MATCH_TOLERANCE_LU);
    expect(Math.abs(c.remeasured!.ref.integratedLufs! - c.remeasured!.cand.integratedLufs!)).toBeLessThanOrEqual(MATCH_TOLERANCE_LU);
  });
});
