import { IDBFactory, IDBKeyRange, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExperimentConfig } from '../../src/contracts';
import { createAbx } from '../../src/lib/experiments/abx';
import {
  acquireAbxRun, deleteAbxKey, discardAbxResume, discardAbxRun, noteAbxAnswer, pointToAbxRun, readAbxResume, sealAbxRun,
  startAbxRun, type AbxAnswer,
} from '../../src/lib/experiments/abx-resume';
import { clearResults, getAbxRun, listResults, registerAbxRun, setActiveProfile, sweepAbxRuns, updateAbxRun } from '../../src/lib/state/results';

const config: ExperimentConfig = {
  id: 'sealed-run', kind: 'abx', protocolVersion: 'labsound.abx@1', trials: 4, sourceA: 'a', sourceB: 'b',
  range: { start: 0, end: 48000, sampleRate: 48000 }, gainDecision: null, alpha: 0.05, createdAt: '2026-01-01T00:00:00.000Z',
};
const meta = { source: 'library' as const, clipId: 'clip', variantId: 'mp3-128', n: 4, checks: [true, true, true] };
const storageKey = 'labsound.abx.resume';
const storage = new Map<string, string>();
const answer = (index: number, a: 'A' | 'B' = 'A'): AbxAnswer =>
  ({ index, answer: a, playsA: 0, playsB: 0, playsX: 1, durationMs: 512 });

async function start() {
  const draws = [0.25, 0.75, 0.75, 0.25];
  const session = createAbx(config, () => draws.shift()!);
  await startAbxRun(await sealAbxRun(session, meta));
  pointToAbxRun(config.id);
}

async function keyEntry(replace?: CryptoKey | { key: CryptoKey }): Promise<any> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('labsound-abx-resume');
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('keys', replace ? 'readwrite' : 'readonly');
      const store = tx.objectStore('keys');
      const query = replace ? store.put(replace, config.id) : store.get(config.id);
      tx.oncomplete = () => { db.close(); resolve(query.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

// An actual v2 record and bare legacy key. The independently chosen X assignments spell A, B, B, A.
async function legacy(writeKey = true) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  if (writeKey) await keyEntry(key);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = new TextEncoder().encode(JSON.stringify([config, meta]));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, Uint8Array.of(0, 1, 1, 0));
  return {
    v: 2, meta, sealed: { iv: Array.from(iv), ciphertext: Array.from(new Uint8Array(ciphertext)) },
    snap: { config, index: 1, trials: [answer(0), ...[1, 2, 3].map((index) => ({
      ...answer(index), answer: null, playsX: 0, durationMs: 0,
    }))] },
  };
}

describe('ABX run and tab resume', () => {
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('leaves older runs without attribution when equipment is selected before completion', async () => {
    await start();
    setActiveProfile({ id: 'later', name: 'Later equipment', kind: 'wired', notes: '', createdAt: config.createdAt });
    try {
      await updateAbxRun(config.id, 0, true, () => ({ result: { config, status: 'invalid' } }));
      expect(await listResults()).toMatchObject([{ profile: null }]);
    } finally { setActiveProfile(null); }
  });

  it('stores only a pointer in the tab and restores exact assignments and answered play counts', async () => {
    await start();
    await updateAbxRun(config.id, 0, false, () => ({ answer: answer(0) }));
    expect(JSON.parse(storage.get(storageKey)!)).toEqual({ runId: config.id });
    const run = await getAbxRun(config.id);
    expect(JSON.stringify(run)).not.toMatch(/xIs|XA|XB/);
    expect(run).toMatchObject({
      sealed: { iv: expect.any(Array), ciphertext: expect.any(Array) }, answers: [answer(0)],
    });
    const { key } = await keyEntry();
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow(/extractable/);
    const resumed = await readAbxResume();
    if (resumed?.status !== 'ready') throw new Error('Expected a restored session');
    expect(resumed.session.publicView()).toEqual({ state: 'ready', trialIndex: 1, n: 4 });
    expect(resumed.session.route('X')).toBe('XB');
    resumed.session.answer('B');
    resumed.session.answer('A');
    resumed.session.answer('A');
    const result = resumed.session.result();
    expect(result).toMatchObject({
      status: 'completed', correct: 3, n: 4,
      trials: [{ xIs: 'A', playsX: 1, durationMs: 512 }, { xIs: 'B', playsX: 1 }, { xIs: 'B' }, { xIs: 'A' }],
    });
    expect(result.pValue).toBeCloseTo(5 / 16, 14);
  });

  it('lets only the first writer answer an index, and a stale index cannot end the run', async () => {
    await start();
    const stale = vi.fn(() => ({ answer: answer(0, 'B') }));
    expect(await Promise.all([
      updateAbxRun(config.id, 0, false, () => ({ answer: answer(0) })),
      updateAbxRun(config.id, 0, false, stale),
    ])).toEqual(['committed', 'advanced']);
    expect(stale).not.toHaveBeenCalled();
    expect(await updateAbxRun(config.id, 0, true, stale)).toBe('advanced');
    expect(await getAbxRun(config.id)).toMatchObject({ state: 'active', answers: [answer(0)] });
    const resumed = await readAbxResume();
    expect(resumed?.status === 'ready' && resumed.session.current()).toBe(1);
    expect(await listResults()).toEqual([]);
  });

  it.each(['completed', 'invalid'] as const)('rolls back both stores when a terminal %s write aborts', async (status) => {
    await start();
    for (const [i, a] of ['A', 'B', 'B'].entries()) {
      await updateAbxRun(config.id, i, false, () => ({ answer: answer(i, a === 'A' ? 'A' : 'B') }));
    }
    const final = status === 'completed';
    const result = { config, status, n: final ? 4 : 3, correct: final ? 4 : 0, pValue: final ? 1 / 16 : null };
    const update = () => ({ answer: final ? answer(3) : undefined, result });
    const put = IDBObjectStore.prototype.put;
    const hook = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      const request = put.apply(this, args);
      if (this.name === 'abxRuns') this.transaction.abort(); // result already queued in the other store
      return request;
    });
    await expect(updateAbxRun(config.id, 3, true, update)).rejects.toThrow();
    hook.mockRestore();
    expect(await getAbxRun(config.id)).toMatchObject({ state: 'active' });
    expect((await getAbxRun(config.id))!.answers).toHaveLength(3);
    expect(await listResults()).toEqual([]);

    expect(await updateAbxRun(config.id, 3, true, update)).toBe('committed');
    expect(await getAbxRun(config.id)).toMatchObject({ state: status });
    expect(await listResults()).toMatchObject([result]);
    expect(await updateAbxRun(config.id, 3, false, () => ({ answer: answer(3) }))).toBe('ended');
    expect(await readAbxResume()).toEqual({ status: 'ended' });
    expect(storage.has(storageKey)).toBe(false);
  });

  it.each(['completed', 'invalid'] as const)('a %s run keeps no fingerprints, answers or sealed assignments (H7)', async (status) => {
    await startAbxRun(await sealAbxRun(createAbx(config, () => 0.25), { ...meta, source: 'files', fileHashes: ['a'.repeat(64), 'b'.repeat(64)] }));
    for (let i = 0; i < 3; i++) await updateAbxRun(config.id, i, false, () => ({ answer: answer(i) }));
    const result = { config, status, n: 4, correct: 4, pValue: 1 / 16 };
    expect(await updateAbxRun(config.id, 3, true, () => ({ answer: answer(3), result }))).toBe('committed');
    const run = await getAbxRun(config.id);
    expect(run).toMatchObject({ state: status, sealed: null, answers: [] });
    expect(run).not.toHaveProperty('meta');
    expect(JSON.stringify(run)).not.toContain('aaaa');
    expect(await updateAbxRun(config.id, 3, false, () => ({ answer: answer(3) }))).toBe('ended');
  });

  it('reduces a finished run saved by the previous release to a tombstone on the next sweep (H7)', async () => {
    const legacy = { config, meta: { ...meta, source: 'files', fileHashes: ['a'.repeat(64), 'b'.repeat(64)] },
      sealed: { iv: [1], ciphertext: [2] }, answers: [answer(0)], state: 'starting' as const, updatedAt: Date.now() };
    expect(await registerAbxRun(legacy as any)).toBe('created');
    // Write the shape the 2026-12-09 release left behind for a finished run.
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('labsound');
      open.onsuccess = () => {
        const tx = open.result.transaction('abxRuns', 'readwrite');
        tx.objectStore('abxRuns').put({ ...legacy, state: 'completed' });
        tx.oncomplete = () => { open.result.close(); resolve(); };
        tx.onabort = () => reject(tx.error);
      };
    });
    await sweepAbxRuns(0, 'visit-1', () => false);
    const run = await getAbxRun(config.id);
    expect(run).toMatchObject({ state: 'completed', sealed: null, answers: [] });
    expect(JSON.stringify(run)).not.toContain('aaaa');
  });

  it('clears every run, finished or not, and stale writes stay ended', async () => {
    await start();
    await updateAbxRun(config.id, 0, false, () => ({ answer: answer(0) }));
    await updateAbxRun(config.id, 1, true, () => ({ result: { config, status: 'invalid' } }));
    const other = { ...config, id: 'other-run' };
    await startAbxRun(await sealAbxRun(createAbx(other, () => 0.25), meta));
    await updateAbxRun(other.id, 0, false, () => ({ answer: answer(0) }));
    expect((await clearResults()).sort()).toEqual([config.id, other.id].sort());
    expect(await listResults()).toEqual([]);
    expect(await getAbxRun(config.id)).toBeUndefined();
    expect(await getAbxRun(other.id)).toBeUndefined(); // unfinished answers, hashes and sealed data go too
    expect(await readAbxResume()).toEqual({ status: 'ended' });
    const replay = vi.fn(() => ({ answer: answer(1) }));
    expect(await updateAbxRun(config.id, 1, false, replay)).toBe('ended');
    expect(await updateAbxRun(other.id, 1, false, replay)).toBe('ended');
    expect(replay).not.toHaveBeenCalled();
  });

  it('drops only the pointer; expiry needs two distinct visits strictly beyond the cutoff', async () => {
    await start();
    discardAbxResume(config.id);
    expect(storage.has(storageKey)).toBe(false);
    expect(await keyEntry()).toHaveProperty('key');
    expect((await readAbxResume())?.status).toBe('ready'); // another tab can discover a library run
    const { updatedAt } = (await getAbxRun(config.id))!;
    const unprotected = () => false;
    await sweepAbxRuns(updatedAt, 'boundary', unprotected);
    expect(await getAbxRun(config.id)).not.toHaveProperty('expiryVisit');
    await sweepAbxRuns(updatedAt + 1, 'first', unprotected);
    await sweepAbxRuns(updatedAt + 1, 'first', unprotected);
    expect(await getAbxRun(config.id)).toMatchObject({ expiryVisit: 'first' });
    await sweepAbxRuns(updatedAt + 1, 'second', unprotected);
    expect(await getAbxRun(config.id)).toBeUndefined();
    expect(await readAbxResume()).toEqual({ status: 'ended' });
  });

  it('protects a future timestamp and resets any expiry observation after a backward clock step', async () => {
    await start();
    const { updatedAt } = (await getAbxRun(config.id))!;
    const unprotected = () => false;
    await sweepAbxRuns(updatedAt + 1, 'first', unprotected);
    await sweepAbxRuns(updatedAt - 1, 'backward', unprotected);
    expect(await getAbxRun(config.id)).not.toHaveProperty('expiryVisit');
    vi.spyOn(Date, 'now').mockReturnValue(updatedAt - 10_000);
    await updateAbxRun(config.id, 0, false, () => ({ answer: answer(0) }));
    expect(await getAbxRun(config.id)).toMatchObject({ updatedAt });
    await sweepAbxRuns(updatedAt + 1, 'next-forward', unprotected);
    expect(await getAbxRun(config.id)).toMatchObject({ expiryVisit: 'next-forward' });
  });

  it('protects a locally owned or answered run even after another visit marks it old', async () => {
    const first = Date.UTC(2026, 0, 1);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(first);
    await start();
    // Let the background Begin sweep finish before simulating a later visit.
    expect((await readAbxResume())?.status).toBe('ready');
    const later = first + 49 * 3600 * 1000;
    clock.mockReturnValue(later);
    const release = await acquireAbxRun(config.id);
    expect(release).not.toBeNull();
    const unprotected = () => false;
    await sweepAbxRuns(later, 'other', unprotected);
    expect((await readAbxResume())?.status).toBe('ready');
    release!();
    await updateAbxRun(config.id, 0, false, () => ({ answer: answer(0) }));
    noteAbxAnswer(config.id);
    // Within 48 hours of its last answer, this tab's marker keeps the run even though another visit sees it as old.
    clock.mockReturnValue(later + 47 * 3600 * 1000);
    await sweepAbxRuns(Date.now(), 'other', unprotected);
    expect((await readAbxResume())?.status).toBe('ready');
    expect(await keyEntry()).toHaveProperty('key');
  });

  it('an answer in this tab protects a run for 48 hours, not forever (Astra 6.3 audit M1)', async () => {
    const first = Date.UTC(2026, 0, 1);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(first);
    await start();
    await updateAbxRun(config.id, 0, false, () => ({ answer: answer(0) }));
    noteAbxAnswer(config.id);
    const later = first + 72 * 3600 * 1000;
    clock.mockReturnValue(later);
    await sweepAbxRuns(later - 48 * 3600 * 1000, 'visit-a', () => false);
    await sweepAbxRuns(later - 48 * 3600 * 1000, 'visit-b', () => false);
    expect(await getAbxRun(config.id)).toBeUndefined();
  });

  it('discarding a run deletes its record and key at once (Astra 6.3 audit M1)', async () => {
    await start();
    await updateAbxRun(config.id, 0, false, () => ({ answer: answer(0) }));
    await discardAbxRun(config.id);
    expect(await getAbxRun(config.id)).toBeUndefined();
    expect(await keyEntry()).toBeUndefined();
    expect(storage.has(storageKey)).toBe(false);
  });

  it('retries orphan key cleanup after one aborted deletion', async () => {
    const initial = Date.UTC(2026, 0, 1);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(initial);
    await start();
    expect((await readAbxResume())?.status).toBe('ready');
    clock.mockReturnValue(initial + 49 * 3600 * 1000);
    await sweepAbxRuns(initial + 1, 'prior-visit', () => false);
    const original = IDBObjectStore.prototype.delete;
    let aborted = false;
    vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (this: IDBObjectStore, key) {
      const request = original.call(this, key);
      if (this.name === 'keys' && !aborted) {
        aborted = true;
        request.addEventListener('success', () => this.transaction.abort());
      }
      return request;
    });
    expect(await readAbxResume()).toEqual({ status: 'ended' });
    expect(aborted).toBe(true);
    expect(await getAbxRun(config.id)).toBeUndefined();
    expect(await keyEntry()).toHaveProperty('key');
    expect(await readAbxResume()).toBeNull();
    expect(await keyEntry()).toBeUndefined();
  });

  it('keeps a key during Begin while the run is reserved but still undiscoverable', async () => {
    const { run, key } = await sealAbxRun(createAbx(config, () => 0.25), meta);
    await registerAbxRun(run);
    await keyEntry({ key });
    expect(await readAbxResume()).toBeNull();
    expect(await getAbxRun(config.id)).toMatchObject({ state: 'starting' });
    expect(await keyEntry()).toHaveProperty('key');
  });

  it.each(['v2', 'legacy plaintext', 'extra pointer fields', 'invalid JSON'])('discards %s without producing history', async (format) => {
    const old = await legacy();
    const raw = format === 'invalid JSON' ? '{' : JSON.stringify(
      format === 'extra pointer fields' ? { runId: config.id, ...old } :
      format === 'legacy plaintext' ? { ...old, v: 1, sealed: null } : old,
    );
    storage.set(storageKey, raw);
    expect(await readAbxResume()).toBeNull();
    expect(await getAbxRun(config.id)).toBeUndefined();
    expect(await listResults()).toEqual([]);
    expect(storage.has(storageKey)).toBe(false);
    if (format !== 'invalid JSON') expect(await keyEntry()).toBeUndefined();
  });

  it('discards a stale v2 copy and preserves the authoritative run and its key', async () => {
    const old = await legacy(false);
    await start();
    await updateAbxRun(config.id, 0, false, () => ({ answer: answer(0) }));
    await updateAbxRun(config.id, 1, false, () => ({ answer: answer(1, 'B') }));
    const before = await getAbxRun(config.id);
    storage.set(storageKey, JSON.stringify(old));
    expect(await readAbxResume()).toBeNull();
    expect(storage.has(storageKey)).toBe(false);
    expect(await getAbxRun(config.id)).toEqual(before);
    expect(await keyEntry()).toHaveProperty('key');
    expect(await listResults()).toEqual([]);
    pointToAbxRun(config.id);
    const resumed = await readAbxResume();
    expect(resumed?.status === 'ready' && resumed.session.current()).toBe(2);
  });

  it('records a missing key for an authoritative run as a lost resume', async () => {
    await start();
    await updateAbxRun(config.id, 0, false, () => ({ answer: answer(0) }));
    await deleteAbxKey(config.id);
    const invalid = { status: 'invalid', invalidReason: 'reasonResumeLost', trials: [], n: 1, pValue: null, ci95: null };
    expect(await readAbxResume()).toMatchObject({ status: 'invalid', result: invalid });
    expect(await listResults()).toMatchObject([invalid]);
    expect(storage.has(storageKey)).toBe(false);
  });
});
