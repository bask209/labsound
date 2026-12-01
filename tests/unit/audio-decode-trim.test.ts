import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import catalog from '../../public/audio/manifest.json';
import matrix from '../../fixtures/media/mp3-matrix/manifest.json';
import { decodeFile } from '../../src/lib/audio/decode';
import { probeLossy } from '../../src/lib/audio/probe';

// FFprobe puts 529 samples of synthesis latency in the leading skip.
// Firefox Web Audio applies that part of the skip on the tested tagged files.
const synthesis = 529;

function ffmpegPcm(file: string, channels: number, raw = false): Float32Array[] {
  const bytes = execFileSync('ffmpeg', [
    '-v', 'error', '-nostdin', '-cpucount', '1', '-threads', '1', '-filter_threads', '1',
    ...(raw ? ['-flags2', '+skip_manual'] : []), '-i', file,
    '-c:a', 'pcm_f32le', '-f', 'f32le', 'pipe:1',
  ], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024 });
  return Array.from({ length: channels }, (_, channel) =>
    Float32Array.from({ length: bytes.length / (4 * channels) }, (_, frame) =>
      bytes.readFloatLE(4 * (frame * channels + channel))));
}

function slicePcm(pcm: Float32Array[], start: number, end?: number) {
  return pcm.map((channel) => channel.subarray(start, end));
}

function mockDecode(bytes: Uint8Array, sampleRate: number, pcm: Float32Array[]) {
  vi.stubGlobal('OfflineAudioContext', class {
    readonly sampleRate = sampleRate;

    async decodeAudioData() {
      return {
        sampleRate, length: pcm[0].length, numberOfChannels: pcm.length,
        getChannelData: (c: number) => pcm[c],
      };
    }
  });
  return decodeFile(bytes);
}

function expectPcm(actual: Float32Array[], expected: Float32Array[]) {
  // Exact equality at every index checks both interval endpoints and zero lag.
  expect(actual).toHaveLength(expected.length);
  expected.forEach((pcm, channel) => {
    const samples = actual[channel];
    expect(samples).toHaveLength(pcm.length);
    expect(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)
      .equals(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength))).toBe(true);
  });
}

afterEach(() => vi.unstubAllGlobals());

const jazzAac = 'public/audio/jazz-trio/aac-128.m4a';

// The catalog fixture uses regular 32-bit atom sizes and one audio track.
function mp4Box(bytes: Buffer, type: string, parent?: number): number {
  const end = parent === undefined ? bytes.length : parent + bytes.readUInt32BE(parent);
  for (let pos = parent === undefined ? 0 : parent + 8; pos < end;) {
    if (bytes.toString('ascii', pos + 4, pos + 8) === type) return pos;
    pos += bytes.readUInt32BE(pos);
  }
  throw new Error(`Missing fixture box ${type}`);
}

function atom(type: string, ...fields: Buffer[]): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + fields.reduce((size, field) => size + field.length, 0));
  header.write(type, 4, 'ascii');
  return Buffer.concat([header, ...fields]);
}

function conflictingAac(delay: number, frames: number, finalPacketDuration: number): Buffer {
  const bytes = readFileSync(jazzAac);
  const moov = mp4Box(bytes, 'moov');
  const mdia = mp4Box(bytes, 'mdia', mp4Box(bytes, 'trak', moov));
  const stbl = mp4Box(bytes, 'stbl', mp4Box(bytes, 'minf', mdia));
  const stts = mp4Box(bytes, 'stts', stbl);
  const mdhd = mp4Box(bytes, 'mdhd', mdia);
  expect(bytes.readUInt32BE(stts + 12)).toBe(2);
  expect(bytes.readUInt32BE(stts + 24)).toBe(1);
  bytes.writeUInt32BE(finalPacketDuration, stts + 28);
  bytes.writeUInt32BE(563 * 1024 + finalPacketDuration, mdhd + 24);

  const hex = (value: number, width: number) => value.toString(16).padStart(width, '0');
  const tag = Buffer.from(` 00000000 ${hex(delay, 8)} 00000400 ${hex(frames, 16)}`);
  const freeform = atom('----',
    atom('mean', Buffer.alloc(4), Buffer.from('com.apple.iTunes')),
    atom('name', Buffer.alloc(4), Buffer.from('iTunSMPB')),
    atom('data', Buffer.alloc(8), tag));
  const metadata = atom('meta', Buffer.alloc(4), atom('ilst', freeform));
  const moovSize = bytes.readUInt32BE(moov);
  bytes.writeUInt32BE(moovSize + metadata.length, moov);
  const stco = mp4Box(bytes, 'stco', stbl);
  expect(bytes.readUInt32BE(stco + 12)).toBe(1);
  bytes.writeUInt32BE(bytes.readUInt32BE(stco + 16) + metadata.length, stco + 16);
  const insert = moov + moovSize;
  return Buffer.concat([bytes.subarray(0, insert), metadata, bytes.subarray(insert)]);
}

function pcmStart(raw: Float32Array, decoded: Float32Array): number {
  const reference = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
  // The clip starts with silence. Match an interior window and account for its offset.
  const marker = 48000;
  const width = Float32Array.BYTES_PER_ELEMENT;
  const samples = Buffer.from(decoded.buffer, decoded.byteOffset + marker * width, 32 * width);
  return reference.indexOf(samples) / width - marker;
}

function ffmpegReference(bytes: Buffer, name: string) {
  const dir = mkdtempSync(join(tmpdir(), 'labsound-trim-'));
  try {
    const file = join(dir, name);
    writeFileSync(file, bytes);
    return { raw: ffmpegPcm(file, 2, true), decoded: ffmpegPcm(file, 2) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it.each([
  { delay: 512, frames: 576000, finalPacketDuration: 512 },
  { delay: 512, frames: 576000, finalPacketDuration: 1024 },
  { delay: 256, frames: 576256, finalPacketDuration: 512 },
])('preserves AAC decoder PCM with iTunSMPB delay $delay and final stts duration $finalPacketDuration',
  async ({ delay, frames, finalPacketDuration }) => {
    const bytes = conflictingAac(delay, frames, finalPacketDuration);
    const { raw, decoded } = ffmpegReference(bytes, 'conflict.m4a');
    const editOrigin = 1024;
    const decoderFrames = 576512;
    expect(raw[0]).toHaveLength(577536);
    expect({ origin: pcmStart(raw[0], decoded[0]), frames: decoded[0].length })
      .toEqual({ origin: editOrigin, frames: decoderFrames });
    expectPcm(decoded, slicePcm(raw, editOrigin, editOrigin + decoderFrames));

    const audio = await mockDecode(bytes, 48000, decoded);
    const origin = pcmStart(raw[0], audio.float[0]);
    expect({ origin, end: origin + audio.frames, frames: audio.frames, delayRemoved: audio.descriptor.delayRemoved })
      .toEqual({ origin: editOrigin, end: editOrigin + decoderFrames, frames: decoderFrames, delayRemoved: false });
    expectPcm(audio.float, decoded);
    expect(audio.descriptor.encoderDelay).toEqual({
      value: delay, evidence: 'unverified', noteKey: 'audio.note.conflictingAacTiming',
    });
    expect(audio.descriptor.encoderPadding).toEqual({
      value: 1024, evidence: 'unverified', noteKey: 'audio.note.conflictingAacTiming',
    });
  });

const jazzOpus = 'public/audio/jazz-trio/opus-128.opus';
const jazzFrames = 576000;

describe.each([
  ['AAC', jazzAac, 1024, 512],
  ['Opus', jazzOpus, 312, 648],
] as const)('%s decoder endpoint trims', (_codec, file, head, tail) => {
  let bytes: Buffer;
  let raw: Float32Array[];

  beforeAll(() => {
    bytes = readFileSync(file);
    raw = ffmpegPcm(file, 2, true);
    expect(raw[0]).toHaveLength(jazzFrames + head + tail);
  });

  it.each([
    { name: 'raw', headApplied: false, tailApplied: false },
    { name: 'head-only', headApplied: true, tailApplied: false },
    { name: 'tail-only', headApplied: false, tailApplied: true },
    { name: 'fully trimmed', headApplied: true, tailApplied: true },
  ])('recovers the same endpoints from $name PCM', async ({ headApplied, tailApplied }) => {
    const decoderPcm = slicePcm(raw, headApplied ? head : 0, raw[0].length - (tailApplied ? tail : 0));
    const audio = await mockDecode(bytes, 48000, decoderPcm);
    expect(audio.frames).toBe(jazzFrames);
    expect(audio.descriptor.delayRemoved).toBe(true);
    expectPcm(audio.float, slicePcm(raw, head, head + jazzFrames));
  });
});

function equalTrimAac(): Buffer {
  const bytes = readFileSync(jazzAac);
  const trak = mp4Box(bytes, 'trak', mp4Box(bytes, 'moov'));
  const elst = mp4Box(bytes, 'elst', mp4Box(bytes, 'edts', trak));
  // 577,536 coded frames minus the 576,000-frame edit leaves 768 per end.
  bytes.writeUInt32BE(768, elst + 20);
  return bytes;
}

function equalTrimOpus(): Buffer {
  // Three 960-frame packets: 2,256 source frames plus 312 at each end.
  return execFileSync('ffmpeg', [
    '-v', 'error', '-nostdin', '-cpucount', '1', '-threads', '1', '-filter_threads', '1',
    '-f', 'lavfi', '-i', 'sine=frequency=997:sample_rate=48000', '-af', 'atrim=end_sample=2256',
    '-ac', '2', '-c:a', 'libopus', '-frame_duration', '20', '-f', 'opus', 'pipe:1',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
}

describe.each([
  ['AAC', 'equal.m4a', equalTrimAac, jazzFrames, 768],
  ['Opus', 'equal.opus', equalTrimOpus, 2256, 312],
] as const)('%s equal end deficits', (_codec, file, makeBytes, frames, trim) => {
  let bytes: Buffer;
  let raw: Float32Array[];

  beforeAll(() => {
    bytes = makeBytes();
    const reference = ffmpegReference(bytes, file);
    raw = reference.raw;
    expect(raw[0]).toHaveLength(frames + 2 * trim);
    expect(probeLossy(bytes)).toMatchObject({ encoderDelay: trim, encoderPadding: trim });
  });

  it.each([
    { name: 'head-only', headApplied: true },
    { name: 'tail-only', headApplied: false },
  ])('preserves $name PCM when either end explains its length', async ({ headApplied }) => {
    const start = headApplied ? trim : 0;
    const decoderPcm = slicePcm(raw, start, start + frames + trim);
    const audio = await mockDecode(bytes, 48000, decoderPcm);
    expect(audio.frames).toBe(frames + trim);
    expect(audio.descriptor.delayRemoved).toBe(false);
    expectPcm(audio.float, decoderPcm);
  });
});

const builtins = catalog.clips.flatMap(({ source, variants }) => variants
  .filter((variant) => variant.codec === 'mp3')
  .map((variant) => ({
    ...variant, frames: source.frames, file: `public${variant.url}`, url: variant.url,
  })));

it.each(builtins)('$url aligns output from Chromium and Firefox with FFmpeg', async (entry) => {
  // The catalog records FFprobe's skip/discard values, which include the
  // synthesis adjustment. Their sum plus the master length is the coded length.
  const { file, sampleRate, channels, frames, decodedDelayFrames, decodedPaddingFrames } = entry;
  const rawFrames = frames + decodedDelayFrames! + decodedPaddingFrames!;
  const raw = ffmpegPcm(file, channels, true);
  const reference = ffmpegPcm(file, channels);
  const bytes = readFileSync(file);
  expect(raw[0]).toHaveLength(rawFrames);
  expect(reference[0]).toHaveLength(frames);

  const chromium = await mockDecode(bytes, sampleRate, reference);
  const firefox = await mockDecode(bytes, sampleRate, slicePcm(raw, synthesis));
  for (const audio of [chromium, firefox]) {
    expect(audio.descriptor).toMatchObject({
      frames, sampleRate, durationSeconds: frames / sampleRate, delayRemoved: true,
      encoderDelay: { value: decodedDelayFrames! - synthesis, evidence: 'reported' },
      encoderPadding: { value: decodedPaddingFrames! + synthesis, evidence: 'reported' },
    });
    expectPcm(audio.float, reference);
  }
});

const fixturePath = (name: string) => `fixtures/media/mp3-matrix/${name}`;

it.each(matrix.fixtures)('$name uses declared timing only when the output identifies the trim', async (entry) => {
  const { name, sampleRate, channels, rawFrames, tag, decodedFrames, ffprobe } = entry;
  const file = fixturePath(name);
  const bytes = readFileSync(file);
  const raw = ffmpegPcm(file, channels, true);
  const reference = ffmpegPcm(file, channels);
  expect(raw[0]).toHaveLength(rawFrames);
  expect(reference[0]).toHaveLength(decodedFrames);
  expect(probeLossy(bytes)).toMatchObject({
    sampleRate, channels, rawFrames, encoderDelay: tag?.encoderDelay ?? null, encoderPadding: tag?.encoderPadding ?? null,
  });

  const chromium = await mockDecode(bytes, sampleRate, reference);
  expect(chromium.descriptor.delayRemoved).toBe(tag !== null);
  expectPcm(chromium.float, reference);

  const firefoxPcm = tag ? slicePcm(raw, synthesis) : raw;
  const firefox = await mockDecode(bytes, sampleRate, firefoxPcm);
  const ambiguous = tag !== null && ffprobe.endDiscard === synthesis;
  expect(firefox.descriptor.delayRemoved).toBe(tag !== null && !ambiguous);
  expectPcm(firefox.float, ambiguous ? firefoxPcm : reference);
});

const shortCbr = matrix.fixtures.find(({ name }) => name === '44100-short-cbr-tagged.mp3')!;

it('requires a matching frame count before asserting delay removal', async () => {
  const { name, sampleRate, channels, ffprobe, rawFrames } = shortCbr;
  const file = fixturePath(name);
  const bytes = readFileSync(file);
  const raw = ffmpegPcm(file, channels, true);
  const reference = ffmpegPcm(file, channels);
  const knownOutputs = [
    raw,
    slicePcm(raw, ffprobe.startSkip),
    slicePcm(raw, 0, rawFrames - ffprobe.endDiscard),
  ];
  for (const pcm of knownOutputs) {
    const audio = await mockDecode(bytes, sampleRate, pcm);
    expect(audio.descriptor.delayRemoved).toBe(true);
    expectPcm(audio.float, reference);
  }

  const unknown = slicePcm(raw, 0, rawFrames - 1);
  const audio = await mockDecode(bytes, sampleRate, unknown);
  expect(audio.descriptor.delayRemoved).toBe(false);
  expectPcm(audio.float, unknown);
});

it('trims synthesis latency and trailing padding without claiming encoder delay removal when delay is zero', async () => {
  const { name, sampleRate, channels, rawFrames, tag, ffprobe } = shortCbr;
  const file = fixturePath(name);
  const bytes = readFileSync(file);
  const timingStart = bytes.indexOf(tag!.encoder) + 21;
  expect(bytes.subarray(timingStart, timingStart + 3).toString('hex')).toBe(tag!.timingHex);
  // Set the high 12 bits of the timing field to zero and preserve the lower 12.
  bytes.writeUIntBE(tag!.encoderPadding, timingStart, 3);

  const raw = ffmpegPcm(file, channels, true);
  const audio = await mockDecode(bytes, sampleRate, raw);
  expect(audio.descriptor).toMatchObject({
    encoderDelay: { value: 0, evidence: 'reported' },
    delayRemoved: false,
  });
  expectPcm(audio.float, slicePcm(raw, synthesis, rawFrames - ffprobe.endDiscard));
});
