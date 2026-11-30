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
