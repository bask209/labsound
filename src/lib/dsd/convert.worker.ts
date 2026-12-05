/// <reference lib="webworker" />
/**
 * DSD → PCM conversion off the main thread (the decimator does ~10^8 multiply-adds per second of audio).
 * Input: { url, rate } for same-origin fixtures, or { bytes, container, rate } for a visitor's own file (copied in). Output: { ok, rate, channels (transferred), info } or { ok: false, code }.
 * Runs entirely on the device: a visitor's file is processed here and nothing is sent anywhere.
 */
import { parseDff, parseDsf, decimateToPcm, type DsdPcmRate } from './index.ts';
import { requireBudget } from '../memory/budget';

self.onmessage = async (e: MessageEvent<{ url?: string; bytes?: Uint8Array; container?: 'dsf' | 'dff'; rate: DsdPcmRate }>) => {
  const { url, rate } = e.data;
  try {
    let bytes = e.data.bytes;
    if (!bytes) {
      const res = await fetch(url!);
      if (!res.ok) throw new Error('fetch');
      bytes = new Uint8Array(await res.arrayBuffer());
    }
    const dff = e.data.container ? e.data.container === 'dff' : !!url?.endsWith('.dff');
    const d = dff ? parseDff(bytes) : parseDsf(bytes);
    const t0 = performance.now();
    const channels: Float32Array[] = [];
    const total = Math.ceil(d.sampleCount / (d.sampleRate / rate));
    const CHUNK = 2 ** 22; // decimateToPcm returns at most this many frames per call.
    requireBudget(bytes.byteLength + total * d.channels * 4 + Math.min(total, CHUNK) * 4 + 16 * 2 ** 20);
    for (let c = 0; c < d.channels; c++) {
      const out = new Float32Array(total), bits = d.channelBits(c);
      for (let start = 0; start < total; start += CHUNK) out.set(decimateToPcm(bits, d.sampleRate, rate, { startFrame: start, frameCount: Math.min(CHUNK, total - start) }), start);
      channels.push(out);
    }
    const ms = performance.now() - t0;
    (self as unknown as Worker).postMessage({ ok: true, rate, channels, ms }, channels.map((c) => c.buffer));
  } catch (err: any) {
    (self as unknown as Worker).postMessage({ ok: false, code: err?.code ?? 'E_DECODE_FAILED' });
  }
};
