import { describe, expect, it } from 'vitest';
import { measureLoudness } from '../../src/lib/loudness/bs1770';
import { measureFast, measureSetting, render, shifted, untouched, CEILING_DB } from '../../src/components/loudness/levelModel';
import { mulberry32 } from '../../src/lib/dsp/quantize';

// 4 s of "music-like" signal: a quiet tone bed with short loud drum-like bursts, peak 0.5 (≈ −6 dBFS).
const FS = 48000;
function signal(): Float32Array[] {
  const rnd = mulberry32(7), n = 4 * FS, l = new Float32Array(n), r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const bed = 0.08 * Math.sin(2 * Math.PI * 220 * i / FS);
    const hit = (i % (FS / 2)) < 2400 ? 0.42 * Math.exp(-((i % (FS / 2)) / 600)) * (rnd() * 2 - 1) : 0;
    l[i] = bed + hit; r[i] = 0.9 * bed + hit;
  }
  return [l, r];
}

describe('level lab model', () => {
  const ch = signal(), base = measureFast(ch, FS);
  it('the fast meter matches the full BS.1770 meter (integrated loudness, sample peak, crest)', () => {
    for (const [sig, rate] of [[ch, FS], [render(ch, FS, 9, 'limit').ch, FS], [[ch[0].slice(0, 44100 * 3 + 777)], 44100]] as const) {
      const fast = measureFast(sig as Float32Array[], rate), full = measureLoudness(sig as Float32Array[], rate);
      expect(Math.abs(fast.integratedLufs! - full.integratedLufs!)).toBeLessThan(0.01);
      expect(fast.samplePeakDbfs).toBeCloseTo(full.samplePeakDbfs, 6);
      expect(fast.crestFactorDb).toBeCloseTo(full.crestFactorDb, 4);
    }
  });
  it('a pure gain shifts every level by exactly the gain and keeps the gaps (checked against a full measurement)', () => {
    const g = -6;
    expect(untouched(base, g, 'clip')).toBe(true);
    const fast = shifted(base, g), full = measureLoudness(ch.map((c) => c.map((v) => v * 10 ** (g / 20))), FS);
    expect(fast.integratedLufs!).toBeCloseTo(full.integratedLufs!, 2);
    expect(fast.samplePeakDbfs).toBeCloseTo(full.samplePeakDbfs, 2);
    expect(fast.crestFactorDb).toBeCloseTo(full.crestFactorDb, 2);
    expect(fast.plrDb!).toBeCloseTo(base.samplePeakDbfs - base.integratedLufs!, 6);
  });
  it('clipping holds the sample peak at full scale, raises loudness less than the gain and shrinks the gaps', () => {
    const g = 12, p = measureSetting(ch, FS, base, g, 'clip');
    expect(p.processed).toBe(true);
    expect(p.samplePeakDbfs).toBeLessThanOrEqual(CEILING_DB.clip + 1e-6);
    expect(p.touched).toBeGreaterThan(0);
    expect(p.integratedLufs! - base.integratedLufs!).toBeLessThan(g);
    expect(p.crestFactorDb).toBeLessThan(base.crestFactorDb - 3);
  });
  it('the limiter keeps samples under −1 dBFS while loudness keeps rising with the drive', () => {
    const a = measureSetting(ch, FS, base, 6, 'limit'), b = measureSetting(ch, FS, base, 12, 'limit');
    const out = render(ch, FS, 12, 'limit').ch;
    expect(Math.max(...out.map((c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0)))).toBeLessThanOrEqual(10 ** (-1 / 20) + 1e-6);
    expect(b.integratedLufs!).toBeGreaterThan(a.integratedLufs! + 3);
    expect(b.plrDb!).toBeLessThan(a.plrDb!);
  });
});
