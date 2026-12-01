/// <reference lib="webworker" />
/**
 * DSD → PCM conversion off the main thread (the decimator does ~10^8 multiply-adds per second of audio).
 * Input: { url, rate }. Output: { ok, rate, channels (transferred), info } or { ok: false, code }.
 * Same-origin fixtures only; nothing about the visitor is read or sent.
 */
import { parseDff, parseDsf, decimateToPcm, type DsdPcmRate } from './index.ts';

self.onmessage = async (e: MessageEvent<{ url: string; rate: DsdPcmRate }>) => {
  const { url, rate } = e.data;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('fetch');
    const bytes = new Uint8Array(await res.arrayBuffer());
    const d = url.endsWith('.dff') ? parseDff(bytes) : parseDsf(bytes);
    const t0 = performance.now();
    const channels: Float32Array[] = [];
    for (let c = 0; c < d.channels; c++) channels.push(decimateToPcm(d.channelBits(c), d.sampleRate, rate));
    const ms = performance.now() - t0;
    (self as unknown as Worker).postMessage({ ok: true, rate, channels, ms }, channels.map((c) => c.buffer));
  } catch (err: any) {
    (self as unknown as Worker).postMessage({ ok: false, code: err?.code ?? 'E_DECODE_FAILED' });
  }
};
