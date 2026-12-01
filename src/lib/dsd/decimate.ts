import { LabSoundError } from '../../contracts/index.ts';
import { checkRange, readBits, type DsdBits } from './bits.ts';
import { decimationStages, getPackedKernel, type DsdPcmRate } from './fir.ts';
import { dsdRate } from './parse.ts';

export interface DsdDecimationOptions {
  /** In output frames, from the start of this bit source. */
  startFrame?: number;
  frameCount?: number;
  /** PCM dB below full scale for a 50%-modulated DSD tone. Default 12 dB. */
  headroomDb?: number;
  signal?: AbortSignal;
}

const BLOCK_FRAMES = 2048;
const MAX_PCM_FRAMES = 2 ** 22;
const MAX_PCM_PEAK = 10 ** (-1 / 20);

function reflectedWindow(bits: DsdBits, start: number, count: number): Uint8Array {
  const length = bits.length;
  if (start >= 0 && count <= length - start) return readBits(bits, start, count);
  const result = new Uint8Array(count);
  const period = 2 * length;
  let phase = ((start % period) + period) % period;
  if (length < count) {
    const entire = readBits(bits, 0, length);
    for (let i = 0; i < count; i++) {
      result[i] = entire[phase < length ? phase : period - 1 - phase];
      if (++phase === period) phase = 0;
    }
    return result;
  }

  for (let i = 0; i < count;) {
    if (phase < length) {
      const run = Math.min(count - i, length - phase);
      result.set(readBits(bits, phase, run), i);
      phase += run;
      i += run;
    } else {
      const run = Math.min(count - i, period - phase);
      const values = readBits(bits, period - phase - run, run);
      for (let j = run - 1; j >= 0; j--) result[i++] = values[j];
      phase = (phase + run) % period;
    }
  }
  return result;
}

function filteredBlock(
  bits: DsdBits, stages: ReturnType<typeof decimationStages>, first: number, count: number,
): Float64Array {
  const kernel = getPackedKernel();
  const groups = kernel.length / 256;
  const lengths = new Array<number>(stages.length + 1);
  lengths[stages.length] = count;
  for (let i = stages.length - 1; i >= 0; i--) {
    const { taps, down } = stages[i];
    first = first * down - (taps.length - 1) / 2;
    lengths[i] = (lengths[i + 1] - 1) * down + (i === 0 ? groups * 8 : taps.length);
  }

  const raw = reflectedWindow(bits, first, lengths[0]);
  const packed = new Uint8Array(raw.length / 8);
  for (let i = 0; i < packed.length; i++) {
    let value = 0;
    for (let bit = 0; bit < 8; bit++) {
      const sample = raw[i * 8 + bit];
      if (sample > 1) throw new RangeError('DSD samples must be 0 or 1');
      value |= sample << bit;
    }
    packed[i] = value;
  }

  let samples = new Float64Array(lengths[1]);
  for (let i = 0; i < samples.length; i++) {
    let sum = 0;
    for (let g = 0; g < groups; g++) sum += kernel[g * 256 + packed[i + g]];
    samples[i] = sum;
  }

  for (let stage = 1; stage < stages.length; stage++) {
    const { down, taps } = stages[stage];
    const radius = (taps.length - 1) / 2;
    const next = new Float64Array(lengths[stage + 1]);
    for (let i = 0; i < next.length; i++) {
      const start = i * down;
      let sum = taps[radius] * samples[start + radius];
      for (let k = 0; k < radius; k++) sum += taps[k] * (samples[start + k] + samples[start + 2 * radius - k]);
      next[i] = sum;
    }
    samples = next;
  }
  return samples;
}

/** Time-aligned multistage FIR conversion with explicit DC removal and gain. */
export function decimateToPcm(
  bits: DsdBits, fsDsd: number, targetRate: DsdPcmRate, opts: DsdDecimationOptions = {},
): Float32Array {
  const rate = dsdRate(fsDsd);
  if (targetRate !== 88200 && targetRate !== 176400 && targetRate !== 352800) {
    throw new LabSoundError('E_UNSUPPORTED_FORMAT', { sampleRate: targetRate });
  }
  checkRange(bits.length, 0, bits.length);
  if (bits.length >= 2 ** 51) throw new LabSoundError('E_TOO_LARGE');
  const totalFrames = Math.ceil(bits.length / (rate / targetRate));
  const { startFrame = 0, frameCount = totalFrames - startFrame, headroomDb = 12, signal } = opts;
  checkRange(totalFrames, startFrame, frameCount);
  if (!Number.isFinite(headroomDb) || headroomDb < 0) throw new RangeError('Invalid DSD headroom');
  if (frameCount > MAX_PCM_FRAMES) throw new LabSoundError('E_TOO_LARGE');
  if (signal?.aborted) throw new LabSoundError('E_CANCELLED');
  const output = new Float32Array(frameCount);
  if (frameCount === 0) return output;

  const stages = decimationStages(rate, targetRate);
  const gain = 2 * 10 ** (-headroomDb / 20);
  // Two centred boxcars form a triangular low-pass. Subtract its DC estimate with zero delay.
  const width = 2 * Math.floor(targetRate / 10) + 1;
  const delay = width - 1;
  const rawHistory = new Float64Array(width);
  const averageHistory = new Float64Array(width);
  let rawSum = 0;
  let averageSum = 0;
  let cursor = 0;
  let written = 0;
  const firstOutput = startFrame + delay;
  const end = firstOutput + frameCount;
  for (let frame = startFrame - delay; frame < end;) {
    if (signal?.aborted) throw new LabSoundError('E_CANCELLED');
    const block = filteredBlock(bits, stages, frame, Math.min(BLOCK_FRAMES, end - frame));
    for (const sample of block) {
      rawSum += sample - rawHistory[cursor];
      rawHistory[cursor] = sample;
      const average = rawSum / width;
      averageSum += average - averageHistory[cursor];
      averageHistory[cursor] = average;
      if (++cursor === width) cursor = 0;
      if (frame++ < firstOutput) continue;
      const scaled = gain * (rawHistory[cursor] - averageSum / width);
      if (Math.abs(scaled) > MAX_PCM_PEAK) throw new LabSoundError('E_DECODE_FAILED', { headroomDb });
      output[written++] = scaled;
    }
  }
  return output;
}
