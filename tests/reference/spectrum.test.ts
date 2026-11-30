import { it, expect } from 'vitest';
import type { WindowName } from '../../src/contracts';
import { amplitudeSpectrumDb } from '../../src/lib/dsp/spectrum';
import cases from '../../fixtures/golden/spectrum.json';
import { closeArray } from './check';

it.each(cases)('$id spectral ordinates and scalloping ±$dbTol dB, grid ±$freqTol Hz', f => {
  const { db, freqs } = amplitudeSpectrumDb(Float64Array.from(f.x), f.fs, { window: f.window as WindowName });
  expect(db).toHaveLength(f.x.length / 2 + 1);
  expect(freqs).toHaveLength(db.length);
  const measured = f.bins.map(i => db[i]);
  closeArray(measured, f.db, f.dbTol);
  closeArray(f.bins.map(i => freqs[i]), f.freqs, f.freqTol);
  if (f.scallopingLossDb !== null) closeArray([-Math.max(...measured)], [f.scallopingLossDb], f.dbTol);
});
