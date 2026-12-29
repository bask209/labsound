import { LabSoundError } from '../../contracts';
import { boundedEnd, guardBytes, tag, viewOf } from './pcm';
import type { LossyProbe } from './probe';

interface Box { type: string; start: number; end: number }

function invalid(): never {
  throw new LabSoundError('E_CORRUPT_HEADER');
}

function unsupported(): never {
  throw new LabSoundError('E_UNSUPPORTED_CODEC');
}

class Mp4 {
  readonly view: DataView<ArrayBufferLike>;

  constructor(readonly bytes: Uint8Array) {
    this.view = viewOf(bytes);
  }

  *boxes(parent: Pick<Box, 'start' | 'end'>): Generator<Box> {
    for (let pos = parent.start; pos < parent.end;) {
      let start = boundedEnd(pos, 8, parent.end);
      let size = this.view.getUint32(pos);
      const type = String.fromCharCode(...this.bytes.subarray(pos + 4, pos + 8));
      if (size === 1) {
        start = boundedEnd(start, 8, parent.end);
        size = Number(this.view.getBigUint64(pos + 8));
      } else if (size === 0) {
        size = parent.end - pos;
      }
      if (size < start - pos) invalid();
      const end = boundedEnd(pos, size, parent.end);
      yield { type, start, end };
      pos = end;
    }
  }

  find(parent: Pick<Box, 'start' | 'end'>, type: string): Box | undefined {
    for (const box of this.boxes(parent)) if (box.type === type) return box;
  }

  need(parent: Pick<Box, 'start' | 'end'>, type: string): Box {
    return this.find(parent, type) ?? invalid();
  }

  timescale(box: Box): number {
    boundedEnd(box.start, 4, box.end);
    const version = this.bytes[box.start];
    if (version > 1) invalid();
    const offset = box.start + (version === 0 ? 12 : 20);
    boundedEnd(offset, 4, box.end);
    return this.view.getUint32(offset) || invalid();
  }
}

function audioSpecificConfig(mp4: Mp4, esds: Box) {
  const { bytes } = mp4;
  function descriptor(start: number, limit: number) {
    boundedEnd(start, 2, limit);
    const type = bytes[start++];
    let length = 0;
    for (let n = 0; n < 4; n++) {
      boundedEnd(start, 1, limit);
      const byte = bytes[start++];
      length = length * 128 + (byte & 127);
      if (!(byte & 128)) return { type, start, end: boundedEnd(start, length, limit) };
    }
    return invalid();
  }

  const es = descriptor(boundedEnd(esds.start, 4, esds.end), esds.end);
  if (es.type !== 3) return invalid();
  let pos = boundedEnd(es.start, 3, es.end);
  const flags = bytes[es.start + 2];
  if (flags & 128) pos = boundedEnd(pos, 2, es.end);
  if (flags & 64) {
    boundedEnd(pos, 1, es.end);
    pos = boundedEnd(pos + 1, bytes[pos], es.end);
  }
  if (flags & 32) pos = boundedEnd(pos, 2, es.end);
  const config = descriptor(pos, es.end);
  if (config.type !== 4) return invalid();
  pos = boundedEnd(config.start, 13, config.end);
  if (![0x40, 0x66, 0x67, 0x68].includes(bytes[config.start])) return unsupported();
  const specific = descriptor(pos, config.end);
  if (specific.type !== 5) return invalid();

  let cursor = specific.start * 8;
  function bits(count: number) {
    boundedEnd(cursor, count, specific.end * 8);
    let value = 0;
    for (let i = 0; i < count; i++, cursor++) {
      value = value * 2 + ((bytes[Math.floor(cursor / 8)] >> (7 - cursor % 8)) & 1);
    }
    return value;
  }
  function objectType() {
    const type = bits(5);
    return type === 31 ? 32 + bits(6) : type;
  }
  function rate() {
    const code = bits(4);
    if (code === 15) return bits(24) || invalid();
    return [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350][code] ?? invalid();
  }
  let object = objectType();
  const coreRate = rate();
  const channelConfig = bits(4);
  let channels = [0, 1, 2, 3, 4, 5, 6, 8][channelConfig];
  if (!channels) throw new LabSoundError('E_UNSUPPORTED_LAYOUT'); // PCE or reserved layout.
  const ps = object === 29;
  let sampleRate = coreRate;
  if (object === 5 || ps) {
    sampleRate = rate();
    if (ps && channels === 1) channels = 2;
    object = objectType();
  }
  if (object !== 1 && object !== 2 && object !== 3 && object !== 4) return unsupported();
  const frameSize = bits(1) ? 960 : 1024;
  if (bits(1)) bits(14); // dependsOnCoreCoder
  const extensionFlag = bits(1);
  if (extensionFlag && bits(1)) return unsupported();
  if (sampleRate === coreRate && specific.end * 8 - cursor >= 17 && bits(11) === 0x2b7) {
    if (objectType() === 5 && bits(1)) {
      sampleRate = rate();
      if (channels === 1 && specific.end * 8 - cursor >= 12 && bits(11) === 0x548 && bits(1)) channels = 2;
    }
  }
  const frameSamples = frameSize * sampleRate / coreRate;
  if (!Number.isInteger(frameSamples)) return unsupported();
  return { sampleRate, channels, frameSamples };
}

function itunTiming(mp4: Mp4, moov: Box) {
  const udta = mp4.find(moov, 'udta');
  const metadata = [mp4.find(moov, 'meta'), udta && mp4.find(udta, 'meta')];
  for (const meta of metadata) {
    if (!meta || meta.end - meta.start < 4) continue;
    const ilst = mp4.find({ start: meta.start + 4, end: meta.end }, 'ilst');
    if (!ilst) continue;
    for (const item of mp4.boxes(ilst)) {
      if (item.type !== '----') continue;
      const name = mp4.find(item, 'name');
      const data = mp4.find(item, 'data');
      if (!name || name.end - name.start !== 12 || !tag(mp4.bytes, name.start + 4, 'iTunSMPB') ||
          !data || data.end - data.start < 8 || data.end - data.start > 256) continue;
      const value = new TextDecoder().decode(mp4.bytes.subarray(data.start + 8, data.end)).trim();
      const fields = value.match(/^[\da-f]{8}\s+([\da-f]{8})\s+([\da-f]{8})\s+([\da-f]{16})(?:\s|$)/i);
      if (fields) {
        return { delay: parseInt(fields[1], 16), padding: parseInt(fields[2], 16), frames: parseInt(fields[3], 16) };
      }
    }
  }
}

function editTiming(mp4: Mp4, trak: Box, moov: Box, rate: number, mediaScale: number) {
  const edts = mp4.find(trak, 'edts');
  const elst = edts && mp4.find(edts, 'elst');
  if (!elst) return;
  const { view, bytes } = mp4;
  const start = boundedEnd(elst.start, 8, elst.end);
  const version = bytes[elst.start];
  if (version > 1) invalid();
  const count = view.getUint32(start - 4);
  if (!count) return;
  if (count !== 1) return unsupported();
  const width = version ? 8 : 4;
  boundedEnd(start, 2 * width + 4, elst.end);
  const segment = version ? Number(view.getBigUint64(start)) : view.getUint32(start);
  const mediaTime = version ? Number(view.getBigInt64(start + width)) : view.getInt32(start + width);
  if (view.getUint32(start + 2 * width) !== 65536 || mediaTime < 0) return unsupported();
  guardBytes(mediaTime);
  const movieScale = mp4.timescale(mp4.need(moov, 'mvhd'));
  const delay = Math.round(mediaTime * rate / mediaScale);
  const frames = Math.round(segment * rate / movieScale);
  guardBytes(frames);
  return { delay, frames, rounding: Math.ceil(rate / movieScale) };
}

function requireMediaRange(media: Box[], offset: number, length: number): void {
  let first = 0, last = media.length;
  while (first < last) {
    const mid = Math.floor((first + last) / 2);
    if (offset < media[mid].start) last = mid;
    else first = mid + 1;
  }
  const box = media[first - 1];
  if (!box || offset >= box.end) throw new LabSoundError('E_TRUNCATED');
  boundedEnd(offset, length, box.end);
}

function* sampleRanges(mp4: Mp4, stbl: Box, media: Box[], samples: number): Generator<{ offset: number; length: number }> {
  const { view, bytes } = mp4;
  const stsz = mp4.find(stbl, 'stsz');
  const stz2 = mp4.find(stbl, 'stz2');
  const sampleSizes = stsz ?? stz2;
  if (!sampleSizes || (stsz && stz2)) invalid();
  const sampleTable = boundedEnd(sampleSizes.start, 12, sampleSizes.end);
  if (view.getUint32(sampleSizes.start) || view.getUint32(sampleTable - 4) !== samples) invalid();
  const fixedSize = stsz ? view.getUint32(stsz.start + 4) : 0;
  const field = stsz ? 32 : bytes[sampleSizes.start + 7];
  if (!stsz && field !== 4 && field !== 8 && field !== 16) invalid();
  if (!fixedSize) boundedEnd(sampleTable, Math.ceil(samples * field / 8), sampleSizes.end);

  const stco = mp4.find(stbl, 'stco');
  const co64 = mp4.find(stbl, 'co64');
  const chunkOffsets = stco ?? co64;
  if (!chunkOffsets || (stco && co64)) invalid();
  const offsetTable = boundedEnd(chunkOffsets.start, 8, chunkOffsets.end);
  const chunks = view.getUint32(offsetTable - 4);
  const width = stco ? 4 : 8;
  if (view.getUint32(chunkOffsets.start) || !chunks || chunks > samples) invalid();
  boundedEnd(offsetTable, chunks * width, chunkOffsets.end);

  const stsc = mp4.need(stbl, 'stsc');
  const mapping = boundedEnd(stsc.start, 8, stsc.end);
  const mapEnd = boundedEnd(mapping, view.getUint32(mapping - 4) * 12, stsc.end);
  if (view.getUint32(stsc.start) || mapping === mapEnd || view.getUint32(mapping) !== 1) invalid();

  let sample = 0;
  for (let pos = mapping; pos < mapEnd; pos += 12) {
    const firstChunk = view.getUint32(pos);
    const nextChunk = pos + 12 < mapEnd ? view.getUint32(pos + 12) : chunks + 1;
    const perChunk = view.getUint32(pos + 4);
    if (nextChunk <= firstChunk || nextChunk > chunks + 1 || !perChunk ||
        view.getUint32(pos + 8) !== 1 || (nextChunk - firstChunk) * perChunk > samples - sample) invalid();
    for (let chunk = firstChunk; chunk < nextChunk; chunk++) {
      const offsetIndex = offsetTable + (chunk - 1) * width;
      const offset = stco ? view.getUint32(offsetIndex) : Number(view.getBigUint64(offsetIndex));
      const sampleEnd = sample + perChunk;
      let packetOffset = offset;
      for (; sample < sampleEnd; sample++) {
        const at = sampleTable + Math.floor(sample * field / 8);
        const length = fixedSize || (field === 32 ? view.getUint32(at) : field === 16 ? view.getUint16(at)
          : field === 8 ? bytes[at] : (bytes[at] >> (sample % 2 === 0 ? 4 : 0)) & 15);
        if (!length) invalid();
        requireMediaRange(media, packetOffset, length);
        yield { offset: packetOffset, length };
        packetOffset += length;
      }
      // All packets in an MP4 chunk must reside in the same mdat.
      requireMediaRange(media, offset, packetOffset - offset);
    }
  }
  if (sample !== samples) invalid();
}

export interface AlacProbe {
  codec: 'alac';
  sampleRate: number;
  channels: number;
  rawFrames: number;
  packetFrames: number;
  bits: number;
  historyMult: number;
  initialHistory: number;
  riceLimit: number;
  packets: Iterable<{ offset: number; length: number }>;
}

export function probeMp4Audio(bytes: Uint8Array, checkMetadata?: (bytes: number) => void): LossyProbe | AlacProbe {
  const mp4 = new Mp4(bytes);
  const { view } = mp4;
  let moov: Box | undefined;
  const media: Box[] = [];
  for (const box of mp4.boxes({ start: 0, end: bytes.length })) {
    if (box.type === 'moov') {
      if (moov) invalid();
      moov = box;
    } else if (box.type === 'mdat' && box.start < box.end) {
      // Account for objects and array slots as well as the input.
      const metadata = (media.length + 1) * 64;
      guardBytes(bytes.byteLength + metadata);
      checkMetadata?.(bytes.byteLength * 2 + metadata);
      media.push(box);
    }
  }
  if (!moov) invalid();
  if (mp4.find(moov, 'mvex')) return unsupported();
  let track: { trak: Box; mdia: Box } | undefined;
  for (const trak of mp4.boxes(moov)) {
    if (trak.type !== 'trak') continue;
    const mdia = mp4.need(trak, 'mdia');
    const handler = mp4.need(mdia, 'hdlr');
    boundedEnd(handler.start, 12, handler.end);
    if (!tag(bytes, handler.start + 8, 'soun')) continue;
    if (track) return unsupported();
    track = { trak, mdia };
  }
  if (!track) return unsupported();
  const { mdia, trak } = track;
  const mediaScale = mp4.timescale(mp4.need(mdia, 'mdhd'));
  const stbl = mp4.need(mp4.need(mdia, 'minf'), 'stbl');
  const stsd = mp4.need(stbl, 'stsd');
  const entryStart = boundedEnd(stsd.start, 8, stsd.end);
  if (view.getUint32(stsd.start + 4) !== 1) return unsupported();
  const entry = mp4.boxes({ start: entryStart, end: stsd.end }).next().value;
  if (!entry || (entry.type !== 'mp4a' && entry.type !== 'alac')) return unsupported();
  const fieldsEnd = boundedEnd(entry.start, 28, entry.end);
  const version = view.getUint16(entry.start + 8);
  if (version > 1) return unsupported();
  const nested = { start: boundedEnd(fieldsEnd, version ? 16 : 0, entry.end), end: entry.end };
  const wave = mp4.find(nested, 'wave');
  const stts = mp4.need(stbl, 'stts');
  const table = boundedEnd(stts.start, 8, stts.end);
  const end = boundedEnd(table, view.getUint32(stts.start + 4) * 8, stts.end);
  let samples = 0;
  let ticks = 0;
  for (let pos = table; pos < end; pos += 8) {
    const count = view.getUint32(pos);
    const delta = view.getUint32(pos + 4);
    if (!count || !delta) invalid();
    samples += count;
    ticks += count * delta;
    if (!Number.isSafeInteger(ticks)) invalid();
  }
  if (entry.type === 'alac') {
    const refused = () => { throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec: 'ALAC' }); };
    const config = mp4.find(nested, 'alac') ?? (wave && mp4.find(wave, 'alac'));
    if (!config) return invalid();
    const at = boundedEnd(config.start, 4, config.end);
    boundedEnd(at, 24, config.end);
    const packetFrames = view.getUint32(at);
    const bits = bytes[at + 5];
    const channels = bytes[at + 9];
    const sampleRate = view.getUint32(at + 20);
    const riceLimit = bytes[at + 8];
    if (view.getUint32(config.start) || bytes[at + 4] || ![16, 20, 24, 32].includes(bits) ||
        channels < 1 || channels > 2 || riceLimit < 1 || riceLimit > 16) return refused();
    if (!packetFrames || !sampleRate || !samples) return invalid();
    const rawFrames = ticks * sampleRate / mediaScale;
    if (rawFrames < samples || rawFrames > samples * packetFrames || !Number.isSafeInteger(rawFrames)) invalid();
    const edit = editTiming(mp4, trak, moov, sampleRate, mediaScale);
    if (edit && (edit.delay || Math.abs(rawFrames - edit.frames) > edit.rounding)) return refused();
    return {
      codec: 'alac', sampleRate, channels, rawFrames, packetFrames, bits, riceLimit,
      historyMult: bytes[at + 6], initialHistory: bytes[at + 7],
      packets: sampleRanges(mp4, stbl, media, samples),
    };
  }
  const esds = mp4.find(nested, 'esds') ?? (wave && mp4.find(wave, 'esds'));
  if (!esds) return unsupported();
  const { sampleRate, channels, frameSamples } = audioSpecificConfig(mp4, esds);
  const rawFrames = samples * frameSamples;
  guardBytes(rawFrames * channels * 4);
  const timestampFrames = Math.round(ticks / mediaScale * sampleRate);
  if (!rawFrames || timestampFrames > rawFrames || !timestampFrames) invalid();
  for (const _packet of sampleRanges(mp4, stbl, media, samples)) {
    // Consuming the iterator validates the sample ranges without storing them.
  }
  const itun = itunTiming(mp4, moov);
  const tagged = itun && itun.frames === rawFrames - itun.delay - itun.padding && itun.frames > 0 ? itun : undefined;
  const edit = editTiming(mp4, trak, moov, sampleRate, mediaScale);
  let encoderDelay = tagged?.delay ?? null;
  let encoderPadding = tagged?.padding ?? null;
  let trimNoteKey: LossyProbe['trimNoteKey'];
  if (edit) {
    const mediaFrames = timestampFrames - edit.delay;
    const frames = Math.abs(edit.frames - mediaFrames) <= edit.rounding || !edit.frames ? mediaFrames : edit.frames;
    if (frames <= 0 || rawFrames < frames + edit.delay) invalid();
    if (tagged) {
      // Edit duration can be quantized to the movie timescale. Sample origins
      // are in the audio track's timescale and must agree at the native rate.
      const sameEnd = tagged.frames === frames ||
        (edit.frames > 0 && Math.abs(tagged.frames - edit.frames) < edit.rounding);
      if (tagged.delay !== edit.delay || !sameEnd) trimNoteKey = 'audio.note.conflictingAacTiming';
    } else {
      encoderDelay = edit.delay;
      encoderPadding = rawFrames - frames - edit.delay;
    }
  }
  return {
    codec: 'aac', sampleRate, channels, rawFrames, timestampFrames, encoderDelay, encoderPadding,
    ...(trimNoteKey && { trimNoteKey }),
  };
}

export function probeMp4(bytes: Uint8Array): LossyProbe {
  const probe = probeMp4Audio(bytes);
  if (probe.codec === 'alac') return unsupported();
  return probe;
}
