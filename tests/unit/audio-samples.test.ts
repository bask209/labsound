import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { it, expect } from 'vitest';
import approved from '../../scripts/library/approved.json';
import sources from '../../scripts/library/sources.json';
import { recordings } from '../../scripts/lib/sample-music.mjs';
import { decodeFile } from '../../src/lib/audio/decode';
import { probeLossy } from '../../src/lib/audio/probe';
import { asReference, forBeyondCd, forStereoScoring, type Manifest } from '../../src/lib/state/library';

interface Variant {
  id: string;
  url: string;
  sha256: string;
  byteLength: number;
  truePeakDbtp: number;
}

interface Clip {
  id: string;
  kind?: string;
  attribution?: string;
  referenceGrade?: boolean;
  stereoScoring?: boolean;
  native?: { sampleRate: number; bitsPerSample: number; channels: number; format: string };
  upstreamUrl?: string;
  declarant?: string;
  rights?: { recording: { basis: string }; composition: { basis: string } };
  session?: string | null;
  training?: { status: string; basis: string };
  license: string;
  source: { pcmSha256: string; truePeakDbtp: number; decodeArgs?: string[] };
  region: { start: number; end: number; sampleRate: number };
  variants: Variant[];
}

it('publishes exactly the procedural and approved recording IDs', () => {
  const audio = new URL('../../public/audio/', import.meta.url);
  const manifest = readFileSync(new URL('manifest.json', audio), 'utf8');
  const { clips } = JSON.parse(manifest) as { clips: Clip[] };
  expect(clips.filter((c) => !c.kind).map(({ id }) => id).sort()).toEqual(recordings.map(({ id }) => id).sort());
  expect(clips.filter((c) => c.kind).map(({ id }) => id).sort()).toEqual([...approved].sort());
  expect(sources.items.filter((c) => c.publication === 'approved').map(({ id }) => id).sort()).toEqual([...approved].sort());
  const entries = readdirSync(audio);
  for (const { id, publication, publicationReason } of sources.items) {
    if (publication !== 'held') continue;
    expect(publicationReason).toBeTruthy();
    expect(entries).not.toContain(id);
    expect(manifest).not.toContain(id);
  }
});

it('uses audited source grades, stereo suitability and native capture for listening eligibility', () => {
  const { clips } = JSON.parse(readFileSync(new URL('../../public/audio/manifest.json', import.meta.url), 'utf8')) as Manifest;
  const piano = clips.find(({ id }) => id === 'piano-bach-ishizaka')!;
  expect(asReference({ ...piano, referenceGrade: undefined })).toBe(false);
  expect(clips.filter(asReference).map(({ id }) => id)).not.toContain('electronic-xedone-inter1');
  const stereo = clips.filter(forStereoScoring).map(({ id }) => id);
  expect(stereo).toContain('orchestra-figaro-musopen');
  expect(stereo).not.toContain('trumpet-figaro-stem');
  expect(stereo).not.toContain('flute-figaro-stem');
  expect(clips.filter(forBeyondCd).map(({ id }) => id).sort()).toEqual([
    'flute-figaro-stem', 'guitar-spanish-chords-08', 'orchestra-figaro-musopen', 'piano-bach-ishizaka', 'trumpet-figaro-stem',
  ]);
});

it('carries source and licence credits in the public audio directory', () => {
  const audio = new URL('../../public/audio/', import.meta.url);
  const credits = readFileSync(new URL('CREDITS.txt', audio), 'utf8');
  for (const id of approved) expect(credits).toContain(`\n${id}\n`);
  const sidecar = readFileSync(new URL('jazz-revolution-void/LICENSE.txt', audio), 'utf8');
  for (const notice of [credits, sidecar]) {
    expect(notice).toContain('Copyright Jonah Dempcy / Revolution Void Records / Cheshire.');
    expect(notice).toContain('https://archive.org/details/RevolutionVoid-ThreadSoul2006');
    expect(notice).toContain('CC BY 3.0 Unported: https://creativecommons.org/licenses/by/3.0/\n');
    expect(notice).toContain('https://creativecommons.org/licenses/by/3.0/deed.es');
    expect(notice).toContain('aplicó fundidos y lo recodificó');
  }
});

it('verifies shipped asset hashes, native timing, lossless source lineage and budgets', async () => {
  const base = new URL('../../public/', import.meta.url);
  const manifest = readFileSync(new URL('audio/manifest.json', base));
  const { clips } = JSON.parse(manifest.toString()) as { clips: Clip[] };
  expect(new Set(clips.map((c) => c.id)).size).toBe(clips.length);
  let bytes = manifest.length;
  for (const clip of clips) {
    if (!clip.kind) expect(clip.license).toBe('CC0-1.0');
    else {
      expect(['CC0-1.0', 'PD', 'CC-BY-3.0']).toContain(clip.license);
      expect(clip.attribution).toBeTruthy();
      if (clip.license.startsWith('CC-BY')) expect(clip.attribution).toMatch(/CC BY/);
      if (clip.kind === 'historical') expect(clip.referenceGrade).toBe(false);
      expect(typeof clip.referenceGrade).toBe('boolean');
      expect(typeof clip.stereoScoring).toBe('boolean');
      expect(clip.native).toMatchObject({
        sampleRate: expect.any(Number), bitsPerSample: expect.any(Number),
        channels: expect.any(Number), format: expect.any(String),
      });
      expect(clip.upstreamUrl).toMatch(/^https:\/\//);
      expect(clip.declarant).toBeTruthy();
      expect(clip.rights?.recording.basis).toBeTruthy();
      expect(clip.rights?.composition.basis).toBeTruthy();
      expect(clip).toHaveProperty('session');
      expect(clip.training).toMatchObject({ status: 'allowed', basis: expect.any(String) });
      const decodeArgs = clip.source.decodeArgs ?? [];
      expect(decodeArgs).toContain('-i');
      for (const [index, arg] of decodeArgs.entries()) {
        if (arg === '-i') expect(decodeArgs[index + 1]).toMatch(/^fixtures\/datasets\/real-v2\/raw\//);
      }
    }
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
  expect(bytes).toBeLessThan(100_000_000); // Cloudflare Free: per-file < 25 MiB (checked above at 10 MiB); total documented in SAMPLES.md
});
