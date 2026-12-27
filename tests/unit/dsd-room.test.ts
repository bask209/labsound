import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { bitStats, bandRiseDb, constantStream } from '../../src/components/dsd/DsdRoom';
import { parseDff, parseDsf, dsdSpectrum } from '../../src/lib/dsd';
import { sameBits } from '../../src/lib/dsd/compare';

describe('DSD room measurements', () => {
  it('pulse density equals (1 + level) / 2 for both educational modulators', () => {
    for (const order of [1, 2] as const) for (const x of [-0.5, -0.25, 0, 0.1, 0.25, 0.5]) {
      const s = bitStats(constantStream(x, order, 4096));
      expect(Math.abs(s.p - (1 + x) / 2)).toBeLessThan(2 / 4096 + 1e-9);
      expect(Math.abs(s.level - x)).toBeLessThan(4 / 4096 + 1e-9);
    }
  });
  it('knows the size of the piano file, so its progress is right when the response is compressed', () => {
    const size = Number(readFileSync('src/components/dsd/DsdRoom.tsx', 'utf8').match(/dsfBytes: (\d+)/)![1]);
    expect(size).toBe(readFileSync('public/audio/dsd/piano-nocturne.dsf').length);
  });
  it('the real 1 kHz file averages to its sine: one period has mean ≈ 0 and the quarter-period peak ≈ +0.25', () => {
    const d = parseDsf(new Uint8Array(readFileSync('public/audio/dsd/sine-1khz.dsf')));
    const period = d.sampleRate / 1000; // 2822.4 bits
    const whole = bitStats(d.bitsAt(0, 0, Math.round(period * 100))).level;
    expect(Math.abs(whole)).toBeLessThan(0.002);
    // 1/10-period windows around the crest and trough of a sine starting at phase 0
    const w = Math.round(period / 10), at = (frac: number) => bitStats(d.bitsAt(0, Math.round(period * (100 + frac)) - w / 2, w)).level;
    const expected = 0.25 * Math.sin(Math.PI / 10) / (Math.PI / 10); // mean of the sine over the window
    expect(at(0.25)).toBeCloseTo(expected, 1);
    expect(at(0.75)).toBeCloseTo(-expected, 1);
  });
  it('noise shaping: the raw stream is far noisier at 100–500 kHz than at 2–20 kHz', () => {
    const d = parseDsf(new Uint8Array(readFileSync('public/audio/dsd/sine-1khz.dsf')));
    const s = dsdSpectrum(d.channelBits(0), d.sampleRate, 262144);
    const rise = bandRiseDb(s.freqs, s.db, [2000, 20000], [100000, 500000]);
    expect(rise).toBeGreaterThan(30);
    expect(rise).toBeLessThan(80);
  });
  it('finds the same bits in the piano DSF and DFF, and one flipped bit', () => {
    const file = (name: string) => new Uint8Array(readFileSync(`public/audio/dsd/piano-nocturne.${name}`));
    const dsf = parseDsf(file('dsf')), dff = file('dff');
    expect(sameBits(dsf, parseDff(dff))).toBe(true);
    dff[dff.length - 1000] ^= 8;
    expect(sameBits(dsf, parseDff(dff))).toBe(false);
  });
});
