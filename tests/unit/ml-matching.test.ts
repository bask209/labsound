import { expect, it } from 'vitest';
import type { DecodedAudio } from '../../src/contracts/index.ts';
import { extractMatchingFeatures } from '../../src/lib/ml/matching-features.ts';
import { predictProbability, type BinaryModel } from '../../src/lib/ml/evaluator.ts';
import matchingFixtures from '../../ml/parity-matching.json';
import evaluationFixtures from '../../ml/parity-evaluator.json';
import { analyzeMatching, matchingModel } from '../../src/lib/ml/index.ts';
import productionFixtures from '../../ml/parity-matching-model.json';

function signal(frames: number, seed: number) {
  return Float32Array.from({ length: frames }, (_, i) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return ((seed >>> 16) - 32768) * (1 + Math.floor(i / 7819) % 3) / 262144;
  });
}

const audio = (signal: Float32Array, sampleRate: number): DecodedAudio => ({
  sourceId: '', sampleRate, frames: signal.length, channels: 1, float: [signal], bitsPerSample: null,
});

it.each(matchingFixtures)('matches NumPy candidate features at $rate Hz, seed $seed', (fixture) => {
  const ref = signal(4 * fixture.rate, fixture.seed);
  const lag = fixture.sourceLag;
  const cand = lag === null ? signal(ref.length, fixture.seed + 1)
    : Float32Array.from(ref, (_, i) => (ref[i - lag] ?? 0) * -.625);
  const result = extractMatchingFeatures(audio(ref, fixture.rate), audio(cand, fixture.rate));
  expect(result?.ambiguous).toBe(fixture.ambiguous);
  expect(result?.candidates.map((r) => r.lagSeconds)).toEqual(fixture.candidates.map((r) => r.lagSeconds));
  fixture.candidates.forEach((candidate, i) => {
    candidate.features.forEach((expected, j) => {
      expect(Math.abs(result!.candidates[i].features[j] - expected)).toBeLessThanOrEqual(1e-6);
    });
  });
  if (lag !== null) expect(Math.abs(result!.candidates[0].lagSeconds - lag / fixture.rate)).toBeLessThan(1 / 8000);
});

it.each(evaluationFixtures.models)('reproduces sklearn $model.estimator.kind probabilities', (fixture) => {
  const model = fixture.model as BinaryModel;
  evaluationFixtures.features.forEach((features, index) => {
    expect(Math.abs(predictProbability(model, features, false) - fixture.raw[index])).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(predictProbability(model, features) - fixture.calibrated[index])).toBeLessThanOrEqual(1e-6);
  });
  expect(() => predictProbability(model, [0, Number.NaN, 0])).toThrow(RangeError);
});

it.each(['same', 'rank', 'master'] as const)('matches sklearn for the shipped %s weights', (task) => {
  for (const { features, probability } of productionFixtures[task]) {
    expect(Math.abs(predictProbability(matchingModel[task], features) - probability)).toBeLessThanOrEqual(1e-6);
  }
});

it('abstains on low-information audio and flags unsupported audio', () => {
  const empty = audio(new Float32Array(48000 * 4), 48000);
  expect(analyzeMatching(empty, empty)).toMatchObject({
    sameRecordingProbability: null, ambiguous: true, abstain: true, outOfDistribution: false,
  });
  expect(analyzeMatching(empty, { ...empty, sampleRate: 96000 })).toMatchObject({
    sameRecordingProbability: null, abstain: true, outOfDistribution: true,
  });
});

it('returns advisory scores and preserves deterministic proposals on a known shift', () => {
  const rate = 48000;
  const lag = 414;
  const a = signal(rate * 4, 21);
  const b = Float32Array.from(a, (_, i) => a[i - lag] ?? 0);
  const result = analyzeMatching(audio(a, rate), audio(b, rate));
  expect(result.decisionSource).toBe('deterministic');
  expect(result.candidates[0].lagSeconds).toBe(lag / rate);
  expect(result.sameRecordingProbability).toBeGreaterThan(.8);
});

it('abstains when identical audio has several exact periodic alignments', () => {
  const rate = 48000;
  const period = rate / 4;
  const loop = signal(period, 91);
  const repeated = Float32Array.from({ length: rate * 4 }, (_, i) => loop[i % period]);
  const result = analyzeMatching(audio(repeated, rate), audio(repeated, rate));
  expect(result).toMatchObject({ ambiguous: true, abstain: true, outOfDistribution: false });
});
