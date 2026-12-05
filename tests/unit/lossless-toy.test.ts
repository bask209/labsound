import { describe, expect, it } from 'vitest';
import { analyze, decode, encode } from '../../src/lib/lossless/toy';

function randomPcm(length: number, bits: number): Int32Array {
  let state = 0xa329c17d;
  return Int32Array.from({ length }, () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor(state / 2 ** (32 - bits)) - 2 ** (bits - 1);
  });
}

function bytesFromBits(bits: string): Uint8Array {
  const padded = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  return Uint8Array.from(padded.match(/.{8}/g) ?? [], (byte) => Number.parseInt(byte, 2));
}

describe('educational fixed-prediction Rice coder', () => {
  it.each([16, 24, 32])('round trips random and extreme %d-bit PCM without changing the input', (bits) => {
    const low = -(2 ** (bits - 1));
    const high = -low - 1;
    const samples = Int32Array.of(low, high, high, low, ...randomPcm(257, bits), low, high);
    const original = samples.slice();
    const encoded = encode(samples, bits, 53);
    expect(samples).toEqual(original);
    expect(decode(encoded)).toEqual(original);
    expect(analyze(samples, bits, 53).totals.totalBits).toBe(encoded.byteLength * 8);
  });

  it('round trips silence, a quantized sine, an empty stream, and one-sample blocks', () => {
    const sine = Int32Array.from({ length: 321 }, (_, i) => Math.round(30000 * Math.sin(2 * Math.PI * i / 41)));
    for (const samples of [new Int32Array(0), new Int32Array(489), sine]) {
      const bytes = encode(samples, 16, 64);
      expect(decode(bytes)).toEqual(samples);
      expect(analyze(samples, 16, 64).totals.totalBits).toBe(bytes.byteLength * 8);
    }
    expect(decode(encode(Int32Array.of(-1, 0), 1, 1))).toEqual(Int32Array.of(-1, 0));
  });

  it('packs signed residuals and predictor warmups as independently specified byte sequences', () => {
    const plain = Int32Array.of(-1, 0, 1);
    // Header (depth 4, count 3, length 3), order 0, k=0, codes 01 1 001, one pad bit.
    const plainBytes = Uint8Array.of(4, 0, 0, 0, 3, 0, 3, 0, 0x32);
    expect(encode(plain, 4, 3)).toEqual(plainBytes);
    expect(decode(plainBytes)).toEqual(plain);

    const constant = new Int32Array(8).fill(-3);
    // Order 1, k=0, warmup 1101, seven zero-residual terminators, four pad bits.
    const predictedBytes = Uint8Array.of(4, 0, 0, 0, 8, 0, 8, 0x20, 0x6f, 0xf0);
    expect(encode(constant, 4, 8)).toEqual(predictedBytes);
    expect(decode(predictedBytes)).toEqual(constant);
    expect(analyze(constant, 4, 8).totals).toEqual({
      pcmBits: 32, headerBits: 59, riceParameterBits: 6, warmupBits: 4, residualBits: 7, paddingBits: 4, totalBits: 80,
    });
  });

  it('decodes a fourth difference whose folded value needs 36 bits', () => {
    const low = -2147483648;
    const high = 2147483647;
    const positive = '0' + '1'.repeat(31);
    const negative = '1' + '0'.repeat(31);
    // The alternating sequence has fourth difference 8*(high-low).
    // Its folded code 2^36 - 16 gives quotient 1 and remainder 2^35 - 16 at k=35.
    const frame = bytesFromBits('100' + '100011' + positive + negative + positive + negative +
      '01' + '1'.repeat(31) + '0000');
    expect(decode(Uint8Array.of(32, 0, 0, 0, 5, 0, 5, ...frame))).toEqual(Int32Array.of(high, low, high, low, high));
  });

  it('chooses the minimum bit cost across every valid predictor and Rice parameter', () => {
    const blockSize = 96;
    const samples = Int32Array.from({ length: 5 * blockSize + 17 }, (_, i) => {
      const block = Math.floor(i / blockSize);
      const j = i % blockSize;
      return block === 0 ? 0 : 10000 + 3 * j ** (block - 1);
    });
    const { blocks, totals } = analyze(samples, 32, blockSize);
    // Expand (1 - z^-1)^order independently and exhaust every k in the wire format.
    const coefficients = [[1], [1, -1], [1, -2, 1], [1, -3, 3, -1], [1, -4, 6, -4, 1]];
    const candidates = blocks.map((_, b) => {
      const start = b * blockSize;
      const end = Math.min(start + blockSize, samples.length);
      let best = { order: 0, riceK: 0, residualBits: Infinity, totalBits: Infinity };
      for (let order = 0; order < Math.min(5, end - start); order++) {
        const folded = Array.from({ length: end - start - order }, (_, i) => {
          const error = coefficients[order].reduce((a, c, j) => a + c * samples[start + i + order - j], 0);
          return error >= 0 ? 2 * error : -2 * error - 1;
        });
        for (let riceK = 0; riceK <= 35; riceK++) {
          const residualBits = folded.reduce((a, u) => a + 1 + riceK + Math.floor(u / 2 ** riceK), 0);
          const totalBits = 9 + 32 * order + residualBits;
          if (totalBits < best.totalBits) best = { order, riceK, residualBits, totalBits };
        }
      }
      return best;
    });
    expect(candidates.slice(0, 5).map(({ order }) => order)).toEqual([0, 1, 2, 3, 4]);
    expect(blocks).toMatchObject(candidates);
    const bytes = Math.ceil((56 + candidates.reduce((sum, b) => sum + b.totalBits, 0)) / 8);
    const encoded = encode(samples, 32, blockSize);
    expect(encoded).toHaveLength(bytes);
    expect(totals.totalBits).toBe(8 * bytes);
    expect(decode(encoded)).toEqual(samples);
  });

  it('computes empirical signed-residual entropy without counting predictor warmups', () => {
    const { entropyByOrder } = analyze(Int32Array.of(0, 1, 0, 1), 4, 4).blocks[0];
    expect(entropyByOrder[0]).toBe(1);
    expect(entropyByOrder[1]).toBeCloseTo(Math.log2(3) - 2 / 3, 15);
    expect(entropyByOrder.slice(2)).toEqual([1, 0, null]);
  });

  it('rejects codes outside their bit depth and invalid stream padding', () => {
    expect(() => encode(Int32Array.of(128), 8, 16)).toThrow(RangeError);
    const valid = Uint8Array.of(4, 0, 0, 0, 3, 0, 3, 0, 0x32);
    expect(() => decode(valid.subarray(0, -1))).toThrow(RangeError);
    expect(() => decode(Uint8Array.of(...valid, 0))).toThrow('padding');
    valid[valid.length - 1] |= 1;
    expect(() => decode(valid)).toThrow('padding');
  });
});
