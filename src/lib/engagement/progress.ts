/**
 * Museum passport and resume point (engagement program, 2026-12-16).
 * Stored only on this device, in localStorage under `labsound.progress`, version 1:
 *   { v: 1, stamps: { "<exhibit route id>": "<ISO date>" }, last?: { id, at } }
 * A stamp means the visitor DID the room's key action (not that they opened the page).
 * Nothing here is ever sent anywhere. Delete all results and clearProgress() remove it.
 */
import { EXHIBIT_ORDER, type ExhibitId } from '../i18n/routes';

export const PROGRESS_KEY = 'labsound.progress';
export const PROGRESS_EVENT = 'labsound:progress';

export interface Progress {
  v: 1;
  stamps: Partial<Record<ExhibitId, string>>;
  /** Last page with something to resume (any live route id) and when. */
  last?: { id: string; at: string };
}

const EMPTY: Progress = { v: 1, stamps: {} };
const isExhibit = (id: string): id is ExhibitId => (EXHIBIT_ORDER as readonly string[]).includes(id);
const isDate = (s: unknown): s is string => typeof s === 'string' && s.length <= 30 && Number.isFinite(Date.parse(s));

/** Read and validate; anything malformed is ignored rather than trusted. */
export function getProgress(): Progress {
  let raw: string | null = null;
  try { raw = localStorage.getItem(PROGRESS_KEY); } catch { return { ...EMPTY, stamps: {} }; }
  if (!raw) return { ...EMPTY, stamps: {} };
  try {
    const d = JSON.parse(raw);
    if (!d || d.v !== 1 || typeof d.stamps !== 'object' || d.stamps === null) return { ...EMPTY, stamps: {} };
    const stamps: Progress['stamps'] = {};
    for (const [k, v] of Object.entries(d.stamps)) if (isExhibit(k) && isDate(v)) stamps[k] = v;
    const last = d.last && typeof d.last.id === 'string' && d.last.id.length <= 60 && isDate(d.last.at)
      ? { id: d.last.id, at: d.last.at } : undefined;
    return { v: 1, stamps, ...(last && { last }) };
  } catch { return { ...EMPTY, stamps: {} }; }
}

function save(p: Progress, stamped?: ExhibitId): void {
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(p)); } catch { /* storage blocked: progress is simply not kept */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PROGRESS_EVENT, stamped ? { detail: { stamped } } : undefined));
}

/** Stamp a room when its key action is done. Returns true only the first time (for a one-off celebration). */
export function stampRoom(id: ExhibitId, now = new Date()): boolean {
  const p = getProgress();
  if (p.stamps[id]) return false;
  p.stamps[id] = now.toISOString();
  save(p, id); // listeners get detail.stamped so the page can show the stamp moment (StampToast)
  return true;
}

/** Remember where the visitor was, so the home page can offer "Continue". */
export function noteVisit(id: string, now = new Date()): void {
  if (!id || id.length > 60) return;
  const p = getProgress();
  p.last = { id, at: now.toISOString() };
  save(p);
}

export function stampCount(p = getProgress()): number { return Object.keys(p.stamps).length; }
export function nextUnstamped(p = getProgress()): ExhibitId | null {
  return EXHIBIT_ORDER.find((id) => !p.stamps[id]) ?? null;
}
/** The next unstamped room after this one in tour order, wrapping round to the start: never backwards first. */
export function nextUnstampedAfter(id: string, p = getProgress(), rooms: readonly ExhibitId[] = EXHIBIT_ORDER): ExhibitId | null {
  const at = rooms.indexOf(id as ExhibitId) + 1;
  return [...rooms.slice(at), ...rooms.slice(0, at)].find((room) => !p.stamps[room]) ?? null;
}
export function clearProgress(): void {
  try { localStorage.removeItem(PROGRESS_KEY); } catch { /* ignore */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PROGRESS_EVENT));
}
export function onProgress(cb: () => void): () => void {
  const onStorage = (e: StorageEvent) => { if (e.key === PROGRESS_KEY || e.key === null) cb(); };
  window.addEventListener(PROGRESS_EVENT, cb);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(PROGRESS_EVENT, cb); window.removeEventListener('storage', onStorage); };
}
