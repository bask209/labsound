import { describe, expect, it } from 'vitest';
import { buildChain, PRESETS } from '../../src/components/mastering/MasteringStudio';
import { ltasDb } from '../../src/lib/mastering/ltas';
import { master } from '../../src/lib/mastering';

describe('Mastering Studio', () => {
  it('builds the chain in the documented order and bypasses inactive stages', () => {
    const c = buildChain(PRESETS.flat);
    expect(c.map((s) => s.kind)).toEqual(['eq', 'eq', 'eq', 'compressor', 'gain', 'clipper', 'limiter']);
    expect(c.every((s) => s.bypass)).toBe(true);
    const o = buildChain(PRESETS.over);
    expect(o.filter((s) => !s.bypass).length).toBe(7);
  });
  it('the untouched preset returns the input samples unchanged and records nothing', () => {
    const L = Float32Array.from({ length: 48000 }, (_, i) => 0.3 * Math.sin(i / 9)), R = L.slice();
    const r = master(buildChain(PRESETS.flat), { sampleRate: 48000, channels: [L, R] });
    expect(r.records).toEqual([]);
    expect(Array.from(r.audio.channels[0])).toEqual(Array.from(L));
  });
  it('long-term spectrum reads a bin-centred −6 dBFS sine at −6 dB', () => {
    const fs = 48000, f = (100 * fs) / 4096, a = 10 ** (-6 / 20);
    const x = Float32Array.from({ length: fs * 2 }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / fs));
    const { db } = ltasDb([x, x], fs);
    expect(db[100]).toBeCloseTo(-6, 1);
  });
  it('the loud preset raises integrated loudness and respects the −1 dBTP ceiling', () => {
    const fs = 48000;
    let s = 1; const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 2 - 1;
    const env = (i: number) => (i % 12000 < 600 ? 1 : 0.15);
    const L = Float32Array.from({ length: fs * 6 }, (_, i) => 0.25 * env(i) * rnd()), R = Float32Array.from(L, (v) => v * 0.9);
    const r = master(buildChain(PRESETS.loud), { sampleRate: fs, channels: [L, R] });
    expect(r.gainStaging.output.integratedLufs!).toBeGreaterThan(r.gainStaging.input.integratedLufs! + 3);
    expect(r.gainStaging.output.truePeakDbtp).toBeLessThanOrEqual(-1 + 0.05);
  });
});
