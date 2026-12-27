/**
 * A live additive voice for the homepage instruments: one sine oscillator per harmonic, all fed by a single
 * fundamental-frequency source through ×n gains, so
 *  - pitch glides are phase-continuous (oscillators integrate frequency; nothing restarts or is swapped),
 *  - the harmonics stay locked in phase to the fundamental through any glide (same source, exact ×n),
 *  - adding or removing a harmonic is a smoothed gain change, never a waveform step,
 *  - start and stop use 30 ms fades, so there are no clicks.
 * Same safety rules as playLoop: started from a user gesture, conservative level, hard level cap, registered
 * with the global Stop All bus, and a start that loses a race with Stop All stays silent.
 */
import { getAudioContext, registerSound, unregisterSound, dbToGain, stopAllGeneration, synthOutput } from '../state/audio';

export interface VoiceParams {
  /** Fundamental, Hz. */
  f: number;
  /** Linear amplitude of harmonic n at index n − 1. Their sum must stay ≤ 1 for a clip-free signal. */
  amps: readonly number[];
}
export interface AdditiveVoice {
  /** Glide to new parameters (time constants in seconds; defaults suit dragging). */
  set(p: VoiceParams, tauF?: number, tauA?: number): void;
  stop(): void;
  /** Release once the sound has lasted this many seconds since it started; at once if it already has. */
  releaseTap(duration: number): void;
  onstop?: () => void;
}

const FADE = 0.03;

/** Gain at the start of release, including releases that interrupt the initial ramp. */
export function attackGain(elapsed: number, peak: number): number {
  return peak * Math.max(0, Math.min(1, elapsed / FADE));
}
/** Harmonics above this are muted: inaudible to most adults and a source of aliasing near Nyquist. */
const CEILING = 18000;

export async function startAdditiveVoice(id: string, p: VoiceParams, gainDb = -24): Promise<AdditiveVoice> {
  const generation = stopAllGeneration();
  const ctx = await getAudioContext();
  if (stopAllGeneration() !== generation) {
    const cancelled: AdditiveVoice = { set: () => {}, stop: () => {}, releaseTap: () => {} };
    setTimeout(() => cancelled.onstop?.(), 0);
    return cancelled;
  }
  return createAdditiveVoice(ctx, id, p, gainDb);
}

/** Start only after the caller's gesture has unlocked the context. */
export function createAdditiveVoice(ctx: AudioContext, id: string, p: VoiceParams, gainDb: number,
  { output = synthOutput(ctx), duration }: { output?: AudioNode; duration?: number } = {},
): AdditiveVoice {
  const handle: AdditiveVoice = { set: () => {}, stop: () => {}, releaseTap: () => {} };

  const t0 = ctx.currentTime;
  const out = ctx.createGain();
  const peak = dbToGain(Math.min(gainDb, 0));
  out.gain.setValueAtTime(0, t0);
  out.gain.linearRampToValueAtTime(peak, t0 + FADE);
  out.connect(output);
  const fund = ctx.createConstantSource();
  fund.offset.setValueAtTime(p.f, t0);
  const nyq = Math.min(CEILING, ctx.sampleRate * 0.45);
  const voices = p.amps.map((a, i) => {
    const n = i + 1;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(0, t0);
    const mul = ctx.createGain(); mul.gain.value = n;
    fund.connect(mul).connect(osc.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(n * p.f < nyq ? Math.max(0, a) : 0, t0);
    osc.connect(g).connect(out);
    osc.start(t0);
    return { osc, g, n };
  });
  fund.start(t0);

  let stopped = false;
  handle.set = (q, tauF = 0.035, tauA = 0.03) => {
    if (stopped) return;
    const t = ctx.currentTime;
    fund.offset.setTargetAtTime(q.f, t, tauF);
    for (const v of voices) {
      const a = q.amps[v.n - 1] ?? 0;
      v.g.gain.setTargetAtTime(v.n * q.f < nyq ? Math.max(0, Math.min(1, a)) : 0, t, tauA);
    }
  };
  const release = (t: number) => {
    out.gain.cancelScheduledValues(t);
    // Rebuild the interrupted linear ramp at its actual value. Reading .value after cancellation
    // can return the previous automation value, which makes a fast release jump in level.
    if (t < t0 + FADE) out.gain.linearRampToValueAtTime(attackGain(t - t0, peak), t);
    else out.gain.setValueAtTime(peak, t);
    out.gain.linearRampToValueAtTime(0, t + FADE);
    const end = t + FADE + 0.02;
    fund.stop(end);
    for (const v of voices) v.osc.stop(end);
  };
  const finish = () => {
    if (stopped) return;
    stopped = true;
    unregisterSound(id, stop);
    handle.onstop?.();
  };
  let releaseAt = Infinity;
  const stop = () => {
    if (stopped) return;
    const t = ctx.currentTime;
    if (t < releaseAt) release(t);
    finish();
  };
  handle.releaseTap = (seconds) => {
    if (stopped || Number.isFinite(releaseAt)) return;
    const t = ctx.currentTime;
    if (t >= t0 + seconds) { stop(); return; }
    releaseAt = t0 + seconds;
    release(releaseAt);
  };
  // Preview timing lives on the audio clock, even if the main thread stalls after the finger lifts.
  if (duration !== undefined) handle.releaseTap(duration);
  fund.onended = () => {
    out.disconnect();
    fund.disconnect();
    finish();
  };
  handle.stop = stop;
  registerSound(id, stop);
  return handle;
}
