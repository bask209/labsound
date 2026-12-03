import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { LabSoundError } from '../../src/contracts/index.ts';
import { parseDff, parseDsf } from '../../src/lib/dsd/index.ts';
import { decodeDsdFileWithinBudget } from '../../src/lib/dsd/file.ts';

const asset = (name: string) => fileURLToPath(new URL(`../../public/audio/dsd/${name}`, import.meta.url));
const sineDsf = () => readFileSync(asset('sine-1khz.dsf'));
const sineDff = () => readFileSync(asset('sine-1khz.dff'));

function code(action: () => unknown, expected: string): void {
  expect(action).toThrow(LabSoundError);
  expect(action).toThrow(expect.objectContaining({ code: expected }));
}

describe('DSF and DSDIFF headers', () => {
  it('reports exact DSD64 mono headers and exact native length, excluding DSF padding', () => {
    expect(parseDsf(sineDsf())).toMatchObject({
      container: 'dsf', formatVersion: 1, sampleRate: 2822400, channels: 1, channelIds: ['C'],
      blockSize: 4096, bitOrder: 'lsb-first', sampleCount: 2822400, durationSeconds: 1,
      dataByteLength: 356352, metadataOffset: null,
    });
    expect(parseDff(sineDff())).toMatchObject({
      container: 'dff', formatVersion: 0x01050000, sampleRate: 2822400, channels: 1, channelIds: ['C   '],
      blockSize: 1, bitOrder: 'msb-first', sampleCount: 2822400, durationSeconds: 1,
      dataByteLength: 352800, metadataOffset: null,
    });
  });

  it.each([2822400, 5644800, 11289600, 22579200])('reads %i Hz in both byte orders', (rate) => {
    const dsf = sineDsf();
    dsf.writeUInt32LE(rate, 56);
    const dff = sineDff();
    dff.writeUInt32BE(rate, dff.indexOf('FS  ') + 12);
    expect(parseDsf(dsf).sampleRate).toBe(rate);
    expect(parseDff(dff).sampleRate).toBe(rate);
  });

  it('reads DSF channel blocks, partial bytes, subarray offsets and an ID3 pointer', () => {
    const prefix = Buffer.alloc(3);
    const original = readFileSync(asset('piano-nocturne.dsf'));
    const dataEnd = 92 + 16384;
    const bytes = Buffer.concat([prefix, original.subarray(0, dataEnd), Buffer.from('49443304000000000000', 'hex')]);
    const dsf = bytes.subarray(prefix.length);
    dsf.writeBigUInt64LE(BigInt(dsf.length), 12);
    dsf.writeBigUInt64LE(BigInt(dataEnd), 20);
    dsf.writeBigUInt64LE(32773n, 64);
    dsf.writeBigUInt64LE(16396n, 84);
    dsf[92 + 4095] = 0x80;
    dsf[92 + 4096 + 4095] = 0x40;
    dsf[92 + 8192] = 0x0d;
    dsf[92 + 8192 + 4096] = 0x12;
    const source = parseDsf(dsf);
    expect(source).toMatchObject({ channelIds: ['L', 'R'], sampleCount: 32773, metadataOffset: dataEnd });
    expect(Array.from(source.bitsAt(0, 32766, 7))).toEqual([0, 1, 1, 0, 1, 1, 0]);
    expect(Array.from(source.bitsAt(1, 32766, 7))).toEqual([1, 0, 0, 1, 0, 0, 1]);
    expect(source.bitsAt(1, 32773, 0)).toHaveLength(0);
    expect(() => source.bitsAt(1, 32773, 1)).toThrow(RangeError);
    expect(() => source.bitsAt(2, 0, 1)).toThrow(RangeError);
    dsf.writeUInt32LE(8, 60);
    dsf[92] = 0x82;
    expect(Array.from(parseDsf(dsf).bitsAt(0, 0, 8))).toEqual([1, 0, 0, 0, 0, 0, 1, 0]);
  });

  it('reads DFF MSB-first, interleaved bytes and raw channel IDs', () => {
    const dff = readFileSync(asset('piano-nocturne.dff'));
    const start = dff.indexOf('DSD ', dff.indexOf('CMPR') + 16) + 12;
    dff.set([0x81, 0x46, 0x60, 0x10], start);
    const source = parseDff(dff);
    expect(source).toMatchObject({ channels: 2, channelIds: ['SLFT', 'SRGT'], sampleCount: 5644800 });
    expect(Array.from(source.channelBits(0).readBits(6, 6))).toEqual([0, 1, 0, 1, 1, 0]);
    expect(Array.from(source.bitsAt(1, 6, 6))).toEqual([1, 0, 0, 0, 0, 1]);
  });

  it('accepts an odd DFF sound chunk with a pad byte and excludes the pad from samples', () => {
    const original = sineDff();
    const audio = original.indexOf('DSD ', original.indexOf('CMPR') + 16);
    const dff = original.subarray(0, audio + 14);
    dff.writeBigUInt64BE(BigInt(dff.length - 12), 4);
    dff.writeBigUInt64BE(1n, audio + 4);
    dff.set([0x04, 0xff], audio + 12);
    const source = parseDff(dff);
    expect(source.sampleCount).toBe(8);
    expect(Array.from(source.bitsAt(0, 0, 8))).toEqual([0, 0, 0, 0, 0, 1, 0, 0]);
    dff.writeBigUInt64BE(BigInt(dff.length - 13), 4);
    code(() => parseDff(dff.subarray(0, -1)), 'E_TRUNCATED');
  });

  it('bounds ID3 by its own DFF chunk and verifies a DSF ID3v2.4 footer', () => {
    const tag = Buffer.from('4944330400100000000033444904001000000000', 'hex');
    const dsf = Buffer.concat([sineDsf(), tag]);
    dsf.writeBigUInt64LE(BigInt(dsf.length), 12);
    dsf.writeBigUInt64LE(BigInt(dsf.length - tag.length), 20);
    expect(parseDsf(dsf).metadataOffset).toBe(dsf.length - tag.length);
    dsf[dsf.length - 10] = 0;
    code(() => parseDsf(dsf), 'E_CORRUPT_HEADER');

    const original = sineDff();
    const header = Buffer.alloc(12);
    header.write('ID3 ');
    header.writeBigUInt64BE(BigInt(tag.length), 4);
    const dff = Buffer.concat([original, header, tag]);
    dff.writeBigUInt64BE(BigInt(dff.length - 12), 4);
    expect(parseDff(dff).metadataOffset).toBe(original.length + 12);
    dff[original.length + 12 + 9] = 1;
    code(() => parseDff(dff), 'E_TRUNCATED');
  });

  it('rejects empty streams and DFF sound data before its properties', () => {
    const dsf = sineDsf().subarray(0, 92);
    dsf.writeBigUInt64LE(92n, 12);
    dsf.writeBigUInt64LE(0n, 64);
    dsf.writeBigUInt64LE(12n, 84);
    code(() => parseDsf(dsf), 'E_CORRUPT_HEADER');

    const dff = sineDff();
    const prop = dff.indexOf('PROP');
    const audio = prop + 12 + Number(dff.readBigUInt64BE(prop + 4));
    expect(dff.toString('ascii', audio, audio + 4)).toBe('DSD ');
    code(() => parseDff(Buffer.concat([dff.subarray(0, prop), dff.subarray(audio), dff.subarray(prop, audio)])), 'E_CORRUPT_HEADER');
    dff.writeBigUInt64BE(0n, audio + 4);
    const empty = dff.subarray(0, audio + 12);
    empty.writeBigUInt64BE(BigInt(empty.length - 12), 4);
    code(() => parseDff(empty), 'E_CORRUPT_HEADER');
  });

  it('honours cancellation and memory admission before parsing or starting a conversion worker', async () => {
    await expect(decodeDsdFileWithinBudget(new Uint8Array(), 'dsf', 0, AbortSignal.abort()))
      .rejects.toMatchObject({ code: 'E_CANCELLED' });
    await expect(decodeDsdFileWithinBudget(sineDsf(), 'dsf', 512 * 2 ** 20, new AbortController().signal))
      .rejects.toMatchObject({ code: 'E_TOO_LARGE' });
  });

  it('rejects truncated, unbounded or contradictory DSF sizes, bad channel types and wrong variants', () => {
    const dsf = sineDsf();
    code(() => parseDsf(dsf.subarray(0, -1)), 'E_TRUNCATED');
    dsf.writeBigUInt64LE(1n << 63n, 64);
    code(() => parseDsf(dsf), 'E_TOO_LARGE');
    dsf.writeBigUInt64LE(4000000n, 64);
    code(() => parseDsf(dsf), 'E_TRUNCATED');
    dsf.writeBigUInt64LE(1n, 64);
    code(() => parseDsf(dsf), 'E_CORRUPT_HEADER');
    dsf.writeUInt32LE(2, 52);
    code(() => parseDsf(dsf), 'E_UNSUPPORTED_LAYOUT');
    code(() => parseDsf(sineDff()), 'E_CORRUPT_HEADER');
  });

  it('rejects truncated or malformed DFF chunks and DST compression', () => {
    const dff = sineDff();
    code(() => parseDff(dff.subarray(0, -1)), 'E_TRUNCATED');
    const propSize = dff.readBigUInt64BE(36);
    dff.writeBigUInt64BE(1n << 63n, 36);
    code(() => parseDff(dff), 'E_TOO_LARGE');
    dff.writeBigUInt64BE(propSize, 36);
    dff.writeUInt32BE(3072000, dff.indexOf('FS  ') + 12);
    code(() => parseDff(dff), 'E_UNSUPPORTED_FORMAT');
    dff.writeUInt32BE(2822400, dff.indexOf('FS  ') + 12);
    dff.write('DST ', dff.indexOf('CMPR') + 12);
    code(() => parseDff(dff), 'E_UNSUPPORTED_CODEC');
    code(() => parseDff(sineDsf()), 'E_CORRUPT_HEADER');
  });

  it.each(['sine-1khz', 'piano-nocturne'])('agrees on all %s bits in bounded chunks', (id) => {
    const dsf = parseDsf(readFileSync(asset(`${id}.dsf`)));
    const dff = parseDff(readFileSync(asset(`${id}.dff`)));
    expect(dsf.sampleCount).toBe(dff.sampleCount);
    for (let channel = 0; channel < dsf.channels; channel++) {
      for (let start = 0; start < dsf.sampleCount; start += 123457) {
        const size = Math.min(123457, dsf.sampleCount - start);
        const a = Buffer.from(dsf.bitsAt(channel, start, size));
        const b = Buffer.from(dff.bitsAt(channel, start, size));
        expect(a.equals(b)).toBe(true);
      }
    }
    code(() => dsf.bitsAt(0, 0, 2 ** 20 + 1), 'E_TOO_LARGE');
  });

  it.each([['sine-1khz', 1], ['piano-nocturne', 2]] as const)(
    'independent FFmpeg matches %s from both containers after FIR initialization', async (id, seconds) => {
      const run = promisify(execFile);
      const decode = async (ext: string) => (await run('ffmpeg', ['-v', 'error', '-nostdin', '-cpucount', '1',
        '-threads', '1', '-i', asset(`${id}.${ext}`), '-t', String(seconds), '-c:a', 'pcm_f32le', '-f', 'f32le', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 })).stdout;
      const dff = await decode('dff');
      const dsf = await decode('dsf');
      const frameBytes = (id === 'sine-1khz' ? 1 : 2) * 4;
      expect(dff.length).toBe(352800 * seconds * frameBytes);
      expect(dsf.length).toBe(dff.length);
      // FFmpeg initializes the MSB-first and LSB-first decoder history differently.
      const initialized = 16 * frameBytes;
      expect(dsf.subarray(initialized).equals(dff.subarray(initialized))).toBe(true);
    },
  );
});
