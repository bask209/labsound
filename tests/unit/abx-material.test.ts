import { describe, expect, it } from 'vitest';
import { AnalysisClient } from '../../src/lib/worker-client';
import type { ExperimentConfig } from '../../src/contracts';
import type { ResumeMeta } from '../../src/lib/experiments/abx-resume';
import { freezeMaterial, identicalPlayback, isNullRun, matchesRun, preparationFingerprint, renderedIdentity, renderPlaybackPair, sourcesFor } from '../../src/components/abx/abx-material';

const lib = freezeMaterial({
  source: 'library', clipId: 'castanets-transients', variantId: 'mp3-128', n: 16, hashes: ['h-flac', 'h-mp3'], nullTest: false, playbackRate: 48_000, fingerprint: 'a'.repeat(64),
  range: { start: 0, end: 480000, sampleRate: 48000 }, gains: { ref: 0, cand: -0.31 },
});
const files = freezeMaterial({
  source: 'files', clipId: 'castanets-transients', variantId: 'mp3-128', n: 10, hashes: ['ha', 'hb'], nullTest: false, playbackRate: 48_000, fingerprint: 'b'.repeat(64),
  range: { start: 0, end: 144000, sampleRate: 48000 }, gains: { ref: 0, cand: 2 },
});
const config = (p: typeof lib, over: Partial<ExperimentConfig> = {}): ExperimentConfig => ({
  id: 'run', kind: 'abx', protocolVersion: 'labsound.abx@1', trials: p.n, ...sourcesFor(p.source, p.clipId, p.variantId),
  range: { ...p.range }, gainDecision: { gainsDb: { ref: p.gains.ref, cand: p.gains.cand } } as any, alpha: 0.05, createdAt: '2026-12-14T00:00:00Z', ...over,
});
const meta = (p: typeof lib, over: Partial<ResumeMeta> = {}): ResumeMeta => ({
  source: p.source, clipId: p.clipId, variantId: p.variantId, n: p.n, checks: [true, true, true],
  fileHashes: p.source === 'files' ? [p.hashes[0], p.hashes[1]] : undefined,
  libraryHashes: p.source === 'library' ? [p.hashes[0], p.hashes[1]] : undefined, nullTest: p.nullTest, preparationFingerprint: p.fingerprint, volumeDb: -18, outChannels: 2, ...over,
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

describe('library digests on resume (Astra UX review #6)', () => {
  it('rejects a resume whose sealed library digests differ from the assets prepared now', () => {
    expect(matchesRun(lib, config(lib), meta(lib, { libraryHashes: ['h-flac', 'h-other'] }))).toBe(false);
    expect(matchesRun(lib, config(lib), meta(lib, { libraryHashes: ['h-other', 'h-mp3'] }))).toBe(false);
  });
  it('refuses snapshots that cannot establish the original preparation', () => {
    expect(matchesRun(lib, config(lib), meta(lib, { preparationFingerprint: undefined }))).toBe(false);
  });
  it('refuses a changed procedure with identical input hashes, config range and gains', () => {
    expect(matchesRun(files, config(files), meta(files, { preparationFingerprint: 'c'.repeat(64) }))).toBe(false);
  });
  it('rejects a resume whose sealed null-test flag disagrees with the prepared material', () => {
    expect(matchesRun(lib, config(lib), meta(lib, { nullTest: true }))).toBe(false);
  });
});

describe('null runs (audit N5, Astra UX review #4)', () => {
  const r = (src: ReturnType<typeof sourcesFor>, nullTest?: boolean) => ({ config: src, ...(nullTest !== undefined && { nullTest }) });
  it('uses the flag measured on the prepared material, whatever the source ids or file hashes say', () => {
    expect(isNullRun(r(sourcesFor('files', 'c', 'x'), true), { fileHashes: ['h', 'i'] })).toBe(true);
    expect(isNullRun(r(sourcesFor('files', 'c', 'x'), false), { fileHashes: ['h', 'h'] })).toBe(false);
    expect(isNullRun(r(sourcesFor('files', 'c', 'x')), { nullTest: true, fileHashes: ['h', 'i'] })).toBe(true);
  });
  it('falls back to identical sources or file hashes for records made before the flag', () => {
    expect(isNullRun(r(sourcesFor('library', 'c', 'flac')))).toBe(true);
    expect(isNullRun(r(sourcesFor('library', 'c', 'mp3-128')))).toBe(false);
    expect(isNullRun(r(sourcesFor('files', 'c', 'x')), { fileHashes: ['h', 'h'] })).toBe(true);
    expect(isNullRun(r(sourcesFor('files', 'c', 'x')), { fileHashes: ['h', 'i'] })).toBe(false);
    expect(isNullRun(r(sourcesFor('files', 'c', 'x')))).toBe(false);
  });
  it('compares the aligned, gain-adjusted playback samples exactly', () => {
    const a = [Float32Array.from([0.1, -0.2, 0.3]), Float32Array.from([0, 0.5, -0.5])];
    const copy = a.map((ch) => ch.slice());
    expect(identicalPlayback(a, copy, -1.5, -1.5)).toBe(true); // e.g. a WAV and its FLAC conversion, or a metadata-only change
    expect(identicalPlayback(a, copy, 0, -0.01)).toBe(false); // a level difference is audible material
    const off = copy.map((ch) => ch.slice()); off[1][2] = Math.fround(-0.5 + 2 ** -20);
    expect(identicalPlayback(a, off, 0, 0)).toBe(false);
    expect(identicalPlayback(a, [a[0]], 0, 0)).toBe(false);
    expect(identicalPlayback(a, [a[0], a[1].subarray(0, 2)], 0, 0)).toBe(false);
  });
});

it('binds the preparation identity to the aligned samples, offsets, method and playback rate', async () => {
  const reference = Float32Array.of(0.25, -0.5, 0.75);
  const cand = [reference.slice(1)];
  const comparison = {
    method: 'compare@1', alignment: { method: 'align@1' } as import('../../src/contracts').AlignmentResult,
    overlap: { refStart: 1, candStart: 0, frames: 2 }, sampleRate: 48_000,
    ref: [reference.subarray(1)], cand,
  };
  const original = await preparationFingerprint(comparison, [], 48_000);
  expect(await preparationFingerprint({ ...comparison, ref: [reference.slice(1)] }, [], 48_000)).toBe(original);
  expect(await preparationFingerprint(comparison, [], 44_100)).not.toBe(original);
  expect(await preparationFingerprint({ ...comparison, method: 'compare@2' }, [], 48_000)).not.toBe(original);
  expect(await preparationFingerprint({ ...comparison, overlap: { ...comparison.overlap, refStart: 0 } }, [], 48_000)).not.toBe(original);
  expect(await preparationFingerprint({ ...comparison, cand: [reference.subarray(0, 2)] }, [], 48_000)).not.toBe(original);
});

it('freezes null classification from rendered samples for setup, resume and final results', async () => {
  const sampleRate = 96_000;
  const reference = Float32Array.from({ length: sampleRate }, (_, i) => 0.2 * Math.sin(2 * Math.PI * 440 * i / sampleRate));
  reference[1] = 0;
  const candidate = reference.slice();
  candidate[1] = 2 ** -149;
  const gain = {
    referenceId: 'ref', gainsDb: { ref: 0, cand: 0 }, commonAttenuationDb: 0, residualMismatchLu: 0,
    headroomDbtp: 1, status: 'matched' as const, reasonCodes: [],
  };
  expect(identicalPlayback([reference], [candidate], 0, 0)).toBe(false);
  const client = new AnalysisClient({ workerFactory: () => { throw new Error('no worker'); } });
  const pair = await renderPlaybackPair(client, { sampleRate, ref: [reference], cand: [candidate], gain }, 48_000);
  const prepared = freezeMaterial({ ...files, ...renderedIdentity(pair) });
  expect(prepared.nullTest).toBe(true);
  expect(renderedIdentity({ ...pair, gain: { ...gain, gainsDb: { cand: -1 } } }).nullTest).toBe(false);
  expect(matchesRun(prepared, config(prepared), meta(prepared))).toBe(true);
  expect(matchesRun(prepared, config(prepared), meta(prepared, { nullTest: false }))).toBe(false);
  expect(isNullRun({ config: config(prepared) }, meta(prepared))).toBe(true);
});
