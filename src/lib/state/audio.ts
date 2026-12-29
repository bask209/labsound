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

const VOLUME_KEY = 'labsound.volumeDb';
const UNMUTED_KEY = 'labsound.unmutedVolumeDb';
let preference = { db: DEFAULT_VOLUME_DB, muted: false };
let muteGeneration = 0;
const volumeListeners = new Set<() => void>();

export function volumePreference(): Readonly<typeof preference> { return preference; }
export function onVolumePreference(listener: () => void): () => void {
  volumeListeners.add(listener);
  return () => { volumeListeners.delete(listener); };
}

/** Whether LabSound muted any part of a presentation, even if already unmuted again. */
export function mutedPresentation(): () => boolean {
  const { muted } = preference;
  const generation = muteGeneration;
  return () => muted || generation !== muteGeneration;
}

function readVolume(key: string, fallback: number): number {
  try {
    const stored = localStorage.getItem(key);
    if (stored !== null && Number.isFinite(Number(stored))) return Number(stored);
  } catch { /* storage unavailable */ }
  return fallback;
}

function applyVolume(value: number, restoredDb = preference.db): void {
  if (!Number.isFinite(value)) return;
  const muted = value === MUTED_VOLUME_DB;
  const db = Math.min(-6, Math.max(-59, muted ? restoredDb : value));
  if (db === preference.db && muted === preference.muted) return;
  if (muted && !preference.muted) muteGeneration++;
  preference = { db, muted };
  if (bus) {
    const { gain } = bus.node, t = bus.context.currentTime;
    gain.cancelScheduledValues(t);
    if (muted) gain.setValueAtTime(0, t);
    else gain.setTargetAtTime(busGain(), t, 0.02);
  }
  for (const listener of volumeListeners) listener();
}

export function setVolumePreference(value: number): void {
  if (!Number.isFinite(value) || value === (preference.muted ? MUTED_VOLUME_DB : preference.db)) return;
  try {
    if (value === MUTED_VOLUME_DB) localStorage.setItem(UNMUTED_KEY, String(preference.db));
    localStorage.setItem(VOLUME_KEY, String(value));
  } catch { /* storage unavailable */ }
  applyVolume(value);
  // The numeric event is also used to invalidate fixed-volume ABX conditions.
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('labsound:volume', { detail: value }));
}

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

let bus: { context: AudioContext; node: GainNode } | null = null;
function busGain(): number {
  if (preference.muted) return 0;
  // Raising the preference never boosts synthesized sounds past their calibrated level.
  return Math.min(1, dbToGain(preference.db - DEFAULT_VOLUME_DB));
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
  const stored = readVolume(VOLUME_KEY, DEFAULT_VOLUME_DB);
  applyVolume(stored, readVolume(UNMUTED_KEY, DEFAULT_VOLUME_DB));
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
  window.addEventListener('labsound:volume', (e) => applyVolume((e as CustomEvent<number>).detail));
  window.addEventListener('storage', (event) => {
    if (event.key !== VOLUME_KEY || document.documentElement.hasAttribute('data-abx-trial')) return;
    const value = event.newValue === null ? DEFAULT_VOLUME_DB : Number(event.newValue);
    if (value === MUTED_VOLUME_DB) applyVolume(value, readVolume(UNMUTED_KEY, preference.db));
    window.dispatchEvent(new CustomEvent('labsound:volume', { detail: value }));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && stoppers.size > 0) stopAll();
  });
}
