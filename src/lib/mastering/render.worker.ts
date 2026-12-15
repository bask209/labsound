/// <reference lib="webworker" />
/**
 * Mastering Studio render, off the main thread: runs the chain, measures gain staging before/after and
 * computes long-term average spectra of both. The input channels are owned copies transferred by the page;
 * the processed channels are transferred back. Nothing leaves the browser.
 */
import { master, type MasteringStage } from './index.ts';
import { ltasDb } from './ltas.ts';

self.onmessage = (e: MessageEvent<{ chain: MasteringStage[]; left: Float32Array; right: Float32Array; rate: number }>) => {
  const { chain, left, right, rate } = e.data;
  try {
    const t0 = performance.now();
    const r = master(chain, { sampleRate: rate, channels: [left, right] });
    const ms = performance.now() - t0;
    const [L, R] = r.audio.channels;
    const out = [L === left ? L.slice() : L, R === right ? R.slice() : R];
    const before = ltasDb([left, right], rate), after = ltasDb(out, rate);
    (self as unknown as Worker).postMessage(
      { ok: true, left: out[0], right: out[1], records: r.records, staging: r.gainStaging, ltas: { freqs: before.freqs, before: before.db, after: after.db }, ms },
      [out[0].buffer, out[1].buffer],
    );
  } catch (err: any) {
    (self as unknown as Worker).postMessage({ ok: false, code: err?.code ?? 'E_INTERNAL' });
  }
};
