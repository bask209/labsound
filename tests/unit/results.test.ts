import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { parseImport, exportPayload, exportStoredResults, getAbxRun, importResults, listProfiles, listResults, onResultsVersionChange, openLocalDatabase } from '../../src/lib/state/results';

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

it('exports rows committed after a history snapshot was read', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  try {
    await importResults([good]);
    const earlier = await listResults();
    const later = { ...good, id: 'later', config: { id: 'later' } };
    await importResults([later]);
    expect(earlier.map(({ id }) => id)).toEqual([good.id]);
    const { results } = JSON.parse(await exportStoredResults());
    expect(results.map(({ id }: { id: string }) => id).sort()).toEqual([good.id, later.id]);
  } finally { vi.unstubAllGlobals(); }
});

describe('results database availability', () => {
  async function openVersion(version: number, upgrade?: (db: IDBDatabase) => void) {
    return new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('labsound', version);
      request.onupgradeneeded = () => upgrade?.(request.result);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  it('rejects a blocked read and preserves history when the holder closes', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    try {
      const holder = await openVersion(1, (db) => {
        const results = db.createObjectStore('results', { keyPath: 'id' });
        results.add(good);
      });
      try {
        await expect(listResults()).rejects.toMatchObject({ code: 'E_DB_BLOCKED' });
      } finally { holder.close(); }
      expect(await listResults()).toEqual([good]);
    } finally { vi.unstubAllGlobals(); }
  });

  it('closes connections on version change and rejects reads and imports on a newer schema', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const listener = vi.fn();
    const unsubscribe = onResultsVersionChange(listener);
    try {
      await importResults([good]);
      const holder = await openLocalDatabase('labsound', 3, () => {});
      try {
        const newer = await openVersion(4, (db) => db.createObjectStore('additive'));
        newer.close();
        expect(listener).toHaveBeenCalledOnce();
        expect(() => holder.transaction('results')).toThrow(/InvalidStateError/);
        await expect(listResults()).rejects.toMatchObject({ code: 'E_DB_RELOAD' });
        await expect(importResults([{ ...good, config: { id: 'another' } }])).rejects.toMatchObject({ code: 'E_DB_RELOAD' });
      } finally { holder.close(); }
    } finally { unsubscribe(); vi.unstubAllGlobals(); }
  });

  it('rejects a write when the current version is missing a required store', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    try {
      const incomplete = await openVersion(3, (db) => db.createObjectStore('results', { keyPath: 'id' }));
      incomplete.close();
      await expect(importResults([good])).rejects.toMatchObject({ name: 'NotFoundError' });
      expect(await listResults()).toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });
});
