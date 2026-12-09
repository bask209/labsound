import { LabSoundError } from '../../contracts/index.ts';
import { boundedEnd, tag, viewOf } from '../audio/pcm.ts';
import { id3End } from '../audio/sniff.ts';
import { checkRange, MAX_BIT_WINDOW, type DsdBitSource } from './bits.ts';

export type DsdRate = 2822400 | 5644800 | 11289600 | 22579200;

export interface ParsedDsd {
  readonly container: 'dsf' | 'dff';
  readonly formatVersion: number;
  readonly sampleRate: DsdRate;
  readonly channels: number;
  readonly channelIds: readonly string[];
  readonly blockSize: number;
  readonly bitOrder: 'lsb-first' | 'msb-first';
  readonly sampleCount: number;
  readonly durationSeconds: number;
  readonly dataByteLength: number;
  readonly metadataOffset: number | null;
  bitsAt(channel: number, startBit: number, count: number): Uint8Array;
  channelBits(channel: number): DsdBitSource;
}

const dsfChannelIds = [
  [], ['C'], ['L', 'R'], ['L', 'R', 'C'], ['L', 'R', 'Ls', 'Rs'],
  ['L', 'R', 'C', 'Cs'], ['L', 'R', 'C', 'Ls', 'Rs'], ['L', 'R', 'C', 'LFE', 'Ls', 'Rs'],
];

export function dsdRate(rate: number): DsdRate {
  switch (rate) {
    case 2822400: case 5644800: case 11289600: case 22579200: return rate;
    default: throw new LabSoundError('E_UNSUPPORTED_FORMAT', { sampleRate: rate });
  }
}

function u64(view: DataView, pos: number, littleEndian: boolean): number {
  const value = view.getBigUint64(pos, littleEndian);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new LabSoundError('E_TOO_LARGE');
  return Number(value);
}

function verifyId3(bytes: Uint8Array, start: number, end: number): void {
  boundedEnd(start, 10, end);
  const version = bytes[start + 3];
  const flags = bytes[start + 5];
  const allowedFlags = version === 2 ? 0xc0 : version === 3 ? 0xe0 : version === 4 ? 0xf0 : 0;
  const size = id3End(bytes.subarray(start, end));
  if (size === null || !allowedFlags || (flags & ~allowedFlags) || bytes[start + 4] === 0xff) {
    throw new LabSoundError('E_CORRUPT_HEADER');
  }
  const tagEnd = boundedEnd(start, size, end);
  if (version === 4 && (flags & 0x10) !== 0) {
    const footer = tagEnd - 10;
    if (!tag(bytes, footer, '3DI')) throw new LabSoundError('E_CORRUPT_HEADER');
    for (let i = 3; i < 10; i++) {
      if (bytes[start + i] !== bytes[footer + i]) throw new LabSoundError('E_CORRUPT_HEADER');
    }
  }
}

function createSource(
  bytes: Uint8Array, dataStart: number, header: Omit<ParsedDsd, 'bitsAt' | 'channelBits' | 'durationSeconds'>,
): ParsedDsd {
  const { channels, sampleCount, blockSize, bitOrder } = header;
  const lsb = bitOrder === 'lsb-first';

  function checkChannel(channel: number): void {
    if (!Number.isInteger(channel) || channel < 0 || channel >= channels) {
      throw new RangeError('DSD channel is outside the source');
    }
  }

  function bitsAt(channel: number, startBit: number, count: number): Uint8Array {
    checkChannel(channel);
    checkRange(sampleCount, startBit, count);
    if (count > MAX_BIT_WINDOW) throw new LabSoundError('E_TOO_LARGE');
    const result = new Uint8Array(count);
    for (let i = 0; i < count;) {
      const bit = startBit + i;
      const byte = Math.floor(bit / 8);
      const block = Math.floor(byte / blockSize);
      const inByte = bit % 8;
      const value = bytes[dataStart + (block * channels + channel) * blockSize + byte % blockSize];
      const end = Math.min(8, inByte + count - i);
      for (let b = inByte; b < end; b++, i++) result[i] = (value >> (lsb ? b : 7 - b)) & 1;
    }
    return result;
  }

  return {
    ...header,
    durationSeconds: sampleCount / header.sampleRate,
    bitsAt,
    channelBits(channel) {
      checkChannel(channel);
      return { length: sampleCount, readBits: (start, count) => bitsAt(channel, start, count) };
    },
  };
}

export function parseDsf(bytes: Uint8Array): ParsedDsd {
  if (bytes.length < 28) throw new LabSoundError('E_TRUNCATED');
  const view = viewOf(bytes);
  if (!tag(bytes, 0, 'DSD ') || u64(view, 4, true) !== 28) throw new LabSoundError('E_CORRUPT_HEADER');
  const end = boundedEnd(0, u64(view, 12, true), bytes.length);
  if (end !== bytes.length) throw new LabSoundError('E_CORRUPT_HEADER');
  const metadataOffset = u64(view, 20, true) || null;
  boundedEnd(28, 52, end);
  if (!tag(bytes, 28, 'fmt ') || u64(view, 32, true) !== 52) throw new LabSoundError('E_CORRUPT_HEADER');
  const formatVersion = view.getUint32(40, true);
  if (formatVersion !== 1) throw new LabSoundError('E_UNSUPPORTED_FORMAT', { formatVersion });
  if (view.getUint32(44, true) !== 0) throw new LabSoundError('E_UNSUPPORTED_CODEC');
  const channelIds = dsfChannelIds[view.getUint32(48, true)];
  const channels = view.getUint32(52, true);
  if (!channelIds || !channels || channels !== channelIds.length) throw new LabSoundError('E_UNSUPPORTED_LAYOUT');
  const sampleRate = dsdRate(view.getUint32(56, true));
  const bitField = view.getUint32(60, true);
  if (bitField !== 1 && bitField !== 8) throw new LabSoundError('E_UNSUPPORTED_BIT_DEPTH');
  const sampleCount = u64(view, 64, true);
  const blockSize = view.getUint32(72, true);
  const dataStart = boundedEnd(80, 12, end);
  if (!sampleCount || !blockSize || !tag(bytes, 80, 'data')) throw new LabSoundError('E_CORRUPT_HEADER');
  const dataByteLength = u64(view, 84, true) - 12;
  if (dataByteLength < 0) throw new LabSoundError('E_CORRUPT_HEADER');
  const dataEnd = boundedEnd(dataStart, dataByteLength, end);
  const blocks = Math.ceil(Math.ceil(sampleCount / 8) / blockSize);
  if (blocks > Math.floor(dataByteLength / (channels * blockSize))) throw new LabSoundError('E_TRUNCATED');
  if (dataByteLength !== blocks * channels * blockSize) throw new LabSoundError('E_CORRUPT_HEADER');

  if (metadataOffset === null) {
    if (dataEnd !== end) throw new LabSoundError('E_CORRUPT_HEADER');
  } else {
    if (metadataOffset !== dataEnd) throw new LabSoundError('E_CORRUPT_HEADER');
    verifyId3(bytes, metadataOffset, end);
  }

  return createSource(bytes, dataStart, {
    container: 'dsf', formatVersion, sampleRate, channels, channelIds: [...channelIds], blockSize,
    bitOrder: bitField === 1 ? 'lsb-first' : 'msb-first', sampleCount, dataByteLength, metadataOffset,
  });
}

interface Chunk { offset: number; payload: number; size: number }

function* dffChunks(view: DataView, start: number, end: number): Generator<Chunk> {
  for (let offset = start; offset < end;) {
    const payload = boundedEnd(offset, 12, end);
    const size = u64(view, offset + 4, false);
    const next = boundedEnd(payload, size + size % 2, end);
    yield { offset, payload, size };
    offset = next;
  }
}

function readDffProperties(bytes: Uint8Array, view: DataView, prop: Chunk) {
  if (prop.size < 4 || !tag(bytes, prop.payload, 'SND ')) throw new LabSoundError('E_CORRUPT_HEADER');
  let sampleRate: DsdRate | undefined;
  let channelIds: string[] | undefined;
  let uncompressed: boolean | undefined;
  for (const { offset, payload, size } of dffChunks(view, prop.payload + 4, prop.payload + prop.size)) {
    if (tag(bytes, offset, 'FS  ')) {
      if (sampleRate !== undefined || size !== 4) throw new LabSoundError('E_CORRUPT_HEADER');
      sampleRate = dsdRate(view.getUint32(payload));
    } else if (tag(bytes, offset, 'CHNL')) {
      if (channelIds || size < 2) throw new LabSoundError('E_CORRUPT_HEADER');
      const channels = view.getUint16(payload);
      if (channels < 1 || channels > 32) throw new LabSoundError('E_UNSUPPORTED_LAYOUT');
      if (size !== 2 + 4 * channels) throw new LabSoundError('E_CORRUPT_HEADER');
      channelIds = Array.from({ length: channels }, (_, i) => {
        const start = payload + 2 + 4 * i;
        return String.fromCharCode(bytes[start], bytes[start + 1], bytes[start + 2], bytes[start + 3]);
      });
    } else if (tag(bytes, offset, 'CMPR')) {
      if (uncompressed !== undefined || size < 5 || size !== 5 + bytes[payload + 4]) {
        throw new LabSoundError('E_CORRUPT_HEADER');
      }
      uncompressed = tag(bytes, payload, 'DSD ');
    }
  }
  if (!sampleRate || !channelIds || uncompressed === undefined) throw new LabSoundError('E_CORRUPT_HEADER');
  if (!uncompressed) throw new LabSoundError('E_UNSUPPORTED_CODEC');
  return { sampleRate, channelIds };
}

export function parseDff(bytes: Uint8Array): ParsedDsd {
  if (bytes.length < 16) throw new LabSoundError('E_TRUNCATED');
  if (!tag(bytes, 0, 'FRM8') || !tag(bytes, 12, 'DSD ')) throw new LabSoundError('E_CORRUPT_HEADER');
  const view = viewOf(bytes);
  const end = boundedEnd(12, u64(view, 4, false), bytes.length);
  if (end !== bytes.length) throw new LabSoundError('E_CORRUPT_HEADER');

  let formatVersion: number | undefined;
  let properties: ReturnType<typeof readDffProperties> | undefined;
  let audio: Chunk | undefined;
  let metadataOffset: number | null = null;
  for (const chunk of dffChunks(view, 16, end)) {
    const { offset, payload, size } = chunk;
    if (tag(bytes, offset, 'FVER')) {
      if (offset !== 16 || size !== 4) throw new LabSoundError('E_CORRUPT_HEADER');
      formatVersion = view.getUint32(payload);
      if (formatVersion >>> 24 !== 1) throw new LabSoundError('E_UNSUPPORTED_FORMAT', { formatVersion });
    } else if (tag(bytes, offset, 'PROP')) {
      if (properties) throw new LabSoundError('E_CORRUPT_HEADER');
      properties = readDffProperties(bytes, view, chunk);
    } else if (tag(bytes, offset, 'DSD ')) {
      if (audio || !properties) throw new LabSoundError('E_CORRUPT_HEADER');
      audio = chunk;
    } else if (tag(bytes, offset, 'DST ')) {
      throw new LabSoundError('E_UNSUPPORTED_CODEC');
    } else if (tag(bytes, offset, 'ID3 ')) {
      verifyId3(bytes, payload, payload + size);
      metadataOffset ??= payload;
    }
  }

  if (!formatVersion || !properties || !audio) throw new LabSoundError('E_CORRUPT_HEADER');
  const { channelIds, sampleRate } = properties;
  const channels = channelIds.length;
  if (!audio.size || audio.size % channels !== 0) throw new LabSoundError('E_CORRUPT_HEADER');
  return createSource(bytes, audio.payload, {
    container: 'dff', formatVersion, sampleRate, channels, channelIds, blockSize: 1, bitOrder: 'msb-first',
    sampleCount: audio.size / channels * 8, dataByteLength: audio.size, metadataOffset,
  });
}
