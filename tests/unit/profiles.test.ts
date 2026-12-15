import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';

describe('local store v1 → v2 migration and equipment profiles', () => {
  it('keeps v1 results, adds profiles, tags new results with the active profile', async () => {
    // Create a v1 database exactly as the released version did
    await new Promise<void>((res, rej) => {
      const r = indexedDB.open('labsound', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('results', { keyPath: 'id' });
      r.onsuccess = () => { const t = r.result.transaction('results', 'readwrite'); t.objectStore('results').put({ id: 'old', schema: 1, config: { id: 'old' }, status: 'completed', n: 10, correct: 7, pValue: 0.17 }); t.oncomplete = () => { r.result.close(); res(); }; };
      r.onerror = () => rej(r.error);
    });
    const m = await import('../../src/lib/state/results');
    const p = await m.saveProfile({ name: 'USB DAC + IEMs', kind: 'usb-dac', notes: '' });
    m.setActiveProfile(p);
    await m.saveResult({ config: { id: 'new' }, status: 'completed', n: 16, correct: 12, pValue: 0.0384 });
    const all = await m.listResults();
    expect(all.map((r) => r.id).sort()).toEqual(['new', 'old']);
    expect(all.find((r) => r.id === 'new').profile).toEqual({ id: p.id, name: 'USB DAC + IEMs', kind: 'usb-dac' });
    expect(all.find((r) => r.id === 'old').status).toBe('completed');
    expect((await m.listProfiles()).length).toBe(1);
    const text = m.exportPayload(all, await m.listProfiles());
    expect(m.parseImportProfiles(text)!.length).toBe(1);
    expect(m.parseImport(text)!.length).toBe(2);
    expect(m.parseImportProfiles(JSON.stringify({ profiles: [{ id: 'x', name: 'y', kind: 'tape-deck', notes: '', createdAt: 'z' }] }))).toBeNull();
    await m.deleteProfile(p.id);
    expect(m.getActiveProfile()).toBeNull();
  });
});

describe('terminal results', () => {
  it.each(['completed', 'invalid'])('preserves the first %s result across concurrent writes', async (status) => {
    const { saveResult, listResults } = await import('../../src/lib/state/results');
    const config = { id: `terminal-${status}` };
    await saveResult({ config, status: 'incomplete', n: 2 });
    const first = { config, status, n: 10 };
    const stale = { config, status: 'invalid', n: 2 };
    expect(await Promise.all([saveResult(first), saveResult(stale)])).toEqual([true, false]);
    expect((await listResults()).find(({ id }) => id === config.id)).toMatchObject(first);
  });
});

describe('saving results when storage is refused (Astra 6.3 audit M5)', () => {
  it('rejects instead of reporting success', async () => {
    const { saveResult } = await import('../../src/lib/state/results');
    const open = indexedDB.open;
    (indexedDB as any).open = () => { throw new DOMException('blocked', 'SecurityError'); };
    try {
      await expect(saveResult({ config: { id: 'refused' }, status: 'completed', n: 1 })).rejects.toThrow();
    } finally { (indexedDB as any).open = open; }
  });
});

it('observes another tab selecting and deleting equipment with a previously populated cache', async () => {
  const storage = new Map<string, string>();
  const local = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  };
  const window = new EventTarget();
  vi.stubGlobal('window', window);
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('indexedDB', new IDBFactory());
  const { getActiveProfile, setActiveProfile, saveProfile, deleteProfile, onProfileChange } = await import('../../src/lib/state/results');
  const key = 'labsound.profile.active';
  const listener = vi.fn(() => getActiveProfile()?.id ?? null);
  const otherTabChanged = (key: string) => window.dispatchEvent(Object.assign(new Event('storage'), { key, storageArea: local }));
  let stop = () => {};
  try {
    const p = await saveProfile({ name: 'A', kind: 'wired', notes: '' });
    const q = await saveProfile({ name: 'B', kind: 'monitors', notes: '' });
    setActiveProfile(p);
    expect(getActiveProfile()?.id).toBe(p.id);
    stop = onProfileChange(listener);
    local.setItem(key, JSON.stringify({ id: q.id, kind: q.kind, name: q.name }));
    otherTabChanged(key);
    expect(listener).toHaveLastReturnedWith(q.id);
    await deleteProfile(q.id);
    expect(local.getItem(key)).toBeNull();
    expect(listener).toHaveLastReturnedWith(null);

    local.setItem(key, JSON.stringify({ id: p.id, kind: p.kind, name: p.name }));
    setActiveProfile(p);
    local.removeItem(key);
    otherTabChanged(key);
    expect(listener).toHaveLastReturnedWith(null);
    stop();
    listener.mockClear();
    otherTabChanged(key);
    expect(listener).not.toHaveBeenCalled();
  } finally { stop(); setActiveProfile(null); vi.unstubAllGlobals(); }
});
