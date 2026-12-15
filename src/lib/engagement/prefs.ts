/**
 * The only things engagement sensing ever stores: the visitor's own choices, never any signal.
 * - labsound.adaptiveHints = 'off' in localStorage when hints are turned off (absent means on).
 * - labsound.engageDebug = '1' in sessionStorage while the "show what the page senses" panel is on (this tab only).
 */
export const HINTS_KEY = 'labsound.adaptiveHints';
export const DEBUG_KEY = 'labsound.engageDebug';
export const ENGAGE_EVENT = 'labsound:engage';

export function hintsEnabled(): boolean {
  try { return localStorage.getItem(HINTS_KEY) !== 'off'; } catch { return true; }
}
export function setHintsEnabled(on: boolean): void {
  try { if (on) localStorage.removeItem(HINTS_KEY); else localStorage.setItem(HINTS_KEY, 'off'); } catch { /* storage may be blocked */ }
  window.dispatchEvent(new CustomEvent(ENGAGE_EVENT));
}
export function debugEnabled(): boolean {
  try { return sessionStorage.getItem(DEBUG_KEY) === '1'; } catch { return false; }
}
export function setDebugEnabled(on: boolean): void {
  try { if (on) sessionStorage.setItem(DEBUG_KEY, '1'); else sessionStorage.removeItem(DEBUG_KEY); } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent(ENGAGE_EVENT));
}
