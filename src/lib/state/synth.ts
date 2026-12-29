/**
 * Safe looping playback for synthesized educational signals (not for codec
 * comparisons — those use the PlaybackEngine). Guarantees:
 *  - only starts from a user gesture (caller's responsibility; documented);
 *  - starts at a conservative level (default −24 dBFS digital gain on top of
 *    the signal's own peak), with 30 ms fades so there are no clicks;
 *  - registers with the global stop bus;
 *  - content is hard-limited to |x| ≤ 1 before scaling (no clipping surprises).
 */
import { getAudioContext, registerSound, unregisterSound, dbToGain, stopAllGeneration, synthOutput, mutedPresentation } from './audio';

export interface LoopHandle {
  stop(): void;
  /** Swap the looped content (e.g. a slider moved) with a short crossfade. */
  update(samples: Float32Array | Float64Array): void;
  setGainDb(db: number): void;
}

const FADE = 0.03;

const silentHandle = (): LoopHandle & { onstop?: () => void } => {
  const handle: LoopHandle & { onstop?: () => void } = { stop: () => {}, update: () => {}, setGainDb: () => {} };
  // After the caller has attached onstop, so its UI returns to "stopped".
  setTimeout(() => handle.onstop?.(), 0);
  return handle;
};

export async function playLoop(id: string, samples: Float32Array | Float64Array, sampleRate: number, gainDb = -24): Promise<LoopHandle> {
  const generation = stopAllGeneration();
  const ctx = await getAudioContext();
  // Stop All was pressed while the AudioContext was starting: this sound must not begin.
  if (stopAllGeneration() !== generation) return silentHandle();
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(synthOutput(ctx));
  let current: { src: AudioBufferSourceNode; g: GainNode } | null = null;
  let level = dbToGain(Math.min(gainDb, 0));

  const makeBuffer = (x: Float32Array | Float64Array) => {
    const buf = ctx.createBuffer(1, x.length, sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < x.length; i++) ch[i] = Math.max(-1, Math.min(1, x[i]));
    return buf;
  };
  const start = (x: Float32Array | Float64Array) => {
    const src = ctx.createBufferSource();
    src.buffer = makeBuffer(x);
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(g).connect(out);
    const t = ctx.currentTime;
    src.start(t);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + FADE);
    const prev = current;
    current = { src, g };
    if (prev) {
      prev.g.gain.setValueAtTime(prev.g.gain.value, t);
      prev.g.gain.linearRampToValueAtTime(0, t + FADE);
      prev.src.stop(t + FADE + 0.01);
    }
  };

  start(samples);
  const t0 = ctx.currentTime;
  out.gain.setValueAtTime(0, t0);
  out.gain.linearRampToValueAtTime(level, t0 + FADE);

  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    const t = ctx.currentTime;
    out.gain.cancelScheduledValues(t);
    out.gain.setValueAtTime(out.gain.value, t);
    out.gain.linearRampToValueAtTime(0, t + FADE);
    current?.src.stop(t + FADE + 0.01);
    setTimeout(() => out.disconnect(), (FADE + 0.05) * 1000);
    unregisterSound(id, stop);
    handle.onstop?.();
  };
  registerSound(id, stop);

  const handle: LoopHandle & { onstop?: () => void } = {
    stop,
    update: (x) => { if (!stopped) start(x); },
    setGainDb: (db) => {
      level = dbToGain(Math.min(db, 0));
      const t = ctx.currentTime;
      out.gain.setTargetAtTime(level, t, 0.015);
    },
  };
  return handle;
}

/** Peak-normalise a signal to a target peak (linear) without changing shape. */
export function normalizePeak(x: Float64Array, peak = 1): Float64Array {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  if (m === 0) return x;
  const k = peak / m;
  const y = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * k;
  return y;
}

/** Only an uninterrupted, unmuted presentation counts as completed. */
export type PlayOutcome = 'completed' | 'stopped' | 'muted';

/**
 * Play a finite buffer once (trial stimuli). Hard-limited, fixed digital gain, registered with stop-all.
 * Resolves 'stopped' when the sound was interrupted, so callers never treat a cut-off stimulus as heard
 * and never chain the next sound after Stop All.
 */
export async function playOnce(id: string, samples: Float32Array, sampleRate: number, gainDb: number): Promise<PlayOutcome> {
  const generation = stopAllGeneration();
  const wasMuted = mutedPresentation();
  const ctx = await getAudioContext();
  if (stopAllGeneration() !== generation) return 'stopped';
  const buf = ctx.createBuffer(1, samples.length, sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < samples.length; i++) ch[i] = Math.max(-1, Math.min(1, samples[i]));
  const src = ctx.createBufferSource();
  const g = ctx.createGain();
  g.gain.value = dbToGain(Math.min(gainDb, 0));
  src.buffer = buf; src.connect(g).connect(synthOutput(ctx));
  return new Promise((resolve) => {
    let interrupted = false;
    const stop = () => { interrupted = true; try { src.stop(); } catch { /* already stopped */ } };
    src.onended = () => { unregisterSound(id, stop); g.disconnect(); resolve(wasMuted() ? 'muted' : interrupted ? 'stopped' : 'completed'); };
    registerSound(id, stop);
    src.start();
  });
}

/** Raised-cosine ramps (ms) applied in place. */
export function ramp(x: Float32Array, fs: number, ms: number): Float32Array {
  const n = Math.min(Math.floor(x.length / 2), Math.round((ms / 1000) * fs));
  for (let i = 0; i < n; i++) { const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / n); x[i] *= g; x[x.length - 1 - i] *= g; }
  return x;
}
