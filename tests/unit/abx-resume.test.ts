import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExperimentConfig } from '../../src/contracts';
import { createAbx } from '../../src/lib/experiments/abx';
import { protectAbxResume, readAbxResume, RESUME_LOST, saveAbxResume } from '../../src/lib/experiments/abx-resume';

const config: ExperimentConfig = {
  id: 'sealed-run', kind: 'abx', protocolVersion: 'labsound.abx@1', trials: 4, sourceA: 'a', sourceB: 'b',
  range: { start: 0, end: 48000, sampleRate: 48000 }, gainDecision: null, alpha: 0.05, createdAt: '2026-01-01T00:00:00.000Z',
};
const meta = { source: 'library' as const, clipId: 'clip', variantId: 'mp3-128', n: 4, checks: [true, true, true] };
const storageKey = 'labsound.abx.resume';
const storage = new Map<string, string>();

async function start() {
  const draws = [0.25, 0.75, 0.75, 0.25];
  const session = createAbx(config, () => draws.shift()!);
  const protection = await protectAbxResume(session, meta);
  session.record('X');
  session.answer('A');
  session.record('B');
  saveAbxResume(session, protection);
  return session;
}

function readKey(): Promise<CryptoKey> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('labsound-abx-resume');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('keys');
      const query = tx.objectStore('keys').get(config.id);
      tx.oncomplete = () => { db.close(); resolve(query.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

describe('ABX tab resume', () => {
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('stores public progress and ciphertext, then restores the exact assignments and play counts', async () => {
    await start();
    const raw = storage.get(storageKey)!;
    expect(raw).not.toMatch(/xIs|XA|XB/);
    expect(JSON.parse(raw)).toMatchObject({
      v: 2, sealed: { iv: expect.any(Array), ciphertext: expect.any(Array) },
      snap: { index: 1, trials: [{ answer: 'A', playsX: 1 }, { answer: null, playsB: 1 },
        { answer: null }, { answer: null }] },
    });
    const key = await readKey();
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow(/extractable/);
    vi.resetModules();
    const { readAbxResume: restore } = await import('../../src/lib/experiments/abx-resume');
    const resumed = await restore();
    if (resumed?.status !== 'ready') throw new Error('Expected a restored session');
    expect(resumed.session.publicView()).toEqual({ state: 'ready', trialIndex: 1, n: 4 });
    expect(resumed.session.route('X')).toBe('XB');
    resumed.session.answer('B');
    resumed.session.answer('A');
    resumed.session.answer('A');
    const result = resumed.session.result();
    expect(result).toMatchObject({
      status: 'completed', correct: 3, n: 4,
      trials: [{ xIs: 'A', playsX: 1 }, { xIs: 'B', playsB: 1, playsX: 1 }, { xIs: 'B' }, { xIs: 'A' }],
    });
    expect(result.pValue).toBeCloseTo(5 / 16, 14);
  });

  it.each(['missing key', 'damaged ciphertext', 'legacy plaintext'] as const)('invalidates a resume with %s', async (cause) => {
    const session = await start();
    if (cause === 'missing key') vi.stubGlobal('indexedDB', new IDBFactory());
    if (cause === 'damaged ciphertext') {
      const raw = JSON.parse(storage.get(storageKey)!);
      raw.sealed.ciphertext[0] ^= 1;
      storage.set(storageKey, JSON.stringify(raw));
    }
    if (cause === 'legacy plaintext') storage.set(storageKey, JSON.stringify({ meta, snap: session.exportState() }));
    const failure = await readAbxResume();
    expect(failure).toMatchObject({ status: 'invalid', result: {
      status: 'invalid', invalidReason: RESUME_LOST, trials: [], n: 1, pValue: null, ci95: null,
    } });
    expect(failure).not.toHaveProperty('session');
    expect(storage.has(storageKey)).toBe(false);
  });
});
