/**
 * Output-route statistics shared between the playback engine and diagnostics UI.
 * Route changes are counted from `devicechange` and AudioContext `sinkchange`;
 * the playback engine reports underruns here once started.
 */
const stats = { routeChanges: 0, underruns: 0, engineStarted: false };
const listeners = new Set<(reason: string) => void>();

export function getRouteStats() { return { ...stats }; }
export function reportUnderrun(n = 1) { stats.underruns += n; }
export function markEngineStarted() { stats.engineStarted = true; }
export function onRouteChange(cb: (reason: string) => void): () => void { listeners.add(cb); return () => listeners.delete(cb); }
export function emitRouteChange(reason: string) { stats.routeChanges++; for (const l of listeners) l(reason); }

if (typeof navigator !== 'undefined' && navigator.mediaDevices && 'addEventListener' in navigator.mediaDevices) {
  navigator.mediaDevices.addEventListener('devicechange', () => emitRouteChange('device'));
}
