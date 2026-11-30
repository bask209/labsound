import type { Container } from '../../contracts';
import { tag } from './pcm';

export function id3End(bytes: Uint8Array): number | null {
  if (bytes.length < 10 || !tag(bytes, 0, 'ID3')) return null;
  let length = 0;
  for (let i = 6; i < 10; i++) {
    if (bytes[i] >= 128) return null;
    length = length * 128 + bytes[i];
  }
  return 10 + length + (bytes[3] === 4 && bytes[5] & 16 ? 10 : 0);
}

export function isMp3Header(bytes: Uint8Array, offset: number): boolean {
  const version = (bytes[offset + 1] >> 3) & 3;
  const layer = (bytes[offset + 1] >> 1) & 3;
  const bitrate = bytes[offset + 2] >> 4;
  return offset + 4 <= bytes.length && bytes[offset] === 255 &&
    (bytes[offset + 1] & 224) === 224 && version !== 1 && layer === 1 &&
    bitrate !== 15 && (bytes[offset + 2] & 12) !== 12;
}

export function sniffContainer(bytes: Uint8Array): Container {
  if (tag(bytes, 8, 'WAVE')) {
    if (tag(bytes, 0, 'RIFF')) return 'wav';
    if (tag(bytes, 0, 'RF64')) return 'rf64';
  }
  if (tag(bytes, 0, 'FORM') && (tag(bytes, 8, 'AIFF') || tag(bytes, 8, 'AIFC'))) return 'aiff';
  if (tag(bytes, 0, 'fLaC')) return 'flac';
  if (tag(bytes, 0, 'OggS')) return 'ogg';
  if (tag(bytes, 4, 'ftyp') || tag(bytes, 4, 'moov') || tag(bytes, 4, 'mdat')) return 'mp4';
  if (tag(bytes, 0, '\x1a\x45\xdf\xa3')) return 'webm';
  if (tag(bytes, 0, 'DSD ')) return 'dsf';
  if (tag(bytes, 0, 'FRM8') && tag(bytes, 12, 'DSD ')) return 'dff';
  if (tag(bytes, 0, 'wvpk')) return 'wv';
  if (tag(bytes, 0, 'ID3') || isMp3Header(bytes, 0)) return 'mp3';
  return 'unknown';
}
