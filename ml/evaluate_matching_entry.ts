import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import type { DecodedAudio } from '../src/contracts/index.ts';
import { alignRecording } from '../src/lib/alignment/recording.ts';
import { estimateLag } from '../src/lib/alignment/xcorr.ts';
import { analyzeMatching } from '../src/lib/ml/index.ts';
import { recordingConfidenceFeatures } from '../src/lib/ml/recording-confidence-features.ts';
import { resample } from '../src/lib/dsp/resample.ts';

type Input = { path: string; channels: number; rate: number; id: string };

function audio(input: Input): DecodedAudio {
  const { path, channels, rate: sampleRate, id: sourceId } = input;
  const data = readFileSync(path);
  const raw = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4);
  const frames = raw.length / channels;
  const float = Array.from({ length: channels }, (_, ch) =>
    Float32Array.from({ length: frames }, (_, i) => raw[i * channels + ch]));
  return { sourceId, frames, channels, sampleRate, float, bitsPerSample: null };
}

function mid(input: DecodedAudio, frames: number) {
  const [left, right] = input.float;
  return right ? Float32Array.from({ length: frames }, (_, i) => (left[i] + right[i]) / 2) : left.subarray(0, frames);
}

function baseline(ref: DecodedAudio, cand: DecodedAudio, seconds: number) {
  const maxLagSamples = Math.round(ref.sampleRate / 2);
  const refFrames = Math.min(ref.frames, seconds * ref.sampleRate);
  const candFrames = Math.min(cand.frames, seconds * cand.sampleRate);
  const longest = Math.max(refFrames, Math.ceil(candFrames * ref.sampleRate / cand.sampleRate));
  // The v1 Lab checked FFT scratch against the device budget before aligning.
  if (32 * 2 ** Math.ceil(Math.log2(longest + maxLagSamples)) > 256 * 2 ** 20) {
    return { decision: -1, lag: null, reason: 'fft-exceeds-default-device-budget' };
  }
  const a = mid(ref, refFrames), b = mid(cand, candFrames);
  const result = estimateLag(a, cand.sampleRate === ref.sampleRate ? b : resample(b, cand.sampleRate, ref.sampleRate),
    ref.sampleRate, { maxLagSamples });
  return {
    decision: result.status === 'aligned-provenance-unknown' ? 1 : result.status === 'incompatible' ? 0 : -1,
    lag: result.fineLag / result.sampleRate,
  };
}

for await (const line of createInterface({ input: process.stdin })) {
  const { reference, candidate, v1 } = JSON.parse(line);
  const ref = audio(reference), cand = audio(candidate);
  const result = alignRecording(ref, cand);
  const { alignment, ...detail } = result;
  const concise = {
    ...detail, lag: alignment.fineLag / alignment.sampleRate, correlation: alignment.peakCorrelation,
    confidence: alignment.confidence, driftPpm: alignment.driftPpm, features: recordingConfidenceFeatures(result),
  };
  if (!v1) {
    console.log(JSON.stringify({ v2: concise }));
    continue;
  }
  const v1Model = analyzeMatching(ref, cand);
  console.log(JSON.stringify({
    v2: concise,
    v1Dsp: baseline(ref, cand, 4),
    v1LabDsp: baseline(ref, cand, Infinity),
    v1Model: {
      decision: v1Model.abstain || v1Model.sameRecordingProbability === null ? -1 : v1Model.sameRecordingProbability >= .8 ? 1 : 0,
      lag: v1Model.candidates[0]?.lagSeconds ?? null,
    },
  }));
}
