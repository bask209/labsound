import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { displayResults, parseImport, exportPayload, exportStoredResults, getAbxRun, importResults, listProfiles, listResults, onResultsVersionChange, openLocalDatabase, readBackup, parseImportProfiles, saveProfile, type Profile } from '../../src/lib/state/results';

const good = { id: 'abc', config: { id: 'abc' }, status: 'completed', n: 16, correct: 12, pValue: 0.0384 };
describe('results import validation', () => {
  it('keeps legacy summaries without trusting their scores', () => {
    expect(parseImport(exportPayload([good]))).toEqual([{ ...good, correct: 0, pValue: null, imported: true }]);
  });

  it('shows a legacy summary written on this device with its stored score, even without a p-value', () => {
    const legacy = { id: 'previous', config: { id: 'previous' }, status: 'completed', n: 10, correct: 8 };
    expect(displayResults([legacy])).toMatchObject([{ id: 'previous', correct: 8 }]);
    expect(displayResults([legacy])[0].imported).toBeUndefined();
    expect(parseImport(exportPayload([{ ...legacy, pValue: null }]))).toMatchObject([{ id: 'previous', imported: true }]);
  });

  const completed = {
    ...good,
    config: { id: good.id, kind: 'abx', protocolVersion: 'labsound.abx@1', trials: 10, sourceA: 'user-file-A', sourceB: 'user-file-B',
      range: { start: 0, end: 48000, sampleRate: 48000 }, gainDecision: null, alpha: 0.05, createdAt: '2026-01-01T00:00:00Z' },
    material: { clip: 'user-files', a: 'A', b: 'B' },
    status: 'completed', n: 10, correct: 10, pValue: 0, ci95: [1, 1], completedAt: '2026-01-01T00:01:00Z',
    trials: Array.from({ length: 10 }, (_, index) => ({ index, xIs: 'A', answer: 'B', playsA: 1, playsB: 1, playsX: 1, durationMs: 500 })),
  };

  it('derives ABX scores and probabilities from the trials and drops unknown fields at every level', () => {
    const [row] = parseImport(exportPayload([{ ...completed, extra: true, config: { ...completed.config, extra: true },
      trials: completed.trials.map(trial => ({ ...trial, extra: true })) }]))!;
    expect(row).toEqual({ ...completed, imported: true, correct: 0, pValue: 1, ci95: [0, expect.any(Number)] });
    expect(row.ci95?.[1]).toBeCloseTo(1 - 0.025 ** (1 / 10), 12);
  });

  it('rejects malformed dates, mismatched IDs, unknown materials and inconsistent trials', () => {
    for (const row of [
      { ...completed, savedAt: 'yesterday' },
      { ...completed, id: 'other' },
      { ...completed, material: { ...completed.material, clip: 'unknown' } },
      { ...completed, trials: completed.trials.slice(1) },
      { ...completed, trials: completed.trials.map(trial => ({ ...trial, index: 0 })) },
      { ...completed, trials: completed.trials.map(trial => ({ ...trial, answer: null })) },
      { ...completed, profile: { id: 'old', name: 'Invalid kind', kind: 'unknown' } },
    ]) expect(parseImport(exportPayload([row]))).toBeNull();
  });
  it('keeps which part of the files was tested, and nothing else about it', () => {
    const material = { ...completed.material, excerpt: { startSeconds: 65, seconds: 30 } };
    const [row] = parseImport(exportPayload([{ ...completed, material: { ...material, excerpt: { ...material.excerpt, name: 'private.wav' } } }]))!;
    expect(row.material).toEqual(material);
    for (const excerpt of [{ startSeconds: -1, seconds: 30 }, { startSeconds: 0, seconds: 0 }, { startSeconds: '0', seconds: 30 }, 'x', null]) {
      expect(parseImport(exportPayload([{ ...completed, material: { ...material, excerpt } }]))).toBeNull();
    }
  });
  it('quarantines malformed historical rows from history while retaining valid rows', () => {
    expect(displayResults([{ ...completed, savedAt: 'invalid' }, completed])).toMatchObject([
      { id: good.id, correct: 0, pValue: 1 },
    ]);
  });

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
    expect(await importResults([good, pending, { ...good, correct: 0, status: 'invalid' }])).toMatchObject({ written: 2, skipped: 1 });
    expect(await importResults([good, { ...pending, correct: 10 }])).toMatchObject({ written: 0, skipped: 2 });
    expect(await listResults()).toEqual(expect.arrayContaining([expect.objectContaining(good), expect.objectContaining(pending)]));
  } finally { vi.unstubAllGlobals(); }
});

const backupProfile: Profile = { id: 'desk', name: 'Desk', kind: 'wired', notes: 'From backup', createdAt: '2026-01-01T00:00:00Z' };

it('imports profiles without overwriting local notes and counts profile conflicts', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  try {
    await saveProfile({ ...backupProfile, notes: 'Local edit' });
    expect(await importResults([good], [backupProfile, { ...backupProfile, id: 'new-desk' }])).toMatchObject({
      written: 1, skipped: 0, profilesWritten: 1, profilesSkipped: 1,
    });
    expect(await listProfiles()).toEqual([
      { ...backupProfile, notes: 'Local edit' }, { ...backupProfile, id: 'new-desk' },
    ]);
  } finally { vi.unstubAllGlobals(); }
});

it('rolls back new profiles and results if a result write aborts', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const put = IDBObjectStore.prototype.put;
  let profileWasWritten = false;
  const add = IDBObjectStore.prototype.add;
  const hook = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, ...args) {
    const request = add.apply(this, args);
    if (this.name === 'profiles') request.addEventListener('success', () => { profileWasWritten = true; });
    return request;
  });
  const abort = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
    const request = put.apply(this, args);
    if (this.name === 'results') request.addEventListener('success', () => this.transaction.abort());
    return request;
  });
  try {
    await expect(importResults([good], [backupProfile])).rejects.toThrow();
    expect(profileWasWritten).toBe(true);
    expect(await listProfiles()).toEqual([]);
    expect(await listResults()).toEqual([]);
  } finally { abort.mockRestore(); hook.mockRestore(); vi.unstubAllGlobals(); }
});

it.each([0, 1])('round-trips history and profiles at the old count boundaries + %i', (extra) => {
  const results = Array.from({ length: 10_000 + extra }, (_, i) => {
    const id = `result-${i}`;
    return { ...good, id, config: { id } };
  });
  const profiles = Array.from({ length: 100 + extra }, (_, i) => ({ ...backupProfile, id: `setup-${i}` }));
  const backup = exportPayload(results, profiles);
  expect(parseImport(backup)?.map(row => row.id)).toEqual(results.map(row => row.id));
  expect(parseImportProfiles(backup)).toEqual(profiles);
});

it('reads an exported backup larger than the previous 20 MiB file limit', async () => {
  const profiles = Array.from({ length: 15_000 }, (_, i) => ({ ...backupProfile, id: `setup-${i}`, notes: '耳'.repeat(500) }));
  const file = new File([exportPayload([], profiles)], 'labsound-results.json');
  expect(file.size).toBeGreaterThan(20 * 1024 * 1024);
  const backup = await readBackup(file);
  expect(backup?.profiles).toEqual(profiles);
  expect(backup?.results).toEqual([]);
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

it('rejects oversized backups before reading and caps the combined record count', async () => {
  const text = vi.fn(async () => exportPayload([], []));
  expect(await readBackup({ size: 64 * 2 ** 20 + 1, text })).toBeNull();
  expect(text).not.toHaveBeenCalled();
  const results = Array.from({ length: 100_000 }, () => good);
  expect(parseImport(exportPayload(results, [backupProfile]))).toBeNull();
});
