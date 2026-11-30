/**
 * Shared audio session (browser only).
 * - ONE AudioContext for the whole app, created lazily inside a user gesture.
 * - A global "stop all" bus every sound-producing island must honour.
 * - Active-sound registry drives the persistent Stop button in the header.
 */
type Stopper = () => void;

let ctx: AudioContext | null = null;
const stoppers = new Map<string, Stopper>();
const listeners = new Set<(active: number) => void>();

export const DEFAULT_VOLUME_DB = -18;
export const MAX_VOLUME_DB = 0;

export function hasWebAudio(): boolean {
  return typeof window !== 'undefined' && typeof window.AudioContext === 'function';
}

/** Must be called from a user-gesture handler the first time. */
export async function getAudioContext(): Promise<AudioContext> {
  if (!hasWebAudio()) throw new Error('E_NO_AUDIO_CONTEXT');
  if (!ctx || ctx.state === 'closed') {
    ctx = new AudioContext({ latencyHint: 'playback' });
    ctx.addEventListener('statechange', () => {
      if (ctx && ctx.state !== 'running') notify();
    });
  }
  if (ctx.state === 'suspended') await ctx.resume();
  return ctx;
}

export function peekAudioContext(): AudioContext | null { return ctx; }

export function registerSound(id: string, stop: Stopper): void {
  stoppers.set(id, stop);
  notify();
}
export function unregisterSound(id: string): void {
  if (stoppers.delete(id)) notify();
}
export function stopAll(): void {
  for (const [id, stop] of [...stoppers]) {
    try { stop(); } catch { /* a failing stopper must not block the others */ }
    stoppers.delete(id);
  }
  notify();
}
export function activeCount(): number { return stoppers.size; }
export function onActiveChange(cb: (active: number) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
function notify() { for (const l of listeners) l(stoppers.size); }

export function dbToGain(db: number): number { return Math.pow(10, db / 20); }

if (typeof window !== 'undefined') {
  // Stop on page hide (navigation, tab close) — never keep sounding in background unexpectedly.
  window.addEventListener('pagehide', stopAll);
  window.addEventListener('labsound:stop-all', stopAll);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && stoppers.size > 0) stopAll();
  });
}
