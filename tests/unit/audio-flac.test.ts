import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decodeFlac } from '../../src/lib/audio/flac';

// Handwritten RFC 9639 bitstreams target combinations that the FFmpeg encoder
// does not reliably produce. PCM expectations are specified before packing.
class Bits {
  private bits: number[] = [];

  write(value: number, width: number) {
    const unsigned = BigInt.asUintN(width, BigInt(value));
    for (let i = width - 1; i >= 0; i--) this.bits.push(Number(unsigned >> BigInt(i) & 1n));
    return this;
  }

  rice(value: number, parameter: number) {
    const code = value < 0 ? -2 * value - 1 : value * 2;
    return this.write(0, Math.floor(code / 2 ** parameter)).write(1, 1).write(code % 2 ** parameter, parameter);
  }

  bytes() {
    const out = Buffer.alloc(Math.ceil(this.bits.length / 8));
    this.bits.forEach((bit, i) => { out[i >> 3] |= bit << (7 - i % 8); });
    return out;
  }
}

function crc(bytes: Uint8Array, width: number, polynomial: number) {
  let value = 0;
  for (const byte of bytes) {
    for (let i = 7; i >= 0; i--) {
      const carry = (value >> (width - 1)) ^ (byte >> i & 1);
      value = (value << 1 & (2 ** width - 1)) ^ (carry ? polynomial : 0);
    }
  }
  return value;
}

function frame(frames: number, decorrelation: number, subframes: Bits, sampleNumber?: number) {
  const index = sampleNumber === undefined ? [0] : sampleNumber < 128 ? [sampleNumber] :
    [0xc0 | (sampleNumber >> 6), 0x80 | (sampleNumber & 63)];
  const header = Uint8Array.of(0xff, sampleNumber === undefined ? 0xf8 : 0xf9,
    0x6a, decorrelation << 4, ...index, frames - 1);
  const payload = Buffer.concat([header, Uint8Array.of(crc(header, 8, 7)), subframes.bytes()]);
  const checksum = crc(payload, 16, 0x8005);
  return Buffer.concat([payload, Uint8Array.of(checksum >> 8, checksum & 255)]);
}

function stream(expected: number[][], depth: number, frames: Buffer[], blockSize: number, unknownTotal = false) {
  const total = expected[0].length;
  const width = Math.ceil(depth / 8);
  const pcm = Buffer.alloc(total * expected.length * width);
  expected.forEach((channel, c) => channel.forEach((sample, i) =>
    pcm.writeIntLE(sample, (i * expected.length + c) * width, width)));
  const info = Buffer.alloc(42);
  info.write('fLaC');
  info[4] = 128;
  info[7] = 34;
  info.writeUInt16BE(blockSize, 8);
  info.writeUInt16BE(blockSize, 10);
  info.writeBigUInt64BE((48000n << 44n) | (BigInt(expected.length - 1) << 41n) |
    (BigInt(depth - 1) << 36n) | BigInt(unknownTotal ? 0 : total), 18);
  createHash('md5').update(pcm).digest().copy(info, 26);
  const input = Buffer.concat([info, ...frames]);
  const decoded = decodeFlac(input);
  expect(decoded).toMatchObject({ frames: total, channels: expected.length, bitsPerSample: depth });
  expect(decoded.int!.map((samples) => Array.from(samples))).toEqual(expected);
}

describe('FLAC frame formats with closed-form PCM references', () => {
  it('decodes 4-bit constants, variable-block sample numbers, and an unspecified total', () => {
    const values = [7, -8, 3];
    const sizes = [64, 64, 1];
    const encoded = values.map((value, i) => frame(sizes[i], 0, new Bits().write(0, 8).write(value, 4), i * 64));
    stream([values.flatMap((value, i) => new Array<number>(sizes[i]).fill(value))], 4, encoded, 64, true);
  });

  it('restores wasted bits after fixed prediction with Rice2 partitions and an escaped residual partition', () => {
    const count = 24;
    const bits = new Bits().write(19, 8).write(1, 2).write(10, 10)
      .write(1, 2).write(1, 4).write(31, 5).write(3, 5);
    for (let i = 1; i < 12; i++) bits.write(1, 3);
    bits.write(0, 5);
    for (let i = 12; i < count; i++) bits.rice(1, 0);
    const expected = Array.from({ length: count }, (_, i) => 4 * (i + 10));
    stream([expected], 12, [frame(count, 0, bits)], count);
  });

  it('accepts escape width zero and an empty first residual partition', () => {
    const count = 32;
    const bits = new Bits().write(24, 8); // Fixed order 4.
    for (let i = 0; i < 4; i++) bits.write(0, 16);
    bits.write(0, 2).write(3, 4);
    for (let i = 0; i < 8; i++) bits.write(15, 4).write(0, 5);
    stream([new Array<number>(count).fill(0)], 16, [frame(count, 0, bits)], count);
  });

  it('decodes LPC order 32 with arithmetic shift and a Rice2 parameter above 15', () => {
    const count = 48;
    const bits = new Bits().write(126, 8);
    const warm = Array.from({ length: 32 }, (_, i) => Math.round(400000 * Math.sin(i / 3)));
    for (const value of warm) bits.write(value, 20);
    bits.write(3, 4).write(2, 5);
    for (let i = 0; i < 32; i++) bits.write(i === 31 ? 4 : 0, 4);
    bits.write(1, 2).write(0, 4).write(17, 5);
    const residuals = Array.from({ length: count - 32 }, (_, i) => i % 2 ? -90000 : 100000);
    for (const value of residuals) bits.rice(value, 17);
    stream([[...warm, ...residuals.map((residual, i) => warm[i] + residual)]], 20, [frame(count, 0, bits)], count);
  });

  it.each([8, 9, 10])('retains exact full-scale PCM for stereo decorrelation mode %d, including 33-bit side samples', (mode) => {
    const left = Array.from({ length: 17 }, (_, i) => i % 2 ? 2147483647 : -2147483648);
    const right = Array.from({ length: 17 }, (_, i) => i % 2 ? -2147483648 : 2147483647);
    const side = left.map((sample, i) => sample - right[i]);
    const mid = left.map((sample, i) => Math.floor((sample + right[i]) / 2));
    const coded = mode === 8 ? [left, side] : mode === 9 ? [side, right] : [mid, side];
    const bits = new Bits();
    for (const samples of coded) {
      bits.write(2, 8); // Verbatim.
      for (const sample of samples) bits.write(sample, samples === side ? 33 : 32);
    }
    stream([left, right], 32, [frame(left.length, mode, bits)], left.length);
  });
});
