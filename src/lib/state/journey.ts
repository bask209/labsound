/**
 * Connected journeys: one-shot hand-off of a PUBLIC sample selection between tools
 * (room → Audio Lab → blind test → back). Only built-in clip/variant IDs are ever stored — never
 * personal files, names or results — and only in sessionStorage (never in the URL, so it never appears in a page address).
 */
export type Target = 'lab' | 'abx' | 'lossy';
export interface Preset { clip: string; a?: string; b: string }
const key = (t: Target) => `labsound.state.${t}.preset`;
const ID = /^[a-z0-9-]{1,40}$/;

export function setPreset(target: Target, p: Preset): void {
  if (!ID.test(p.clip) || !ID.test(p.b) || (p.a && !ID.test(p.a))) return;
  try { sessionStorage.setItem(key(target), JSON.stringify({ clip: p.clip, a: p.a, b: p.b })); } catch { /* storage blocked */ }
}
/** Read once and clear. Returns null when absent or malformed. */
export function takePreset(target: Target): Preset | null {
  try {
    const raw = sessionStorage.getItem(key(target)); if (!raw) return null;
    sessionStorage.removeItem(key(target));
    const p = JSON.parse(raw);
    return p && ID.test(p.clip) && ID.test(p.b) && (!p.a || ID.test(p.a)) ? { clip: p.clip, a: p.a, b: p.b } : null;
  } catch { return null; }
}
