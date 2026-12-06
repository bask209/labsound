import type { ExperimentConfig, ExperimentResult, Trial } from '../../contracts';
import {
  getAbxRun, latestLibraryAbxRun, registerAbxRun, sweepAbxRuns, updateAbxRun, withdrawAbxRun,
} from '../state/results';
import { restoreAbx, type AbxSession } from './abx';

const RESUME_KEY = 'labsound.abx.resume';
const KEY_DB = 'labsound-abx-resume';
const KEY_STORE = 'keys';
const RUN_MAX_AGE_MS = 48 * 3600 * 1000;
export const RESUME_LOST = 'reasonResumeLost';

/** Web Locks avoid confusing concurrent controls. IndexedDB arbitrates writes independently. */
export function acquireAbxRun(id: string): Promise<(() => void) | null> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return Promise.resolve(() => {});
  return new Promise((resolve) => {
    void locks.request(`labsound-abx-run:${id}`, { ifAvailable: true }, (lock) => {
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
  volumeDb?: number;
  outChannels?: number;
}

interface SealedAssignments { iv: number[]; ciphertext: number[] }
type PublicTrial = Omit<Trial, 'xIs'>;
export type AbxAnswer = PublicTrial & { answer: 'A' | 'B' };
export interface AbxRun {
  config: ExperimentConfig;
  sealed: SealedAssignments | null;
  meta?: ResumeMeta;
  answers: AbxAnswer[];
  state: 'active' | 'completed' | 'invalid';
  updatedAt: number;
}

interface LegacySnapshot {
  config: ExperimentConfig;
  index: number;
  trials: PublicTrial[];
}
interface LegacyResume { v: 2; snap: LegacySnapshot; meta: ResumeMeta; sealed: SealedAssignments | null }

export type AbxResume =
  | { status: 'ready'; session: AbxSession; meta: ResumeMeta }
  | { status: 'ended' }
  | { status: 'invalid'; result: ExperimentResult | null; meta?: ResumeMeta };

type KeyEntry = { key: CryptoKey; at: number } | { ended: true; at: number } | CryptoKey;

async function keyTransaction<T>(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(KEY_DB, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(KEY_STORE); };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(KEY_STORE, mode, { durability: 'strict' });
      const query = request(tx.objectStore(KEY_STORE));
      tx.oncomplete = () => resolve(query.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

function associatedData(config: ExperimentConfig, meta: ResumeMeta) {
  return new TextEncoder().encode(JSON.stringify([config, meta]));
}

export async function sealAbxRun(session: AbxSession, meta: ResumeMeta) {
  const { config, trials } = session.exportState();
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const choices = Uint8Array.from(trials, ({ xIs }) => Number(xIs === 'B'));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: associatedData(config, meta) }, key, choices);
  const run: AbxRun = {
    config, meta, sealed: { iv: Array.from(iv), ciphertext: Array.from(new Uint8Array(ciphertext)) },
    answers: [], state: 'active', updatedAt: Date.now(),
  };
  return { run, key };
}

export async function startAbxRun({ run, key }: Awaited<ReturnType<typeof sealAbxRun>>): Promise<void> {
  const id = run.config.id;
  await keyTransaction('readwrite', (store) => store.add({ key, at: Date.now() }, id));
  try {
    if (await registerAbxRun({ ...run, updatedAt: Date.now() }) !== 'created') throw new Error('ABX ID already exists');
  } catch (error) {
    await deleteAbxKey(id);
    throw error;
  }
  void collectExpiredRuns();
}

export async function cancelUnstartedAbxRun(id: string): Promise<void> {
  if (await withdrawAbxRun(id)) await deleteAbxKey(id);
}

export async function deleteAbxKey(id: string): Promise<void> {
  try { await keyTransaction('readwrite', (store) => store.delete(id)); } catch { /* best effort after commit */ }
}

async function collectExpiredRuns(): Promise<void> {
  try {
    const cutoff = Date.now() - RUN_MAX_AGE_MS;
    if (cutoff <= 0) return;
    for (const id of await sweepAbxRuns(cutoff)) await deleteAbxKey(id);
  } catch { /* try again on the next visit or Begin */ }
}

function pointerId(value: any): string | undefined {
  const id = value?.runId ?? value?.snap?.config?.id;
  return typeof id === 'string' && id ? id : undefined;
}

export function pointToAbxRun(id: string): void {
  try { sessionStorage.setItem(RESUME_KEY, JSON.stringify({ runId: id })); } catch { /* storage unavailable */ }
}

function removeResume(raw: string): void {
  try {
    if (sessionStorage.getItem(RESUME_KEY) === raw) sessionStorage.removeItem(RESUME_KEY);
  } catch { /* storage unavailable */ }
}

/** A copied tab can discard its pointer without changing the run. */
export function discardAbxResume(id?: string): void {
  try {
    const raw = sessionStorage.getItem(RESUME_KEY);
    if (raw && (id === undefined || pointerId(JSON.parse(raw)) === id)) removeResume(raw);
  } catch { /* storage unavailable */ }
}

function validProgress(snap: LegacySnapshot): boolean {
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

function validMeta(meta: ResumeMeta | undefined, config: ExperimentConfig): meta is ResumeMeta {
  return !!meta && (meta.source === 'library' || meta.source === 'files') &&
    typeof meta.clipId === 'string' && typeof meta.variantId === 'string' && meta.n === config.trials &&
    Array.isArray(meta.checks) && meta.checks.length === 3 && meta.checks.every((check) => typeof check === 'boolean') &&
    (meta.volumeDb === undefined || Number.isFinite(meta.volumeDb)) &&
    (meta.outChannels === undefined || (Number.isSafeInteger(meta.outChannels) && meta.outChannels >= 0));
}

function lostResult(config: ExperimentConfig, n: number): ExperimentResult & { status: 'invalid' } {
  return { config, status: 'invalid', invalidReason: RESUME_LOST, trials: [], correct: 0, n, pValue: null, ci95: null };
}

function readKey(id: string) {
  return keyTransaction<KeyEntry | undefined>('readonly', (store) => store.get(id));
}

async function unseal(run: AbxRun, entry: KeyEntry | undefined): Promise<{ session: AbxSession; meta: ResumeMeta }> {
  const { config, meta, sealed, answers } = run;
  const key = entry && !('ended' in entry) ? ('key' in entry ? entry.key : entry) : null;
  if (!key || !validMeta(meta, config) || !sealed ||
      !validBytes(sealed.iv, 12) || !validBytes(sealed.ciphertext, config.trials + 16)) throw new Error(RESUME_LOST);
  const plaintext = await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: Uint8Array.from(sealed.iv), additionalData: associatedData(config, meta),
  }, key, Uint8Array.from(sealed.ciphertext));
  const choices = new Uint8Array(plaintext);
  if (choices.length !== config.trials || choices.some((value) => value > 1)) throw new Error(RESUME_LOST);
  const trials = Array.from(choices, (choice, index): Trial => ({
    ...(answers[index] ?? { index, answer: null, playsA: 0, playsB: 0, playsX: 0, durationMs: 0 }),
    xIs: choice === 0 ? 'A' : 'B',
  }));
  return { session: restoreAbx({ v: 1, config, index: answers.length, state: 'ready', trials }), meta };
}

async function migrateLegacy(value: LegacyResume, raw: string): Promise<AbxResume> {
  const { snap } = value ?? {};
  const config = snap?.config;
  if (!config || config.kind !== 'abx' || typeof config.id !== 'string' || !config.id) {
    removeResume(raw);
    return { status: 'invalid', result: null };
  }
  const existing = await getAbxRun(config.id);
  if (existing) return readRun(existing, raw);
  const meta = validMeta(value.meta, config) ? value.meta : undefined;
  const run: AbxRun = { config, meta, sealed: value.sealed ?? null, answers: [], state: 'active', updatedAt: Date.now() };
  const key = await readKey(config.id);
  let invalid: ReturnType<typeof lostResult> | undefined;
  try {
    if (value.v !== 2 || !validProgress(snap)) throw new Error(RESUME_LOST);
    run.answers = snap.trials.slice(0, snap.index).map(({ index, answer, playsA, playsB, playsX, durationMs }) => ({
      index, answer: answer!, playsA, playsB, playsX, durationMs,
    }));
    await unseal(run, key); // authenticate the original ciphertext and associated data before writing anything
  } catch {
    run.state = 'invalid';
    run.sealed = null;
    const n = Number.isSafeInteger(snap.index) && snap.index >= 0 && snap.index < config.trials ? snap.index : 0;
    invalid = lostResult(config, n);
  }
  const outcome = await registerAbxRun(run, invalid);
  if (outcome === 'exists') return readRun(await getAbxRun(config.id), raw);
  if (outcome === 'ended' || invalid) {
    removeResume(raw);
    void deleteAbxKey(config.id);
    return outcome === 'created' ? { status: 'invalid', result: invalid!, meta } : { status: 'ended' };
  }
  return readRun(run, raw);
}

async function readRun(run: AbxRun | undefined, raw?: string): Promise<AbxResume> {
  if (run?.state === 'active') {
    const key = await readKey(run.config.id);
    let restored: Awaited<ReturnType<typeof unseal>> | undefined;
    try {
      restored = await unseal(run, key);
    } catch {
      const invalid = lostResult(run.config, run.answers.length);
      const updated = await updateAbxRun(run.config.id, run.answers.length, true, () => ({ result: invalid }));
      if (updated === 'advanced') return readRun(await getAbxRun(run.config.id), raw);
      if (updated === 'committed') {
        discardAbxResume(run.config.id);
        void deleteAbxKey(run.config.id);
        return { status: 'invalid', result: invalid, meta: run.meta };
      }
    }
    if (restored) {
      // Decryption yields to other tabs, including one finalizing the run.
      const current = await getAbxRun(run.config.id);
      if (current?.state === 'active') {
        if (current.answers.length !== run.answers.length) return readRun(current, raw);
        try {
          if (raw === undefined || sessionStorage.getItem(RESUME_KEY) === raw) pointToAbxRun(run.config.id);
        } catch { /* storage unavailable */ }
        return { status: 'ready', ...restored };
      }
    }
  }
  if (raw !== undefined) removeResume(raw);
  else if (run) discardAbxResume(run.config.id);
  return { status: 'ended' };
}

export async function readAbxResume(id?: string): Promise<AbxResume | null> {
  if (id !== undefined) return readRun(await getAbxRun(id));
  await collectExpiredRuns();
  let raw: string | null = null;
  try { raw = sessionStorage.getItem(RESUME_KEY); } catch { /* storage unavailable */ }
  if (raw === null) {
    const latest = await latestLibraryAbxRun();
    return latest ? readRun(latest) : null;
  }
  let value;
  try { value = JSON.parse(raw); } catch { /* handled below */ }
  if (typeof value?.runId === 'string') return readRun(await getAbxRun(value.runId), raw);
  return migrateLegacy(value, raw);
}
