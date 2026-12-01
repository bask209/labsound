import type { DecodedAudio } from '../src/contracts/index.ts';
import { analyzeMatching, matchingModel } from '../src/lib/ml/index.ts';
import { predictProbability } from '../src/lib/ml/evaluator.ts';
import { analyzeProvenance, provenanceModel } from '../src/lib/provenance/index.ts';
import { extractProvenanceFeatures } from '../src/lib/provenance/features.ts';

function signal(rate: number, lag = 0): DecodedAudio {
  const frames = rate * 4;
  const values = new Float32Array(frames);
  let seed = 21;
  for (let i = 0; i < frames; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    if (i + lag < frames) values[i + lag] = ((seed >>> 16) - 32768) * (1 + Math.floor(i / 7819) % 3) / 262144;
  }
  return { sourceId: '', sampleRate: rate, frames, channels: 1, float: [values], bitsPerSample: null };
}

function measure(action: () => number, iterations: number, repeat: number) {
  let checksum = 0;
  for (let i = 0; i < repeat; i++) checksum += action();
  const runs = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    for (let j = 0; j < repeat; j++) checksum += action();
    runs.push((performance.now() - start) / repeat);
  }
  runs.sort((a, b) => a - b);
  if (!Number.isFinite(checksum)) throw new Error('Invalid browser analysis');
  return { iterations, repeat, medianMs: runs[Math.floor(iterations * .5)], p95Ms: runs[Math.ceil(iterations * .95) - 1] };
}

export function benchmark() {
  const a = signal(48000);
  const b = signal(48000, 414);
  const result = analyzeMatching(a, b);
  if (result.sameRecordingProbability === null || result.candidates[0]?.lagSeconds !== 414 / 48000) {
    throw new Error('Browser matching smoke check failed');
  }
  const features = matchingModel.same.features.map((_, i) => i / 4);
  const samples = signal(48000);
  const pcm: DecodedAudio = {
    ...samples,
    bitsPerSample: 24,
    int: [Int32Array.from(samples.float[0], (sample) => sample * 2 ** 23)],
  };
  const clues = analyzeProvenance(pcm);
  const provenanceFeatures = extractProvenanceFeatures(pcm)?.features;
  if (!provenanceFeatures || !clues.evidence || clues.evidence.highBandSpectrogram.powerDbfs.length !== 128) {
    throw new Error('Browser provenance smoke check failed');
  }
  return {
    matching: {
      endToEnd: measure(() => analyzeMatching(a, b).sameRecordingProbability!, 21, 1),
      estimator: measure(() => predictProbability(matchingModel.same, features), 21, 5000),
    },
    provenance: {
      endToEnd: measure(() => analyzeProvenance(pcm).evidence?.effectiveBits ?? NaN, 21, 1),
      estimator: measure(() => predictProbability(provenanceModel.predictor, provenanceFeatures), 21, 5000),
    },
  };
}
