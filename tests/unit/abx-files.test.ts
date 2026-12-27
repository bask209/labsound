import { afterEach, expect, it, vi } from 'vitest';
import type { FileAudio } from '../../src/lib/audio/decode';
import { admitAbxPlayback, admitBlindTest, decodeStandaloneFile, prepareStandaloneComparison, retainedAbxPcmBytes } from '../../src/components/abx/abx-files';
import { assessRecordingConfidence } from '../../src/lib/ml/recording-confidence';
import { alignRecording } from '../../src/lib/alignment/recording';
import { compare } from '../../src/lib/compare/pipeline';
import { mulberry32 } from '../../src/lib/dsp/quantize';

const sampleRate = 48_000;
const audio = (samples: Float32Array) => ({
  sourceId: 's', sampleRate, channels: 1, frames: samples.length, float: [samples], bitsPerSample: null,
}) as unknown as FileAudio;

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
  await expect(prepareStandaloneComparison(client, a, b, 1024)).resolves.toEqual({ comparison: result, excerpt: null });
  expect(client.compare).toHaveBeenCalledWith(a, b, expect.objectContaining({ workspaceBytes: 1024, prealigned: match.alignment }));
});

it('refuses an oversized standalone file before it reads or dispatches the input', async () => {
  const file = { size: 128 * 2 ** 20, arrayBuffer: vi.fn() };
  const client = { decode: vi.fn() };
  await expect(decodeStandaloneFile(client, file, () => 1)).rejects.toThrow('E_TOO_LARGE');
  expect(file.arrayBuffer).not.toHaveBeenCalled();
  expect(client.decode).not.toHaveBeenCalled();
});

it('passes the retained workspace to the bounded decoder', async () => {
  const file = { size: 4, arrayBuffer: async () => new ArrayBuffer(4) };
  const decoded = audio(Float32Array.of(0));
  const client = { decode: vi.fn(async () => decoded as import('../../src/lib/audio/decode').FileAudio) };
  await expect(decodeStandaloneFile(client, file, () => 1024)).resolves.toEqual(decoded);
  expect(client.decode).toHaveBeenCalledWith(new Uint8Array(4), { workspaceBytes: 1024 });
});

it('counts underlying retained overlaps and all four resampled playback copies', () => {
  const samples = new Float32Array(30);
  expect(retainedAbxPcmBytes([samples.subarray(5, 8), samples.subarray(10, 12)])).toBe(120);
  // 1,048,576 stereo frames doubled to the output rate, four slots, 4 bytes per sample.
  const slotBytes = 2 ** 20 * 2 * 2 * 4;
  const remaining = 256 * 2 ** 20 - 4 * slotBytes;
  expect(admitAbxPlayback(2 ** 20, 2, 48_000, 96_000, remaining)).toBe(slotBytes);
  expect(() => admitAbxPlayback(2 ** 20, 2, 48_000, 96_000, remaining + 4)).toThrow('E_TOO_LARGE');
});

afterEach(() => vi.unstubAllGlobals());

it('knows before any work that a long pair does not fit, and that its excerpt does', () => {
  vi.stubGlobal('navigator', { deviceMemory: 4 }); // 512 MiB budget
  // Ten stereo minutes at 44.1 kHz: described, not allocated.
  const long = { sourceId: 's', sampleRate: 44_100, channels: 2, frames: 600 * 44_100, float: [], bitsPerSample: null };
  const retained = 2 * long.frames * 2 * 4;
  expect(() => admitBlindTest(long, long, 48_000, retained)).toThrow('E_TOO_LARGE');
  expect(() => admitBlindTest(long, long, 48_000, 0, { startSeconds: 60, seconds: 30 })).not.toThrow();
});

it('asks the decoder for the excerpt with room on both sides to line the files up', async () => {
  const file = { size: 4, arrayBuffer: async () => new ArrayBuffer(4) };
  const client = { decode: vi.fn(async () => audio(Float32Array.of(0))) };
  await decodeStandaloneFile(client, file, () => 0, { startSeconds: 65, seconds: 30 });
  expect(client.decode).toHaveBeenCalledWith(new Uint8Array(4), { workspaceBytes: 0, range: { startSeconds: 63, seconds: 34 } });
});
