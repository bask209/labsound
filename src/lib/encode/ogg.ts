import { LabSoundError } from '../../contracts';
import { tag } from '../audio/pcm';
import { ByteCollector } from './bytes';
import type { EncodeFormat } from './types';

const encoder = new TextEncoder();
const VENDOR = encoder.encode('LabSound WebCodecs Opus');
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let crc = i << 24;
  for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ ((crc >>> 31) ? 0x04c11db7 : 0);
  return crc;
});

function badOpus(): never {
  throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec: 'opus' });
}

/** Opus packet duration in Ogg granule units, irrespective of input rate. */
function opusFrames(packet: Uint8Array): number {
  if (!packet.length) return badOpus();
  const config = packet[0] >> 3;
  const frameSize = config < 12 ? [480, 960, 1920, 2880][config & 3]
    : config < 16 ? [480, 960][config & 1] : [120, 240, 480, 960][config & 3];
  const code = packet[0] & 3;
  const count = code === 0 ? 1 : code !== 3 ? 2 : packet.length >= 2 ? packet[1] & 63 : 0;
  const frames = count * frameSize;
  if (frames <= 0 || frames > 5760) return badOpus();
  return frames;
}

function segments(packet: Uint8Array): number {
  return Math.floor(packet.length / 255) + 1;
}

export class OggOpus {
  private readonly stream = new ByteCollector();
  private readonly serial = crypto.getRandomValues(new Uint32Array(1))[0];
  private sequence = 0;
  private preSkip = 0;
  private position = 0;
  private packets: Uint8Array[] = [];
  private pageSegments = 0;
  private lastPacketFrames = 0;

  constructor(private readonly format: EncodeFormat) {}

  private page(packets: Uint8Array[], flags: number, granule: number): void {
    const count = packets.reduce((sum, packet) => sum + segments(packet), 0);
    const payload = packets.reduce((sum, packet) => sum + packet.length, 0);
    const bytes = new Uint8Array(27 + count + payload);
    const view = new DataView(bytes.buffer);
    bytes.set(encoder.encode('OggS'));
    bytes[5] = flags;
    view.setBigUint64(6, BigInt(granule), true);
    view.setUint32(14, this.serial, true);
    view.setUint32(18, this.sequence++, true);
    bytes[26] = count;
    let lace = 27;
    let offset = 27 + count;
    for (const packet of packets) {
      const end = lace + segments(packet) - 1;
      bytes.fill(255, lace, end);
      bytes[end] = packet.length % 255;
      lace = end + 1;
      bytes.set(packet, offset);
      offset += packet.length;
    }
    let crc = 0;
    for (const byte of bytes) crc = (crc << 8) ^ CRC_TABLE[(crc >>> 24) ^ byte];
    view.setUint32(22, crc, true);
    this.stream.append(bytes);
  }

  start(description: Uint8Array): void {
    if (this.sequence || !tag(description, 0, 'OpusHead') || description.length !== 19 ||
        description[8] !== 1 || description[9] !== this.format.channels || description[18] !== 0) return badOpus();
    this.preSkip = description[10] + description[11] * 256;
    this.page([description], 2, 0);
    const tags = new Uint8Array(16 + VENDOR.length);
    tags.set(encoder.encode('OpusTags'));
    new DataView(tags.buffer).setUint32(8, VENDOR.length, true);
    tags.set(VENDOR, 12);
    this.page([tags], 0, 0);
  }

  append(packet: Uint8Array): void {
    if (!this.sequence || segments(packet) > 255) return badOpus();
    // Retain the latest page until another packet arrives, so EOS can carry the trimmed granule.
    if (this.pageSegments + segments(packet) > 255 || this.packets.length === 50) {
      this.page(this.packets, 0, this.position);
      this.packets = [];
      this.pageSegments = 0;
    }
    this.packets.push(packet);
    this.pageSegments += segments(packet);
    this.lastPacketFrames = opusFrames(packet);
    this.position += this.lastPacketFrames;
  }

  finish(): { bytes: Uint8Array; expectedDelay: number; padding: number } {
    const frames = Math.round(this.format.frames * 48000 / this.format.sampleRate);
    const finalGranule = this.preSkip + frames;
    const padding = this.position - finalGranule;
    if (!this.packets.length || frames < 1 || padding < 0 || padding > this.lastPacketFrames) return badOpus();
    this.page(this.packets, 4, finalGranule);
    return { bytes: this.stream.finish(), expectedDelay: this.preSkip, padding };
  }
}
