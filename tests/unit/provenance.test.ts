import { expect, it } from 'vitest';
import type { DecodedAudio } from '../../src/contracts/index.ts';
import { predictProbability } from '../../src/lib/ml/evaluator.ts';
import { analyzeProvenance, provenanceModel } from '../../src/lib/provenance/index.ts';
import { extractProvenanceFeatures, provenanceFeatureNames } from '../../src/lib/provenance/features.ts';
import reference from '../../ml/parity-provenance.json';
import productionFixtures from '../../ml/parity-provenance-model.json';

function pcm(rate: number, bits: number, channels: number, seed: number, filtered = false): DecodedAudio {
  const frames = rate * 4;
  const scale = 2 ** (bits - 1);
  const quantum = bits === 24 ? 256 : 1;
  const int = Array.from({ length: channels }, (_, c) => {
    let state = seed + c;
    const values = Float32Array.from({ length: frames }, (_, i) => {
      if (seed === 0) return 0;
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return ((state >>> 16) - 32768) * (1 + Math.floor(i / 7819) % 3) / 262144;
    });
    const weights = Float64Array.from({ length: 129 }, (_, i) => {
      const n = i - 64;
      return (n ? Math.sin(Math.PI * .55 * n) / (Math.PI * n) : .55) * (.5 - .5 * Math.cos(Math.PI * i / 64));
    });
    return Int32Array.from(values, (sample, i) => {
      let value = sample;
      if (filtered) {
        value = 0;
        for (let k = 0; k < weights.length; k++) value += (values[i + k - 64] ?? 0) * weights[k];
      }
      return Math.floor(value * scale / quantum) * quantum;
    });
  });
  return { sourceId: '', sampleRate: rate, bitsPerSample: bits, frames, channels, int,
    float: int.map((channel) => Float32Array.from(channel, (code) => code / scale)) };
}

it.each(reference)('matches NumPy measurements for $rate Hz, $bits bit, seed $seed', (fixture) => {
  const audio = pcm(fixture.rate, fixture.bits, fixture.channels, fixture.seed, fixture.filtered);
  const result = extractProvenanceFeatures(audio)!;
  expect(result.sufficientSignal).toBe(fixture.sufficient);
  fixture.features.forEach((expected, i) => {
    expect(Math.abs(result.features[i] - expected), provenanceFeatureNames[i]).toBeLessThanOrEqual(1e-6);
  });
  expect(result.evidence.cutoff === null).toBe(fixture.cutoff === null);
  if (fixture.cutoff && result.evidence.cutoff) {
    for (const key of Object.keys(fixture.cutoff) as (keyof typeof fixture.cutoff)[]) {
      expect(Math.abs(result.evidence.cutoff[key] - fixture.cutoff[key])).toBeLessThanOrEqual(1e-6);
    }
  }
  const { timeSeconds, powerDbfs, bandEdgesHz } = result.evidence.highBandSpectrogram;
  expect(powerDbfs).toHaveLength(128);
  expect(timeSeconds).toHaveLength(128);
  expect(bandEdgesHz[0]).toBe(12000);
  expect(bandEdgesHz.at(-1)).toBe(fixture.rate / 2);
  for (const probe of fixture.bandProbes) {
    expect(Math.abs(powerDbfs[probe.frame][probe.band] - probe.db)).toBeLessThanOrEqual(1e-6);
  }
});

it('agrees with sklearn for shipped provenance weights', () => {
  for (const sample of productionFixtures) {
    const actual = predictProbability(provenanceModel.predictor, sample.features);
    expect(Math.abs(actual - sample.probability)).toBeLessThanOrEqual(1e-6);
  }
});

it('suppresses probability for unsupported and insufficient inputs', () => {
  const silent = pcm(48000, 24, 2, 0);
  expect(analyzeProvenance(silent)).toMatchObject({
    status: 'inconclusive', reason: 'insufficient-signal', priorLossyProbability: null,
    evidence: { cutoff: null, effectiveBits: 0 },
  });
  expect(analyzeProvenance({ ...silent, int: undefined })).toMatchObject({
    status: 'inconclusive', reason: 'unsupported-input', priorLossyProbability: null, evidence: null,
  });
  expect(analyzeProvenance({ ...silent, frames: 48000 })).toMatchObject({
    status: 'inconclusive', reason: 'unsupported-input', priorLossyProbability: null,
  });
});

it('preserves original integer PCM and reports effective resolution', () => {
  const audio = pcm(48000, 24, 2, 29);
  const before = audio.int!.map((values) => values.slice());
  expect(analyzeProvenance(audio).evidence).toMatchObject({ effectiveBits: 16, lsbOneFraction: 0 });
  expect(audio.int).toEqual(before);
});
