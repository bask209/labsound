import { toFiniteFloat32, validateSampleRate, validateStereo, type StereoAudio } from './audio.ts';

interface Band {
  frequencyHz: number;
  gainDb: number;
}

export type BiquadOptions = Band & (
  | { type: 'peaking'; q?: number }
  | { type: 'low-shelf' | 'high-shelf'; slope?: number }
);

/** Denominator 1 + a1 z^-1 + a2 z^-2. */
export type BiquadCoefficients = readonly [
  b0: number, b1: number, b2: number, a1: number, a2: number,
];

export function designBiquad(sampleRate: number, options: BiquadOptions): BiquadCoefficients {
  validateSampleRate(sampleRate);
  const { frequencyHz, gainDb } = options;
  if (!(frequencyHz > 0 && frequencyHz < sampleRate / 2) || !Number.isFinite(gainDb)) {
    throw new RangeError('EQ requires a frequency between DC and Nyquist and finite gain');
  }

  const a = 10 ** (gainDb / 40);
  const omega = 2 * Math.PI * (frequencyHz / sampleRate);
  const cosine = Math.cos(omega);
  const sine = Math.sin(omega);
  let coefficients: BiquadCoefficients;

  if (options.type === 'peaking') {
    const q = options.q ?? 1;
    if (!Number.isFinite(q) || q <= 0) throw new RangeError('EQ Q must be finite and positive');
    const alpha = sine / (2 * q);
    const a0 = 1 + alpha / a;
    coefficients = [
      (1 + alpha * a) / a0,
      -2 * cosine / a0,
      (1 - alpha * a) / a0,
      -2 * cosine / a0,
      (1 - alpha / a) / a0,
    ];
  } else {
    const slope = options.slope ?? 1;
    const radicand = (a + 1 / a) * (1 / slope - 1) + 2;
    if (!Number.isFinite(slope) || slope <= 0 || !(radicand > 0)) {
      throw new RangeError('EQ shelf slope must give positive damping');
    }
    const shelfTerm = Math.sqrt(a) * sine * Math.sqrt(radicand);
    // The high shelf reverses the cosine signs and the two first-order terms.
    const sign = options.type === 'low-shelf' ? 1 : -1;
    const sum = a + 1;
    const difference = a - 1;
    const numerator = sum - sign * difference * cosine;
    const denominator = sum + sign * difference * cosine;
    const a0 = denominator + shelfTerm;
    coefficients = [
      a * (numerator + shelfTerm) / a0,
      2 * a * (sign * difference - sum * cosine) / a0,
      a * (numerator - shelfTerm) / a0,
      -2 * (sign * difference + sum * cosine) / a0,
      (denominator - shelfTerm) / a0,
    ];
  }
  if (!coefficients.every(Number.isFinite)) throw new RangeError('EQ coefficients are not finite');
  return coefficients;
}

function filter(input: Float32Array, [b0, b1, b2, a1, a2]: BiquadCoefficients): Float32Array {
  const output = new Float32Array(input.length);
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < input.length; i++) {
    const sample = input[i];
    const filtered = b0 * sample + z1;
    z1 = b1 * sample - a1 * filtered + z2;
    z2 = b2 * sample - a2 * filtered;
    output[i] = toFiniteFloat32(filtered);
  }
  return output;
}

export function applyEq(audio: StereoAudio, options: BiquadOptions): StereoAudio {
  validateStereo(audio);
  const coefficients = designBiquad(audio.sampleRate, options);
  if (options.gainDb === 0) return audio;
  const [left, right] = audio.channels;
  return {
    sampleRate: audio.sampleRate,
    channels: [filter(left, coefficients), filter(right, coefficients)],
  };
}
