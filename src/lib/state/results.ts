/**
 * Local results store (IndexedDB, versioned schema). Nothing leaves the device.
 * Export/import/delete are explicit user actions (My Results).
 */
import type { AbxRun, AbxAnswer } from '../experiments/abx-resume';

export const RESULTS_SCHEMA = 1;          // record/export format version
export const DB_VERSION = 3;              // v1: results · v2: + profiles · v3: + abxRuns
const DB = 'labsound', STORE = 'results', PROFILES = 'profiles', RUNS = 'abxRuns';
type ResultRow = { config: { id: string }; status?: string; profile?: unknown };

export type ProfileKind = 'laptop' | 'wired' | 'usb-dac' | 'bluetooth' | 'monitors' | 'other';
export interface Profile { id: string; name: string; kind: ProfileKind; notes: string; createdAt: string }

type DatabaseNotice = 'E_DB_BLOCKED' | 'E_DB_RELOAD';
const versionChanges = new EventTarget();

export class ResultsDatabaseError extends Error {
  constructor(readonly code: DatabaseNotice) { super(code); }
}

export function onResultsVersionChange(listener: () => void): () => void {
  versionChanges.addEventListener('versionchange', listener);
  return () => versionChanges.removeEventListener('versionchange', listener);
}

export function openLocalDatabase(name: string, version: number, upgrade: (db: IDBDatabase) => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version);
    let blocked = false;
    req.onupgradeneeded = () => upgrade(req.result);
    req.onblocked = () => {
      blocked = true;
      reject(new ResultsDatabaseError('E_DB_BLOCKED'));
    };
    req.onsuccess = () => {
      const db = req.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => {
        db.close();
        versionChanges.dispatchEvent(new Event('versionchange'));
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error?.name === 'VersionError' ? new ResultsDatabaseError('E_DB_RELOAD') : req.error);
  });
}

function open(): Promise<IDBDatabase> {
  return openLocalDatabase(DB, DB_VERSION, (db) => {
    // Database upgrades are additive to preserve existing history and profiles.
    if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    if (!db.objectStoreNames.contains(PROFILES)) db.createObjectStore(PROFILES, { keyPath: 'id' });
    if (!db.objectStoreNames.contains(RUNS)) {
      const runs = db.createObjectStore(RUNS, { keyPath: 'config.id' });
      runs.createIndex('stateTime', ['state', 'updatedAt']);
      runs.createIndex('sourceStateTime', ['meta.source', 'state', 'updatedAt']);
    }
  });
}

function putResult(store: IDBObjectStore, r: ResultRow) {
  const profile = r.profile === undefined ? activeProfileSnapshot() : r.profile;
  store.put({ schema: RESULTS_SCHEMA, savedAt: new Date().toISOString(), profile, ...r, id: r.config.id });
}

/**
 * Returns false if this ID already has a terminal result. Rejects when the browser refuses storage, so the
 * caller can tell the visitor the result was not kept (Astra 6.3 audit M5).
 */
export async function saveResult<R extends ResultRow>(r: R): Promise<boolean> {
  {
    const db = await open();
    try {
      return await new Promise<boolean>((res, rej) => {
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        let accepted = false;
        const existing = store.get(r.config.id);
        existing.onsuccess = () => {
          if (existing.result?.status === 'completed' || existing.result?.status === 'invalid') return;
          putResult(store, r);
          accepted = true;
        };
        tx.oncomplete = () => res(accepted); tx.onabort = () => rej(tx.error);
      });
    } finally { db.close(); }
  }
}

export async function listResults(): Promise<any[]> {
  const rows = await tx<any[]>(STORE, 'readonly', (store) => store.getAll());
  return (rows ?? []).sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
}

export function clearResults(): Promise<string[]> {
  return write([STORE, RUNS], (tx, done) => {
    tx.objectStore(STORE).clear();
    const removed: string[] = [];
    const runs = tx.objectStore(RUNS);
    const request = runs.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) { done(removed); return; }
      // Every run goes, finished or not: an unfinished run holds answers, file hashes and sealed
      // assignments. Run IDs are never reused, so a tab still showing a deleted run ends it on its
      // next answer; a key written by a Begin in flight is removed by the orphan sweep.
      removed.push(String(cursor.primaryKey));
      cursor.delete();
      cursor.continue();
    };
  });
}

async function write<T>(stores: string[], work: (tx: IDBTransaction, done: (value: T) => void) => void): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite', { durability: 'strict' });
      let outcome: T;
      tx.oncomplete = () => resolve(outcome);
      tx.onabort = () => reject(tx.error ?? new Error('Results transaction aborted'));
      work(tx, (value) => { outcome = value; });
    });
  } finally { db.close(); }
}

/** Reserve a new ID before writing its key in the separate key database. */
export function registerAbxRun(run: AbxRun): Promise<'created' | 'exists' | 'ended'> {
  return write([RUNS, STORE], (tx, done) => {
    const runs = tx.objectStore(RUNS), results = tx.objectStore(STORE);
    const id = run.config.id;
    const current = runs.get(id);
    current.onsuccess = () => {
      if (current.result) { done('exists'); return; }
      const history = results.get(id);
      history.onsuccess = () => {
        if (history.result?.status === 'completed' || history.result?.status === 'invalid') { done('ended'); return; }
        runs.add({ ...run, state: 'starting' });
        done('created');
      };
    };
  });
}

export function activateAbxRun(id: string): Promise<boolean> {
  return write([RUNS], (tx, done) => {
    const runs = tx.objectStore(RUNS);
    const request = runs.get(id);
    request.onsuccess = () => {
      const run: AbxRun | undefined = request.result;
      if (run?.state !== 'starting') { done(false); return; }
      run.state = 'active';
      run.updatedAt = Math.max(run.updatedAt, Date.now());
      delete run.expiryVisit;
      runs.put(run);
      done(true);
    };
  });
}

export async function getAbxRun(id: string): Promise<AbxRun | undefined> {
  return tx<AbxRun>(RUNS, 'readonly', (store) => store.get(id));
}

export async function latestLibraryAbxRun(): Promise<AbxRun | undefined> {
  const range = IDBKeyRange.bound(['library', 'active', 0], ['library', 'active', Number.MAX_VALUE]);
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction(RUNS).objectStore(RUNS).index('sourceStateTime').openCursor(range, 'prev');
      req.onsuccess = () => resolve(req.result?.value);
      req.onerror = () => reject(req.error);
    });
  } finally { db.close(); }
}

type RunUpdate = { answer?: AbxAnswer; result?: ResultRow & { status: 'completed' | 'invalid' } };
export type AbxUpdateStatus = 'committed' | 'advanced' | 'ended' | 'cancelled';

/** Check the index inside the write transaction. A last answer and its result commit together. */
export function updateAbxRun(id: string, expectedIndex: number, terminal: boolean, change: () => RunUpdate | null): Promise<AbxUpdateStatus> {
  return write(terminal ? [RUNS, STORE] : [RUNS], (tx, done) => {
    const runs = tx.objectStore(RUNS);
    const request = runs.get(id);
    request.onsuccess = () => {
      const run: AbxRun | undefined = request.result;
      if (!run || run.state !== 'active') { done('ended'); return; }
      if (run.answers.length !== expectedIndex) { done('advanced'); return; }
      const update = change();
      if (!update) { done('cancelled'); return; }
      if (update.answer) run.answers.push(update.answer);
      if (update.result) {
        putResult(tx.objectStore(STORE), update.result);
        // The result now lives in history. Keep only a tombstone so a stale tab sees the run ended:
        // file fingerprints, answers and sealed assignments go in the same transaction (Astra 6.3 audit H7).
        runs.put(runTombstone(run, update.result.status));
        done('committed');
        return;
      }
      run.updatedAt = Math.max(run.updatedAt, Date.now());
      delete run.expiryVisit;
      runs.put(run);
      done('committed');
    };
  });
}

/** What a finished or invalid run keeps: its id and protocol settings, nothing personal. */
function runTombstone(run: AbxRun, state: 'completed' | 'invalid'): AbxRun {
  return { config: run.config, sealed: null, answers: [], state, updatedAt: Math.max(run.updatedAt, Date.now()) };
}

export function sweepAbxRuns(cutoff: number, visit: string, protectedHere: (id: string) => boolean): Promise<void> {
  return write([RUNS], (tx, done) => {
    const request = tx.objectStore(RUNS).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) { done(undefined); return; }
      const run: AbxRun = cursor.value;
      if ((run.state === 'completed' || run.state === 'invalid') && (run.meta || run.sealed || run.answers.length || run.expiryVisit)) {
        // Finished runs saved by the 2026-12-09 release kept fingerprints and answers; reduce them to tombstones.
        cursor.update(runTombstone(run, run.state));
      } else if (run.state === 'active' || run.state === 'starting') {
        if (run.updatedAt < cutoff && !protectedHere(run.config.id)) {
          // A changed wall clock can make a fresh run look old during one visit.
          if (run.expiryVisit === undefined) {
            run.expiryVisit = visit;
            cursor.update(run);
          } else if (run.expiryVisit !== visit) {
            cursor.delete();
          }
        } else if (run.expiryVisit !== undefined) {
          delete run.expiryVisit;
          cursor.update(run);
        }
      }
      cursor.continue();
    };
  });
}

/** Delete an unfinished run (the visitor discarded it). A finished run is left alone: it is already a tombstone. */
export function deleteUnfinishedAbxRun(id: string): Promise<boolean> {
  return write([RUNS], (tx, done) => {
    const runs = tx.objectStore(RUNS);
    const request = runs.get(id);
    request.onsuccess = () => {
      const run: AbxRun | undefined = request.result;
      const unfinished = run?.state === 'active' || run?.state === 'starting';
      if (unfinished) runs.delete(id);
      done(unfinished);
    };
  });
}

/** Withdraw a Begin that lost its listening conditions before it became a trial. */
export function withdrawAbxRun(id: string): Promise<boolean> {
  return write([RUNS], (tx, done) => {
    const runs = tx.objectStore(RUNS);
    const request = runs.get(id);
    request.onsuccess = () => {
      const run: AbxRun | undefined = request.result;
      const untouched = run?.state === 'starting' || (run?.state === 'active' && run.answers.length === 0);
      if (untouched) runs.delete(id);
      done(untouched);
    };
  });
}

/** Validate and import an export file. Rejects anything not matching schema v1 (no silent merge of foreign data). */
export function parseImport(text: string): any[] | null {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || typeof data !== 'object' || (data as any).format !== 'labsound.results' || (data as any).schema !== RESULTS_SCHEMA || !Array.isArray((data as any).results)) return null;
  const ok = (r: any) => r && typeof r === 'object' && typeof r.id === 'string' && r.id.length < 100 && r.config && typeof r.config.id === 'string'
    && ['completed', 'incomplete', 'invalid'].includes(r.status) && Number.isInteger(r.n) && r.n >= 0 && r.n <= 1000
    && Number.isInteger(r.correct) && r.correct >= 0 && r.correct <= r.n && (r.pValue === null || (typeof r.pValue === 'number' && r.pValue >= 0 && r.pValue <= 1));
  const rs = (data as any).results;
  if (rs.length > 10000 || !rs.every(ok)) return null;
  // keep only known fields as plain data (metadata is never rendered as HTML)
  return rs.map((r: any) => JSON.parse(JSON.stringify(r)));
}

export async function importResults(rs: ResultRow[]): Promise<{ written: number; skipped: number }> {
  const written = await write<number>([RUNS, STORE], (tx, done) => {
    const runs = tx.objectStore(RUNS), results = tx.objectStore(STORE);
    let count = 0;
    function next(i: number) {
      if (i === rs.length) { done(count); return; }
      const r = rs[i];
      const run = runs.get(r.config.id);
      run.onsuccess = () => {
        if (run.result?.state === 'active' || run.result?.state === 'starting') { next(i + 1); return; }
        const existing = results.get(r.config.id);
        existing.onsuccess = () => {
          if (existing.result?.status !== 'completed' && (existing.result?.status !== 'invalid' || r.status === 'completed')) {
            putResult(results, r);
            count++;
          }
          next(i + 1);
        };
      };
    }
    next(0);
  });
  return { written, skipped: rs.length - written };
}

export function exportPayload(rs: any[], profiles: Profile[] = []) {
  return JSON.stringify({ format: 'labsound.results', schema: RESULTS_SCHEMA, exportedAt: new Date().toISOString(), profiles, results: rs }, null, 2);
}
export async function exportStoredResults(): Promise<string> {
  const [rows, profiles] = await Promise.all([listResults(), listProfiles()]);
  return exportPayload(rows, profiles);
}

/** Profiles contained in an export (validated; invalid entries reject the whole file). */
export function parseImportProfiles(text: string): Profile[] | null {
  try { const d = JSON.parse(text); const ps = d.profiles ?? []; return Array.isArray(ps) && ps.length <= 100 && ps.every(validProfile) ? ps : null; } catch { return null; }
}

/* ---------------- Equipment profiles ---------------- */
const ACTIVE_KEY = 'labsound.profile.active';
let activeCache: { id: string; name: string; kind: ProfileKind } | null = null;

function activeProfileSnapshot() {
  if (activeCache) return activeCache;
  try { const raw = localStorage.getItem(ACTIVE_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
export function getActiveProfile(): { id: string; name: string; kind: ProfileKind } | null { return activeProfileSnapshot(); }
export function setActiveProfile(p: Profile | null) {
  activeCache = p ? { id: p.id, name: p.name, kind: p.kind } : null;
  try { if (p) localStorage.setItem(ACTIVE_KEY, JSON.stringify(activeCache)); else localStorage.removeItem(ACTIVE_KEY); } catch { /* ignore */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('labsound:profile'));
}
async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((res, rej) => {
      const t = db.transaction(store, mode); const r = fn(t.objectStore(store));
      t.oncomplete = () => res(r ? r.result : undefined);
      t.onabort = () => rej(t.error);
    });
  } finally { db.close(); }
}
export async function listProfiles(): Promise<Profile[]> {
  const profiles = await tx<Profile[]>(PROFILES, 'readonly', (store) => store.getAll());
  return (profiles ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
export async function saveProfile(p: Omit<Profile, 'id' | 'createdAt'> & { id?: string; createdAt?: string }): Promise<Profile> {
  const full: Profile = { id: p.id ?? crypto.randomUUID(), createdAt: p.createdAt ?? new Date().toISOString(), name: p.name.slice(0, 80), kind: p.kind, notes: (p.notes ?? '').slice(0, 500) };
  await tx(PROFILES, 'readwrite', (s) => { s.put(full); });
  return full;
}
export async function deleteProfile(id: string): Promise<void> {
  await tx(PROFILES, 'readwrite', (s) => { s.delete(id); });
  if (getActiveProfile()?.id === id) setActiveProfile(null);
}
const KINDS: ProfileKind[] = ['laptop', 'wired', 'usb-dac', 'bluetooth', 'monitors', 'other'];
export function validProfile(p: any): p is Profile {
  return p && typeof p.id === 'string' && p.id.length < 100 && typeof p.name === 'string' && p.name.length <= 80 && KINDS.includes(p.kind) && typeof p.notes === 'string' && p.notes.length <= 500 && typeof p.createdAt === 'string';
}
