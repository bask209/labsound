import { it, expect } from 'vitest';
import { resample } from '../../src/lib/dsp/resample';
import cases from '../../fixtures/golden/resample.json';
import timing from '../../fixtures/golden/resample-timing.json';
import { closeArray } from './check';

it.each(cases)('$id $kind target $targetDb dB, tolerance $dbTol dB, delay ±$phaseTolSamples samples', f => {
  const x = Float32Array.from({ length: f.length }, (_, i) =>
    f.amplitude * Math.sin(2 * Math.PI * f.inputHz / f.src * i));
  const y = resample(x, f.src, f.dst, { quality: 'high' });
  expect(y.length).toBe(f.outLength);
  // Single-bin projection on the output time grid, with phase referred to sample zero.
  // All evaluation frequencies complete whole cycles inside the guarded rectangle.
  let sine = 0, cosine = 0;
  for (let i = f.start; i < f.start + f.count; i++) {
    const phase = 2 * Math.PI * f.probeHz / f.dst * i;
    sine += y[i] * Math.sin(phase);
    cosine += y[i] * Math.cos(phase);
  }
  const amplitude = 2 * Math.hypot(sine, cosine) / f.count;
  const gainDb = 20 * Math.log10(amplitude / f.amplitude);
  if (f.kind === 'pass') {
    closeArray([gainDb], [f.targetDb], f.dbTol);
    const delaySamples = Math.atan2(cosine, sine) * f.dst / (2 * Math.PI * f.probeHz);
    closeArray([delaySamples], [0], f.phaseTolSamples);
  } else {
    expect(gainDb).toBeLessThanOrEqual(f.targetDb);
  }
});

it.each(timing)('$id impulse time ±$indexTol frames, interior DC ±$dcTolDb dB', f => {
  const impulse = new Float32Array(f.length);
  impulse[f.impulse] = 1;
  const pulse = resample(impulse, f.src, f.dst, { quality: 'high' });
  expect(pulse.length).toBe(f.outLength);
  const peak = pulse.reduce((best, x, i) => Math.abs(x) > Math.abs(pulse[best]) ? i : best, 0);
  closeArray([peak], [f.peak], f.indexTol);
  if (f.src === f.dst) {
    closeArray(pulse, impulse, f.indexTol);
    pulse[f.impulse] = 0;
    expect(impulse[f.impulse]).toBe(1);
  }
  const dc = resample(new Float32Array(f.length).fill(f.dc), f.src, f.dst, { quality: 'high' });
  let worst = 0;
  expect(dc).toHaveLength(f.outLength);
  for (let i = f.guard; i < dc.length - f.guard; i++) {
    worst = Math.max(worst, Math.abs(20 * Math.log10(dc[i] / f.dc)));
  }
  expect(worst).toBeLessThanOrEqual(f.dcTolDb);
});
