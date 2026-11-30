import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
import { parseWav } from '../../src/lib/audio/wav';
import { parseAiff } from '../../src/lib/audio/aiff';
import { decodeFlac } from '../../src/lib/audio/flac';
import cases from '../../fixtures/golden/media.json';

const decoders = { wav: parseWav, aiff: parseAiff, flac: decodeFlac };
const sha256 = (x: Uint8Array) => createHash('sha256').update(x).digest('hex');

it.each(cases)('$id file and native interleaved sample digests exact (abs=$absTol)', async f => {
  const bytes = readFileSync(new URL('../../fixtures/media/' + f.file, import.meta.url));
  expect(sha256(bytes)).toBe(f.byteSha256);
  const decode = decoders[f.container as keyof typeof decoders];
  const audio = await decode(new Uint8Array(bytes));
  expect([audio.sampleRate, audio.channels, audio.frames, audio.bitsPerSample])
    .toEqual([f.fs, f.channels, f.frames, f.bits]);
  if (f.container === 'flac') expect(audio.descriptor.valid).toBe(true);
  const channels = f.floating ? audio.float : audio.int!;
  expect(channels).toHaveLength(f.channels);
  for (const c of channels) {
    expect(c).toBeInstanceOf(f.floating ? Float32Array : Int32Array);
    expect(c).toHaveLength(f.frames);
  }
  const ints = Buffer.alloc(f.frames * f.channels * 4);
  const floats = f.floating ? Buffer.alloc(ints.length) : undefined;
  let offset = 0;
  for (let i = 0; i < f.frames; i++) {
    for (const channel of channels) {
      const sample = channel[i];
      // Floating test values are exact multiples of 2^-31, strictly below +1.
      ints.writeInt32LE(f.floating ? sample * 2 ** 31 : sample, offset);
      floats?.writeFloatLE(sample, offset);
      offset += 4;
    }
  }
  expect(sha256(ints)).toBe(f.integerSha256);
  if (floats) expect(sha256(floats)).toBe(f.floatSha256);
});
