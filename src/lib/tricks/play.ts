/** Plays one prepared stereo sound, says where it is and how strong it is right now. Registered with Stop All. */
import { dbToGain, getAudioContext, mutedPresentation, registerSound, stopAllGeneration, synthOutput, unregisterSound } from '../state/audio';
import { FS } from './sounds';

/** The sounds are made at −20 dB (loudest 0.4 s); this keeps them as quiet as the other synthesized sounds. */
const GAIN_DB = -10, FADE = 0.025;
export interface Playing {
  /** When it started, on the clock of the audio output. */
  start: number;
  /** Seconds since the start, as heard. */
  time(): number;
  /** Whether LabSound was muted during any part of it: then it was not heard, and no answer may follow from it. */
  muted(): boolean;
  /** Strength of the sound now, 0..1. */
  level(): number;
  stop(): void;
  done: Promise<'completed' | 'stopped'>;
}

/** Null when Stop All (or another sound) came while the audio was still starting. */
export async function playSound(id: string, left: Float32Array, right: Float32Array | null, generation = stopAllGeneration(), rate = FS): Promise<Playing | null> {
  const context = await getAudioContext();
  if (stopAllGeneration() !== generation) return null;
  const buffer = context.createBuffer(right ? 2 : 1, left.length, rate);
  buffer.getChannelData(0).set(left);
  if (right) buffer.getChannelData(1).set(right);
  const source = context.createBufferSource(), gain = context.createGain(), meter = context.createAnalyser();
  meter.fftSize = 1024;
  gain.gain.value = dbToGain(GAIN_DB);
  source.buffer = buffer;
  source.connect(gain).connect(synthOutput(context));
  source.connect(meter);
  const start = context.currentTime + 0.01, window = new Float32Array(meter.fftSize), latency = context.outputLatency || context.baseLatency || 0;
  const muted = mutedPresentation();
  let interrupted = false;
  const stop = () => {
    if (interrupted) return;
    interrupted = true;
    const now = context.currentTime;
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + FADE);
    try { source.stop(now + FADE); } catch { /* already over */ }
    unregisterSound(id, stop);
  };
  const done = new Promise<'completed' | 'stopped'>((resolve) => {
    source.onended = () => { unregisterSound(id, stop); gain.disconnect(); resolve(interrupted ? 'stopped' : 'completed'); };
  });
  registerSound(id, stop);
  source.start(start);
  return {
    start, stop, done, muted,
    time: () => Math.min(buffer.duration, Math.max(0, context.currentTime - start - latency)),
    level: () => {
      meter.getFloatTimeDomainData(window);
      let sum = 0;
      for (const v of window) sum += v * v;
      return Math.min(1, Math.sqrt(sum / window.length) * 6);
    },
  };
}
