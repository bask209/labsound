/**
 * Shared audio session (browser only).
 * - ONE AudioContext for the whole app, created lazily inside a user gesture.
 * - A global "stop all" bus every sound-producing island must honour.
 * - Active-sound registry drives the persistent Stop button in the header.
 */
type Stopper = () => void;

let ctx: AudioContext | null = null;
/**
 * Every playing sound has its own stopper. Several sounds can share an id (two overlapping starts of the
 * same button), so an id maps to a set: a newer sound never hides an older one from Stop All, and a
 * finished sound removes only its own entry (Astra 6.3 audit H8).
 */
const stoppers = new Map<string, Set<Stopper>>();
const listeners = new Set<(active: number) => void>();
/** Bumped by every Stop All, so starts that were still waiting for the AudioContext can cancel themselves. */
let stopGeneration = 0;
let tabChannel: BroadcastChannel | undefined;
let tabId: string;

export const DEFAULT_VOLUME_DB = -18;
export const MAX_VOLUME_DB = 0;
/** Reserved by the header mute control, below the adjustable Settings range. */
export const MUTED_VOLUME_DB = -60;

export function hasWebAudio(): boolean {
  return typeof window !== 'undefined' && typeof window.AudioContext === 'function';
}

/**
 * An iPhone treats Web Audio as background sound and mutes it when the silent switch is on, so a pressed Play
 * looks broken. Sound here only ever starts from a press, so ask for the category that video and music use.
 * Only Safari has this API (https://www.w3.org/TR/audio-session/); elsewhere nothing happens.
 */
export function claimPlaybackSession(): void {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) try { session.type = 'playback'; } catch { /* keep the browser's default */ }
}

/** Must be called from a user gesture the first time. */
export async function getAudioContext(): Promise<AudioContext> {
  if (!hasWebAudio()) throw new Error('E_NO_AUDIO_CONTEXT');
  if (!ctx || ctx.state === 'closed') {
    claimPlaybackSession();
    ctx = new AudioContext({ latencyHint: 'playback' });
    ctx.addEventListener('statechange', () => {
      if (ctx && ctx.state !== 'running') notify();
    });
  }
  // Safari also has 'interrupted', after a call or a locked screen.
  if (ctx.state !== 'running') await ctx.resume();
  return ctx;
}

export function peekAudioContext(): AudioContext | null { return ctx; }

/** The engine's default starting volume; synthesized exhibits were calibrated at this setting. */
const DEFAULT_START_DB = -18;
let bus: { context: AudioContext; node: GainNode } | null = null;
let lastPref: number | null = null;
function busGain(): number {
  let pref = lastPref ?? DEFAULT_START_DB;
  if (lastPref === null) try { const v = localStorage.getItem('labsound.volumeDb'); if (v !== null && Number.isFinite(Number(v))) pref = Number(v); } catch { /* storage unavailable */ }
  if (pref === MUTED_VOLUME_DB) return 0;
  // Lowering the preference lowers synthesized sounds by the same amount; raising it never boosts them past
  // their calibrated level (Astra 6.3 audit N3).
  return Math.min(1, 10 ** ((pref - DEFAULT_START_DB) / 20));
}
/** Shared output for synthesized sounds, so the starting-volume preference governs them like the playback engine. */
export function synthOutput(context: AudioContext): AudioNode {
  if (!bus || bus.context !== context) {
    const node = context.createGain();
    node.gain.value = busGain();
    node.connect(context.destination);
    bus = { context, node };
  }
  return bus.node;
}

/** Read before awaiting the AudioContext; if it changed afterwards, Stop All happened meanwhile and the start must not sound. */
export function stopAllGeneration(): number { return stopGeneration; }

export function registerSound(id: string, stop: Stopper, { pending = false } = {}): void {
  let set = stoppers.get(id);
  if (!set) stoppers.set(id, (set = new Set()));
  if (set.has(stop)) return;
  set.add(stop);
  // Pending work can be cancelled locally before it emits any sound.
  if (!pending) tabChannel?.postMessage({ type: 'started', tabId });
  notify();
}
/** With `stop`, removes only that sound; without it, every sound under `id`. */
export function unregisterSound(id: string, stop?: Stopper): void {
  const set = stoppers.get(id);
  if (!set) return;
  const removed = stop ? set.delete(stop) : set.size > 0;
  if (!stop) set.clear();
  if (set.size === 0) stoppers.delete(id);
  if (removed) notify();
}
export function stopAll(): void {
  stopGeneration++;
  const all = [...stoppers.values()].flatMap((set) => [...set]);
  stoppers.clear();
  for (const stop of all) {
    try { stop(); } catch { /* a failing stopper must not block the others */ }
  }
  notify();
}
export function activeCount(): number {
  let n = 0;
  for (const set of stoppers.values()) n += set.size;
  return n;
}
export function onActiveChange(cb: (active: number) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
function notify() { const n = activeCount(); for (const l of listeners) l(n); }

export function dbToGain(db: number): number { return Math.pow(10, db / 20); }

if (typeof window !== 'undefined') {
  if (typeof window.BroadcastChannel === 'function') {
    tabId = Array.from(window.crypto.getRandomValues(new Uint32Array(4))).join('-');
    try {
      tabChannel = new BroadcastChannel('labsound.audio');
      tabChannel.onmessage = ({ data }) => {
        if (data?.type === 'started' && typeof data.tabId === 'string' && data.tabId !== tabId) stopAll();
      };
    } catch { /* channel unavailable in this browsing context */ }
  }
  // Stop on page hide (navigation, tab close) — never keep sounding in background unexpectedly.
  window.addEventListener('pagehide', stopAll);
  window.addEventListener('labsound:stop-all', stopAll);
  window.addEventListener('labsound:volume', (e) => {
    const v = Number((e as CustomEvent<number>).detail);
    if (Number.isFinite(v)) lastPref = v;
    if (bus) bus.node.gain.setTargetAtTime(busGain(), bus.context.currentTime, 0.02);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && stoppers.size > 0) stopAll();
  });
}
