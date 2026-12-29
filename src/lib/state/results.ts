/**
 * Local results store (IndexedDB, versioned schema). Nothing leaves the device.
 * Export/import/delete are explicit user actions (My Results).
 */
import type { ExperimentConfig, ExperimentResult, GainDecision, Trial } from '../../contracts';
import { binomialTail, clopperPearson } from '../experiments/stats';
import en from '../i18n/en';
import type { AbxRun, AbxAnswer } from '../experiments/abx-resume';

export const RESULTS_SCHEMA = 1;          // record/export format version
export const DB_VERSION = 3;              // v1: results · v2: + profiles · v3: + abxRuns
const DB = 'labsound', STORE = 'results', PROFILES = 'profiles', RUNS = 'abxRuns';
type ResultRow = { config: { id: string }; status?: string; profile?: unknown; imported?: true };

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

/** Whether "Delete all" has anything to erase here: saved results or ABX runs, finished or not. */
export async function hasStoredResults(): Promise<boolean> {
  return Boolean(await tx<number>(STORE, 'readonly', (s) => s.count()) || await tx<number>(RUNS, 'readonly', (s) => s.count()));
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
        putResult(tx.objectStore(STORE), { ...update.result, profile: update.result.profile ?? null });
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const bounded = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length <= limit;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const count = (value: unknown): value is number => finite(value) && Number.isSafeInteger(value) && value >= 0;
const choice = (value: unknown): value is Trial['xIs'] => value === 'A' || value === 'B';
const validDate = (value: unknown): value is string => typeof value === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 19) === value.slice(0, 19);
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';

function readGain(value: unknown): GainDecision | null | undefined {
  if (value === null) return null;
  if (!isRecord(value)) return;
  const { referenceId, gainsDb, commonAttenuationDb, residualMismatchLu, headroomDbtp, status, reasonCodes } = value;
  if (!bounded(referenceId, 200) || !isRecord(gainsDb) || !finite(commonAttenuationDb) ||
      !finite(residualMismatchLu) || !finite(headroomDbtp) ||
      (status !== 'matched' && status !== 'matched-with-warning' && status !== 'refused') ||
      !Array.isArray(reasonCodes) || reasonCodes.length > 50 || !reasonCodes.every(code => bounded(code, 100))) return;
  const entries = Object.entries(gainsDb);
  if (entries.length > 50 || !entries.every(([key, db]) => bounded(key, 200) && finite(db))) return;
  return { referenceId, gainsDb: Object.fromEntries(entries) as Record<string, number>, commonAttenuationDb, residualMismatchLu, headroomDbtp, status, reasonCodes };
}

function readConfig(config: Record<string, unknown>, id: string): ExperimentConfig | undefined {
  const { kind, protocolVersion, trials, sourceA, sourceB, range, alpha, createdAt } = config;
  const gainDecision = readGain(config.gainDecision);
  if ((kind !== 'abx' && kind !== 'casual') || protocolVersion !== 'labsound.abx@1' ||
      !count(trials) || trials < 1 || trials > 1000 || !bounded(sourceA, 200) || !bounded(sourceB, 200) ||
      !finite(alpha) || alpha <= 0 || alpha >= 1 || !validDate(createdAt) || gainDecision === undefined || !isRecord(range)) return;
  const { start, end, sampleRate } = range;
  if (!count(start) || !count(end) || end <= start || !count(sampleRate) || sampleRate === 0) return;
  return { id, kind, protocolVersion, trials, sourceA, sourceB, range: { start, end, sampleRate }, gainDecision, alpha, createdAt };
}

function readTrials(value: unknown[], n: number): Trial[] | undefined {
  if (value.length !== n || n === 0) return;
  const trials: Trial[] = [];
  for (const [index, trial] of value.entries()) {
    if (!isRecord(trial) || trial.index !== index) return;
    const { xIs, answer, playsA, playsB, playsX, durationMs } = trial;
    if (!choice(xIs) || !choice(answer) || !count(playsA) || !count(playsB) ||
        !count(playsX) || playsX === 0 || !finite(durationMs) || durationMs < 0) return;
    trials.push({ index, xIs, answer, playsA, playsB, playsX, durationMs });
  }
  return trials;
}

/** Part of a recording: where it starts and how long it is, in seconds. */
export function validExcerpt(value: unknown): value is { startSeconds: number; seconds: number } {
  return isRecord(value) && finite(value.startSeconds) && value.startSeconds >= 0 && finite(value.seconds) && value.seconds > 0;
}

interface ResultContext {
  material?: { clip: string; a: string; b: string; excerpt?: { startSeconds: number; seconds: number } };
  profile?: ProfileSnapshot | null;
  declaredConditions?: { sameDevice: boolean; fixedVolume: boolean; effectsOff: boolean };
  output?: { maxChannels: number | null; foldedToMono: boolean };
}

interface ValidatedResult extends ResultContext, Omit<ExperimentResult, 'config' | 'trials' | 'ci95'> {
  id: string;
  config: ExperimentConfig | { id: string };
  schema?: number;
  savedAt?: string;
  imported?: true;
  nullTest?: boolean;
  trials?: Trial[];
  ci95?: ExperimentResult['ci95'];
  kind?: 'perception.pitch' | 'perception.gap';
  threshold?: number | null;
  unit?: string;
  method?: string;
  equipment?: string;
}

function readResult(value: unknown, fromFile: boolean): ValidatedResult | null {
  if (!isRecord(value)) return null;
  const { id, status, n, savedAt, completedAt, invalidReason, kind, material, profile, declaredConditions, output, nullTest } = value;
  if (!bounded(id, 99) || !id || !isRecord(value.config) || value.config.id !== id ||
      (status !== 'completed' && status !== 'incomplete' && status !== 'invalid') ||
      !count(n) || n > 1000 || !count(value.correct) || value.correct > n ||
      (value.schema !== undefined && value.schema !== RESULTS_SCHEMA) ||
      (savedAt !== undefined && !validDate(savedAt)) || (completedAt !== undefined && !validDate(completedAt)) ||
      (invalidReason !== undefined && !bounded(invalidReason, 100)) ||
      (nullTest !== undefined && !isBoolean(nullTest)) ||
      (value.pValue !== null && !(value.pValue === undefined && !fromFile) &&
       (!finite(value.pValue) || value.pValue < 0 || value.pValue > 1))) return null;

  const imported = fromFile || value.imported === true;
  const config = Object.keys(value.config).length === 1 ? { id } : readConfig(value.config, id);
  if (!config || ('trials' in config && (n > config.trials || (status === 'completed' && n !== config.trials)))) return null;

  const row: ValidatedResult = {
    id, config, status, n, correct: 0, pValue: null as number | null,
    ...(imported && { imported: true as const }),
    ...(savedAt !== undefined && { savedAt }),
    ...(value.schema !== undefined && { schema: RESULTS_SCHEMA }),
    ...(completedAt !== undefined && { completedAt }),
    ...(invalidReason !== undefined && { invalidReason }),
    ...(nullTest !== undefined && { nullTest }),
  };

  const context: ResultContext = {};
  if (material !== undefined) {
    if (!isRecord(material) || !bounded(material.clip, 100) || material.clip === 'choose' || !Object.hasOwn(en.samples, material.clip) ||
        typeof en.samples[material.clip as keyof typeof en.samples] !== 'string' || !bounded(material.a, 100) || !bounded(material.b, 100) ||
        (material.excerpt !== undefined && !validExcerpt(material.excerpt))) return null;
    const { clip, a, b, excerpt } = material;
    context.material = { clip, a, b, ...(excerpt && { excerpt: { startSeconds: excerpt.startSeconds, seconds: excerpt.seconds } }) };
  }
  if (profile !== undefined && profile !== null) {
    if (!validProfileSnapshot(profile)) return null;
    const { id, name, kind } = profile;
    context.profile = { id, name, kind };
  } else if (profile === null) {
    context.profile = null;
  }
  if (declaredConditions !== undefined) {
    if (!isRecord(declaredConditions)) return null;
    const { sameDevice, fixedVolume, effectsOff } = declaredConditions;
    if (!isBoolean(sameDevice) || !isBoolean(fixedVolume) || !isBoolean(effectsOff)) return null;
    context.declaredConditions = { sameDevice, fixedVolume, effectsOff };
  }
  if (output !== undefined) {
    if (!isRecord(output)) return null;
    const { maxChannels, foldedToMono } = output;
    if ((maxChannels !== null && !count(maxChannels)) || !isBoolean(foldedToMono)) return null;
    context.output = { maxChannels, foldedToMono };
  }

  if (kind !== undefined) {
    const { threshold, unit, method, equipment } = value;
    if ((kind !== 'perception.pitch' && kind !== 'perception.gap') || 'trials' in config || value.trials !== undefined ||
        status === 'invalid' || (threshold !== null && (!finite(threshold) || threshold <= 0)) ||
        (status === 'completed') !== (threshold !== null) ||
        (unit !== 'Hz' && unit !== 'ms') ||
        unit !== (kind === 'perception.pitch' ? 'Hz' : 'ms') ||
        (method !== 'labsound.staircase.2down1up@1' && method !== 'labsound.staircase.2down1up@2') || !bounded(equipment, 200)) return null;
    return { ...row, ...context, kind, threshold, unit, method, equipment, correct: imported ? 0 : value.correct };
  }
  // Legacy summary without trial evidence. Rows this device wrote keep their stored score (older versions saved
  // summaries only, sometimes without a p-value); imported summaries stay unscored because nothing backs them (M2).
  if (value.trials === undefined) {
    return imported ? { ...row, ...context }
      : { ...row, ...context, correct: value.correct, pValue: value.pValue as number | null };
  }
  if (!Array.isArray(value.trials) || !('trials' in config)) return null;
  if (status !== 'completed') return value.trials.length === 0 ? { ...row, ...context, trials: [], ci95: null } : null;
  const trials = readTrials(value.trials, n);
  if (!trials || !completedAt || Date.parse(completedAt) < Date.parse(config.createdAt)) return null;
  const correct = trials.filter(trial => trial.answer === trial.xIs).length;
  return { ...row, ...context, trials, correct, pValue: config.kind === 'abx' ? binomialTail(correct, n) : null, ci95: clopperPearson(correct, n) };
}

/** Omit malformed legacy rows from history without modifying the database. */
export function displayResults(rows: unknown[]) {
  return rows.flatMap(row => {
    const result = readResult(row, false);
    return result ? [result] : [];
  });
}

const BACKUP_MAX_BYTES = 64 * 2 ** 20;
const BACKUP_MAX_RECORDS = 100_000;

/** Validate and reconstruct the entire backup before starting a write transaction. */
function parseBackup(text: string): { results: ValidatedResult[]; profiles: Profile[] } | null {
  if (text.length > BACKUP_MAX_BYTES) return null;
  let data: unknown;
  try { data = JSON.parse(text); } catch { return null; }
  if (!isRecord(data) || data.format !== 'labsound.results' || data.schema !== RESULTS_SCHEMA ||
      (data.exportedAt !== undefined && !validDate(data.exportedAt)) || !Array.isArray(data.results)) return null;
  const profiles = data.profiles === undefined ? [] : data.profiles;
  if (!Array.isArray(profiles) || data.results.length + profiles.length > BACKUP_MAX_RECORDS) return null;
  const results = data.results.map(row => readResult(row, true));
  if (!results.every(row => row !== null) || !profiles.every(validProfile)) return null;
  return {
    results,
    profiles: profiles.map(({ id, name, kind, notes, createdAt }) => ({ id, name, kind, notes, createdAt })),
  };
}

export function parseImport(text: string) { return parseBackup(text)?.results ?? null; }
export function parseImportProfiles(text: string) { return parseBackup(text)?.profiles ?? null; }

export async function readBackup(file: Pick<File, 'size' | 'text'>) {
  if (file.size > BACKUP_MAX_BYTES) return null;
  try { return parseBackup(await file.text()); } catch { return null; }
}

export function importResults(rs: ResultRow[], profiles: Profile[] = []) {
  return write<{ written: number; skipped: number; profilesWritten: number; profilesSkipped: number }>([RUNS, STORE, PROFILES], (tx, done) => {
    const runs = tx.objectStore(RUNS), results = tx.objectStore(STORE), setups = tx.objectStore(PROFILES);
    let written = 0;
    let profilesWritten = 0;
    function next(i: number) {
      if (i === rs.length) {
        done({ written, skipped: rs.length - written, profilesWritten, profilesSkipped: profiles.length - profilesWritten });
        return;
      }
      const r = rs[i];
      const run = runs.get(r.config.id);
      run.onsuccess = () => {
        if (run.result?.state === 'active' || run.result?.state === 'starting') { next(i + 1); return; }
        const existing = results.get(r.config.id);
        existing.onsuccess = () => {
          if (existing.result?.status !== 'completed' && (existing.result?.status !== 'invalid' ||
              // An import may upgrade an imported invalid row, never an invalid run recorded on this device.
              (r.status === 'completed' && (!r.imported || existing.result?.imported === true)))) {
            putResult(results, { ...r, profile: r.profile ?? null });
            written++;
          }
          next(i + 1);
        };
      };
    }
    function nextProfile(i: number) {
      if (i === profiles.length) { next(0); return; }
      const profile = profiles[i];
      const existing = setups.getKey(profile.id);
      existing.onsuccess = () => {
        if (existing.result === undefined) {
          setups.add(profile);
          profilesWritten++;
        }
        nextProfile(i + 1);
      };
    }
    nextProfile(0);
  });
}

export function exportPayload(rs: any[], profiles: Profile[] = []) {
  return JSON.stringify({ format: 'labsound.results', schema: RESULTS_SCHEMA, exportedAt: new Date().toISOString(), profiles, results: rs }, null, 2);
}
export async function exportStoredResults(): Promise<string> {
  const [rows, profiles] = await Promise.all([listResults(), listProfiles()]);
  // Older local summaries may lack a p-value; write null so every backup this app makes imports again (N19).
  return exportPayload(displayResults(rows).map((r) => ({ ...r, pValue: r.pValue ?? null })), profiles.filter(validProfile));
}

/* ---------------- Equipment profiles ---------------- */
const ACTIVE_KEY = 'labsound.profile.active';
const PROFILES_CHANGED_KEY = 'labsound.profiles.changed';
const PROFILE_EVENT = 'labsound:profile';
let profileFallback: ProfileSnapshot | null = null;

function activeProfileSnapshot(): ProfileSnapshot | null {
  let raw: string | null;
  try { raw = localStorage.getItem(ACTIVE_KEY); } catch { return profileFallback; }
  if (raw === null) return null;
  try {
    const profile: unknown = JSON.parse(raw);
    return validProfileSnapshot(profile) ? { id: profile.id, name: profile.name, kind: profile.kind } : null;
  } catch { return null; }
}

export function getActiveProfile(): ProfileSnapshot | null { return activeProfileSnapshot(); }

export function onProfileChange(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea === localStorage &&
        (event.key === ACTIVE_KEY || event.key === PROFILES_CHANGED_KEY || event.key === null)) listener();
  };
  window.addEventListener(PROFILE_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(PROFILE_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

function notifyProfileChange() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(PROFILE_EVENT));
}

export function setActiveProfile(p: Profile | null) {
  const snapshot = p ? { id: p.id, name: p.name, kind: p.kind } : null;
  try {
    if (snapshot) localStorage.setItem(ACTIVE_KEY, JSON.stringify(snapshot));
    else localStorage.removeItem(ACTIVE_KEY);
    profileFallback = null;
  } catch { profileFallback = snapshot; }
  notifyProfileChange();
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
  if (getActiveProfile()?.id === id) {
    setActiveProfile(null);
  } else {
    // Notify lists even if deleting this setup did not change the active selection.
    try { localStorage.setItem(PROFILES_CHANGED_KEY, crypto.randomUUID()); } catch { /* local notification still works */ }
    notifyProfileChange();
  }
}
const KINDS: ProfileKind[] = ['laptop', 'wired', 'usb-dac', 'bluetooth', 'monitors', 'other'];
export type ProfileSnapshot = Pick<Profile, 'id' | 'name' | 'kind'>;
export function validProfileSnapshot(p: unknown): p is ProfileSnapshot {
  return isRecord(p) && bounded(p.id, 99) && p.id.length > 0 && bounded(p.name, 80) && KINDS.some(kind => kind === p.kind);
}

export function validProfile(p: unknown): p is Profile {
  return isRecord(p) && bounded(p.notes, 500) && validDate(p.createdAt) && validProfileSnapshot(p);
}
