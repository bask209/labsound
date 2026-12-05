import type { ExperimentConfig, ExperimentResult, Trial } from '../../contracts';
import { restoreAbx, type AbxSession } from './abx';

const RESUME_KEY = 'labsound.abx.resume';
/** Furthest answered index per run, mirrored synchronously in origin-wide localStorage: the IndexedDB progress
 *  write is async and a navigation right after an answer can abort it, letting an older copy resume (Opus, A12). */
const PROGRESS_PREFIX = 'labsound.abx.progress.';
function mirroredProgress(id: string): number {
  try { const v = Number(localStorage.getItem(PROGRESS_PREFIX + id)); return Number.isSafeInteger(v) && v > 0 ? v : 0; } catch { return 0; }
}
function mirrorProgress(id: string, index: number): void {
  try { if (index > mirroredProgress(id)) localStorage.setItem(PROGRESS_PREFIX + id, String(index)); } catch { /* storage unavailable */ }
}
function dropProgress(id: string): void {
  try { localStorage.removeItem(PROGRESS_PREFIX + id); } catch { /* storage unavailable */ }
}
const KEY_DB = 'labsound-abx-resume';
const KEY_STORE = 'keys';
export const RESUME_LOST = 'reasonResumeLost';
const RESUME_CONFLICT = 'reasonResumeConflict';

function runLockName(id: string): string { return `labsound-abx-run:${id}`; }

/** The returned function releases ownership. Older browsers can still use the local run. */
export function acquireAbxRun(id: string): Promise<(() => void) | null> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return Promise.resolve(() => {});
  return new Promise((resolve) => {
    void locks.request(runLockName(id), { ifAvailable: true }, (lock) => {
      if (!lock) { resolve(null); return; }
      return new Promise<void>((release) => resolve(release));
    }).catch(() => resolve(null));
  });
}

export interface ResumeMeta {
  source: 'library' | 'files';
  clipId: string;
  variantId: string;
  n: number;
  checks: boolean[];
  fileHashes?: [string, string];
  /** Listening conditions at consent (A9): LabSound's digital gain and the output channels the browser reported. */
  volumeDb?: number;
  outChannels?: number;
}

interface SealedAssignments { iv: number[]; ciphertext: number[] }
export interface ResumeProtection { meta: ResumeMeta; sealed: SealedAssignments | null }
interface ResumeSnapshot {
  config: ExperimentConfig;
  index: number;
  trials: Omit<Trial, 'xIs'>[];
}
interface StoredResume extends ResumeProtection { v: 2; snap: ResumeSnapshot }

export type AbxResume =
  | { status: 'ready'; session: AbxSession; protection: ResumeProtection }
  | { status: 'ended' }
  | { status: 'invalid'; result: ExperimentResult | null; meta?: ResumeMeta };

async function keyTransaction<T>(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(KEY_DB, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(KEY_STORE); };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(KEY_STORE, mode);
      const query = request(tx.objectStore(KEY_STORE));
      tx.oncomplete = () => resolve(query.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function associatedData(config: ExperimentConfig, meta: ResumeMeta) {
  return new TextEncoder().encode(JSON.stringify([config, meta]));
}

/** Seal once so updated progress can be saved synchronously during pagehide. */
export async function protectAbxResume(session: AbxSession, meta: ResumeMeta): Promise<ResumeProtection> {
  const { config, trials } = session.exportState();
  try {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const choices = Uint8Array.from(trials, ({ xIs }) => Number(xIs === 'B'));
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: associatedData(config, meta) }, key, choices);
    await keyTransaction('readwrite', (store) => store.add({ key, at: Date.now(), progress: 0 } satisfies StoredKey, config.id));
    void sweepAbxKeys();
    return { meta, sealed: { iv: Array.from(iv), ciphertext: Array.from(new Uint8Array(ciphertext)) } };
  } catch {
    return { meta, sealed: null };
  }
}

/** Keys live in origin-wide IndexedDB, but resume records in per-tab sessionStorage, which a tab opened from this
 *  one inherits. Abandoning a record therefore never deletes its key (it may still be another tab's run, A11);
 *  terminal runs leave a tombstone for copies of the session record. */
interface StoredKey { key: CryptoKey; at: number; progress?: number }
interface EndedKey { ended: true; at: number }
type KeyEntry = StoredKey | EndedKey | CryptoKey | undefined;
const KEY_MAX_AGE_MS = 48 * 3600 * 1000;

function expired(entry: KeyEntry, now: number): boolean {
  return !!entry && (!('at' in entry) || now - entry.at > KEY_MAX_AGE_MS);
}

async function sweepAbxKeys(now = Date.now()): Promise<void> {
  try {
    const locks = globalThis.navigator?.locks;
    const held = new Set((await locks?.query?.())?.held?.map(({ name }) => name));
    const candidates: string[] = [];
    await keyTransaction('readonly', (store) => {
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const id = String(cursor.key);
        if (!held.has(runLockName(id)) && expired(cursor.value, now)) candidates.push(id);
        cursor.continue();
      };
      return req;
    });
    for (const id of candidates) {
      // A tab can acquire the lock or refresh the entry after the scan.
      const release = await acquireAbxRun(id);
      if (!release) continue;
      try {
        await keyTransaction('readwrite', (store) => {
          const get: IDBRequest<KeyEntry> = store.get(id);
          get.onsuccess = () => { if (expired(get.result, now)) { store.delete(id); dropProgress(id); } };
          return get;
        });
      } finally { release(); }
    }
  } catch { /* storage unavailable */ }
}

/** Claim the terminal transition in one transaction, including on browsers without Web Locks. */
export async function retireAbxKey(id: string): Promise<boolean> {
  let first = false;
  try {
    await keyTransaction('readwrite', (store) => {
      const get: IDBRequest<KeyEntry> = store.get(id);
      get.onsuccess = () => {
        if (get.result && 'ended' in get.result) return;
        store.put({ ended: true, at: Date.now() } satisfies EndedKey, id);
        first = true;
        dropProgress(id);
      };
      return get;
    });
    return first;
  } catch { return true; /* storage unavailable: allow local export */ }
}

export async function saveAbxResume(session: AbxSession, protection: ResumeProtection): Promise<void> {
  if (session.state !== 'ready' && session.state !== 'trial') return;
  const { config, index, trials } = session.exportState();
  const stored: StoredResume = {
    v: 2, ...protection, snap: { config, index, trials: trials.map(({ xIs: _hidden, ...progress }) => progress) },
  };
  try { sessionStorage.setItem(RESUME_KEY, JSON.stringify(stored)); } catch { return; }
  if (!protection.sealed) return;
  mirrorProgress(config.id, index);
  try {
    await keyTransaction('readwrite', (store) => {
      const get: IDBRequest<KeyEntry> = store.get(config.id);
      get.onsuccess = () => {
        const entry = get.result;
        if (entry && 'key' in entry) {
          store.put({ key: entry.key, at: Math.max(entry.at, Date.now()), progress: Math.max(entry.progress ?? 0, index) }, config.id);
        }
      };
      return get;
    });
  } catch { /* storage unavailable */ }
}

function removeResume(raw: string): void {
  try {
    if (sessionStorage.getItem(RESUME_KEY) !== raw) return;
    sessionStorage.removeItem(RESUME_KEY);
  } catch { /* storage unavailable */ }
}

/** Drop this tab's record, optionally only if it still refers to the given run. */
export function discardAbxResume(id?: string): void {
  try {
    const raw = sessionStorage.getItem(RESUME_KEY);
    if (raw && (id === undefined || JSON.parse(raw)?.snap?.config?.id === id)) removeResume(raw);
  } catch { /* storage unavailable */ }
}

function validProgress(snap: ResumeSnapshot): boolean {
  const { index, trials } = snap;
  return Number.isSafeInteger(index) && index >= 0 && index < snap.config.trials &&
    Array.isArray(trials) && trials.length === snap.config.trials && trials.every((trial, i) =>
      trial?.index === i && (i < index ? trial.answer === 'A' || trial.answer === 'B' : trial.answer === null) &&
      [trial.playsA, trial.playsB, trial.playsX].every((n) => Number.isSafeInteger(n) && n >= 0) &&
      Number.isFinite(trial.durationMs) && trial.durationMs >= 0);
}

function validBytes(bytes: unknown, length: number): bytes is number[] {
  return Array.isArray(bytes) && bytes.length === length && bytes.every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
}

function validMeta(meta: ResumeMeta | undefined, config: ExperimentConfig | undefined): meta is ResumeMeta {
  return !!meta && (meta.source === 'library' || meta.source === 'files') &&
    typeof meta.clipId === 'string' && typeof meta.variantId === 'string' && meta.n === config?.trials &&
    Array.isArray(meta.checks) && meta.checks.length === 3 && meta.checks.every((check) => typeof check === 'boolean') &&
    (meta.volumeDb === undefined || Number.isFinite(meta.volumeDb)) &&
    (meta.outChannels === undefined || (Number.isSafeInteger(meta.outChannels) && meta.outChannels >= 0));
}

/** Upgrade only after authentication, and preserve a concurrent progress or terminal write. */
async function upgradeKey(id: string, progress: number): Promise<KeyEntry> {
  return keyTransaction('readwrite', (store) => {
    const get: IDBRequest<KeyEntry> = store.get(id);
    get.onsuccess = () => {
      const entry = get.result;
      if (!entry || 'ended' in entry || ('key' in entry && entry.progress !== undefined)) return;
      const key = 'key' in entry ? entry.key : entry;
      store.put({ key, at: Date.now(), progress } satisfies StoredKey, id);
    };
    return get;
  });
}

export async function readAbxResume(): Promise<AbxResume | null> {
  let raw: string | null;
  try { raw = sessionStorage.getItem(RESUME_KEY); } catch { return null; }
  if (raw === null) return null;
  let stored: StoredResume | null = null;
  try { stored = JSON.parse(raw); } catch { /* handled as an invalid resume below */ }
  const snap = stored?.snap;
  const config = snap?.config;
  const id = typeof config?.id === 'string' ? config.id : undefined;
  const meta = validMeta(stored?.meta, config) ? stored?.meta : undefined;
  let reason = RESUME_LOST;
  try {
    let entry = id ? await keyTransaction<KeyEntry>('readonly', (store) => store.get(id)) : undefined;
    if (entry && 'ended' in entry) {
      removeResume(raw);
      return { status: 'ended' };
    }
    const sealed = stored?.sealed;
    if (stored?.v !== 2 || !snap || !id || !meta || !sealed || !validProgress(snap) ||
        !validBytes(sealed.iv, 12) || !validBytes(sealed.ciphertext, snap.config.trials + 16)) {
      throw new Error(RESUME_LOST);
    }
    const key = entry && 'key' in entry ? entry.key : entry;
    if (!key) throw new Error(RESUME_LOST);
    const { iv, ciphertext } = sealed;
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(iv),
      additionalData: associatedData(snap.config, meta) }, key, Uint8Array.from(ciphertext));
    const choices = new Uint8Array(plaintext);
    if (choices.length !== snap.trials.length || choices.some((value) => value > 1)) throw new Error(RESUME_LOST);
    if (entry && (!('key' in entry) || entry.progress === undefined)) {
      entry = await upgradeKey(id, snap.index);
      if (!entry) throw new Error(RESUME_LOST);
      if ('ended' in entry) {
        removeResume(raw);
        return { status: 'ended' };
      }
    }
    if (entry && 'key' in entry && snap.index < Math.max(entry.progress ?? 0, mirroredProgress(id))) {
      reason = RESUME_CONFLICT;
      throw new Error(reason);
    }
    const trials: Trial[] = snap.trials.map((trial, i) => ({ ...trial, xIs: choices[i] === 0 ? 'A' : 'B' }));
    const session = restoreAbx({ v: 1, config: snap.config, index: snap.index, state: 'ready', trials });
    return { status: 'ready', session, protection: { meta, sealed } };
  } catch {
    const n = snap && Number.isSafeInteger(snap.index) && snap.index >= 0 ? snap.index : 0;
    const result: ExperimentResult | null = id && config?.kind === 'abx' ? {
      config, status: 'invalid', invalidReason: reason, trials: [], correct: 0, n, pValue: null, ci95: null,
    } : null;
    if (!result) removeResume(raw);
    return { status: 'invalid', result, meta };
  }
}
