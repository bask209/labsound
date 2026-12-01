import { LabSoundError } from '../../contracts';
import { probeMp4 } from '../audio/probe-mp4';
import { ByteCollector, joinBytes } from './bytes';
import type { EncodeFormat } from './types';

const encoder = new TextEncoder();
const matrix = words(65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000);
const UNITY = 65536;

function words(...values: number[]): Uint8Array {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  values.forEach((value, i) => view.setUint32(i * 4, value));
  return bytes;
}

function boxHeader(type: string, size: number): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setUint32(0, size);
  bytes.set(encoder.encode(type), 4);
  return bytes;
}

function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  return joinBytes([boxHeader(type, 8 + parts.reduce((sum, part) => sum + part.length, 0)), ...parts]);
}

function fullBox(type: string, flags: number, ...parts: Uint8Array[]): Uint8Array {
  return box(type, words(flags), ...parts);
}

function descriptor(type: number, data: Uint8Array): Uint8Array {
  const sizes = [data.length & 127];
  for (let remaining = data.length >>> 7; remaining; remaining >>>= 7) sizes.unshift((remaining & 127) | 128);
  return joinBytes([Uint8Array.from([type, ...sizes]), data]);
}

function audioEntry(format: EncodeFormat, config: Uint8Array, bitrate: number): Uint8Array {
  const fields = new Uint8Array(28);
  const view = new DataView(fields.buffer);
  view.setUint16(6, 1); // Self-contained data reference.
  view.setUint16(16, format.channels);
  view.setUint16(18, 16); // ISO AudioSampleEntry field, independent of AAC precision.
  view.setUint32(24, format.sampleRate * UNITY);
  const decoderConfig = descriptor(4, joinBytes([
    Uint8Array.of(0x40, 0x15, 0, 0, 0), // MPEG-4 Audio, audio stream, unspecified buffer size.
    words(bitrate, bitrate), descriptor(5, config),
  ]));
  const es = descriptor(3, joinBytes([Uint8Array.of(0, 1, 0), decoderConfig, descriptor(6, Uint8Array.of(2))]));
  return box('mp4a', fields, fullBox('esds', 0, es));
}

export class AacMp4 {
  private readonly stream = new ByteCollector();
  private readonly sizes: number[] = [];
  private description?: Uint8Array;
  private firstTimestamp = 0;
  private contiguous = true;
  private frameSamples = 0;

  constructor(private readonly format: EncodeFormat, private readonly bitrate: number) {}

  start(description: Uint8Array): void {
    const flags = ((description[0] & 7) << 1 | description[1] >> 7) === 15 ? 4 : 1;
    if (this.description || description.length <= flags || description[0] >> 3 !== 2) {
      throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec: 'aac' });
    }
    this.description = description;
    this.frameSamples = description[flags] & 4 ? 960 : 1024;
  }

  append(packet: Uint8Array, timestamp: number): void {
    if (!this.description || !packet.length) throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec: 'aac' });
    const frame = Math.round(timestamp * this.format.sampleRate / 1e6);
    if (!this.sizes.length) this.firstTimestamp = frame;
    if (frame !== this.firstTimestamp + this.sizes.length * this.frameSamples) this.contiguous = false;
    this.stream.append(packet);
    this.sizes.push(packet.length);
  }

  finish(): { bytes: Uint8Array; expectedDelay?: number; padding?: number } {
    const { sampleRate, channels, frames } = this.format;
    if (!this.description || !this.sizes.length || sampleRate >= UNITY) {
      throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec: 'aac' });
    }
    const sampleCount = this.sizes.length;
    const rawFrames = sampleCount * this.frameSamples;
    // AAC-LC configuration has no priming field. Only a negative, continuous
    // packet timeline establishes an edit and permits inferring a trailing trim.
    const delay = -this.firstTimestamp;
    const padding = rawFrames - delay - frames;
    const hasEdit = this.contiguous && delay > 0 && padding >= 0 && padding < this.frameSamples;
    const duration = hasEdit ? frames : rawFrames;
    const mediaDuration = hasEdit ? rawFrames - padding : rawFrames;
    const ftyp = box('ftyp', encoder.encode('isom'), words(512), encoder.encode('isomiso2mp41'));
    const mvhd = fullBox('mvhd', 0, words(0, 0, sampleRate, duration, UNITY, 0x01000000, 0, 0),
      matrix, words(0, 0, 0, 0, 0, 0, 2));
    const tkhd = fullBox('tkhd', 7, words(0, 0, 1, 0, duration, 0, 0, 0, 0x01000000),
      matrix, words(0, 0));
    const mdhd = fullBox('mdhd', 0, words(0, 0, sampleRate, mediaDuration, 0x55c40000)); // ISO language 'und'.
    const hdlr = fullBox('hdlr', 0, words(0), encoder.encode('soun'), words(0, 0, 0), encoder.encode('SoundHandler\0'));
    const smhd = fullBox('smhd', 0, words(0));
    const dinf = box('dinf', fullBox('dref', 0, words(1), fullBox('url ', 1)));
    const stsd = fullBox('stsd', 0, words(1), audioEntry(this.format, this.description, this.bitrate));
    const stts = hasEdit && padding > 0
      ? fullBox('stts', 0, words(2, sampleCount - 1, this.frameSamples, 1, this.frameSamples - padding))
      : fullBox('stts', 0, words(1, sampleCount, this.frameSamples));
    const stsc = fullBox('stsc', 0, words(1, 1, sampleCount, 1));
    const sizes = new Uint8Array(sampleCount * 4);
    const sizeView = new DataView(sizes.buffer);
    this.sizes.forEach((size, index) => sizeView.setUint32(index * 4, size));
    const stsz = fullBox('stsz', 0, words(0, sampleCount), sizes);
    const stco = fullBox('stco', 0, words(1, ftyp.length + 8));
    const stbl = box('stbl', stsd, stts, stsc, stsz, stco);
    const mdia = box('mdia', mdhd, hdlr, box('minf', smhd, dinf, stbl));
    const edit = hasEdit ? [box('edts', fullBox('elst', 0, words(1, frames, delay, UNITY)))] : [];
    const moov = box('moov', mvhd, box('trak', tkhd, ...edit, mdia));
    const bytes = joinBytes([ftyp, boxHeader('mdat', 8 + this.stream.length), this.stream.finish(), moov]);
    const probe = probeMp4(bytes);
    if (probe.sampleRate !== sampleRate || probe.channels !== channels || probe.rawFrames !== rawFrames) {
      throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec: 'aac' });
    }
    return hasEdit ? { bytes, expectedDelay: delay, padding } : { bytes };
  }
}
