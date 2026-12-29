import { describe, expect, it } from 'vitest';
import { addLabVersion, labAnalysisStatus, labComparisonError, labComparisonPair, labItemLabel, labPair, labVersionLabel, retainedLabPcmBytes, type LabItem, type LabWorkspace } from '../../src/lib/state/lab-workspace';

const original: LabItem = { key: 'original', name: 'original.wav', status: 'ready' };
const other: LabItem = { key: 'other', name: 'other.wav', status: 'ready' };
const version: LabItem = { key: 'version', name: 'FLAC 16-bit', status: 'ready' };

describe('version completion', () => {
  it('adds and selects a version of the current source together', () => {
    expect(addLabVersion({ items: [original, other], selected: original.key }, original.key, version)).toEqual({
      items: [original, other, { ...version, from: original.key }], selected: version.key,
    });
  });

  it.each([[other], [original, other]])('discards a completion after removing or switching sources', (...items) => {
    const workspace: LabWorkspace = { items, selected: other.key };
    expect(addLabVersion(workspace, original.key, version)).toBe(workspace);
  });
});

describe('comparison identity', () => {
  const made = { ...version, from: original.key };

  it('preserves the ordered source IDs after unrelated removal', () => {
    expect(labComparisonPair(made, [original, other, made])).toEqual([original, made]);
    expect(labComparisonPair(made, [original, made])).toEqual([original, made]);
    expect(labComparisonPair(other, [original, other])).toEqual([original, other]);
    expect(labComparisonPair(made, [made])).toBeNull();
  });

  it('keeps inspection-only examples out of the reference role', () => {
    const lossless = { ...original, builtin: true, referenceEligible: false };
    const encoded = { ...other, builtin: true, referenceEligible: false };
    expect(labComparisonPair(lossless, [lossless, encoded])).toBeNull();
    expect(labComparisonPair(encoded, [lossless, encoded])).toBeNull();
    expect(labComparisonPair(made, [lossless, made])).toBeNull();
  });

  it.each([
    ['E_TOO_LARGE', 'lab.compareTooLarge'],
    ['E_CANCELLED', 'lab.compareCancelled'],
    ['E_ALIGNMENT_UNCERTAIN', 'lab.compareUncertain'],
    ['E_UNSUPPORTED_LAYOUT', 'lab.compareLayout'],
    ['E_INTERNAL', 'lab.compareFailed'],
  ])('maps %s to the applicable message', (code, key) => {
    expect(labComparisonError(code)).toBe(key);
  });
});

describe('choosing A and B among several files', () => {
  const third: LabItem = { key: 'third', name: 'third.wav', status: 'ready' };
  const ready = [original, other, third];
  const keys = (pair: ReturnType<typeof labPair>) => pair?.map((item) => item.key);

  it('starts with the first and the last file, then follows the choice', () => {
    expect(keys(labPair(original, ready, null))).toEqual(['original', 'third']);
    expect(keys(labPair(original, ready, { a: 'other', b: 'third' }))).toEqual(['other', 'third']);
    expect(keys(labPair(original, ready, { a: 'third', b: 'other' }))).toEqual(['third', 'other']);
  });

  it('ignores a choice whose file is gone or cannot be a reference', () => {
    expect(keys(labPair(original, [original, other], { a: 'third', b: 'other' }))).toEqual(['original', 'other']);
    const listenOnly = { ...original, referenceEligible: false };
    expect(keys(labPair(other, [listenOnly, other, third], { a: 'original', b: 'other' }))).toEqual(['other', 'third']);
  });

  it('never compares a recording with its own excerpt, but pairs the excerpt with its version', () => {
    const cut: LabItem = { ...original, key: 'cut', excerptOf: original.key };
    const made: LabItem = { ...version, from: cut.key };
    expect(labPair(cut, [original, cut], null)).toBeNull();
    expect(keys(labPair(made, [original, cut, made], null))).toEqual(['cut', 'version']);
    expect(labPair(original, [original, cut, made], null)).toBeNull();
  });
});

it('derives the version label from the current filename setting', () => {
  const made = { ...version, from: original.key, made: version.name };
  const items = [original, made];
  for (const [show, expected] of [[true, 'original.wav → FLAC 16-bit'], [false, '#1 → FLAC 16-bit']] as const) {
    expect(labItemLabel(made, items, show)).toBe(expected);
    expect(labVersionLabel(labItemLabel(original, items, show), version.name)).toBe(expected);
  }
});

describe('analysis export status', () => {
  it.each([
    [undefined, undefined, 'pending'],
    [undefined, 'E_TOO_LARGE', 'failed'],
    [null, 'E_INTERNAL', 'failed'],
    [null, undefined, 'unavailable'],
    [0, undefined, 'complete'],
  ])('reports measurement %s with error %s as %s', (value, error, status) => {
    expect(labAnalysisStatus(value, error)).toBe(status);
  });
});

it('includes ABX buffers with the parent workspace, counting shared backing arrays once', () => {
  const shared = new Float32Array(20), other = new Float32Array(10), prepared = new Float32Array(15);
  const withPcm = (item: LabItem, channel: Float32Array) => ({
    ...item, audio: { float: [channel] } as NonNullable<LabItem['audio']>,
  });
  expect(retainedLabPcmBytes([withPcm(original, shared), withPcm(version, other)], [shared.subarray(1), prepared]))
    .toBe(shared.byteLength + other.byteLength + prepared.byteLength);
});
