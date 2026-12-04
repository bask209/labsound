import type { ExperimentConfig, ExperimentResult, Trial } from '../../contracts';
import { restoreAbx, type AbxSession } from './abx';

const RESUME_KEY = 'labsound.abx.resume';
const KEY_DB = 'labsound-abx-resume';
const KEY_STORE = 'keys';
export const RESUME_LOST = 'reasonResumeLost';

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
    await keyTransaction('readwrite', (store) => store.add({ key, at: Date.now() } satisfies StoredKey, config.id));
    void sweepAbxKeys();
    return { meta, sealed: { iv: Array.from(iv), ciphertext: Array.from(new Uint8Array(ciphertext)) } };
  } catch {
    return { meta, sealed: null };
  }
}

/** Keys live in origin-wide IndexedDB, but resume records in per-tab sessionStorage, which a tab opened from this
 *  one inherits. Abandoning a record therefore never deletes its key (it may still be another tab's run, A11);
 *  keys are deleted when their own run ends, and abandoned ones are swept once they are older than any session. */
interface StoredKey { key: CryptoKey; at: number }
const KEY_MAX_AGE_MS = 48 * 3600 * 1000;
function keyOf(value: unknown): CryptoKey | undefined {
  if (value && typeof value === 'object' && 'key' in value) return (value as StoredKey).key;
  return value instanceof CryptoKey ? value : undefined;
}
async function sweepAbxKeys(now = Date.now()): Promise<void> {
  try {
    await keyTransaction('readwrite', (store) => {
      const req = store.openCursor();
      req.onsuccess = () => {
        const c = req.result; if (!c) return;
        const at = (c.value as Partial<StoredKey>)?.at;
        if (typeof at !== 'number' || now - at > KEY_MAX_AGE_MS) c.delete();
        c.continue();
      };
      return req;
    });
  } catch { /* storage unavailable */ }
}

/** Retire the key of a run that never started (its mount went away while it was being sealed). */
export function retireAbxKey(id: string): void {
  void keyTransaction('readwrite', (store) => store.delete(id)).catch(() => {});
}

export function saveAbxResume(session: AbxSession, protection: ResumeProtection): void {
  if (session.state !== 'ready' && session.state !== 'trial') return;
  const { config, index, trials } = session.exportState();
  const stored: StoredResume = {
    v: 2, ...protection, snap: { config, index, trials: trials.map(({ xIs: _hidden, ...progress }) => progress) },
  };
  try { sessionStorage.setItem(RESUME_KEY, JSON.stringify(stored)); } catch { /* storage unavailable */ }
}

function removeResume(raw: string, keyId?: string): void {
  try {
    if (sessionStorage.getItem(RESUME_KEY) !== raw) return;
    sessionStorage.removeItem(RESUME_KEY);
  } catch { /* storage unavailable */ }
  if (keyId) void keyTransaction('readwrite', (store) => store.delete(keyId)).catch(() => {});
}

/** Drop this tab's resume record. Pass the id of the run this tab is ending to also delete that run's key. */
export function discardAbxResume(endedRunId?: string): void {
  try {
    const raw = sessionStorage.getItem(RESUME_KEY);
    if (raw) removeResume(raw);
  } catch { /* storage unavailable */ }
  if (endedRunId) retireAbxKey(endedRunId);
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
  try {
    const sealed = stored?.sealed;
    if (stored?.v !== 2 || !snap || !id || !meta || !sealed || !validProgress(snap) ||
        !validBytes(sealed.iv, 12) || !validBytes(sealed.ciphertext, snap.config.trials + 16)) {
      throw new Error(RESUME_LOST);
    }
    const key = keyOf(await keyTransaction<unknown>('readonly', (store) => store.get(id)));
    if (!key) throw new Error(RESUME_LOST);
    const { iv, ciphertext } = sealed;
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(iv),
      additionalData: associatedData(snap.config, meta) }, key, Uint8Array.from(ciphertext));
    const choices = new Uint8Array(plaintext);
    if (choices.length !== snap.trials.length || choices.some((value) => value > 1)) throw new Error(RESUME_LOST);
    const trials: Trial[] = snap.trials.map((trial, i) => ({ ...trial, xIs: choices[i] === 0 ? 'A' : 'B' }));
    const session = restoreAbx({ v: 1, config: snap.config, index: snap.index, state: 'ready', trials });
    return { status: 'ready', session, protection: { meta, sealed } };
  } catch {
    removeResume(raw, id);
    const n = snap && Number.isSafeInteger(snap.index) && snap.index >= 0 ? snap.index : 0;
    const result: ExperimentResult | null = id && config?.kind === 'abx' ? {
      config, status: 'invalid', invalidReason: RESUME_LOST, trials: [], correct: 0, n, pValue: null, ci95: null,
    } : null;
    return { status: 'invalid', result, meta };
  }
}
