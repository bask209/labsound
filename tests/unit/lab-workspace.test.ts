import { describe, expect, it } from 'vitest';
import { addLabVersion, labAnalysisStatus, labComparisonError, labComparisonPair, labItemLabel, labVersionLabel, type LabItem, type LabWorkspace } from '../../src/lib/state/lab-workspace';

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
