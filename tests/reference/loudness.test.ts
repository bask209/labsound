import { it, expect } from 'vitest';
import { measureLoudness, decideGain } from '../../src/lib/loudness/bs1770';
import cases from '../../fixtures/golden/loudness.json';
import gains from '../../fixtures/golden/gain.json';
import { closeArray } from './check';

type Fixture = (typeof cases)[number];
function signal(f: Fixture, gainDb = 0) {
  const lengths = f.segments.map(([seconds]) => Math.round(seconds * f.fs));
  const x = new Float32Array(lengths.reduce((a, b) => a + b, 0));
  const n = Math.round(f.rampMs * f.fs / 1000);
  let i = 0;
  for (const [j, [, db]] of f.segments.entries()) {
    const end = i + lengths[j];
    const amplitude = 10 ** (db / 20);
    for (; i < end; i++) {
      const offset = Math.min(i, x.length - 1 - i);
      const ramp = offset < n ? .5 - .5 * Math.cos(Math.PI * offset / n) : 1;
      x[i] = amplitude * ramp * Math.sin((2 * Math.PI * f.hz / f.fs) * i + f.phase);
    }
  }
  if (gainDb !== 0) {
    const scale = 10 ** (gainDb / 20);
    for (let i = 0; i < x.length; i++) x[i] *= scale;
  }
  return Array.from({ length: f.channels }, () => x.slice());
}

it.each(cases)('$id loudness ±$luTol LU, dBTP ±$tpTol, sample peak ±$samplePeakTol dB', f => {
  const x = signal(f);
  const range = { start: f.range?.[0] ?? 0, end: f.range?.[1] ?? x[0].length, sampleRate: f.fs };
  const r = measureLoudness(x, f.fs, f.range ? { range } : undefined);
  expect(r.range).toEqual(range);
  closeArray(r.channelWeights, Array(f.channels).fill(1), f.indexTol);
  for (const metric of ['integratedLufs', 'momentaryMaxLufs', 'shortTermMaxLufs'] as const) {
    const target = f.expected[metric];
    if (target === null) expect(r[metric]).toBeNull();
    else {
      expect(r[metric]).toBeTypeOf('number');
      closeArray([r[metric]!], [target], f.luTol);
    }
  }
  closeArray([r.samplePeakDbfs], [f.expected.samplePeakDbfs], f.samplePeakTol);
  closeArray([r.truePeakDbtp], [f.expected.truePeakDbtp], f.tpTol);
  if (f.lraLu !== null) {
    expect(r.loudnessRangeLu).toBeTypeOf('number');
    closeArray([r.loudnessRangeLu!], [f.lraLu], f.luTol);
  }
});

it.each(gains)('$id net gains ±$dbTol dB and remeasured residual ≤$residualLuTol LU', f => {
  const a = cases.find(x => x.id === f.a)!, b = cases.find(x => x.id === f.b)!;
  const first = measureLoudness(signal(a), a.fs), second = measureLoudness(signal(b), b.fs);
  // Supply the independently known I and TP to isolate the gain arithmetic.
  const reports = { A: { ...first, ...a.expected }, B: { ...second, ...b.expected } };
  const opts = f.maxTruePeakDbtp === null ? undefined : { maxTruePeakDbtp: f.maxTruePeakDbtp };
  const decision = decideGain(reports, 'A', opts);
  expect(decision.referenceId).toBe('A');
  expect(['matched', 'matched-with-warning']).toContain(decision.status);
  closeArray([decision.gainsDb.A, decision.gainsDb.B], f.gains, f.dbTol);
  closeArray([Math.abs(decision.commonAttenuationDb)], [f.commonMagnitude], f.dbTol);
  const correctedA = measureLoudness(signal(a, decision.gainsDb.A), a.fs);
  const correctedB = measureLoudness(signal(b, decision.gainsDb.B), b.fs);
  expect(correctedA.integratedLufs).toBeTypeOf('number');
  expect(correctedB.integratedLufs).toBeTypeOf('number');
  closeArray([correctedA.integratedLufs!], [correctedB.integratedLufs!], f.residualLuTol);
  expect(Math.max(correctedA.truePeakDbtp, correctedB.truePeakDbtp))
    .toBeLessThanOrEqual((f.maxTruePeakDbtp ?? -1) + a.tpTol);
});
