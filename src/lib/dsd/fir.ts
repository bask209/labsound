import { kaiserSinc } from '../dsp/sinc.ts';
import type { DsdRate } from './parse.ts';

export type DsdPcmRate = 88200 | 176400 | 352800;

interface FirStage {
  readonly down: number;
  readonly taps: Float64Array;
}

const ka = 14.5;
const intermediateRate = 352800;
const packedStage = { down: 8, taps: kaiserSinc(160, 3 / 64, ka, 0) };
const halfStage = { down: 2, taps: kaiserSinc(42, 3 / 16, ka, 0) };
const audioTaps = kaiserSinc(185, 25000 / intermediateRate, ka, 0);

/** The first stage is byte-aligned so eight bipolar products can become one lookup. */
export function decimationStages(fs: DsdRate, targetRate: DsdPcmRate): readonly FirStage[] {
  const stages: FirStage[] = [packedStage];
  for (let rate = fs / packedStage.down; rate > intermediateRate; rate /= halfStage.down) stages.push(halfStage);
  stages.push({ down: intermediateRate / targetRate, taps: audioTaps });
  return stages;
}

let packedKernel: Float64Array | undefined;

export function getPackedKernel(): Float64Array {
  if (packedKernel) return packedKernel;
  const { taps } = packedStage;
  const kernel = new Float64Array(Math.ceil(taps.length / 8) * 256);
  for (let group = 0; group < kernel.length / 256; group++) {
    for (let value = 0; value < 256; value++) {
      let sum = 0;
      for (let bit = 0; bit < 8; bit++) sum += (taps[group * 8 + bit] ?? 0) * (2 * ((value >> bit) & 1) - 1);
      kernel[group * 256 + value] = sum;
    }
  }
  packedKernel = kernel;
  return kernel;
}
