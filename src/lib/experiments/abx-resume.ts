import type { ExperimentConfig, ExperimentResult, Trial } from '../../contracts';
import {
  activateAbxRun, deleteUnfinishedAbxRun, getAbxRun, latestLibraryAbxRun, openLocalDatabase, registerAbxRun, sweepAbxRuns, updateAbxRun, validExcerpt, validProfileSnapshot, withdrawAbxRun, type ProfileSnapshot,
} from '../state/results';
import { restoreAbx, type AbxSession } from './abx';

const RESUME_KEY = 'labsound.abx.resume';
const ANSWERED_PREFIX = 'labsound.abx.answered:';
const owners = new Map<string, number>();
const answeredWithoutStorage = new Map<string, number>();
let visit: string | undefined;
const KEY_DB = 'labsound-abx-resume';
const KEY_STORE = 'keys';
const RUN_MAX_AGE_MS = 48 * 3600 * 1000;
const RESUME_LOST = 'reasonResumeLost';

function trackOwner(id: string, release?: () => void): () => void {
  owners.set(id, (owners.get(id) ?? 0) + 1);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const count = owners.get(id)!;
    if (count === 1) owners.delete(id);
    else owners.set(id, count - 1);
    release?.();
  };
}

/** Keep a run answered in this tab eligible for handoff even after navigating away. */
export function noteAbxAnswer(id: string): void {
  const now = Date.now();
  try { sessionStorage.setItem(ANSWERED_PREFIX + id, String(now)); }
  catch { answeredWithoutStorage.set(id, now); }
}

function forgetAbxAnswer(id: string): void {
  answeredWithoutStorage.delete(id);
  try { sessionStorage.removeItem(ANSWERED_PREFIX + id); } catch { /* storage unavailable */ }
}

/**
 * A run open in this tab is never expired. A run this tab answered is protected only while that answer is recent:
 * the 48-hour limit applies however long a tab stays open (Astra 6.3 audit M1). Markers from the previous release
 * held '1', which reads as long expired.
 */
function protectedHere(id: string): boolean {
  if (owners.has(id)) return true;
  let at = answeredWithoutStorage.get(id);
  if (at === undefined) {
    try { const raw = sessionStorage.getItem(ANSWERED_PREFIX + id); if (raw !== null) at = Number(raw); } catch { /* storage unavailable */ }
  }
  return at !== undefined && Number.isFinite(at) && Date.now() - at < RUN_MAX_AGE_MS;
}

/** Discard an unfinished run on purpose: its record, fingerprints, answers and key go now, not after 48 hours. */
export async function discardAbxRun(id: string): Promise<void> {
  discardAbxResume(id);
  await deleteUnfinishedAbxRun(id);
  await deleteAbxKey(id);
}

/** Web Locks avoid confusing concurrent controls. IndexedDB arbitrates writes independently. */
export function acquireAbxRun(id: string): Promise<(() => void) | null> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return Promise.resolve(trackOwner(id));
  return new Promise((resolve) => {
    void locks.request(`labsound-abx-run:${id}`, { ifAvailable: true }, (lock) => {
      if (!lock) { resolve(null); return; }
      return new Promise<void>((release) => resolve(trackOwner(id, release)));
    }).catch(() => resolve(null));
  });
}

export interface ResumeMeta {
  source: 'library' | 'files';
  clipId: string;
  variantId: string;
  n: number;
  checks: boolean[];
  /** Equipment selected at Begin. Older runs have no authenticated attribution. */
  profile?: ProfileSnapshot | null;
  fileHashes?: [string, string];
  /** SHA-256 of the two library assets as fetched and verified against the manifest (Astra UX review #6). */
  libraryHashes?: [string, string];
  /** The two slots play exactly identical prepared material (Astra UX review #4). */
  nullTest?: boolean;
  /** Versioned preparation identity, stored locally with the unfinished run. */
  preparationFingerprint?: string;
  volumeDb?: number;
  outChannels?: number;
  /** The part of the visitor's files under test, on the first file's timeline. */
  excerpt?: { startSeconds: number; seconds: number };
}

interface SealedAssignments { iv: number[]; ciphertext: number[] }
type PublicTrial = Omit<Trial, 'xIs'>;
export type AbxAnswer = PublicTrial & { answer: 'A' | 'B' };
export interface AbxRun {
  config: ExperimentConfig;
  sealed: SealedAssignments | null;
  meta?: ResumeMeta;
  answers: AbxAnswer[];
  state: 'starting' | 'active' | 'completed' | 'invalid';
  updatedAt: number;
  expiryVisit?: string;
}

export type AbxResume =
  | { status: 'ready'; session: AbxSession; meta: ResumeMeta }
  | { status: 'ended' }
  | { status: 'invalid'; result: ExperimentResult; meta?: ResumeMeta };

type KeyEntry = { key: CryptoKey; at: number };

async function keyTransaction<T>(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openLocalDatabase(KEY_DB, 1, (db) => db.createObjectStore(KEY_STORE));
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
  if (await registerAbxRun({ ...run, updatedAt: Date.now() }) !== 'created') throw new Error('ABX ID already exists');
  try {
    await keyTransaction('readwrite', (store) => store.add({ key, at: Date.now() }, id));
    if (!await activateAbxRun(id)) throw new Error('ABX run could not be activated');
  } catch (error) {
    try { await cancelUnstartedAbxRun(id); } catch { /* retry cleanup on a later visit */ }
    throw error;
  }
  void collectExpiredRuns();
}

export async function cancelUnstartedAbxRun(id: string): Promise<void> {
  if (await withdrawAbxRun(id)) await deleteAbxKey(id);
}

export async function deleteAbxKey(id: string): Promise<void> {
  forgetAbxAnswer(id);
  try { await keyTransaction('readwrite', (store) => store.delete(id)); } catch { /* best effort after commit */ }
}

async function collectExpiredRuns(): Promise<void> {
  try {
    const cutoff = Date.now() - RUN_MAX_AGE_MS;
    visit ??= crypto.randomUUID();
    await sweepAbxRuns(cutoff, visit, protectedHere);
    const ids = await keyTransaction('readonly', (store) => store.getAllKeys());
    for (const id of ids) {
      if (typeof id === 'string') await deleteUnclaimedKey(id);
    }
  } catch { /* try again on the next visit or Begin */ }
}

async function deleteUnclaimedKey(id: string) {
  const run = await getAbxRun(id);
  if (run?.state !== 'active' && run?.state !== 'starting') await deleteAbxKey(id);
}

type PointerFields = { runId?: unknown; snap?: { config?: { id?: unknown } } };

function parsePointer(raw: string): PointerFields | null {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

function pointerId(value: PointerFields | null): string | undefined {
  const id = value?.runId;
  if (value && typeof id === 'string' && id && Object.keys(value).length === 1) return id;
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
    if (raw && (id === undefined || pointerId(parsePointer(raw)) === id)) removeResume(raw);
  } catch { /* storage unavailable */ }
}

function validBytes(bytes: unknown, length: number): bytes is number[] {
  return Array.isArray(bytes) && bytes.length === length && bytes.every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
}

function validMeta(meta: ResumeMeta | undefined, config: ExperimentConfig): meta is ResumeMeta {
  return !!meta && (meta.source === 'library' || meta.source === 'files') &&
    typeof meta.clipId === 'string' && typeof meta.variantId === 'string' && meta.n === config.trials &&
    Array.isArray(meta.checks) && meta.checks.length === 3 && meta.checks.every((check) => typeof check === 'boolean') &&
    (meta.libraryHashes === undefined || (Array.isArray(meta.libraryHashes) && meta.libraryHashes.length === 2 &&
      meta.libraryHashes.every((h) => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h)))) &&
    (meta.profile === undefined || meta.profile === null || validProfileSnapshot(meta.profile)) &&
    (meta.preparationFingerprint === undefined || /^[0-9a-f]{64}$/.test(meta.preparationFingerprint)) &&
    (meta.nullTest === undefined || typeof meta.nullTest === 'boolean') &&
    (meta.excerpt === undefined || validExcerpt(meta.excerpt)) &&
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
  const key = entry?.key;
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
  const id = run?.config.id ?? (raw !== undefined ? pointerId(parsePointer(raw)) : undefined);
  if (id !== undefined) forgetAbxAnswer(id);
  return { status: 'ended' };
}

export async function readAbxResume(id?: string): Promise<AbxResume | null> {
  if (id !== undefined) return readRun(await getAbxRun(id));
  let raw: string | null = null;
  try { raw = sessionStorage.getItem(RESUME_KEY); } catch { /* storage unavailable */ }
  if (raw === null) {
    await collectExpiredRuns();
    const latest = await latestLibraryAbxRun();
    return latest ? readRun(latest) : null;
  }
  const value = parsePointer(raw);
  const runId = pointerId(value);
  if (runId !== undefined) {
    await collectExpiredRuns();
    return readRun(await getAbxRun(runId), raw);
  }
  removeResume(raw);
  for (const keyId of new Set([value?.runId, value?.snap?.config?.id])) {
    // An obsolete snapshot may name the same ID as an authoritative run.
    try { if (typeof keyId === 'string' && keyId) await deleteUnclaimedKey(keyId); } catch { /* best effort */ }
  }
  return null;
}
