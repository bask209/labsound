import '@vitest/web-worker';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Clip, Manifest, PcmPrefix } from '../../src/lib/state/library';

const base = new URL('../../public/', import.meta.url);
const { clips } = JSON.parse(readFileSync(new URL('audio/manifest.json', base), 'utf8')) as Manifest;
const flac = (clip: Clip) => clip.variants.find((v) => v.id === 'flac')!;
const piano = clips.find((clip) => clip.id === 'piano-nocturne')!;
const castanets = clips.find((clip) => clip.id === 'castanets-transients')!;

interface Request { url: string; signal: AbortSignal; release: () => void; fail: () => void }
let requests: Request[] = [];
let terminated = 0;
/** Bytes sent before a request waits for release(). */
let hold = Infinity;
let library: typeof import('../../src/lib/state/library');

beforeEach(async () => {
  requests = []; terminated = 0; hold = Infinity;
  const Native = globalThis.Worker;
  vi.stubGlobal('Worker', class extends Native { terminate() { terminated++; super.terminate(); } });
  vi.stubGlobal('fetch', async (url: string, init: { signal: AbortSignal }) => {
    const bytes = new Uint8Array(readFileSync(new URL(new URL(url, 'https://labsound.org').pathname.slice(1), base)));
    const request = { url, signal: init.signal } as Request;
    const gate = new Promise<void>((resolve, reject) => {
      request.release = resolve; request.fail = () => reject(new TypeError('connection lost'));
      init.signal.addEventListener('abort', () => reject(init.signal.reason));
    });
    gate.catch(() => {});
    requests.push(request);
    let at = 0;
    return new Response(new ReadableStream({
      async pull(controller) {
        if (at >= hold) await gate;
        if (at >= bytes.length) { controller.close(); return; }
        const end = Math.min(bytes.length, at + 65536);
        controller.enqueue(bytes.slice(at, end));
        at = end;
      },
    }));
  });
  vi.resetModules();
  library = await import('../../src/lib/state/library');
});
afterEach(() => { vi.unstubAllGlobals(); });

it('hands over the first seconds while the file downloads, then the whole recording', async () => {
  hold = 300_000;
  const received: number[] = [];
  let prefix: PcmPrefix | undefined;
  const loading = library.loadVariant(piano, flac(piano), undefined, {
    prefixSeconds: 2, onPrefix: (p) => { prefix = p; }, onProgress: (n) => received.push(n),
  });
  await vi.waitFor(() => expect(prefix).toBeDefined(), { timeout: 20_000 });
  expect(prefix).toMatchObject({ partial: true, frames: 96000, totalFrames: 576000 });
  expect(prefix).not.toHaveProperty('int');
  requests[0].release();
  const audio = await loading;
  expect(audio.frames).toBe(576000);
  expect(audio).not.toHaveProperty('int');
  expect(audio.descriptor).toMatchObject({ checksum: 'verified', sha256: flac(piano).sha256, pcmSha256: piano.source.pcmSha256 });
  expect(prefix!.float[1]).toEqual(audio.float[1].subarray(0, 96000));
  expect(received.at(-1)).toBe(flac(piano).byteLength);
  expect(received).toEqual([...received].sort((a, b) => a - b));
  expect([requests.length, terminated]).toEqual([1, 1]);
});

it('shares one download, which stops only with its last subscriber', async () => {
  hold = 300_000;
  const a = new AbortController(), b = new AbortController();
  const prefixes: PcmPrefix[] = [];
  const options = { prefixSeconds: 2, onPrefix: (p: PcmPrefix) => { prefixes.push(p); } };
  const first = library.loadVariant(piano, flac(piano), a.signal, options);
  await vi.waitFor(() => expect(prefixes).toHaveLength(1), { timeout: 20_000 });
  const late = library.loadVariant(piano, flac(piano), b.signal, options);
  await vi.waitFor(() => expect(prefixes).toHaveLength(2));
  expect(prefixes[1]).toBe(prefixes[0]);
  a.abort();
  await expect(first).rejects.toMatchObject({ name: 'AbortError' });
  expect(requests).toHaveLength(1);
  expect([requests[0].signal.aborted, terminated]).toEqual([false, 0]);
  b.abort();
  await expect(late).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect([requests[0].signal.aborted, terminated]).toEqual([true, 1]));
  // The dropped job is not reused.
  hold = Infinity;
  expect((await library.loadVariant(piano, flac(piano))).frames).toBe(576000);
  expect(requests).toHaveLength(2);
});

it('a lost connection rejects after the prefix, and a retry starts again', async () => {
  hold = 300_000;
  const onPrefix = vi.fn();
  const loading = library.loadVariant(piano, flac(piano), undefined, { prefixSeconds: 2, onPrefix });
  await vi.waitFor(() => expect(onPrefix).toHaveBeenCalled(), { timeout: 20_000 });
  requests[0].fail();
  await expect(loading).rejects.toMatchObject({ code: 'E_CONNECTION' });
  expect(terminated).toBe(1);
  hold = Infinity;
  expect((await library.loadVariant(piano, flac(piano))).frames).toBe(576000);
});

it('loadPrefix drops the rest of the download', async () => {
  hold = 300_000;
  const prefix = await library.loadPrefix(piano, flac(piano), 2);
  expect(prefix.frames).toBe(96000);
  await vi.waitFor(() => expect([requests[0].signal.aborted, terminated]).toEqual([true, 1]));
});

it('decodes the whole file here when there is no worker, with the same samples', async () => {
  const inWorker = await library.loadVariant(castanets, flac(castanets));
  vi.stubGlobal('Worker', undefined);
  vi.resetModules();
  const fallback = await import('../../src/lib/state/library');
  const onPrefix = vi.fn();
  const here = await fallback.loadVariant(castanets, flac(castanets), undefined, { prefixSeconds: 2, onPrefix });
  expect(onPrefix).not.toHaveBeenCalled();
  expect(here.float).toEqual(inWorker.float);
  expect(here).not.toHaveProperty('int');
  const detailed = await fallback.loadDetailed(castanets, flac(castanets));
  expect(detailed.int[0]).toHaveLength(576000);
  expect(detailed.stats.reduce((sum, { blockSize }) => sum + blockSize, 0)).toBe(576000);
});

it('decodes here when the worker script fails to start', async () => {
  vi.stubGlobal('Worker', class {
    onerror?: (event: Event) => void;
    constructor() { setTimeout(() => this.onerror?.(new Event('error')), 5); }
    postMessage() {}
    terminate() { terminated++; }
  });
  expect((await library.loadVariant(castanets, flac(castanets))).frames).toBe(576000);
  expect([terminated, requests.length, requests[0].signal.aborted]).toEqual([1, 2, true]);
});

it('decodes here when the file turns out not to be a FLAC', async () => {
  const wav = Buffer.alloc(44 + 400);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(192000, 28);
  wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(400, 40);
  vi.stubGlobal('fetch', async () => new Response(Uint8Array.from(wav)));
  const audio = await library.loadVariant(piano, flac(piano), undefined, { prefixSeconds: 2, onPrefix: () => {} });
  expect(audio).toMatchObject({ frames: 100, descriptor: { container: 'wav' } });
  expect(terminated).toBe(1);
});

it('keeps three decoded recordings, and never drops one in use', async () => {
  vi.stubGlobal('Worker', undefined); // Speed: the cache is the same on either path.
  const [a, b, c, d, e] = clips;
  const using = new AbortController();
  const held = await library.loadVariant(a, flac(a), using.signal);
  for (const clip of [b, c, d]) await library.loadVariant(clip, flac(clip));
  expect(requests).toHaveLength(4);
  expect(await library.loadVariant(a, flac(a))).toBe(held);
  await library.loadVariant(d, flac(d));
  expect(requests).toHaveLength(4);
  await library.loadVariant(b, flac(b)); // Evicted by d, as the least recently used one not in use.
  expect(requests).toHaveLength(5);
  using.abort();
  await library.loadVariant(e, flac(e));
  await library.loadVariant(a, flac(a));
  expect(requests).toHaveLength(7);
});

it('versions manifest paths and preserves existing queries and fragments', () => {
  const variant = flac(piano);
  expect(library.variantUrl(piano, variant)).toBe(`/audio/piano-nocturne/master.flac?v=${variant.sha256}`);
  const url = '/audio/other.flac?download=1#sample';
  expect(library.variantUrl(piano, { ...variant, url })).toBe(`/audio/other.flac?download=1&v=${variant.sha256}#sample`);
});
