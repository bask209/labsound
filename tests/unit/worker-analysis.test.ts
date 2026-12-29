import { retryableLoad } from '../../src/lib/worker-client/retry';
import { findLandmarks } from '../../src/components/spectro/findLandmarks';
import '@vitest/web-worker';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisConfig, DecodedAudio, Spectrogram } from '../../src/contracts';
import { AnalysisClient, type AnalysisReply, type AnalysisRequest } from '../../src/lib/worker-client';

const fft: AnalysisConfig = {
  fftSize: 16, hopSize: 16, center: false, window: 'rectangular', scaling: 'amplitude', dbFloor: -200,
};
const clients: AnalysisClient[] = [];
const workers: Worker[] = [];

function makeWorker(): Worker {
  const worker = new Worker(new URL('../../src/workers/analysis.worker.ts', import.meta.url), { type: 'module' });
  workers.push(worker);
  return worker;
}

function makeClient(workerFactory?: () => Worker): AnalysisClient {
  const client = new AnalysisClient({ workerFactory });
  clients.push(client);
  return client;
}

function encode(samples: Int16Array, format: string, codec: string, rate = 48000): Uint8Array {
  const directory = mkdtempSync(join(tmpdir(), 'labsound-worker-'));
  try {
    const path = join(directory, `fixture.${format}`);
    const input = Buffer.alloc(samples.length * 2);
    samples.forEach((sample, i) => input.writeInt16LE(sample, i * 2));
    writeFileSync(join(directory, 'input.s16'), input);
    execFileSync('ffmpeg', [
      '-loglevel', 'error', '-nostdin', '-cpucount', '1', '-filter_threads', '1',
      '-f', 's16le', '-ac', '1', '-ar', String(rate), '-i', 'input.s16', '-threads', '1', '-c:a', codec, path,
    ], { cwd: directory, stdio: ['ignore', 'pipe', 'pipe'], timeout: 5_000 });
    return new Uint8Array(readFileSync(path));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function repliesFor(worker: Worker, id: number, onReply?: (reply: AnalysisReply) => void) {
  const replies: AnalysisReply[] = [];
  const terminal = new Promise<AnalysisReply>((resolve, reject) => {
    worker.addEventListener('error', (event) => {
      event.preventDefault();
      reject(event.error ?? new Error(event.message));
    });
    worker.addEventListener('messageerror', () => reject(new Error('Worker could not deserialize a message')));
    worker.addEventListener('message', ({ data }: MessageEvent<AnalysisReply>) => {
      if (data.id !== id) return;
      replies.push(data);
      onReply?.(data);
      if (data.type !== 'progress') resolve(data);
    });
  });
  return { replies, terminal };
}

function post(worker: Worker, request: AnalysisRequest, buffers: ArrayBuffer[] = []) {
  worker.postMessage(request, buffers);
}

afterEach(() => {
  clients.splice(0).forEach(client => client.dispose());
  workers.splice(0).forEach(worker => worker.terminate());
  vi.unstubAllGlobals();
});

describe('analysis worker protocol v1', { timeout: 8_000 }, () => {
  it.each(['worker', 'fallback'])('averages a bin-centred tone and cancels between batches in the %s', async (path) => {
    const client = makeClient(path === 'worker' ? undefined : () => { throw new Error('no worker'); });
    const input = Float32Array.from({ length: 4096 + 64 * 1024 }, (_, i) => [0, 0.25, 0, -0.25][i % 4]);
    const ac = new AbortController();
    await expect(client.averageSpectrum(input, 48000, {
      signal: ac.signal,
      onProgress: (fraction) => { if (fraction > 0 && fraction < 1) ac.abort(); },
    })).rejects.toMatchObject({ code: 'E_CANCELLED' });
    const result = await client.averageSpectrum(input, 48000);
    expect(result?.frames).toBe(65);
    expect(result?.freqs[1024]).toBe(12000);
    expect(result?.db[1024]).toBeCloseTo(20 * Math.log10(0.25), 5);
    expect(await client.averageSpectrum(input.subarray(0, 4095), 48000)).toBeNull();
  });

  it('rejects decode when retained PCM leaves too little room for the new file', async () => {
    const bytes = encode(new Int16Array(48000), 'wav', 'pcm_s16le');
    const client = makeClient(() => { throw new Error('no worker'); });
    vi.stubGlobal('navigator', { deviceMemory: 1 });
    // Source and copies fit in 512 KiB. PCM and its hash scratch need another 576,000 bytes.
    await expect(client.decode(bytes, { workspaceBytes: 128 * 2 ** 20 - 512 * 1024 })).rejects.toMatchObject({ code: 'E_TOO_LARGE' });
  });
  it('transfers input, reports monotonic progress, and returns a calibrated STFT', async () => {
    const worker = makeWorker();
    const input = Float32Array.from({ length: 8192 }, (_, i) => [0, 0.25, 0, -0.25][i % 4]);
    const { replies, terminal } = repliesFor(worker, 1);
    post(worker, { v: 1, id: 1, op: 'stft', payload: { input, sampleRate: 48000, config: fft } }, [input.buffer]);
    const reply = await terminal;
    expect(input.byteLength).toBe(0);
    expect(reply).toMatchObject({ v: 1, id: 1, type: 'result' });
    const progress = replies.flatMap(event => event.type === 'progress' ? [event.fraction] : []);
    expect(progress.length).toBeGreaterThan(2);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
    expect(progress.every((fraction, i) => i === 0 || fraction > progress[i - 1])).toBe(true);
    const stft = (reply as Extract<AnalysisReply, { type: 'result' }>).result as Spectrogram;
    expect(stft).toMatchObject({ frames: 512, bins: 9, sampleRate: 48000 });
    expect(stft.frameCentres[0]).toBe(8);
    expect(stft.frameCentres[511]).toBe(8184);
    expect(stft.db[4]).toBeCloseTo(20 * Math.log10(0.25), 6);
    expect(stft.db[3]).toBe(-200);
  });

  it('returns E_CANCELLED after an intermediate STFT frame batch and emits no result', async () => {
    const worker = makeWorker();
    const { replies, terminal } = repliesFor(worker, 1, (reply) => {
      if (reply.type === 'progress' && reply.fraction > 0) {
        post(worker, { v: 1, id: 1, op: 'cancel', payload: null });
      }
    });
    const input = new Float32Array(2 ** 17);
    post(worker, { v: 1, id: 1, op: 'stft', payload: { input, sampleRate: 48000, config: fft } }, [input.buffer]);
    expect(await terminal).toEqual({ v: 1, id: 1, type: 'error', code: 'E_CANCELLED', params: {} });
    const next = repliesFor(worker, 2);
    post(worker, { v: 1, id: 2, op: 'stft', payload: { input: new Float32Array(16), sampleRate: 48000, config: fft } });
    expect(await next.terminal).toMatchObject({ type: 'result' });
    expect(replies.slice(-2)).toEqual([
      expect.objectContaining({ type: 'progress', fraction: 128 / 8192 }),
      expect.objectContaining({ type: 'error', code: 'E_CANCELLED' }),
    ]);
  });

  it.each([['wav', 'pcm_s16le'], ['aiff', 'pcm_s16be'], ['flac', 'flac']])('decodes %s natively without detaching caller bytes', async (format, codec) => {
    const samples = Int16Array.from({ length: 128 }, (_, i) => [0, 8192, 0, -8192][i % 4]);
    const bytes = encode(samples, format, codec);
    const client = makeClient();
    const retained = bytes.slice();
    const decoded = await client.decode(bytes);
    expect(decoded.descriptor).toMatchObject({ container: format, sampleRate: 48000, channels: 1, frames: 128, bitsPerSample: 16 });
    expect(decoded.int?.[0]).toEqual(Int32Array.from(samples));
    expect(decoded.float[0]).toEqual(Float32Array.from(samples, sample => sample / 32768));
    expect(bytes).toEqual(retained);
  });

  it('requests main-thread Web Audio and falls back to it for lossy bytes', async () => {
    const worker = makeWorker();
    const fixture = encode(new Int16Array(4096), 'mp3', 'libmp3lame', 44100);
    const { terminal } = repliesFor(worker, 1);
    post(worker, { v: 1, id: 1, op: 'decode', payload: { bytes: fixture } });
    expect(await terminal).toMatchObject({
      type: 'error', code: 'E_UNSUPPORTED_CODEC', params: { reason: 'offline-audio-context-required', container: 'mp3' },
    });

    const channel = new Float32Array(4096).fill(0.125);
    const decodeAudioData = vi.fn(async () => ({
      sampleRate: 44100, numberOfChannels: 1, length: channel.length, getChannelData: () => channel,
    }));
    vi.stubGlobal('OfflineAudioContext', class {
      readonly sampleRate = 44100;
      decodeAudioData = decodeAudioData;
    });
    const decoded = await makeClient().decode(fixture);
    expect(decodeAudioData).toHaveBeenCalledOnce();
    expect(decoded.descriptor.codec).toBe('mp3');
    expect(decoded.float[0][0]).toBe(0.125);
  });
});

describe('AnalysisClient', { timeout: 8_000 }, () => {
  it('preserves caller-owned subviews and transfers only a separate input buffer', async () => {
    const worker = makeWorker();
    const send = vi.spyOn(worker, 'postMessage');
    const input = new Float32Array(32).fill(0.5);
    const client = makeClient(() => worker);
    const stft = await client.stft(input.subarray(8, 24), 48000, fft);
    const transferred = send.mock.calls[0][1] as ArrayBuffer[];
    expect(transferred).toHaveLength(1);
    expect(transferred[0]).not.toBe(input.buffer);
    expect(transferred[0].byteLength).toBe(0);
    expect(input).toEqual(new Float32Array(32).fill(0.5));
    expect(stft.db[0]).toBeCloseTo(20 * Math.log10(0.5), 6);
    expect(stft.db.buffer.byteLength).toBe(36);
  });

  it('ignores stale replies after abort and supports another request', async () => {
    const worker = makeWorker();
    const client = makeClient(() => worker);
    const abort = new AbortController();
    const request = client.stft(new Float32Array(2 ** 17), 48000, fft, {
      signal: abort.signal,
      onProgress: (fraction) => { if (fraction > 0) abort.abort(); },
    });
    await expect(request).rejects.toMatchObject({ code: 'E_CANCELLED' });

    const progress: number[] = [];
    const result = await client.stft(new Float32Array(16), 48000, fft, {
      onProgress: (fraction) => {
        progress.push(fraction);
        if (fraction !== 0) return;
        worker.dispatchEvent(new MessageEvent('message', { data: { v: 1, id: 1, type: 'result', result: 'stale' } }));
        worker.dispatchEvent(new MessageEvent('message', { data: { v: 2, id: 2, type: 'progress', fraction: 0.5 } }));
      },
    });
    expect(progress).toEqual([0, 1]);
    expect(result).toMatchObject({ frames: 1, bins: 9 });
  });

  it('cancels active and queued work on disposal and rejects future work', async () => {
    const worker = makeWorker();
    const terminate = vi.spyOn(worker, 'terminate');
    const client = makeClient(() => worker);
    const input = new Float32Array(4096);
    const active = client.stft(input, 48000, fft, { onProgress: () => client.dispose() });
    const queued = client.stft(input, 48000, fft);
    await Promise.all([active, queued].map(task => expect(task).rejects.toMatchObject({ code: 'E_CANCELLED' })));
    expect(terminate).toHaveBeenCalledOnce();
    await expect(client.stft(input, 48000, fft)).rejects.toMatchObject({ code: 'E_CANCELLED' });
  });

  it('compares a delayed fixture and returns byte-identical worker and fallback DSP results', async () => {
    const client = makeClient();
    const fallback = makeClient();
    const rate = 8000;
    const lag = 37;
    let seed = 53;
    const source = Float32Array.from({ length: 3600 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 2 ** 32 - 0.5) / 2;
    });
    const delayed = new Float32Array(source.length + lag);
    delayed.set(source, lag);
    const audio = (input: Float32Array, sourceId: string): DecodedAudio => ({
      sourceId, sampleRate: rate, frames: input.length, float: [input], channels: 1, bitsPerSample: null,
    });
    const ref = audio(source, 'ref');
    const cand = audio(delayed, 'cand');
    const progress: number[] = [];
    const comparison = await client.compare(ref, cand, { onProgress: fraction => progress.push(fraction) });
    expect(comparison).toMatchObject({ eligible: true, integerLag: lag, overlap: { refStart: 0, candStart: lag, frames: 3600 } });
    expect(comparison.residual?.[0]).toEqual(new Float32Array(3600));
    expect(progress.length).toBeGreaterThan(2);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
    expect(progress.every((fraction, i) => i === 0 || fraction > progress[i - 1])).toBe(true);
    vi.stubGlobal('Worker', undefined);
    await expect(fallback.compare(ref, cand, { workspaceBytes: 512 * 2 ** 20 })).rejects.toMatchObject({ code: 'E_TOO_LARGE' });
    const retried = await fallback.compare(ref, cand, { workspaceBytes: 0 });
    expect(retried).toMatchObject({ eligible: true, integerLag: lag, overlap: { refStart: 0, candStart: lag, frames: 3600 } });
    expect(retried.residual?.[0]).toEqual(new Float32Array(3600));
    expect(retried).toEqual(comparison);
    expect(comparison.ref[0].buffer).not.toBe(source.buffer);

    const workerStft = await client.stft(source, rate, fft, { landmarks: true });
    const localStft = await fallback.stft(source, rate, fft, { landmarks: true });
    expect(workerStft.landmarks).toEqual(findLandmarks(workerStft));
    expect(localStft.landmarks).toEqual(workerStft.landmarks);
    expect(Buffer.from(localStft.db.buffer)).toEqual(Buffer.from(workerStft.db.buffer));
    expect(Buffer.from(localStft.frameCentres.buffer)).toEqual(Buffer.from(workerStft.frameCentres.buffer));
    expect(await client.loudness([new Float32Array(3600)], rate)).toMatchObject({
      integratedLufs: null, rmsDbfs: -200, samplePeakDbfs: -200, truePeakDbtp: -200,
    });
    expect(await fallback.loudness(ref.float, rate)).toEqual(await client.loudness(ref.float, rate));
  });
});

it('retries lazy loads and worker creation after failures', async () => {
  const load = vi.fn().mockRejectedValueOnce(new Error('missing chunk')).mockResolvedValue('loaded');
  const failedImport = vi.fn();
  const retry = retryableLoad(load, failedImport);
  await expect(retry()).rejects.toThrow('missing chunk');
  await expect(retry()).resolves.toBe('loaded');
  await expect(retry()).resolves.toBe('loaded');
  expect(load).toHaveBeenCalledTimes(2);
  expect(failedImport).toHaveBeenCalledOnce();

  const factory = vi.fn().mockImplementationOnce(() => { throw new Error('worker startup'); })
    .mockImplementationOnce(() => { throw new Error('worker startup'); }).mockImplementation(makeWorker);
  const onRepeatedStartupFailure = vi.fn();
  const client = new AnalysisClient({ workerFactory: factory, onRepeatedStartupFailure });
  clients.push(client);
  const signal = new Float32Array(64);
  await client.averageSpectrum(signal, 48000);
  expect(onRepeatedStartupFailure).not.toHaveBeenCalled();
  await client.averageSpectrum(signal, 48000);
  expect(onRepeatedStartupFailure).toHaveBeenCalledOnce();
  await client.averageSpectrum(signal, 48000);
  expect(factory).toHaveBeenCalledTimes(3);
});
