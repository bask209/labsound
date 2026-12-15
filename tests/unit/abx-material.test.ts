import { describe, expect, it } from 'vitest';
import type { ExperimentConfig } from '../../src/contracts';
import type { ResumeMeta } from '../../src/lib/experiments/abx-resume';
import { freezeMaterial, isNullRun, matchesRun, sourcesFor } from '../../src/components/abx/abx-material';

const lib = freezeMaterial({
  source: 'library', clipId: 'castanets-transients', variantId: 'mp3-128', n: 16, hashes: ['h-flac', 'h-mp3'],
  range: { start: 0, end: 480000, sampleRate: 48000 }, gains: { ref: 0, cand: -0.31 },
});
const files = freezeMaterial({
  source: 'files', clipId: 'castanets-transients', variantId: 'mp3-128', n: 10, hashes: ['ha', 'hb'],
  range: { start: 0, end: 144000, sampleRate: 48000 }, gains: { ref: 0, cand: 2 },
});
const config = (p: typeof lib, over: Partial<ExperimentConfig> = {}): ExperimentConfig => ({
  id: 'run', kind: 'abx', protocolVersion: 'labsound.abx@1', trials: p.n, ...sourcesFor(p.source, p.clipId, p.variantId),
  range: { ...p.range }, gainDecision: { gainsDb: { ref: p.gains.ref, cand: p.gains.cand } } as any, alpha: 0.05, createdAt: '2026-12-14T00:00:00Z', ...over,
});
const meta = (p: typeof lib, over: Partial<ResumeMeta> = {}): ResumeMeta => ({
  source: p.source, clipId: p.clipId, variantId: p.variantId, n: p.n, checks: [true, true, true],
  fileHashes: p.source === 'files' ? [p.hashes[0], p.hashes[1]] : undefined, volumeDb: -18, outChannels: 2, ...over,
});

describe('prepared ABX material (audit H6)', () => {
  it('is deeply frozen', () => {
    expect(Object.isFrozen(lib) && Object.isFrozen(lib.range) && Object.isFrozen(lib.gains) && Object.isFrozen(lib.hashes)).toBe(true);
    expect(() => { (lib as any).variantId = 'flac'; }).toThrow();
    expect(lib.sourceB).toBe('castanets-transients/mp3-128');
  });
  it('matches only the exact original preparation', () => {
    expect(matchesRun(lib, config(lib), meta(lib))).toBe(true);
    expect(matchesRun(files, config(files), meta(files))).toBe(true);
  });
  it('rejects a library resume onto other material', () => {
    expect(matchesRun(lib, config(lib), meta(lib, { variantId: 'flac' }))).toBe(false);
    expect(matchesRun(lib, config(lib), meta(lib, { clipId: 'other' }))).toBe(false);
    expect(matchesRun(lib, config(lib), meta(lib, { source: 'files' }))).toBe(false);
    expect(matchesRun(lib, config(lib, { sourceB: 'castanets-transients/flac' }), meta(lib))).toBe(false);
    expect(matchesRun(lib, config(lib, { range: { start: 0, end: 479999, sampleRate: 48000 } }), meta(lib))).toBe(false);
    expect(matchesRun(lib, config(lib, { gainDecision: { gainsDb: { ref: 0, cand: -0.3 } } as any }), meta(lib))).toBe(false);
    expect(matchesRun(lib, config(lib, { trials: 20 }), meta(lib))).toBe(false);
  });
  it('rejects personal files with different hashes or no hashes', () => {
    expect(matchesRun(files, config(files), meta(files, { fileHashes: ['ha', 'hx'] }))).toBe(false);
    expect(matchesRun(files, config(files), meta(files, { fileHashes: ['hb', 'ha'] }))).toBe(false);
    expect(matchesRun(files, config(files), meta(files, { fileHashes: undefined }))).toBe(false);
  });
});

describe('null runs (audit N5)', () => {
  it('detects identical sources and identical file hashes', () => {
    expect(isNullRun(sourcesFor('library', 'c', 'flac'))).toBe(true);
    expect(isNullRun(sourcesFor('library', 'c', 'mp3-128'))).toBe(false);
    expect(isNullRun(sourcesFor('files', 'c', 'x'), ['h', 'h'])).toBe(true);
    expect(isNullRun(sourcesFor('files', 'c', 'x'), ['h', 'i'])).toBe(false);
    expect(isNullRun(sourcesFor('files', 'c', 'x'))).toBe(false);
  });
});
