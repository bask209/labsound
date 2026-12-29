import { LabSoundError } from '../../contracts';
import { Md5 } from './md5';
import { EXCERPT_MARGIN_SECONDS, EXCERPT_SECONDS } from '../compare/excerpt';
import { allocateChannels, boundedEnd, guardBytes, markExcerpt, nativeAudio, rangeFrames, tag, viewOf, type DecodeRange, type NativeAudio } from './pcm';

function corrupt(): never {
  throw new LabSoundError('E_CORRUPT_HEADER');
}

function checksum(): never {
  throw new LabSoundError('E_CHECKSUM_MISMATCH');
}

function crcTable(width: number, polynomial: number): Uint16Array {
  return Uint16Array.from({ length: 256 }, (_, byte) => {
    let crc = byte << (width - 8);
    for (let i = 0; i < 8; i++) {
      crc = (crc << 1) ^ ((crc & (1 << (width - 1))) ? polynomial : 0);
    }
    return crc & ((1 << width) - 1);
  });
}

const CRC8 = crcTable(8, 0x07);
const CRC16 = crcTable(16, 0x8005);

export class BitReader {
  /** Whole bytes consumed, then bits consumed of the current byte (0..7). */
  byte: number;
  private bit = 0;

  constructor(readonly bytes: Uint8Array, offset: number) {
    this.byte = offset;
  }

  /** Bits left before the next byte boundary. */
  get padding(): number {
    return this.bit && 8 - this.bit;
  }

  private advance(bits: number): void {
    this.bit += bits;
    this.byte += this.bit >>> 3;
    this.bit &= 7;
  }

  read(width: number): number {
    const { bytes, byte: at, bit } = this;
    if (width > (bytes.length - at) * 8 - bit) throw new LabSoundError('E_TRUNCATED');
    if (width === 0) return 0;
    if (bit + width <= 32 && at + 4 <= bytes.length) {
      const word = (bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3];
      this.advance(width);
      return (word << bit) >>> (32 - width);
    }
    let value = 0;
    while (width > 0) {
      const take = Math.min(8 - this.bit, width);
      const byte = bytes[this.byte];
      value = value * 2 ** take + ((byte >> (8 - this.bit - take)) & ((1 << take) - 1));
      this.advance(take);
      width -= take;
    }
    return value;
  }

  signed(width: number): number {
    if (width === 0) return 0;
    const sign = 2 ** (width - 1);
    const value = this.read(width);
    return value >= sign ? value - 2 * sign : value;
  }

  unary(max: number): number {
    let zeros = 0;
    while (this.byte < this.bytes.length) {
      const byte = (this.bytes[this.byte] << this.bit) & 255;
      const run = byte ? Math.clz32(byte) - 24 : 8 - this.bit;
      zeros += run;
      if (zeros > max) corrupt();
      this.advance(run + (byte ? 1 : 0));
      if (byte) return zeros;
    }
    throw new LabSoundError('E_TRUNCATED');
  }

  frameNumber(): number {
    const first = this.read(8);
    if (first < 128) return first;
    const length = Math.clz32((~first & 255) << 24);
    if (length < 2 || length > 7) corrupt();
    let value = first & (127 >> length);
    for (let i = 1; i < length; i++) {
      const byte = this.read(8);
      if ((byte & 192) !== 128) corrupt();
      value = value * 64 + (byte & 63);
    }
    if (value < 2 ** (length === 2 ? 7 : 5 * length - 4)) corrupt();
    return value;
  }
}

export interface FlacSubframeStats {
  type: 'constant' | 'verbatim' | 'fixed' | 'lpc';
  order: number | null;
  wastedBits: number;
  ricePartitionOrder: number | null;
}

export interface FlacFrameStats {
  /** Audio samples per channel in this frame. */
  blockSize: number;
  /** The raw channel assignment code from the frame header. */
  channelAssignment: number;
  /** Subframes in encoded order, before stereo decorrelation is reversed. */
  subframes: FlacSubframeStats[];
  byteOffset: number;
  /** Encoded frame length, including its header and CRC. */
  frameBytes: number;
}

function residuals(reader: BitReader, output: Float64Array, frames: number, order: number): number {
  const method = reader.read(2);
  if (method > 1) corrupt();
  const parameterBits = 4 + method;
  const escape = 2 ** parameterBits - 1;
  const partitionOrder = reader.read(4);
  const partitions = 2 ** partitionOrder;
  const length = frames / partitions;
  if (!Number.isInteger(length) || length < order) corrupt();
  let pos = order;
  for (let partition = 0; partition < partitions; partition++) {
    const end = (partition + 1) * length;
    const parameter = reader.read(parameterBits);
    if (parameter === escape) {
      const width = reader.read(5);
      while (pos < end) output[pos++] = reader.signed(width);
    } else {
      const divisor = 2 ** parameter;
      const maxQuotient = Math.floor(0xffffffff / divisor);
      while (pos < end) {
        const folded = reader.unary(maxQuotient) * divisor + reader.read(parameter);
        output[pos++] = folded % 2 ? -(folded + 1) / 2 : folded / 2;
      }
    }
  }
  return partitionOrder;
}

const FIXED = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]];

function subframe(
  reader: BitReader, output: Float64Array, frames: number, depth: number, stats?: FlacSubframeStats[],
): void {
  if (reader.read(1)) corrupt();
  const type = reader.read(6);
  const wasted = reader.read(1) ? 1 + reader.unary(depth - 2) : 0;
  const bits = depth - wasted;
  let order: number | null = null;
  let ricePartitionOrder: number | null = null;
  if (type === 0) {
    output.fill(reader.signed(bits), 0, frames);
  } else if (type === 1) {
    for (let i = 0; i < frames; i++) output[i] = reader.signed(bits);
  } else {
    const lpc = type >= 32;
    if (!lpc && (type < 8 || type > 12)) corrupt();
    order = lpc ? type - 31 : type - 8;
    if (order >= frames) corrupt();
    for (let i = 0; i < order; i++) output[i] = reader.signed(bits);
    let coefficients = FIXED[order];
    let divisor = 1;
    if (lpc) {
      const precision = reader.read(4) + 1;
      if (precision === 16) corrupt();
      const shift = reader.signed(5);
      if (shift < 0) corrupt();
      divisor = 2 ** shift;
      coefficients = Array.from({ length: order }, () => reader.signed(precision));
    }
    ricePartitionOrder = residuals(reader, output, frames, order);
    const halfRange = 2 ** (bits - 1);
    for (let i = order; i < frames; i++) {
      let sum = 0;
      for (let j = 0; j < order; j++) sum += coefficients[j] * output[i - j - 1];
      const sample = output[i] + Math.floor(sum / divisor);
      if (sample < -halfRange || sample >= halfRange) corrupt();
      output[i] = sample;
    }
  }
  if (wasted) {
    const multiplier = 2 ** wasted;
    for (let i = 0; i < frames; i++) output[i] *= multiplier;
  }
  if (stats) {
    stats.push({
      type: type === 0 ? 'constant' : type === 1 ? 'verbatim' : type < 32 ? 'fixed' : 'lpc',
      order, wastedBits: wasted, ricePartitionOrder,
    });
  }
}

const RATES = [0, 88200, 176400, 192000, 8000, 16000, 22050, 24000, 32000, 44100, 48000, 96000];
const DEPTHS = [0, 8, 12, 0, 16, 20, 24, 32];

function frameLength(code: number, reader: BitReader): number {
  if (code === 0) corrupt();
  if (code === 1) return 192;
  if (code < 6) return 576 * 2 ** (code - 2);
  if (code < 8) return reader.read(code === 6 ? 8 : 16) + 1;
  return 256 * 2 ** (code - 8);
}

function frameRate(code: number, reader: BitReader, streamRate: number): number {
  if (!code) return streamRate;
  if (code < 12) return RATES[code];
  if (code === 12) return reader.read(8) * 1000;
  if (code === 13) return reader.read(16);
  if (code === 14) return reader.read(16) * 10;
  return corrupt();
}

interface StreamInfo {
  rate: number;
  channels: number;
  bits: number;
  minBlock: number;
  maxBlock: number;
  frames: number;
}

function readHeader(reader: BitReader, stream: StreamInfo) {
  const start = reader.byte;
  if (reader.read(15) !== 0x7ffc) corrupt();
  const variable = reader.read(1) === 1;
  const lengthCode = reader.read(4);
  const rateCode = reader.read(4);
  const assignment = reader.read(4);
  const depthCode = reader.read(3);
  const channelCount = assignment < 8 ? assignment + 1 : 2;
  if (reader.read(1) || depthCode === 3 || assignment > 10 || channelCount !== stream.channels) corrupt();
  const number = reader.frameNumber();
  if (!variable && number >= 2 ** 31) corrupt();
  const frames = frameLength(lengthCode, reader);
  const rate = frameRate(rateCode, reader, stream.rate);
  const bits = DEPTHS[depthCode] || stream.bits;
  if (rate !== stream.rate || bits !== stream.bits || frames > stream.maxBlock) corrupt();
  const end = reader.byte;
  let crc = 0;
  for (let i = start; i < end; i++) crc = CRC8[crc ^ reader.bytes[i]];
  if (reader.read(8) !== crc) checksum();
  return { variable, number, frames, assignment };
}

interface FlacDecodeOptions {
  stats?: boolean;
  range?: DecodeRange;
  checkBytes?: (bytes: number, excerptBytes?: number) => void;
  /** Stop once this many frames are decoded. Each FLAC frame's CRC is still checked, but not the whole-file MD5. */
  maxFrames?: number;
}
export function decodeFlac(bytes: Uint8Array): NativeAudio;
export function decodeFlac(bytes: Uint8Array, opts: { stats: true }): NativeAudio & { stats: FlacFrameStats[] };
export function decodeFlac(bytes: Uint8Array, opts?: FlacDecodeOptions): NativeAudio & { stats?: FlacFrameStats[] };
export function decodeFlac(bytes: Uint8Array, opts?: FlacDecodeOptions): NativeAudio & { stats?: FlacFrameStats[] } {
  const checkBytes = opts?.checkBytes ?? guardBytes;
  guardBytes(bytes.length);
  if (bytes.length < 4) throw new LabSoundError('E_TRUNCATED');
  if (!tag(bytes, 0, 'fLaC')) corrupt();
  boundedEnd(4, 38, bytes.length);
  if ((bytes[4] & 127) !== 0 || (bytes[5] | bytes[6]) || bytes[7] !== 34) corrupt();
  const view = viewOf(bytes);
  const stream: StreamInfo = {
    rate: view.getUint32(18) >>> 12,
    channels: ((bytes[20] >> 1) & 7) + 1,
    bits: (((bytes[20] & 1) << 4) | (bytes[21] >> 4)) + 1,
    minBlock: view.getUint16(8),
    maxBlock: view.getUint16(10),
    frames: (bytes[21] & 15) * 2 ** 32 + view.getUint32(22),
  };
  const { rate, channels, bits, minBlock, maxBlock } = stream;
  if (!rate || bits < 4 || minBlock < 16 || maxBlock < minBlock) corrupt();
  const scratchBytes = maxBlock * channels * 8;
  // Include the later PCM hash buffers when a workspace budget is in use.
  const bytesPerSample = opts?.checkBytes ? Math.max(12, 8 + Math.ceil(bits / 8) * 2) : 12;
  // Every frame is still decoded and checked against the MD5; only the requested part is kept.
  const cut = rangeFrames(opts?.range, stream.frames, rate);
  const ranged = opts?.range && stream.frames && cut.frames < stream.frames ? { start: cut.start, end: cut.start + cut.frames } : null;
  const chunkOverhead = 128 + channels * 128 + (opts?.stats ? 128 + channels * 64 : 0);
  const excerptFrames = (EXCERPT_SECONDS + 2 * EXCERPT_MARGIN_SECONDS) * rate;
  const excerptBytes = stream.frames > excerptFrames ? bytes.length + scratchBytes +
    excerptFrames * channels * bytesPerSample + (Math.ceil(excerptFrames / minBlock) + 3) * chunkOverhead : undefined;
  checkBytes(bytes.length + scratchBytes + cut.frames * channels * bytesPerSample, excerptBytes);
  const expectedMd5 = bytes.subarray(26, 42);
  const target = Math.min(opts?.maxFrames ?? Infinity, stream.frames || Infinity);
  const partial = target !== Infinity && target !== stream.frames;
  const md5 = !partial && expectedMd5.some((byte) => byte !== 0) ? new Md5() : undefined;

  let start = 42;
  let last = bytes[4] & 128;
  while (!last) {
    const payload = boundedEnd(start, 4, bytes.length);
    const type = bytes[start] & 127;
    if (type === 0 || type === 127) corrupt();
    last = bytes[start] & 128;
    start = boundedEnd(payload, view.getUint32(start) & 0xffffff, bytes.length);
  }

  const reader = new BitReader(bytes, start);
  const work = Array.from({ length: channels }, () => new Float64Array(maxBlock));
  const chunks: Int32Array[][] = [];
  const stats: FlacFrameStats[] | undefined = opts?.stats ? [] : undefined;
  let total = 0;
  let kept = 0;
  let frameCount = 0;
  let strategy: boolean | undefined;
  let previousSize = 0;
  const limit = 2 ** (bits - 1);
  const width = Math.ceil(bits / 8);
  while (reader.byte < bytes.length && !(partial && total >= target)) {
    const frameStart = reader.byte;
    const { variable, number, frames, assignment } = readHeader(reader, stream);
    if ((strategy !== undefined && strategy !== variable) ||
        number !== (variable ? total : frameCount) ||
        (frameCount > 0 && (previousSize < minBlock || (!variable && previousSize !== maxBlock))) ||
        (stream.frames && frames > stream.frames - total)) corrupt();
    checkBytes(bytes.length + scratchBytes + (ranged ? Math.min(cut.frames, kept + frames) : total + frames) * channels * bytesPerSample +
      (chunks.length + 1) * chunkOverhead, excerptBytes);
    const subframes: FlacSubframeStats[] | undefined = stats ? [] : undefined;
    for (let c = 0; c < channels; c++) {
      const side = (assignment === 9 && c === 0) || ((assignment === 8 || assignment === 10) && c === 1);
      subframe(reader, work[c], frames, bits + Number(side), subframes);
    }
    if (reader.read(reader.padding)) corrupt();
    const frameEnd = reader.byte;
    const expectedCrc = reader.read(16);
    let crc = 0;
    for (let i = frameStart; i < frameEnd; i++) {
      crc = ((crc << 8) & 0xffff) ^ CRC16[(crc >>> 8) ^ bytes[i]];
    }
    if (crc !== expectedCrc) checksum();

    const chunk = allocateChannels(channels, frames, Int32Array);
    for (let i = 0; i < frames; i++) {
      if (assignment === 8) work[1][i] = work[0][i] - work[1][i];
      if (assignment === 9) work[0][i] += work[1][i];
      if (assignment === 10) {
        const side = work[1][i];
        const right = work[0][i] - Math.floor(side / 2);
        work[0][i] = right + side;
        work[1][i] = right;
      }
      for (let c = 0; c < channels; c++) {
        let sample = work[c][i];
        if (sample < -limit || sample >= limit) corrupt();
        chunk[c][i] = sample;
        if (md5) {
          for (let j = 0; j < width; j++) {
            md5.byte(sample & 255);
            sample >>= 8;
          }
        }
      }
    }
    if (!ranged) chunks.push(chunk);
    else if (total < ranged.end && total + frames > ranged.start) {
      const from = Math.max(0, ranged.start - total), to = Math.min(frames, ranged.end - total);
      chunks.push(chunk.map((channel) => channel.slice(from, to)));
      kept += to - from;
    }
    frameCount++;
    if (stats && subframes) {
      stats.push({
        blockSize: frames,
        channelAssignment: assignment,
        subframes,
        byteOffset: frameStart,
        frameBytes: reader.byte - frameStart,
      });
    }
    total += frames;
    previousSize = frames;
    strategy = variable;
  }
  if (partial ? total < target : stream.frames && total !== stream.frames) throw new LabSoundError('E_TRUNCATED');
  if (partial) total = target;
  if (md5 && md5.finish().some((byte, i) => byte !== expectedMd5[i])) checksum();

  const length = ranged ? kept : total;
  const int = allocateChannels(channels, length, Int32Array);
  const float = allocateChannels(channels, length, Float32Array);
  let offset = 0;
  for (const chunk of chunks) {
    for (let c = 0; c < channels; c++) {
      const samples = chunk[c].length > total - offset ? chunk[c].subarray(0, total - offset) : chunk[c];
      int[c].set(samples, offset);
      for (let i = 0; i < samples.length; i++) float[c][offset + i] = samples[i] / limit;
    }
    offset += chunk[0].length;
  }
  const audio = markExcerpt(nativeAudio(bytes, 'flac', rate, bits, float, int), cut.start, total);
  // A mismatch already threw E_CHECKSUM_MISMATCH; an all-zero MD5 field means the encoder stored none.
  if (!partial) audio.descriptor.checksum = md5 ? 'verified' : 'absent';
  return stats ? Object.assign(audio, { stats }) : audio;
}

/** The start of a recording. It carries no sourceId, so it cannot be passed where a whole DecodedAudio is measured. */
export interface PcmPrefix {
  partial: true;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  frames: number;
  /** Frames in the whole file, 0 when the file does not say. */
  totalFrames: number;
  float: Float32Array[];
  int?: Int32Array[];
}

/** Rate and length from a FLAC's STREAMINFO, or null while fewer than its 42 bytes are here. */
export function flacStreamInfo(bytes: Uint8Array): { sampleRate: number; frames: number } | null {
  if (bytes.length < 42) return null;
  if (!tag(bytes, 0, 'fLaC')) corrupt();
  const view = viewOf(bytes);
  return { sampleRate: view.getUint32(18) >>> 12, frames: (bytes[21] & 15) * 2 ** 32 + view.getUint32(22) };
}

/** Decode the first `frames` from an incomplete file. Throws E_TRUNCATED when more bytes are needed. */
export function decodeFlacPrefix(bytes: Uint8Array, frames: number): PcmPrefix {
  const info = flacStreamInfo(bytes);
  if (!info) throw new LabSoundError('E_TRUNCATED');
  const audio = decodeFlac(bytes, { maxFrames: frames });
  return {
    partial: true, sampleRate: audio.sampleRate, channels: audio.channels, bitsPerSample: audio.bitsPerSample!,
    frames: audio.frames, totalFrames: info.frames, float: audio.float, int: audio.int!,
  };
}
