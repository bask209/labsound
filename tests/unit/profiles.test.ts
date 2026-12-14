import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';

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
