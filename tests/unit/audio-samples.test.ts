import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
import { decodeFile } from '../../src/lib/audio/decode';
import { probeLossy } from '../../src/lib/audio/probe';

interface Variant {
  id: string;
  url: string;
  sha256: string;
  byteLength: number;
  truePeakDbtp: number;
}

interface Clip {
  id: string;
  license: string;
  source: { pcmSha256: string; truePeakDbtp: number };
  region: { start: number; end: number; sampleRate: number };
  variants: Variant[];
}

it('verifies shipped asset hashes, native timing, lossless source lineage and budgets', async () => {
  const base = new URL('../../public/', import.meta.url);
  const manifest = readFileSync(new URL('audio/manifest.json', base));
  const { clips } = JSON.parse(manifest.toString()) as { clips: Clip[] };
  expect(clips).toHaveLength(8);
  let bytes = manifest.length;
  for (const clip of clips) {
    expect(clip.license).toBe('CC0-1.0');
    expect(clip.source.truePeakDbtp).toBeLessThanOrEqual(-1);
    expect(clip.region).toEqual({ start: 0, end: 576000, sampleRate: 48000 });
    expect(clip.variants.map(({ id }) => id)).toEqual([
      'flac', 'mp3-128', 'mp3-320', 'mp3-v2', 'aac-128', 'opus-64', 'opus-128', 'vorbis-q3',
    ]);
    for (const variant of clip.variants) {
      expect(variant.url.startsWith(`/audio/${clip.id}/`)).toBe(true);
      const source = readFileSync(new URL(variant.url.slice(1), base));
      bytes += source.byteLength;
      expect(source.byteLength).toBe(variant.byteLength);
      expect(source.byteLength).toBeLessThan(10 * 2 ** 20);
      expect(createHash('sha256').update(source).digest('hex')).toBe(variant.sha256);
      expect(variant.truePeakDbtp).toBeLessThanOrEqual(-1);
      if (variant.id === 'flac') {
        const master = await decodeFile(source);
        expect(master).toMatchObject({ channels: 2, bitsPerSample: 24, sampleRate: 48000, frames: 576000,
          descriptor: { pcmSha256: clip.source.pcmSha256 } });
      } else {
        const probe = probeLossy(source);
        expect(probe).toMatchObject({ sampleRate: 48000, channels: 2 });
        expect(probe.rawFrames - (probe.encoderDelay ?? 0) - (probe.encoderPadding ?? 0)).toBe(576000);
      }
    }
  }
  expect(bytes).toBeLessThan(40_000_000);
});
