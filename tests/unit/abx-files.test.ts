import { expect, it, vi } from 'vitest';
import { prepareStandaloneComparison } from '../../src/components/abx/abx-files';
import { assessRecordingConfidence } from '../../src/lib/ml/recording-confidence';
import { alignRecording } from '../../src/lib/alignment/recording';
import { compare } from '../../src/lib/compare/pipeline';
import { mulberry32 } from '../../src/lib/dsp/quantize';

const sampleRate = 48_000;
const audio = (samples: Float32Array) => ({
  sourceId: 's', sampleRate, channels: 1, frames: samples.length, float: [samples], bitsPerSample: null,
});

it('refuses an edit that passes whole-file correlation but fails the Lab agreement gate', async () => {
  const random = mulberry32(43);
  const ref = Float32Array.from({ length: 8 * sampleRate }, () => (random() - 0.5) * 0.2);
  const cand = ref.map((sample, i) => i < 6 * sampleRate ? sample : ref[i - 480]);
  const a = audio(ref), b = audio(cand);
  expect(compare(a, b).eligible).toBe(true);
  const match = alignRecording(a, b);
  expect(match.condition).toBe('edited');
  const client = { matching: vi.fn(async () => assessRecordingConfidence(match)), compare: vi.fn() };
  await expect(prepareStandaloneComparison(client, a, b, 0)).rejects.toThrow('E_ALIGNMENT_UNCERTAIN');
  expect(client.compare).not.toHaveBeenCalled();
});

it('uses the Lab alignment result for formal preparation of a stable pair', async () => {
  const random = mulberry32(23);
  const ref = Float32Array.from({ length: 3 * sampleRate }, () => (random() - 0.5) * 0.2);
  const a = audio(ref), b = audio(ref.slice());
  const match = alignRecording(a, b);
  expect(match.condition).toBe('stable');
  const result = compare(a, b);
  const client = { matching: vi.fn(async () => assessRecordingConfidence(match)), compare: vi.fn(async () => result) };
  await expect(prepareStandaloneComparison(client, a, b, 1024)).resolves.toBe(result);
  expect(client.compare).toHaveBeenCalledWith(a, b, { workspaceBytes: 1024, prealigned: match.alignment });
});
