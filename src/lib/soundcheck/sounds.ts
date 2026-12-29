/**
 * Speaker and headphone check: the test sounds, made from formulas at the output's own rate, so nothing is resampled
 * on the way (a resampled 16 kHz tone would bring a higher one with it). Pure functions, checked in tests.
 * The player lowers everything by 10 dB (lib/tricks/play.ts); the levels here are written for that.
 */
import { mulberry32 } from '../dsp/quantize';

export interface Stereo { left: Float32Array; right: Float32Array | null }
/** Hz. Every series plays at one digital level. */
export const BASS = [200, 150, 120, 90, 70, 50, 40, 30] as const;
export const TREBLE = [2000, 4000, 6000, 8000, 10000, 12000, 14000, 16000] as const;
/** Seconds from one tone to the next, how much of that sounds, and the fade at both ends. */
export const STEP = { bass: { every: 1.05, sound: 0.9, fade: 0.2, amp: 0.2 }, treble: { every: 0.75, sound: 0.55, fade: 0.05, amp: 0.05 } } as const;
export const CLICKS = { first: 0.9, every: 1.2, count: 25 } as const;
const NOISE_RMS = 0.1;

/** The tones this output rate can carry: headphones in call mode often run at 16 kHz, where nothing above 8 kHz exists. */
export const carried = (tones: readonly number[], rate: number) => tones.filter((hz) => hz < rate * 0.46);

const smooth = (i: number, n: number, fade: number) => { const k = Math.min(i, n - 1 - i); return k >= fade ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * k / fade); };

/** One tone after another. Long fades: a deep tone cut off sharply would click, and the click would be heard instead. */
export function series(tones: readonly number[], kind: keyof typeof STEP, rate: number): Stereo {
  const { every, sound, fade, amp } = STEP[kind], n = Math.round(sound * rate), left = new Float32Array(Math.round(every * tones.length * rate));
  tones.forEach((hz, k) => {
    const from = Math.round(k * every * rate);
    for (let i = 0; i < n; i++) left[from + i] = amp * smooth(i, n, fade * rate) * Math.sin(2 * Math.PI * hz * i / rate);
  });
  return { left, right: null };
}

/** Pink noise (P. Kellet's filter) between about 40 Hz and 3 kHz: enough bass to miss, enough detail to place. */
export function softNoise(seconds: number, rate: number, seed: number): Float32Array {
  const random = mulberry32(seed), n = Math.round(seconds * rate), out = new Float32Array(n);
  const low = 1 - Math.exp(-2 * Math.PI * 3000 / rate), high = Math.exp(-2 * Math.PI * 40 / rate);
  let b0 = 0, b1 = 0, b2 = 0, l1 = 0, l2 = 0, last = 0, hp = 0, sum = 0;
  for (let i = -Math.round(rate / 10); i < n; i++) { // a tenth of a second to settle
    const w = random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
    l1 += low * (b0 + b1 + b2 + w * 0.1848 - l1); l2 += low * (l1 - l2);
    hp = high * (hp + l2 - last); last = l2;
    if (i >= 0) { out[i] = hp; sum += hp * hp; }
  }
  const k = NOISE_RMS / Math.sqrt(sum / n);
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}

/** Three soft bursts on one side only; the other side is digital silence. */
export function oneSide(side: 'left' | 'right', rate: number): Stereo {
  const noise = softNoise(1.2, rate, 7), every = Math.round(0.42 * rate), n = Math.round(0.28 * rate), silent = new Float32Array(noise.length);
  for (let i = 0; i < noise.length; i++) { const at = i % every; noise[i] *= at < n ? smooth(at, n, 0.03 * rate) : 0; }
  return side === 'left' ? { left: noise, right: silent } : { left: silent, right: noise };
}

/** The same noise on both sides; `opposite` turns the right side upside down. */
export function pair(opposite: boolean, rate: number): Stereo {
  const left = softNoise(1.7, rate, 21);
  for (let i = 0; i < left.length; i++) left[i] *= smooth(i, left.length, 0.06 * rate);
  return { left, right: left.map((v) => (opposite ? -v : v)) };
}

/** A short wooden tick, again and again. */
export function clicks(rate: number): Stereo {
  const { first, every, count } = CLICKS, left = new Float32Array(Math.round((first + every * count) * rate)), n = Math.round(0.06 * rate);
  for (let k = 0; k < count; k++) {
    const from = Math.round((first + k * every) * rate);
    for (let i = 0; i < n; i++) { const t = i / rate; left[from + i] = 0.36 * Math.min(1, t / 0.001) * Math.exp(-t / 0.009) * Math.sin(2 * Math.PI * 1100 * t); }
  }
  return { left, right: null };
}
