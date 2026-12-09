import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeFlac } from '../../src/lib/audio/flac';

// [nb_samples, pkt_pos, pkt_size] from ffprobe 7.0.2 -show_frames on Astra's fixtures.
const fixtures = [
  {
    file: 'flac-16-1ch-44100-level0.flac',
    frames: [
      [1152, 8256, 2313], [1152, 10569, 2313], [1152, 12882, 2313], [1152, 15195, 1462],
      [1152, 16657, 11], [1152, 16668, 2313], [1152, 18981, 2313], [143, 21294, 296],
    ],
  },
  {
    file: 'flac-24-2ch-96000-level0.flac',
    frames: [[2304, 8256, 14122], [2304, 22378, 10841], [2304, 33219, 7624], [1295, 40843, 7944]],
  },
  {
    file: 'flac-24-2ch-96000-level8.flac',
    frames: [[8192, 8256, 38081], [15, 46337, 101]],
  },
  {
    file: 'flac-32-2ch-192000-level8.flac',
    frames: [[8207, 8256, 66694]],
  },
];

function crc(bytes: Uint8Array, width: number, polynomial: number): number {
  let remainder = 0;
  for (const byte of bytes) {
    for (let i = 7; i >= 0; i--) {
      const carry = (remainder >> (width - 1)) ^ ((byte >> i) & 1);
      remainder = ((remainder << 1) & (2 ** width - 1)) ^ (carry ? polynomial : 0);
    }
  }
  return remainder;
}

function fourSubframes(): { input: Buffer; frameBytes: number } {
  const field = (value: number, width: number) => value.toString(2).padStart(width, '0');
  const constant = field(0, 8) + field(5, 16);
  const verbatim = field(2, 8) + '0'.repeat(16 * 16);
  // Fixed order 1, two wasted bits, initial value 2, +1 residuals, two Rice partitions.
  const fixed = field(19, 8) + '01' + field(2, 14) + '000001' +
    '0000' + '001'.repeat(7) + '0000' + '001'.repeat(8);
  // LPC order 1, initial value -5, coefficient +1 with zero shift, -1 residuals.
  const lpc = field(64, 8) + field(0xfffb, 16) + '0001' + '00000' + '01' +
    '000000' + '0000' + '01'.repeat(15);
  const subframes = constant + verbatim + fixed + lpc;
  const padded = subframes.padEnd(Math.ceil(subframes.length / 8) * 8, '0');
  const header = Buffer.from([0xff, 0xf8, 0x6a, 0x38, 0, 15]);
  const data = Buffer.concat([
    header, Buffer.of(crc(header, 8, 7)),
    Buffer.from((padded.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2))),
  ]);
  const footer = Buffer.alloc(2);
  footer.writeUInt16BE(crc(data, 16, 0x8005));
  const info = Buffer.alloc(42);
  info.write('fLaC');
  info[4] = 128;
  info[7] = 34;
  info.writeUInt16BE(16, 8);
  info.writeUInt16BE(16, 10);
  info.writeBigUInt64BE((48000n << 44n) | (3n << 41n) | (15n << 36n) | 16n, 18);
  return { input: Buffer.concat([info, data, footer]), frameBytes: data.length + footer.length };
}

describe('FLAC per-frame statistics', () => {
  it.each(fixtures)('matches independent packet positions, byte sizes and sample counts in $file', ({ file, frames }) => {
    const input = readFileSync(new URL(`../../fixtures/media/${file}`, import.meta.url));
    const decoded = decodeFlac(input, { stats: true });
    expect(decoded.stats.map(({ blockSize, byteOffset, frameBytes }) => [blockSize, byteOffset, frameBytes]))
      .toEqual(frames);
    expect(decoded.stats.reduce((sum, frame) => sum + frame.frameBytes, 0)).toBe(input.length - frames[0][1]);
    expect(decoded.frames).toBe(frames.reduce((sum, [blockSize]) => sum + blockSize, 0));
    for (const frame of decoded.stats) {
      expect(frame.channelAssignment).toBe(input[frame.byteOffset + 3] >> 4);
      expect(frame.subframes).toHaveLength(decoded.channels);
    }
    const plain = decodeFlac(input);
    expect(plain).not.toHaveProperty('stats');
    expect(decoded.int).toEqual(plain.int);
    expect(decoded.float).toEqual(plain.float);
  });

  it('reports all four subframe types and leaves CRC validation enabled', () => {
    const { input, frameBytes } = fourSubframes();
    const decoded = decodeFlac(input, { stats: true });
    expect(decoded.stats).toEqual([{
      blockSize: 16, channelAssignment: 3, byteOffset: 42, frameBytes,
      subframes: [
        { type: 'constant', order: null, wastedBits: 0, ricePartitionOrder: null },
        { type: 'verbatim', order: null, wastedBits: 0, ricePartitionOrder: null },
        { type: 'fixed', order: 1, wastedBits: 2, ricePartitionOrder: 1 },
        { type: 'lpc', order: 1, wastedBits: 0, ricePartitionOrder: 0 },
      ],
    }]);
    expect(decoded.int).toEqual([
      new Int32Array(16).fill(5), new Int32Array(16),
      Int32Array.from({ length: 16 }, (_, i) => 4 * (i + 2)),
      Int32Array.from({ length: 16 }, (_, i) => -5 - i),
    ]);
    expect(decodeFlac(input, { stats: false })).not.toHaveProperty('stats');
    input[input.length - 1] ^= 1;
    expect(() => decodeFlac(input, { stats: true })).toThrow(expect.objectContaining({ code: 'E_CHECKSUM_MISMATCH' }));
  });
});
