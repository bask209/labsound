import { describe, it, expect } from 'vitest';
import { shortTermSeries, limit } from '../../src/lib/loudness/series';
import { measureLoudness } from '../../src/lib/loudness/bs1770';

const sr = 48000;
const sine = (f: number, dbfs: number, s: number) => Float32Array.from({ length: Math.round(s * sr) }, (_, i) => 10 ** (dbfs / 20) * Math.sin((2 * Math.PI * f * i) / sr));

describe('shortTermSeries', () => {
  it('EBU Tech 3341: stereo 1 kHz at −23 dBFS reads −23.0 LUFS short-term', () => {
    const x = sine(1000, -23, 6);
    const { t, lufs } = shortTermSeries([x, x], sr);
    expect(t[0]).toBeCloseTo(3, 6);
    expect(lufs.length).toBe(31);
    for (const v of lufs) expect(Math.abs(v + 23)).toBeLessThan(0.05);
  });
  it('agrees with the reference meter maximum short-term loudness', () => {
    const a = sine(500, -30, 4), b = sine(500, -12, 4), x = new Float32Array(8 * sr); x.set(a); x.set(b, a.length);
    const s = shortTermSeries([x, x], sr), r = measureLoudness([x, x], sr);
    expect(Math.abs(Math.max(...s.lufs) - r.shortTermMaxLufs!)).toBeLessThan(0.05);
  });
});

describe('limit', () => {
  it('never exceeds the ceiling and keeps length', () => {
    const x = Float32Array.from(sine(100, -3, 2), (v, i) => v + (i % 4800 === 0 ? 0.9 : 0));
    const [y] = limit([x], sr, 12, -1);
    expect(y.length).toBe(x.length);
    let p = 0; for (const v of y) p = Math.max(p, Math.abs(v));
    expect(20 * Math.log10(p)).toBeLessThanOrEqual(-1 + 1e-6);
  });
  it('is transparent when nothing reaches the ceiling', () => {
    const x = sine(440, -20, 1);
    const [y] = limit([x], sr, 0, -1);
    for (let i = 0; i < x.length; i++) expect(y[i]).toBeCloseTo(x[i], 7);
  });
  it('raises loudness and lowers loudness range on dynamic material', () => {
    const q = sine(300, -20, 4), l = sine(300, -8, 4), x = new Float32Array(8 * sr); x.set(q); x.set(l, q.length);
    const before = measureLoudness([x, x], sr), [y] = limit([x], sr, 12, -1), after = measureLoudness([y, y], sr);
    expect(after.integratedLufs!).toBeGreaterThan(before.integratedLufs! + 3);
    expect(after.loudnessRangeLu!).toBeLessThan(before.loudnessRangeLu!);
  });
  it('below the ceiling the limiter applies no gain reduction: output = input × drive (Astra A3)', () => {
    const fs = 48000, x = Float32Array.from({ length: fs }, (_, i) => 0.3 * Math.sin(i / 11));
    const [y] = limit([x], fs, 1, -1), g = 10 ** (1 / 20);
    for (let i = 0; i < x.length; i += 97) expect(Math.abs(y[i] - x[i] * g)).toBeLessThanOrEqual(1e-6);
  });
});

