import { describe, expect, it } from 'vitest';
import { addLabVersion, type LabItem, type LabWorkspace } from '../../src/lib/state/lab-workspace';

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
