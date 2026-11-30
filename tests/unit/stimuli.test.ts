import { expect, it } from 'vitest';
import { toneSamples, lowpassNoise, withGap } from '../../src/lib/dsp/stimuli';
import { amplitudeSpectrumDb } from '../../src/lib/dsp/spectrum';

it('stimuli: peak ≤ 1, gap is silent and centred, noise has no energy near 20 kHz', () => {
  const fs = 48000;
  const n = lowpassNoise(fs, 400, 8000, 3);
  expect(Math.max(...n.map(Math.abs))).toBeLessThanOrEqual(1);
  const g = withGap(n, fs, 10);
  const mid = Math.floor(g.length / 2);
  for (let i = mid - 200; i < mid + 200; i++) expect(g[i]).toBe(0); // 10 ms = 480 samples centred
  const { freqs, db } = amplitudeSpectrumDb(n.subarray(0, 16384), fs, { window: 'blackman-harris' });
  const at = (hz: number) => db[Math.round((hz / fs) * 16384)];
  expect(at(12000) - at(1000)).toBeLessThan(-60); // FIR stopband: ≥ 60 dB below passband well above fc
  expect(at(20000) - at(1000)).toBeLessThan(-60);
  expect(freqs.length).toBe(8193);
  expect(toneSamples(1000, fs, 10).length).toBe(480);
});
