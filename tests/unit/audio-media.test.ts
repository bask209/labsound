import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { LabSoundError } from '../../src/contracts';
import { parseAiff } from '../../src/lib/audio/aiff';
import { decodeFile, decodeFileWithinBudget } from '../../src/lib/audio/decode';
import { decodeFlac } from '../../src/lib/audio/flac';
import { probeLossy } from '../../src/lib/audio/probe';
import { sniffContainer } from '../../src/lib/audio/sniff';
import { parseWav } from '../../src/lib/audio/wav';

const cwd = mkdtempSync(join(tmpdir(), 'labsound-media-test-'));
afterAll(() => rmSync(cwd, { recursive: true, force: true }));

function ffmpeg(...args: string[]): Buffer {
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-cpucount', '1',
    '-threads', '1', '-filter_threads', '1', ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 2 ** 24 });
}

function fixture(file: string, rate: number, channels: number, frames: number, options: string[]) {
  const input = Buffer.alloc(frames * channels * 4);
  let seed = 735741;
  for (let i = 0; i < input.length / 4; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const harmonic = Math.round((2 ** 31 - 1) * (0.57 * Math.sin(0.13 * i) + 0.39 * Math.sin(0.07 * i + 0.1)));
    const sample = i === 0 ? -2147483648 : i === 1 ? 2147483647 : i === 2 ? 0 : i % 7 === 0 ? seed : harmonic;
    input.writeInt32LE(sample, i * 4);
  }
  writeFileSync(join(cwd, 'input.s32'), input);
  ffmpeg('-f', 's32le', '-ar', String(rate), '-ac', String(channels), '-i', 'input.s32', ...options, file);
  return readFileSync(join(cwd, file));
}

const testFiles = [
  ['int8.wav', 44100, 1, 257, 8, ['-c:a', 'pcm_u8']],
  ['int16.wav', 44100, 1, 2111, 16, ['-c:a', 'pcm_s16le']],
  ['int24.wav', 96000, 6, 1609, 24, ['-c:a', 'pcm_s24le']],
  ['int32.wav', 192000, 2, 2713, 32, ['-c:a', 'pcm_s32le']],
  ['one.wav', 48000, 1, 1, 24, ['-c:a', 'pcm_s24le']],
  ['rf64.wav', 48000, 2, 1023, 24, ['-c:a', 'pcm_s24le', '-rf64', 'always']],
  ['int8.aiff', 44100, 1, 257, 8, ['-c:a', 'pcm_s8']],
  ['int16.aiff', 48000, 1, 1101, 16, ['-c:a', 'pcm_s16be']],
  ['int24.aiff', 96000, 6, 977, 24, ['-c:a', 'pcm_s24be']],
  ['int32.aiff', 192000, 2, 1999, 32, ['-c:a', 'pcm_s32be']],
  ['sowt.aiff', 44100, 2, 1071, 16, ['-c:a', 'pcm_s16le']],
  ['level0.flac', 44100, 1, 21003, 16, ['-c:a', 'flac', '-sample_fmt', 's16', '-compression_level', '0']],
  ['level5.flac', 48000, 2, 17033, 24, ['-c:a', 'flac', '-sample_fmt', 's32', '-compression_level', '5']],
  ['level8.flac', 96000, 6, 27003, 24, ['-c:a', 'flac', '-sample_fmt', 's32', '-compression_level', '8']],
  ['int32.flac', 192000, 2, 28001, 32, ['-c:a', 'flac', '-strict', 'experimental', '-bits_per_raw_sample', '32', '-compression_level', '8']],
  ['one.flac', 48000, 1, 1, 16, ['-c:a', 'flac', '-sample_fmt', 's16']],
] satisfies [string, number, number, number, number, string[]][];

describe('native lossless decoders against FFmpeg raw s32le', () => {
  it.each(testFiles)('%s preserves every integer sample', async (file, rate, channels, frames, depth, options) => {
    const bytes = fixture(file, rate, channels, frames, options);
    const reference = ffmpeg('-i', file, '-c:a', 'pcm_s32le', '-f', 's32le', 'pipe:1');
    const audio = await decodeFile(bytes);
    expect(audio).toMatchObject({ channels, frames, sampleRate: rate, bitsPerSample: depth });
    expect(audio.descriptor).toMatchObject({
      id: audio.sourceId, origin: 'user-file', valid: true, byteLength: bytes.length, durationSeconds: frames / rate,
      sha256: createHash('sha256').update(bytes).digest('hex'), decoder: { path: 'ts-native' },
    });
    expect(reference.byteLength).toBe(frames * channels * 4);
    const canonical = Buffer.alloc(frames * channels * Math.ceil(depth / 8));
    const width = Math.ceil(depth / 8);
    for (let c = 0; c < channels; c++) {
      const expected = Int32Array.from({ length: frames }, (_, f) => {
        const i = f * channels + c;
        const sample = reference.readInt32LE(i * 4) / 2 ** (32 - depth);
        canonical.writeIntLE(sample, i * width, width);
        return sample;
      });
      expect(Buffer.from(audio.int![c].buffer)).toEqual(Buffer.from(expected.buffer));
      expect(audio.float[c][0]).toBe(Math.fround(expected[0] / 2 ** (depth - 1)));
    }
    expect(audio.descriptor.pcmSha256).toBe(createHash('sha256').update(canonical).digest('hex'));
  });

  it.each([
    ['float32.wav', 32, 'pcm_f32le'], ['float64.wav', 64, 'pcm_f64le'], ['float.aiff', 32, 'pcm_f32be'],
  ])('%s agrees with FFmpeg Float32 conversion including samples above full scale', async (file, depth, codec) => {
    const values = [0, -1, 1, 0.14, -0.5321, 1.5, 2 ** -29, -(2 ** -21), 0.9999999999999, 0.348215];
    const input = Buffer.alloc(values.length * 8);
    values.forEach((value, i) => input.writeDoubleLE(value, i * 8));
    writeFileSync(join(cwd, 'input.f64'), input);
    ffmpeg('-f', 'f64le', '-ar', '48000', '-ac', '2', '-i', 'input.f64', '-c:a', codec, file);
    const reference = ffmpeg('-i', file, '-c:a', 'pcm_f32le', '-f', 'f32le', 'pipe:1');
    const audio = await decodeFile(readFileSync(join(cwd, file)));
    expect(audio).toMatchObject({ channels: 2, frames: values.length / 2, bitsPerSample: depth });
    expect(audio.int).toBeUndefined();
    expect(audio.descriptor.pcmSha256).toBeUndefined();
    for (let c = 0; c < 2; c++) {
      expect([...audio.float[c]]).toEqual(Array.from({ length: audio.frames }, (_, f) => reference.readFloatLE((f * 2 + c) * 4)));
    }
  });
});

describe('malformed inputs', () => {
  it('rejects truncation, absurd chunk sizes, and a huge FLAC sample count using LabSound codes', () => {
    const wav = fixture('broken.wav', 48000, 2, 101, ['-c:a', 'pcm_s24le', '-rf64', 'always']);
    const aiff = fixture('broken.aiff', 48000, 2, 101, ['-c:a', 'pcm_s24be']);
    const flac = fixture('broken.flac', 48000, 2, 101, ['-c:a', 'flac']);
    expect(() => parseWav(wav.subarray(0, -1))).toThrowError(new LabSoundError('E_TRUNCATED'));
    expect(() => parseAiff(aiff.subarray(0, -1))).toThrowError(new LabSoundError('E_TRUNCATED'));
    expect(() => decodeFlac(flac.subarray(0, -1))).toThrowError(new LabSoundError('E_TRUNCATED'));
    wav.writeBigUInt64LE(2n ** 62n, 20);
    expect(() => parseWav(wav)).toThrowError(new LabSoundError('E_TOO_LARGE'));
    aiff.writeUInt32BE(0xffffffff, aiff.indexOf('SSND') + 4);
    expect(() => parseAiff(aiff)).toThrowError(new LabSoundError('E_TRUNCATED'));
    flac[21] |= 15;
    flac.writeUInt32BE(0xffffffff, 22);
    expect(() => decodeFlac(flac)).toThrowError(new LabSoundError('E_TOO_LARGE'));
  });

  it('verifies FLAC header CRC-8, frame CRC-16, and STREAMINFO checksum independently', () => {
    const flac = fixture('crc.flac', 48000, 1, 128, ['-c:a', 'flac']);
    let frame = 4;
    while (!(flac[frame] & 128)) frame += 4 + flac.readUIntBE(frame + 1, 3);
    frame += 4 + flac.readUIntBE(frame + 1, 3);
    const crc8 = Buffer.from(flac);
    const sizeCode = flac[frame + 2] >> 4;
    const rateCode = flac[frame + 2] & 15;
    const headerBytes = 5 + (sizeCode === 6 ? 1 : sizeCode === 7 ? 2 : 0) +
      (rateCode === 12 ? 1 : rateCode === 13 || rateCode === 14 ? 2 : 0);
    crc8[frame + headerBytes] ^= 1;
    const crc16 = Buffer.from(flac);
    crc16[crc16.length - 1] ^= 1;
    const md5 = Buffer.from(flac);
    md5[26] ^= 1;
    expect(decodeFlac(flac).frames).toBe(128);
    expect(decodeFlac(flac).descriptor.checksum).toBe('verified');
    for (const [name, bytes] of Object.entries({ crc8, crc16, md5 })) {
      expect(() => decodeFlac(bytes), name).toThrowError(new LabSoundError('E_CHECKSUM_MISMATCH'));
    }
    const unknownMd5 = Buffer.from(flac);
    unknownMd5.fill(0, 26, 42);
    expect(decodeFlac(unknownMd5).frames).toBe(128);
    expect(decodeFlac(unknownMd5).descriptor.checksum).toBe('absent'); // N9: no stored MD5 is not a verified one
  });

  it('returns stable codes for reproducible random bytes and mutations with container signatures', async () => {
    let seed = 41713;
    for (let n = 0; n < 144; n++) {
      const bytes = Uint8Array.from({ length: n }, () => {
        seed = (Math.imul(seed, 1103515245) + 12345) | 0;
        return seed >>> 16 & 255;
      });
      await expect(decodeFile(bytes)).rejects.toMatchObject({ code: 'E_UNSUPPORTED_FORMAT' });
      const prefix = ['RIFF0000WAVE', 'FORM0000AIFF', 'fLaC', 'OggS', '0000ftyp', 'ID3'][n % 6];
      if (bytes.length >= prefix.length) {
        bytes.set(Buffer.from(prefix));
        await expect(decodeFile(bytes)).rejects.toBeInstanceOf(LabSoundError);
      }
    }
  });
});

describe('lossy stream probes and native-rate Web Audio fallback', () => {
  it('passes only verified MPEG frames to Web Audio and hashes the complete input', async () => {
    const frames = 9973;
    const mpeg = fixture('trailer.mp3', 44100, 1, frames, ['-c:a', 'libmp3lame']);
    const bytes = Buffer.concat([mpeg, Buffer.from('APETAGEX unverified trailer')]);
    let received: Buffer | undefined;
    vi.stubGlobal('OfflineAudioContext', class {
      readonly sampleRate = 44100;
      async decodeAudioData(input: ArrayBuffer) {
        received = Buffer.from(input);
        return { sampleRate: 44100, numberOfChannels: 1, length: frames, getChannelData: () => new Float32Array(frames) };
      }
    });
    try {
      const audio = await decodeFile(bytes);
      expect(received?.equals(mpeg)).toBe(true);
      expect(audio.descriptor.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
      expect(audio.descriptor.byteLength).toBe(bytes.length);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('verifies that fast-start MP4 sample chunks fit inside local media', () => {
    const bytes = fixture('fast.m4a', 44100, 1, 8820, ['-c:a', 'aac', '-movflags', '+faststart']);
    expect(probeLossy(bytes).rawFrames).toBe(10 * 1024);
    const mdat = bytes.indexOf('mdat') - 4;
    const offset = bytes.indexOf('stco') + 12;
    expect(bytes.readUInt32BE(offset)).toBe(mdat + 8);
    expect(mdat + bytes.readUInt32BE(mdat)).toBe(bytes.length);

    const truncated = Buffer.from(bytes.subarray(0, -1));
    truncated.writeUInt32BE(bytes.readUInt32BE(mdat) - 1, mdat);
    expect(() => probeLossy(truncated)).toThrow('E_TRUNCATED');
    const outsideMedia = Buffer.from(bytes);
    outsideMedia.writeUInt32BE(mdat, offset);
    expect(() => probeLossy(outsideMedia)).toThrow('E_TRUNCATED');
  });

  // Reference CRC computed directly one bit at a time, without a lookup table.
  function checksum(page: Buffer): number {
    let crc = 0;
    for (const [i, byte] of page.entries()) {
      crc ^= (i >= 22 && i < 26 ? 0 : byte) << 24;
      for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ (crc < 0 ? 0x04c11db7 : 0);
    }
    return crc >>> 0;
  }

  function lastOggPage(bytes: Buffer): number {
    let last = 0;
    for (let pos = 0; pos < bytes.length;) {
      last = pos;
      const segments = bytes[pos + 26];
      pos += 27;
      const lacing = bytes.subarray(pos, pos + segments);
      pos += segments + lacing.reduce((sum, segment) => sum + segment, 0);
    }
    return last;
  }

  it('rejects an Ogg page with a checksum mismatch', () => {
    const bytes = fixture('checksum.opus', 48000, 1, 2568, ['-c:a', 'libopus']);
    const last = lastOggPage(bytes);
    expect(checksum(bytes.subarray(last))).toBe(bytes.readUInt32LE(last + 22));
    expect(probeLossy(bytes)).toMatchObject({ rawFrames: 2880, encoderDelay: 312, encoderPadding: 0 });
    bytes[last + 22] ^= 1;
    expect(checksum(bytes.subarray(last))).not.toBe(bytes.readUInt32LE(last + 22));
    expect(() => probeLossy(bytes)).toThrow('E_CORRUPT_HEADER');
  });

  it('rejects a checksum-valid terminal Opus granule beyond the final audio packet', () => {
    const bytes = fixture('granule.opus', 48000, 1, 2568, ['-c:a', 'libopus']);
    const last = bytes.subarray(lastOggPage(bytes));
    expect(last.readBigUInt64LE(6)).toBe(2880n);
    const emptyEos = Buffer.from(last.subarray(0, 27));
    emptyEos[26] = 0;
    emptyEos.writeUInt32LE(last.readUInt32LE(18) + 1, 18);
    emptyEos.writeBigUInt64LE(2881n, 6);
    emptyEos.writeUInt32LE(checksum(emptyEos), 22);
    last[5] &= ~4;
    last.writeUInt32LE(checksum(last), 22);
    expect(() => probeLossy(Buffer.concat([bytes, emptyEos]))).toThrow('E_CORRUPT_HEADER');
  });

  it.each([
    ['mp3', 'test.mp3', 'libmp3lame', 44100, 1, 44100, 9973],
    ['aac', 'test.m4a', 'aac', 44100, 1, 44100, 8820],
    ['opus', 'test.opus', 'libopus', 24000, 2, 48000, 10000],
    ['vorbis', 'test.ogg', 'libvorbis', 44100, 2, 44100, 13439],
  ] as const)('%s probes native rate, channels and declared gapless timing', async (codec, file, lib, rate, channels, nativeRate, frames) => {
    const bytes = fixture(file, rate, channels, frames, ['-c:a', lib]);
    const probe = probeLossy(bytes);
    expect(probe).toMatchObject({ codec, channels, sampleRate: nativeRate });
    const output = ffmpeg('-i', file, '-c:a', 'pcm_f32le', '-f', 'f32le', 'pipe:1');
    const decodedUsingFfmpeg = output.length / (4 * channels);
    const expected = frames * nativeRate / rate;
    if (codec === 'vorbis') {
      expect(probe.encoderDelay).toBeNull();
      expect(probe.rawFrames).toBe(expected);
    } else {
      expect(probe.encoderDelay).toBeGreaterThan(0);
      expect(probe.encoderPadding).toBeGreaterThanOrEqual(0);
      expect(probe.rawFrames - probe.encoderDelay! - probe.encoderPadding!).toBe(expected);
    }

    const constructor = vi.fn();
    class Offline {
      constructor(_channels: number, _frames: number, readonly sampleRate: number) {
        constructor(_channels, _frames, sampleRate);
      }

      async decodeAudioData(buffer: ArrayBuffer) {
        structuredClone(buffer, { transfer: [buffer] });
        return {
          sampleRate: this.sampleRate, length: decodedUsingFfmpeg, numberOfChannels: channels,
          getChannelData: (c: number) => Float32Array.from({ length: decodedUsingFfmpeg }, (_, i) =>
            output.readFloatLE((i * channels + c) * 4)),
        };
      }
    }
    vi.stubGlobal('OfflineAudioContext', Offline);
    const hash = createHash('sha256').update(bytes).digest('hex');
    try {
      const audio = await decodeFile(bytes);
      expect(constructor).toHaveBeenCalledExactlyOnceWith(channels, 1, nativeRate);
      expect(audio.descriptor).toMatchObject({
        sha256: hash, codec, bitsPerSample: null, delayRemoved: codec !== 'vorbis',
        decoder: { path: 'offline-audio-context' },
      });
      expect(audio.frames).toBe(codec === 'vorbis' ? decodedUsingFfmpeg : expected);
      expect(audio.float[0][0]).toBe(output.readFloatLE(0));
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(hash);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reads coherent iTunSMPB freeform timing from MP4 metadata', () => {
    const frames = 4410;
    const bytes = fixture('apple.m4a', 44100, 1, frames, ['-c:a', 'aac']);
    const atom = (name: string, ...data: Buffer[]) => {
      const header = Buffer.alloc(8);
      header.writeUInt32BE(8 + data.reduce((sum, field) => sum + field.length, 0));
      header.write(name, 4);
      return Buffer.concat([header, ...data]);
    };

    const accessUnit = 1024;
    const coded = Math.ceil((frames + accessUnit) / accessUnit) * accessUnit;
    const delay = accessUnit; // The FFmpeg edit start and the iTunSMPB delay agree.
    const padding = coded - frames - delay;
    const hex = (value: number, width: number) => value.toString(16).padStart(width, '0');
    const timing = Buffer.from(` 00000000 ${hex(delay, 8)} ${hex(padding, 8)} ${hex(frames, 16)}`);
    const freeform = atom('----', atom('mean', Buffer.alloc(4), Buffer.from('com.apple.iTunes')),
      atom('name', Buffer.alloc(4), Buffer.from('iTunSMPB')), atom('data', Buffer.alloc(8), timing));
    const metadata = atom('meta', Buffer.alloc(4), atom('ilst', freeform));
    let moov = 0;
    while (moov + 8 <= bytes.length && bytes.toString('ascii', moov + 4, moov + 8) !== 'moov') {
      moov += bytes.readUInt32BE(moov);
    }
    expect(moov + bytes.readUInt32BE(moov)).toBe(bytes.length);
    bytes.writeUInt32BE(bytes.readUInt32BE(moov) + metadata.length, moov);

    const probe = probeLossy(Buffer.concat([bytes, metadata]));
    expect(probe).toMatchObject({
      codec: 'aac', channels: 1, sampleRate: 44100, rawFrames: coded,
      encoderDelay: delay, encoderPadding: padding,
    });
    expect(probe.trimNoteKey).toBeUndefined();
  });

  it('recognizes WavPack and WebM markers and rejects an incomplete WavPack header', async () => {
    expect(sniffContainer(Buffer.from('DSD '))).toBe('dsf');
    expect(sniffContainer(Buffer.from('wvpk'))).toBe('wv');
    expect(sniffContainer(Uint8Array.of(26, 69, 223, 163))).toBe('webm');
    await expect(decodeFile(Buffer.from('wvpk'))).rejects.toMatchObject({ code: 'E_TRUNCATED' });
  });
});

it('applies the caller budget before allocating an RF64 table or MP4 media index', async () => {
  const signal = new AbortController().signal;
  const wav = fixture('metadata.wav', 48000, 1, 1, ['-c:a', 'pcm_s16le', '-rf64', 'always']);
  const at = 48;
  const rf64 = Buffer.concat([wav.subarray(0, at), Buffer.alloc(12), wav.subarray(at)]);
  rf64.writeUInt32LE(40, 16);
  rf64.writeBigUInt64LE(BigInt(rf64.length - 8), 20);
  rf64.writeUInt32LE(1, 44);
  rf64.write('JUNK', at);
  const mp4 = Buffer.from([0, 0, 0, 9, 109, 100, 97, 116, 0, 0, 0, 0, 8, 102, 116, 121, 112]);
  for (const input of [rf64, mp4]) {
    await expect(decodeFileWithinBudget(input, 256 * 2 ** 20 - input.length * 2, signal)).rejects.toMatchObject({
      code: 'E_TOO_LARGE', params: { size: 256 * 2 ** 20 + (input === rf64 ? 128 : 64) },
    });
  }
});
