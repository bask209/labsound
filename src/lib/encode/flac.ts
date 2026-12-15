import { LabSoundError } from '../../contracts';
import { Md5 } from '../audio/md5';
import { ByteCollector } from './bytes';
import type { EncodeFormat, EncodeSession, EncodeSpec } from './types';

const BLOCK_SIZE = 4096;
const MAX_PARTITION_ORDER = 4;
const MAX_RICE_K = 30;
const MAX_RICE4_K = 14;

function crcTable(width: number, polynomial: number): Uint16Array {
  return Uint16Array.from({ length: 256 }, (_, byte) => {
    let value = byte << (width - 8);
    for (let bit = 0; bit < 8; bit++) {
      value = (value << 1) ^ ((value & (1 << (width - 1))) ? polynomial : 0);
    }
    return value & ((1 << width) - 1);
  });
}
const CRC8 = crcTable(8, 0x07);
const CRC16 = crcTable(16, 0x8005);

class BitWriter {
  private position = 0;

  constructor(private readonly bytes: Uint8Array) {}

  write(value: number, width: number): void {
    while (width > 0) {
      const space = 8 - (this.position & 7);
      const count = Math.min(width, space);
      width -= count;
      const bits = (value >>> width) & ((1 << count) - 1);
      this.bytes[this.position >>> 3] |= bits << (space - count);
      this.position += count;
    }
  }

  unary(zeros: number): void {
    this.position += zeros;
    this.write(1, 1);
  }

  get length(): number {
    return Math.ceil(this.position / 8);
  }
}

interface FixedPlan {
  order: number;
  partitionOrder: number;
  parameterBits: 4 | 5;
  parameters: number[];
}

function difference(values: Int32Array, order: number): void {
  for (let i = values.length - 1; i >= order; i--) values[i] -= values[i - 1];
}

function riceCost(values: Uint32Array, start: number, end: number, k: number): number {
  let bits = (end - start) * (k + 1);
  for (let i = start; i < end; i++) bits += values[i] >>> k;
  return bits;
}

function riceParameter(values: Uint32Array, start: number, end: number): number {
  const count = end - start;
  let sum = 0;
  for (let i = start; i < end; i++) sum += values[i];
  // As in the lossless toy, increasing k saves ceil(quotient / 2)
  // unary bits at a cost of one remainder bit. The saving per sample is
  // floor(value / 2^(k+1) + 0.5), so k below this bound cannot be optimal.
  const lower = Math.ceil(Math.log2(sum / count / 3));
  let k = Math.max(0, Math.min(MAX_RICE_K, lower));
  for (; k < MAX_RICE_K; k++) {
    let saved = 0;
    for (let i = start; i < end; i++) saved += ((values[i] >>> k) + 1) >>> 1;
    if (saved <= count) break;
  }
  return k;
}

function planFixed(
  samples: Int32Array, depth: number, differences: Int32Array, folded: Uint32Array,
): FixedPlan | undefined {
  differences.set(samples);
  let best: FixedPlan | undefined;
  let bestCost = samples.length * depth; // A verbatim subframe has the same 8-bit header.
  for (let order = 0; order <= 4 && order < samples.length; order++) {
    // Backward differences from the lossless toy give FLAC's fixed predictors 0–4.
    if (order > 0) difference(differences, order);
    for (let i = order; i < samples.length; i++) {
      const residual = differences[i];
      folded[i] = residual < 0 ? -2 * residual - 1 : 2 * residual;
    }
    for (let level = 0; level <= MAX_PARTITION_ORDER; level++) {
      const count = 1 << level;
      const length = samples.length / count;
      if (!Number.isInteger(length) || length <= order) break;
      const parameters: number[] = [];
      let cost4 = order * depth + 6 + count * 4;
      let cost5 = order * depth + 6 + count * 5;
      for (let part = 0; part < count; part++) {
        const start = part === 0 ? order : part * length;
        const end = (part + 1) * length;
        const k = riceParameter(folded, start, end);
        parameters.push(k);
        const bits = riceCost(folded, start, end, k);
        cost4 += k > MAX_RICE4_K ? riceCost(folded, start, end, MAX_RICE4_K) : bits;
        cost5 += bits;
      }
      const cost = Math.min(cost4, cost5);
      if (cost < bestCost) {
        bestCost = cost;
        best = cost4 <= cost5
          ? { order, partitionOrder: level, parameterBits: 4, parameters: parameters.map((k) => Math.min(k, MAX_RICE4_K)) }
          : { order, partitionOrder: level, parameterBits: 5, parameters };
      }
    }
  }
  return best;
}

function subframe(
  writer: BitWriter, samples: Int32Array, depth: number, differences: Int32Array, folded: Uint32Array,
): void {
  if (samples.every((sample) => sample === samples[0])) {
    writer.write(0, 8);
    writer.write(samples[0], depth);
    return;
  }
  const plan = planFixed(samples, depth, differences, folded);
  if (!plan) {
    writer.write(2, 8);
    for (const sample of samples) writer.write(sample, depth);
    return;
  }
  const { order, parameterBits, partitionOrder, parameters } = plan;
  writer.write((8 + order) << 1, 8);
  for (let i = 0; i < order; i++) writer.write(samples[i], depth);
  differences.set(samples);
  for (let i = 1; i <= order; i++) difference(differences, i);
  writer.write(parameterBits - 4, 2);
  writer.write(partitionOrder, 4);
  const length = samples.length / parameters.length;
  let i = order;
  parameters.forEach((k, part) => {
    writer.write(k, parameterBits);
    const end = (part + 1) * length;
    for (; i < end; i++) {
      const residual = differences[i];
      const value = residual < 0 ? -2 * residual - 1 : 2 * residual;
      writer.unary(value >>> k);
      writer.write(value, k);
    }
  });
}

function frameNumber(index: number): number[] {
  // The 256 MiB input bound and 4096-frame blocks limit the index to 14 bits.
  if (index < 0x80) return [index];
  if (index < 0x800) return [0xc0 | (index >>> 6), 0x80 | (index & 63)];
  return [0xe0 | (index >>> 12), 0x80 | ((index >>> 6) & 63), 0x80 | (index & 63)];
}

function encodeFrame(
  channels: Int32Array[], index: number, depth: number, differences: Int32Array, folded: Uint32Array,
): Uint8Array {
  const length = channels[0].length;
  const blockCode = length === BLOCK_SIZE ? 12 : length <= 256 ? 6 : 7;
  const header = [
    0xff, 0xf8, blockCode << 4, ((channels.length - 1) << 4) | (depth === 16 ? 8 : 12),
    ...frameNumber(index),
  ];
  if (blockCode === 7) header.push((length - 1) >>> 8);
  if (blockCode !== 12) header.push((length - 1) & 255);
  let crc8 = 0;
  for (const byte of header) crc8 = CRC8[crc8 ^ byte];
  header.push(crc8);

  const bytes = new Uint8Array(header.length + channels.length * (1 + length * depth / 8) + 2);
  bytes.set(header);
  const writer = new BitWriter(bytes.subarray(header.length));
  for (const samples of channels) subframe(writer, samples, depth, differences, folded);
  const end = header.length + writer.length;
  let crc16 = 0;
  for (let i = 0; i < end; i++) crc16 = ((crc16 << 8) & 0xffff) ^ CRC16[(crc16 >>> 8) ^ bytes[i]];
  bytes[end] = crc16 >>> 8;
  bytes[end + 1] = crc16 & 255;
  return bytes.subarray(0, end + 2);
}

export function flacSession(format: EncodeFormat, spec: EncodeSpec): EncodeSession {
  const { channels, sampleRate, frames } = format;
  const { mode = '24-bit' } = spec;
  if ((mode !== '16-bit' && mode !== '24-bit') || spec.bitrateKbps !== undefined || spec.vbrQuality !== undefined ||
      sampleRate > 0xfffff) {
    throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec: 'flac', sampleRate });
  }
  const depth = mode === '16-bit' ? 16 : 24;
  const blockSize = Math.min(BLOCK_SIZE, frames);
  const scale = 2 ** (depth - 1);
  const pcm = Array.from({ length: channels }, () => new Int32Array(blockSize));
  const differences = new Int32Array(blockSize);
  const folded = new Uint32Array(blockSize);
  const stream = new ByteCollector();
  const md5 = new Md5();
  let pending = 0;
  let frameIndex = 0;
  let clippedSamples = 0;
  let roundedSamples = 0;
  let minFrameBytes = Infinity;
  let maxFrameBytes = 0;

  function flush(): void {
    const frame = encodeFrame(
      pcm.map((channel) => channel.subarray(0, pending)), frameIndex++, depth,
      differences.subarray(0, pending), folded.subarray(0, pending),
    );
    stream.append(frame);
    minFrameBytes = Math.min(minFrameBytes, frame.length);
    maxFrameBytes = Math.max(maxFrameBytes, frame.length);
    pending = 0;
  }

  return {
    push(input) {
      for (let i = 0; i < input[0].length; i++) {
        for (let c = 0; c < channels; c++) {
          const scaled = input[c][i] * scale;
          const rounded = Math.round(scaled);
          const code = Math.max(-scale, Math.min(scale - 1, rounded));
          if (code !== rounded) clippedSamples++;
          else if (rounded !== scaled) roundedSamples++;
          pcm[c][pending] = code;
          for (let bit = 0; bit < depth; bit += 8) md5.byte(code >> bit);
        }
        if (++pending === blockSize) flush();
      }
    },
    finish() {
      if (pending) flush();
      const header = new Uint8Array(42);
      header.set([0x66, 0x4c, 0x61, 0x43, 0x80, 0, 0, 34]); // fLaC, final STREAMINFO.
      const view = new DataView(header.buffer);
      // Fixed-block streams declare their nominal block size. The last frame may be shorter.
      view.setUint16(8, Math.max(16, blockSize));
      view.setUint16(10, Math.max(16, blockSize));
      view.setUint16(12, minFrameBytes >>> 8);
      header[14] = minFrameBytes & 255;
      view.setUint16(15, maxFrameBytes >>> 8);
      header[17] = maxFrameBytes & 255;
      view.setUint32(18, sampleRate * 4096 + (channels - 1) * 512 + (depth - 1) * 16 + Math.floor(frames / 2 ** 32));
      view.setUint32(22, frames);
      header.set(md5.finish(), 26);
      return {
        bytes: stream.finish(header), mime: 'audio/flac', container: 'flac',
        encoder: {
          name: 'LabSound FLAC', version: '1', settings: {
            bitDepth: depth, blockSize: Math.max(16, blockSize), channels, sampleRate, dither: 'none', clippedSamples, roundedSamples,
          },
        },
        expectedDelay: 0, padding: 0,
      };
    },
  };
}
