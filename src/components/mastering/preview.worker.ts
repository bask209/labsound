/// <reference lib="webworker" />
import { master, type MasteringStage } from '../../lib/mastering';
import { ltasDb } from '../../lib/mastering/ltas';
import { decideGain, measureLoudness } from '../../lib/loudness/bs1770';
import { PREVIEW_SECONDS } from './preview';

export interface Request {
  chain: MasteringStage[];
  left: Float32Array;
  right: Float32Array;
  rate: number;
  match: boolean;
  /** A short preview, the whole render, or one after the other. */
  parts: 'preview' | 'full' | 'both';
}

function render({ chain, left, right, rate, match }: Request, preview: boolean) {
  const t0 = performance.now();
  const input: [Float32Array, Float32Array] = [left, right];
  const result = master(chain, { sampleRate: rate, channels: input });
  const { input: a, output: b } = result.gainStaging;
  const out = result.audio.channels;
  const decision = match ? decideGain({ O: a, P: b }, 'O', { maxTruePeakDbtp: -1 }) : null;
  const attenuation = -Math.max(0, Math.max(a.truePeakDbtp, b.truePeakDbtp) + 1);
  const gains = decision ? decision.gainsDb : { O: attenuation, P: attenuation };
  const measure = (ch: readonly Float32Array[], db: number) => {
    if (!db) return measureLoudness([...ch], rate).integratedLufs;
    const gain = 10 ** (db / 20);
    return measureLoudness(ch.map((c) => c.map((v) => v * gain)), rate).integratedLufs;
  };
  const allowed = decision?.status !== 'refused' && Number.isFinite(gains.O) && Number.isFinite(gains.P);
  const lo = allowed ? measure(input, gains.O) : null;
  const lp = allowed ? measure(out, gains.P) : null;
  const playback = allowed ? { O: gains.O, P: gains.P, residual: lo !== null && lp !== null ? Math.abs(lo - lp) : null } : null;
  const before = preview ? null : ltasDb(input, rate);
  const after = before ? ltasDb(out, rate) : null;
  const ltas = before && after ? { freqs: before.freqs, before: before.db, after: after.db } : null;
  // An untouched chain may return the worker's input buffers. The full render still needs them.
  const samples = out.map((channel, i) => channel === input[i] ? channel.slice() : channel);
  (self as unknown as Worker).postMessage({
    ok: true, preview, out: samples, records: result.records, staging: result.gainStaging,
    ltas, playback, ms: performance.now() - t0,
  }, samples.map((channel) => channel.buffer));
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const frames = Math.round(PREVIEW_SECONDS * data.rate);
  try {
    // Asked only for a preview, all there is may be exactly its length.
    if (data.parts === 'preview' || (data.parts === 'both' && data.left.length > frames)) {
      render({ ...data, left: data.left.slice(0, frames), right: data.right.slice(0, frames) }, true);
    }
    if (data.parts !== 'preview') render(data, false);
  } catch (error) {
    self.postMessage({ ok: false, code: (error as { code?: string }).code ?? 'E_INTERNAL' });
  }
};
