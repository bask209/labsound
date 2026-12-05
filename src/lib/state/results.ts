/**
 * Local results store (IndexedDB, versioned schema). Nothing leaves the device.
 * Export/import/delete are explicit user actions (My Results).
 */
export const RESULTS_SCHEMA = 1;          // record/export format version
export const DB_VERSION = 2;              // v1: results · v2: + profiles (non-destructive migration)
const DB = 'labsound', STORE = 'results', PROFILES = 'profiles';

export type ProfileKind = 'laptop' | 'wired' | 'usb-dac' | 'bluetooth' | 'monitors' | 'other';
export interface Profile { id: string; name: string; kind: ProfileKind; notes: string; createdAt: string }

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, DB_VERSION);
    req.onupgradeneeded = () => {
      // Migration is additive: existing stores and records are never touched.
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
      if (!req.result.objectStoreNames.contains(PROFILES)) req.result.createObjectStore(PROFILES, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Returns false if this ID already has a terminal result. Storage failures still allow local export. */
export async function saveResult(r: { config: { id: string } } & Record<string, unknown>): Promise<boolean> {
  try {
    const db = await open();
    try {
      return await new Promise<boolean>((res, rej) => {
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        const active = r.profile === undefined ? activeProfileSnapshot() : r.profile;
        let accepted = false;
        const existing = store.get(r.config.id);
        existing.onsuccess = () => {
          if (existing.result?.status === 'completed' || existing.result?.status === 'invalid') return;
          store.put({ schema: RESULTS_SCHEMA, savedAt: new Date().toISOString(), profile: active, ...r, id: r.config.id });
          accepted = true;
        };
        tx.oncomplete = () => res(accepted); tx.onabort = () => rej(tx.error);
      });
    } finally { db.close(); }
  } catch { return true; }
}

export async function listResults(): Promise<any[]> {
  try {
    const db = await open();
    const all = await new Promise<any[]>((res, rej) => { const q = db.transaction(STORE).objectStore(STORE).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    db.close();
    return all.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  } catch { return []; }
}

export async function clearResults(): Promise<void> {
  try { const db = await open(); await new Promise<void>((res) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).clear(); tx.oncomplete = () => res(); }); db.close(); } catch { /* ignore */ }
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

export async function importResults(rs: any[]): Promise<number> {
  for (const r of rs) await saveResult({ ...r, config: r.config });
  return rs.length;
}

export function exportPayload(rs: any[], profiles: Profile[] = []) {
  return JSON.stringify({ format: 'labsound.results', schema: RESULTS_SCHEMA, exportedAt: new Date().toISOString(), profiles, results: rs }, null, 2);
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
  return new Promise<T | undefined>((res, rej) => {
    const t = db.transaction(store, mode); const r = fn(t.objectStore(store));
    t.oncomplete = () => { db.close(); res(r ? (r as IDBRequest<T>).result : undefined); }; t.onerror = () => rej(t.error);
  });
}
export async function listProfiles(): Promise<Profile[]> {
  try { return ((await tx<Profile[]>(PROFILES, 'readonly', (s) => s.getAll())) ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); } catch { return []; }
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
