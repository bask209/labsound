/** The CD-quality copy, what it changed and the picture of it. Pure and heavy: runs in cd.worker.ts. */
import { resample } from '../../lib/dsp/resample';
import { quantize } from '../../lib/dsp/quantize';
import { amplify, raisedPicture, safeBoostDb, subtract, type RevealPicture } from '../../lib/games/reveal';

const PRE = Math.pow(10, -1 / 20);

/** Returns [master scaled by −1 dB, CD-spec version at the same rate and length], per channel. */
export function makeCdVersion(ch: Float32Array, rate: number, seed: number): { ref: Float32Array; cd: Float32Array } {
  const ref = Float32Array.from(ch, (v) => v * PRE);
  const at441 = resample(ref, rate, 44100, { quality: 'high' });
  const q = quantize(Float64Array.from(at441), 16, { dither: 'tpdf', seed });
  const back = resample(Float32Array.from(q.y), 44100, rate, { quality: 'high' });
  const cd = new Float32Array(ref.length); cd.set(back.subarray(0, ref.length));
  return { ref, cd };
}

export interface CdPair {
  refs: Float32Array[]; cds: Float32Array[];
  /** The difference raised by `boost` dB, ready to be heard on its own. */
  raised: Float32Array[]; boost: number;
  /** Level of the difference relative to the music. */
  diffDb: number;
  picture: RevealPicture; raisedDb: number;
}

export function makeCdPair(channels: Float32Array[], sampleRate: number, seed: number): CdPair {
  const outs = channels.map((ch, i) => makeCdVersion(ch, sampleRate, seed + i));
  const refs = outs.map((o) => o.ref), cds = outs.map((o) => o.cd), difference = subtract(cds, refs);
  let se = 0, ss = 0;
  refs.forEach((ref, c) => { for (let i = 0; i < ref.length; i++) { se += difference[c][i] ** 2; ss += ref[i] ** 2; } });
  const boost = safeBoostDb(refs, difference);
  return { refs, cds, raised: amplify(difference, boost), boost, diffDb: 10 * Math.log10(Math.max(se, 1e-30) / Math.max(ss, 1e-30)), ...raisedPicture(refs, difference, sampleRate) };
}
