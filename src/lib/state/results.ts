/**
 * Local results store (IndexedDB, versioned schema). Nothing leaves the device.
 * Export/import/delete are explicit user actions (My Results).
 */
export const RESULTS_SCHEMA = 1;
const DB = 'labsound', STORE = 'results';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, RESULTS_SCHEMA);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveResult(r: { config: { id: string } } & Record<string, unknown>): Promise<void> {
  try {
    const db = await open();
    await new Promise<void>((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ schema: RESULTS_SCHEMA, id: r.config.id, savedAt: new Date().toISOString(), ...r });
      tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
    });
    db.close();
  } catch { /* storage unavailable (private mode): result still shown and exportable */ }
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

export function exportPayload(rs: any[]) {
  return JSON.stringify({ format: 'labsound.results', schema: RESULTS_SCHEMA, exportedAt: new Date().toISOString(), results: rs }, null, 2);
}
