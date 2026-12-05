import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { parseImport, exportPayload, getAbxRun, importResults, listProfiles, listResults } from '../../src/lib/state/results';

const good = { id: 'abc', config: { id: 'abc' }, status: 'completed', n: 16, correct: 12, pValue: 0.0384 };
describe('results import validation', () => {
  it('round-trips an export', () => { expect(parseImport(exportPayload([good]))).toEqual([good]); });
  it('rejects foreign, malformed or malicious payloads', () => {
    expect(parseImport('not json')).toBeNull();
    expect(parseImport(JSON.stringify({ results: [good] }))).toBeNull();
    expect(parseImport(JSON.stringify({ format: 'labsound.results', schema: 2, results: [good] }))).toBeNull();
    expect(parseImport(exportPayload([{ ...good, correct: 17 }]))).toBeNull();
    expect(parseImport(exportPayload([{ ...good, pValue: 3 }]))).toBeNull();
    expect(parseImport(exportPayload([{ ...good, status: '<img src=x onerror=alert(1)>' }]))).toBeNull();
    expect(parseImport(exportPayload([{ ...good, id: 'x'.repeat(200) }]))).toBeNull();
  });
});


it('keeps v2 history and profiles on upgrade, and counts persisted imports and conflicts', async () => {
  const factory = new IDBFactory();
  vi.stubGlobal('indexedDB', factory);
  try {
    await new Promise<void>((resolve, reject) => {
      const open = factory.open('labsound', 2);
      open.onupgradeneeded = () => {
        const results = open.result.createObjectStore('results', { keyPath: 'id' });
        const profiles = open.result.createObjectStore('profiles', { keyPath: 'id' });
        results.add({ ...good, status: 'invalid', correct: 0, pValue: null });
        results.add({ ...good, id: 'pending', config: { id: 'pending' }, status: 'incomplete', correct: 0, pValue: null });
        profiles.add({ id: 'p', name: 'Headphones', kind: 'wired', notes: '', createdAt: '2026-01-01T00:00:00Z' });
      };
      open.onsuccess = () => { open.result.close(); resolve(); };
      open.onerror = () => reject(open.error);
    });
    expect(await getAbxRun(good.id)).toBeUndefined();
    expect(await listProfiles()).toMatchObject([{ id: 'p' }]);
    expect(await listResults()).toHaveLength(2);
    const pending = { ...good, id: 'pending', config: { id: 'pending' } };
    expect(await importResults([good, pending, { ...good, correct: 0, status: 'invalid' }])).toEqual({ written: 2, skipped: 1 });
    expect(await importResults([good, { ...pending, correct: 10 }])).toEqual({ written: 0, skipped: 2 });
    expect(await listResults()).toEqual(expect.arrayContaining([expect.objectContaining(good), expect.objectContaining(pending)]));
  } finally { vi.unstubAllGlobals(); }
});
