/**
 * Ear Tricks: the twelve sounds, made from formulas (one uses a piano recording passed in by the caller).
 * Each trick has two parts: 'trick' fools the ear, 'apart' is what its one action button plays.
 * A sound keeps its ingredients in up to two layers, so its picture can colour the ingredient that matters: what is
 * played is exactly their sum (or, for the headphone tricks, one layer per ear). All parts end at the same level.
 * Pure functions: they run in a worker and in tests.
 */
import { mulberry32 } from '../dsp/quantize';

export const FS = 44100;
/** Deck order: three sets of three, one to argue about, two for headphones. */
export const TRICKS = ['clicks', 'hole', 'smile', 'reverse', 'beats', 'endless', 'masking', 'missing', 'gallop', 'tritone', 'ears', 'scale'] as const;
export type TrickId = typeof TRICKS[number];
export const HEADPHONES: readonly TrickId[] = ['ears', 'scale'];
export type Part = 'trick' | 'apart';
export interface Sound {
  /** Left and right are the same array when the sound is mono. */
  left: Float32Array; right: Float32Array;
  /** The second layer is the ingredient the reveal points at. */
  layers: [Float32Array, Float32Array?];
}

const TAU = 2 * Math.PI;
const seconds = (s: number) => new Float32Array(Math.round(s * FS));
const SINE = Float32Array.from({ length: 4097 }, (_, i) => Math.sin(TAU * i / 4096));
/** Sine of a phase counted in turns, from a table: gliding tones need one per sample per voice. */
function sine(turns: number) {
  const x = (turns - Math.floor(turns)) * 4096, i = x | 0;
  return SINE[i] + (x - i) * (SINE[i + 1] - SINE[i]);
}
/** Raised-cosine fades at both ends of a stretch of n samples. */
function shape(i: number, n: number, fadeS: number) {
  const f = Math.min(Math.round(fadeS * FS), n >> 1), k = Math.min(i, n - 1 - i);
  return k >= f ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * k / f);
}
function fadeEnds(x: Float32Array, s: number) {
  const n = x.length;
  for (let i = 0, f = Math.round(s * FS); i < f; i++) { x[i] *= shape(i, n, s); x[n - 1 - i] *= shape(i, n, s); }
}
function addTone(out: Float32Array, atS: number, durS: number, hz: number, amp: number, fade = 0.012, turns = 0) {
  const from = Math.round(atS * FS), n = Math.min(Math.round(durS * FS), out.length - from);
  for (let i = 0; i < n; i++) out[from + i] += amp * shape(i, n, fade) * sine(turns + hz * i / FS);
}
/** Noise between two frequencies, from many tones at random phases, so its edges are exact. RMS 1. */
function bandNoise(n: number, lo: number, hi: number, seed: number) {
  const random = mulberry32(seed), out = new Float32Array(n), step = Math.max(5, FS / n);
  for (let hz = lo; hz <= hi; hz += step) { const p = random(); for (let i = 0; i < n; i++) out[i] += sine(p + hz * i / FS); }
  let sum = 0;
  for (const v of out) sum += v * v;
  const k = 1 / Math.sqrt(sum / n || 1);
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}
const mono = (a: Float32Array, b?: Float32Array): Sound => {
  const left = b ? a.map((v, i) => v + b[i]) : a.slice();
  return { left, right: left, layers: [a, b] };
};

/** The same soft click every time: only the spacing changes. 'apart' runs the film backwards. */
export const clickRate = (t: number) => 3 * 60 ** Math.min(1, t / 5.2);
function clicks(part: Part) {
  const length = 6.8, out = seconds(length), n = Math.round(0.0016 * FS);
  for (let t = 0.05; t < length - 0.01; t += 1 / clickRate(t)) {
    // Closer clicks add up to more energy, so each one gets softer.
    const amp = clickRate(t) ** -0.35, at = (part === 'trick' ? t : length - t) * FS, from = Math.floor(at);
    for (let i = 1; i < n; i++) { const x = (i - at + from) / n; out[from + i] += amp * (0.5 - 0.5 * Math.cos(TAU * x)) * Math.sin(TAU * 1.5 * x); }
  }
  fadeEnds(out, 0.03);
  return mono(out);
}

/** A whistle with silent holes in it. In the trick, each hole is filled with louder noise. */
export const HOLES = { first: 0.9, every: 0.6, length: 0.15, count: 6, hz: 1000 };
function hole(part: Part) {
  const { first, every, length, count, hz } = HOLES, whistle = seconds(first + every * count + 0.5), noise = seconds(first + every * count + 0.5);
  for (let g = 0, from = 0; g <= count; g++) {
    const to = g < count ? first + g * every : whistle.length / FS;
    addTone(whistle, from, to - from, hz, 0.2, 0.005);
    from = to + length;
    if (g === count || part === 'apart') continue;
    // The noise starts a moment early and ends a moment late, so no silence gives the hole away.
    const n = Math.round((length + 0.01) * FS), at = Math.round((to - 0.005) * FS), burst = bandNoise(n, 600, 1700, 11 + g);
    for (let i = 0; i < n; i++) noise[at + i] = 0.75 * shape(i, n, 0.005) * burst[i];
  }
  return mono(noise, whistle);
}

/** A face drawn in time and frequency. Its mouth is a whistle that goes down and up again. */
export const SMILE = { lo: 600, hi: 6400, seconds: 4.4 };
/** Pitch of the mouth from its left end (0) to its right end (1), as a height in the picture. */
export const mouth = (x: number) => 0.2 + 0.2 * (2 * x - 1) ** 2;
function smile(part: Part) {
  const { lo, hi, seconds: length } = SMILE, face = seconds(length), lips = seconds(length);
  const hz = (height: number) => lo + height * (hi - lo);
  const stroke = (out: Float32Array, from: number, to: number, height: (x: number) => number, amp: number) => {
    const a = Math.round(from * length * FS), n = Math.round((to - from) * length * FS);
    for (let i = 0, p = 0; i < n; i++) { p += hz(height(i / n)) / FS; out[a + i] += amp * shape(i, n, 0.03) * sine(p); }
  };
  stroke(lips, 0.3, 0.7, mouth, 1);
  if (part === 'trick') {
    const rim = (x: number) => 0.48 * Math.sqrt(Math.max(0, 1 - (2 * x - 1) ** 2));
    for (const d of [-0.006, 0.006]) {
      stroke(face, 0.12, 0.88, (x) => 0.5 + rim(x) + d, 0.16);
      stroke(face, 0.12, 0.88, (x) => 0.5 - rim(x) + d, 0.16);
    }
    for (const eye of [0.38, 0.62]) for (let k = 0; k < 9; k++) {
      const y = (k - 4) / 4.6, half = 0.035 * Math.sqrt(1 - y * y);
      stroke(face, eye - half, eye + half, () => 0.68 + 0.075 * y, 0.11);
    }
  }
  return mono(face, lips);
}

/** A stretch of a real piano recording, backwards in the trick. */
function reverse(part: Part, piano: Float32Array) {
  const out = piano.slice();
  if (part === 'trick') out.reverse();
  fadeEnds(out, 0.04);
  return mono(out);
}

/** Two steady tones that pulse together. 'apart' leaves one of them. */
export const BEATS = { a: 440, b: 444, seconds: 4.5 };
function beats(part: Part) {
  const a = seconds(BEATS.seconds), b = seconds(BEATS.seconds);
  addTone(a, 0, BEATS.seconds, BEATS.a, 0.5, 0.08);
  if (part === 'trick') addTone(b, 0, BEATS.seconds, BEATS.b, 0.5, 0.08);
  return mono(a, b);
}

/** How strong a voice of an octave stack is: full in the middle of the range, silent at both ends. */
const CENTRE = Math.log2(700);
const bell = (log2Hz: number) => Math.exp(-0.5 * ((log2Hz - CENTRE) / 1.2) ** 2);
/** Voices one octave apart that all climb. As one fades out at the top, another fades in at the bottom. */
function endless(part: Part) {
  const others = seconds(12), one = seconds(12), range = 9, low = CENTRE - range / 2, block = 32;
  for (let voice = 0; voice < range; voice++) {
    const followed = voice === 3, out = followed ? one : others;
    if (part === 'apart' && !followed) continue;
    let turns = 0;
    for (let i = 0; i < out.length; i += block) {
      const log = low + (voice + i / FS / 4.5) % range, step = 2 ** log / FS, amp = bell(log);
      for (let j = i; j < Math.min(i + block, out.length); j++) { turns += step; out[j] += amp * sine(turns); }
    }
  }
  fadeEnds(others, 0.1); fadeEnds(one, 0.1);
  return mono(others, one);
}

/** Quiet beeps that never stop, and a loud sound that covers them in the middle. 'apart' moves it far below. */
export const COVER = { hz: 1500, from: 1.5, to: 4.1, every: 0.26, seconds: 5.6 };
function masking(part: Part) {
  const cover = seconds(COVER.seconds), beeps = seconds(COVER.seconds);
  for (let t = 0.1; t < COVER.seconds - 0.2; t += COVER.every) addTone(beeps, t, 0.13, COVER.hz, 0.06, 0.015);
  const n = Math.round((COVER.to - COVER.from) * FS), at = Math.round(COVER.from * FS), noise = part === 'trick' ? bandNoise(n, 1150, 1950, 9) : bandNoise(n, 300, 500, 9);
  for (let i = 0; i < n; i++) cover[at + i] = 0.28 * shape(i, n, 0.08) * noise[i];
  return mono(cover, beeps);
}

/** One tune twice. The second time, the two lowest tones of every note are gone. 'apart' plays only those two. */
const TUNE = [261.63, 329.63, 293.66, 392];
function missing(part: Part) {
  const upper = seconds(5.2), lowest = seconds(5.2), note = 0.55;
  [0, 2.8].forEach((from, pass) => TUNE.forEach((hz, n) => {
    for (let h = 1; h <= 9; h++) {
      if (h < 3 ? pass === 1 : part === 'apart') continue;
      addTone(h < 3 ? lowest : upper, from + n * (note + 0.03), note, hz * h, h < 3 ? 0.6 : 1 / Math.sqrt(h), 0.03, h / 7);
    }
  }));
  return mono(upper, lowest);
}

/** Low, high, low, rest. In the trick the high tone moves away step by step until the gallop splits in two. */
export const GALLOP = { low: 500, tone: 0.1, bars: 26, from: 1, to: 13 };
function gallop(part: Part) {
  const { low, tone, bars, from, to } = GALLOP, lows = seconds(bars * tone * 4), highs = seconds(bars * tone * 4);
  for (let b = 0; b < bars; b++) {
    const semitones = part === 'trick' ? from + (to - from) * Math.min(1, b / (bars * 0.7)) : from;
    addTone(lows, b * 4 * tone, tone * 0.9, low, 0.7, 0.008);
    addTone(lows, (b * 4 + 2) * tone, tone * 0.9, low, 0.7, 0.008);
    addTone(highs, (b * 4 + 1) * tone, tone * 0.9, low * 2 ** (semitones / 12), 0.7, 0.008);
  }
  return mono(lows, highs);
}

/** Two notes made of octaves only, half an octave apart: up and down are equally far. 'apart' is another such pair. */
export const PAIRS = { trick: 3, apart: 6 } as const;
function tritone(part: Part) {
  const first = seconds(3.3), second = seconds(3.3);
  for (const from of [0, 1.8]) [first, second].forEach((out, k) => {
    for (let octave = -4; octave <= 5; octave++) {
      const log = Math.log2(261.63) + octave + (PAIRS[part] + 6 * k) / 12;
      if (log > 5 && log < 13.5) addTone(out, from + k * 0.62, 0.5, 2 ** log, bell(log), 0.03, octave / 7);
    }
  });
  return mono(first, second);
}

/** How much earlier the left ear hears each knock, in samples (28 samples = 0.63 ms). 'apart' swaps the ears. */
export const EAR_LEADS = [28, 19, 9, 0, -9, -19, -28];
function ears(part: Part): Sound {
  const left = seconds(4.4), right = seconds(4.4), n = Math.round(0.22 * FS), knock = bandNoise(n, 250, 1400, 3);
  for (let i = 0; i < n; i++) knock[i] *= Math.min(1, i / 60) * Math.exp(-i / (0.05 * FS));
  EAR_LEADS.forEach((lead, k) => {
    const at = Math.round((0.1 + k * 0.6) * FS), by = part === 'trick' ? lead : -lead;
    for (let i = 0; i < n; i++) { left[at + Math.max(0, -by) + i] += knock[i]; right[at + Math.max(0, by) + i] += knock[i]; }
  });
  return { left, right, layers: [left, right] };
}

/** Deutsch's scale illusion: a rising and a falling scale whose notes swap ears every time. 'apart': the left ear alone. */
export const SCALE = { left: [60, 71, 64, 67, 67, 64, 71, 60], right: [72, 62, 69, 65, 65, 69, 62, 72], note: 0.25, rounds: 3 };
function scale(part: Part): Sound {
  const count = SCALE.rounds * 8, left = seconds(count * SCALE.note), right = seconds(count * SCALE.note);
  const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
  for (let k = 0; k < count; k++) {
    addTone(left, k * SCALE.note, SCALE.note * 0.96, hz(SCALE.left[k % 8]), 0.7);
    if (part === 'trick') addTone(right, k * SCALE.note, SCALE.note * 0.96, hz(SCALE.right[k % 8]), 0.7);
  }
  return { left, right, layers: [left, right] };
}

/** The loudest 0.4 s of every sound ends at this level, and no sample passes the peak limit. */
export const LEVEL_DB = -20, PEAK = 0.8;
function level(sound: Sound): Sound {
  const { left, right, layers } = sound, channels = right === left ? [left] : [left, right];
  const n = left.length, block = Math.round(0.1 * FS), energy: number[] = [];
  let peak = 0, loudest = 0;
  for (let from = 0; from < n; from += block) {
    let sum = 0;
    for (const x of channels) for (let i = from; i < Math.min(n, from + block); i++) { sum += x[i] * x[i]; peak = Math.max(peak, Math.abs(x[i])); }
    energy.push(sum / channels.length / block);
  }
  for (let k = 0; k + 4 <= energy.length; k++) loudest = Math.max(loudest, (energy[k] + energy[k + 1] + energy[k + 2] + energy[k + 3]) / 4);
  const gain = Math.min(10 ** (LEVEL_DB / 20) / Math.sqrt(loudest || 1), PEAK / (peak || 1));
  for (const x of new Set([...channels, ...layers])) if (x) for (let i = 0; i < n; i++) x[i] *= gain;
  return sound;
}

const MAKE: Record<Exclude<TrickId, 'reverse'>, (part: Part) => Sound> = { clicks, hole, smile, beats, endless, masking, missing, gallop, tritone, ears, scale };
/** `piano`: a few seconds of a mono recording at FS, for the reversed one only. */
export function makeSound(id: TrickId, part: Part, piano?: Float32Array): Sound {
  if (id !== 'reverse') return level(MAKE[id](part));
  if (!piano) throw new Error('E_NO_PIANO');
  return level(reverse(part, piano));
}
