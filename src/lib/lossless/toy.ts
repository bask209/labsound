import { guardBytes } from '../audio/pcm.ts';

const FIXED = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]] as const;
const STREAM_HEADER_BITS = 56;
const ORDER_BITS = 3;
const RICE_PARAMETER_BITS = 6;
const MAX_RICE_K = 35;

export interface ToyBlockStats {
  start: number;
  sampleCount: number;
  order: number;
  riceK: number;
  headerBits: number;
  riceParameterBits: number;
  warmupBits: number;
  residualBits: number;
  totalBits: number;
  /** Empirical Shannon entropy of signed residuals by order, omitting warmups. */
  entropyByOrder: (number | null)[];
}

export interface ToyAnalysis {
  bitsPerSample: number;
  blockSize: number;
  sampleCount: number;
  blocks: ToyBlockStats[];
  totals: {
    pcmBits: number;
    headerBits: number;
    riceParameterBits: number;
    warmupBits: number;
    residualBits: number;
    paddingBits: number;
    totalBits: number;
  };
}

function checkFormat(bits: number, blockSize: number): void {
  if (!Number.isInteger(bits) || bits < 1 || bits > 32) throw new RangeError('Invalid PCM bit depth');
  if (!Number.isInteger(blockSize) || blockSize < 1 || blockSize > 0xffff) throw new RangeError('Invalid block size');
}

function fold(residual: number): number {
  return residual < 0 ? -2 * residual - 1 : 2 * residual;
}

function residualEntropy(residuals: Float64Array, start: number, end: number): number {
  const counts = new Map<number, number>();
  for (let i = start; i < end; i++) {
    const value = residuals[i];
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / (end - start);
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function bestRice(residuals: Float64Array, start: number, end: number): { k: number; bits: number } {
  const count = end - start;
  let lo = 0;
  let hi = MAX_RICE_K;
  // Going from k to k+1 adds one bit per symbol and saves ceil(quotient/2)
  // unary bits per symbol. The savings are monotone in k, so find the first
  // nonnegative cost change. Equal costs prefer the lower k.
  while (lo < hi) {
    const k = Math.floor((lo + hi) / 2);
    const divisor = 2 ** k;
    let saved = 0;
    for (let i = start; i < end; i++) saved += Math.ceil(Math.floor(fold(residuals[i]) / divisor) / 2);
    if (saved > count) lo = k + 1;
    else hi = k;
  }
  const divisor = 2 ** lo;
  let bits = count * (lo + 1);
  for (let i = start; i < end; i++) bits += Math.floor(fold(residuals[i]) / divisor);
  return { k: lo, bits };
}

function plan(samples: Int32Array, bits: number, blockSize: number, measureEntropy: boolean): ToyAnalysis {
  checkFormat(bits, blockSize);
  if (samples.length > 0xffffffff) throw new RangeError('Too many PCM samples');
  const half = 2 ** (bits - 1);
  const totals = {
    pcmBits: samples.length * bits, headerBits: STREAM_HEADER_BITS, riceParameterBits: 0,
    warmupBits: 0, residualBits: 0, paddingBits: 0, totalBits: 0,
  };
  const blocks: ToyBlockStats[] = [];
  const residuals = new Float64Array(Math.min(blockSize, samples.length));
  for (let start = 0; start < samples.length; start += blockSize) {
    const sampleCount = Math.min(blockSize, samples.length - start);
    for (let i = 0; i < sampleCount; i++) {
      const sample = samples[start + i];
      if (sample < -half || sample >= half) throw new RangeError('PCM sample exceeds bit depth');
      residuals[i] = sample;
    }
    const block: ToyBlockStats = {
      start, sampleCount, order: 0, riceK: 0, headerBits: ORDER_BITS, riceParameterBits: RICE_PARAMETER_BITS,
      warmupBits: 0, residualBits: 0, totalBits: Infinity,
      entropyByOrder: measureEntropy ? FIXED.map(() => null) : [],
    };
    for (let order = 0; order < Math.min(FIXED.length, sampleCount); order++) {
      // Each extra backward difference yields the next FLAC fixed predictor's residual.
      if (order > 0) {
        for (let i = sampleCount - 1; i >= order; i--) residuals[i] -= residuals[i - 1];
      }
      if (measureEntropy) block.entropyByOrder[order] = residualEntropy(residuals, order, sampleCount);
      const rice = bestRice(residuals, order, sampleCount);
      const warmupBits = order * bits;
      const totalBits = ORDER_BITS + RICE_PARAMETER_BITS + warmupBits + rice.bits;
      if (totalBits < block.totalBits) {
        block.order = order;
        block.riceK = rice.k;
        block.warmupBits = warmupBits;
        block.residualBits = rice.bits;
        block.totalBits = totalBits;
      }
    }
    blocks.push(block);
    totals.headerBits += block.headerBits;
    totals.riceParameterBits += block.riceParameterBits;
    totals.warmupBits += block.warmupBits;
    totals.residualBits += block.residualBits;
  }
  const unpadded = totals.headerBits + totals.riceParameterBits + totals.warmupBits + totals.residualBits;
  totals.paddingBits = (8 - unpadded % 8) % 8;
  totals.totalBits = unpadded + totals.paddingBits;
  return { bitsPerSample: bits, blockSize, sampleCount: samples.length, blocks, totals };
}

/** Plan an educational mono stream, minimizing warmup and Rice cost per block. */
export function analyze(samples: Int32Array, bits: number, blockSize: number): ToyAnalysis {
  return plan(samples, bits, blockSize, true);
}

function predict(samples: Int32Array, index: number, order: number): number {
  let prediction = 0;
  const coefficients = FIXED[order];
  for (let j = 0; j < coefficients.length; j++) prediction += coefficients[j] * samples[index - j - 1];
  return prediction;
}

class BitStream {
  position = 0;

  constructor(readonly bytes: Uint8Array) {}

  get remaining(): number {
    return this.bytes.length * 8 - this.position;
  }

  read(width: number): number {
    if (width > this.remaining) throw new RangeError('Truncated toy stream');
    let value = 0;
    while (width > 0) {
      const space = 8 - this.position % 8;
      const take = Math.min(space, width);
      const byte = this.bytes[Math.floor(this.position / 8)];
      value = value * 2 ** take + ((byte >> (space - take)) & (2 ** take - 1));
      this.position += take;
      width -= take;
    }
    return value;
  }

  write(value: number, width: number): void {
    while (width > 0) {
      const space = 8 - this.position % 8;
      const take = Math.min(space, width);
      const chunk = Math.floor(value / 2 ** (width - take)) & (2 ** take - 1);
      this.bytes[Math.floor(this.position / 8)] |= chunk << (space - take);
      this.position += take;
      width -= take;
    }
  }
}

/** Encode one PCM channel to the toy bitstream documented in rooms-engine.md. */
export function encode(samples: Int32Array, bits: number, blockSize: number): Uint8Array {
  const { blocks, totals } = plan(samples, bits, blockSize, false);
  guardBytes(totals.totalBits / 8);
  const stream = new BitStream(new Uint8Array(totals.totalBits / 8));
  stream.write(bits, 8);
  stream.write(samples.length, 32);
  stream.write(blockSize, 16);
  for (const { start, sampleCount, order, riceK } of blocks) {
    stream.write(order, ORDER_BITS);
    stream.write(riceK, RICE_PARAMETER_BITS);
    for (let i = start; i < start + order; i++) {
      const value = samples[i];
      stream.write(value < 0 ? value + 2 ** bits : value, bits);
    }
    const divisor = 2 ** riceK;
    for (let i = start + order; i < start + sampleCount; i++) {
      const folded = fold(samples[i] - predict(samples, i, order));
      stream.position += Math.floor(folded / divisor); // Unary leading zeros are already clear.
      stream.write(1, 1);
      stream.write(folded % divisor, riceK);
    }
  }
  return stream.bytes;
}

/** Decode one toy stream. PCM predictions and folded codes fit exactly in Number. */
export function decode(bytes: Uint8Array): Int32Array {
  const stream = new BitStream(bytes);
  const bits = stream.read(8);
  const count = stream.read(32);
  const blockSize = stream.read(16);
  checkFormat(bits, blockSize);
  // Each warmup or residual needs at least one bit, in addition to each block's fields.
  if (stream.remaining < count + Math.ceil(count / blockSize) * (ORDER_BITS + RICE_PARAMETER_BITS)) {
    throw new RangeError('Truncated toy stream');
  }
  guardBytes(bytes.length + count * Int32Array.BYTES_PER_ELEMENT);
  const samples = new Int32Array(count);
  const range = 2 ** bits;
  const half = range / 2;
  for (let start = 0; start < count; start += blockSize) {
    const end = Math.min(count, start + blockSize);
    const order = stream.read(ORDER_BITS);
    const k = stream.read(RICE_PARAMETER_BITS);
    if (order >= FIXED.length || order >= end - start || k > MAX_RICE_K) throw new RangeError('Invalid toy block');
    for (let i = start; i < start + order; i++) {
      const value = stream.read(bits);
      samples[i] = value >= half ? value - range : value;
    }
    const divisor = 2 ** k;
    const foldedLimit = 2 ** (bits + order);
    const maxQuotient = Math.floor((foldedLimit - 1) / divisor);
    for (let i = start + order; i < end; i++) {
      let quotient = 0;
      while (stream.read(1) === 0) {
        if (++quotient > maxQuotient) throw new RangeError('Invalid toy residual');
      }
      const folded = quotient * divisor + stream.read(k);
      const residual = folded % 2 ? -(folded + 1) / 2 : folded / 2;
      const sample = predict(samples, i, order) + residual;
      if (folded >= foldedLimit || sample < -half || sample >= half) throw new RangeError('Invalid toy residual');
      samples[i] = sample;
    }
  }
  if (stream.remaining >= 8 || stream.read(stream.remaining) !== 0) throw new RangeError('Invalid toy stream padding');
  return samples;
}
