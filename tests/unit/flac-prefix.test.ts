import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BitReader, decodeFlac, decodeFlacPrefix } from '../../src/lib/audio/flac';
import type { Manifest } from '../../src/lib/state/library';

const audio = new URL('../../public/audio/', import.meta.url);
const { clips } = JSON.parse(readFileSync(new URL('manifest.json', audio), 'utf8')) as Manifest;
const masters = clips.map((clip) => ({ id: clip.id, pcmSha256: clip.source.pcmSha256 }));
const master = (id: string) => new Uint8Array(readFileSync(new URL(`${id}/master.flac`, audio)));
const coded = (code: string) => expect.objectContaining({ code });

/** Bit-by-bit reference for the word-at-a-time reader. */
class SlowReader {
  bit: number;
  constructor(readonly bytes: Uint8Array, offset: number) { this.bit = offset * 8; }
  read(width: number) {
    if (this.bit + width > this.bytes.length * 8) return null;
    let value = 0;
    for (let i = 0; i < width; i++, this.bit++) value = value * 2 + ((this.bytes[this.bit >> 3] >> (7 - this.bit % 8)) & 1);
    return value;
  }
  unary() {
    let zeros = 0;
    for (let bit = this.read(1); bit !== null; bit = this.read(1)) { if (bit) return zeros; zeros++; }
    return null;
  }
}
const attempt = (run: () => number) => { try { return run(); } catch (error) { expect(error).toEqual(coded('E_TRUNCATED')); return null; } };

it('the fast bit reader agrees with a bit-by-bit one at every width, alignment and truncation', () => {
  let state = 7;
  const random = (n: number) => { state = (Math.imul(state, 48271) + 11) >>> 0; return Math.floor(state / 2 ** 32 * n); };
  for (let round = 0; round < 600; round++) {
    const bytes = Uint8Array.from({ length: 1 + random(24) }, () => random(3) ? random(256) : 0);
    const offset = random(2);
    const fast = new BitReader(bytes, offset), slow = new SlowReader(bytes, offset);
    for (;;) {
      const unary = random(4) === 0, width = random(34);
      const expected = unary ? slow.unary() : slow.read(width);
      expect(attempt(() => unary ? fast.unary(1e9) : fast.read(width))).toBe(expected);
      if (expected === null) break;
      expect(fast.byte * 8 + (fast.padding && 8 - fast.padding)).toBe(slow.bit);
    }
  }
});

describe('FLAC prefix of every built-in recording', () => {
  it.each(masters)('$id: the first 2 s of a partial file are the first 2 s of the whole one', ({ id, pcmSha256 }) => {
    const bytes = master(id);
    const full = decodeFlac(bytes, { stats: true });
    // The published hash of the source samples is independent of this decoder.
    const pcm = Buffer.alloc(full.frames * full.channels * 3);
    for (let i = 0, at = 0; i < full.frames; i++) for (const channel of full.int!) at = pcm.writeIntLE(channel[i], at, 3);
    expect(createHash('sha256').update(pcm).digest('hex')).toBe(pcmSha256);

    const frames = 2 * full.sampleRate;
    let covered = 0;
    const last = full.stats.find(({ blockSize }) => (covered += blockSize) >= frames)!;
    const needed = last.byteOffset + last.frameBytes;
    expect(needed).toBeLessThan(bytes.length * 0.25);
    const prefix = decodeFlacPrefix(bytes.subarray(0, needed), frames);
    expect(prefix).toMatchObject({ partial: true, frames, totalFrames: full.frames, sampleRate: full.sampleRate, channels: full.channels });
    expect(prefix).not.toHaveProperty('sourceId');
    prefix.float.forEach((channel, c) => {
      expect(Buffer.compare(Buffer.from(channel.buffer), Buffer.from(full.float[c].buffer, 0, frames * 4))).toBe(0);
      expect(Buffer.compare(Buffer.from(prefix.int![c].buffer), Buffer.from(full.int![c].buffer, 0, frames * 4))).toBe(0);
    });
    expect(() => decodeFlacPrefix(bytes.subarray(0, needed - 1), frames)).toThrow(coded('E_TRUNCATED'));

    const damaged = bytes.slice(0, needed);
    damaged[last.byteOffset + (last.frameBytes >> 1)] ^= 4;
    expect(() => decodeFlacPrefix(damaged, frames)).toThrow(expect.objectContaining({ code: expect.stringMatching(/^E_(CHECKSUM_MISMATCH|CORRUPT_HEADER)$/) }));
  });
});

it('asks for more bytes wherever the file is cut, and never returns fewer frames than asked', () => {
  const bytes = master('castanets-transients');
  for (let i = 0; i < 400; i++) {
    const cut = i < 60 ? i : Math.floor(i ** 1.5);
    expect(() => decodeFlacPrefix(bytes.subarray(0, cut), 96000), String(cut)).toThrow(coded('E_TRUNCATED'));
  }
});

it('a prefix as long as the file is the whole file, checked like one', () => {
  const file = readdirSync(new URL('../../fixtures/media/', import.meta.url)).find((name) => /^flac-24-2ch.*level8\.flac$/.test(name))!;
  const bytes = new Uint8Array(readFileSync(new URL(`../../fixtures/media/${file}`, import.meta.url)));
  const full = decodeFlac(bytes);
  expect(decodeFlacPrefix(bytes, 1e6).int).toEqual(full.int);
  const damaged = bytes.slice();
  damaged[30] ^= 1; // Stored MD5.
  expect(() => decodeFlacPrefix(damaged, 1e6)).toThrow(coded('E_CHECKSUM_MISMATCH'));
  expect(decodeFlacPrefix(damaged, 1000).frames).toBe(1000);
});
