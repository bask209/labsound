/**
 * The single playback session for the app (spec 06: one AudioContext, one
 * common worklet transport). Islands borrow it; the last owner to claim it
 * decides what is loaded. Global "stop all" pauses it.
 */
import { PlaybackEngine } from '../playback/engine';
import type { PlaybackState } from '../../contracts';
import { getAudioContext, MUTED_VOLUME_DB, registerSound, unregisterSound } from './audio';
import { emitRouteChange, markEngineStarted, reportUnderrun } from './route';

let engineP: Promise<PlaybackEngine> | null = null;
let owner: string | null = null;
let lastUnderruns = 0;

export async function getEngine(): Promise<PlaybackEngine> {
  engineP ??= (async () => {
    const context = await getAudioContext();
    const engine = await PlaybackEngine.create({ context });
    markEngineStarted();
    // User's starting volume preference (Settings), digital, ≤ −6 dB; never above the engine's safe maximum.
    // The header Mute stores MUTED_VOLUME_DB; recordings then play at −120 dB (inaudible, but finite so saved
    // test conditions stay valid). Any other value is clamped to the adjustable −60…−6 dB range.
    const applyVol = (v: number) => {
      if (!Number.isFinite(v)) return;
      engine.setVolumeDb(v === MUTED_VOLUME_DB ? -120 : Math.min(-6, Math.max(-60, v)));
    };
    try { const v = localStorage.getItem('labsound.volumeDb'); if (v !== null) applyVol(Number(v)); } catch { /* ignore */ }
    window.addEventListener('labsound:volume', (e) => applyVol((e as CustomEvent<number>).detail));
    const pauseEngine = () => engine.pause();
    engine.onState((state: PlaybackState, event) => {
      if (state.underruns > lastUnderruns) { reportUnderrun(state.underruns - lastUnderruns); lastUnderruns = state.underruns; }
      if (event?.type === 'route-change') emitRouteChange(event.source);
      if (state.status === 'playing') registerSound('playback-engine', pauseEngine);
      else unregisterSound('playback-engine');
    });
    return engine;
  })();
  engineP.catch(() => { engineP = null; });
  return engineP;
}

/** Claim the shared engine for an island; returns true if ownership changed (caller must reload slots). */
export function claim(id: string): boolean {
  const changed = owner !== id;
  owner = id;
  if (changed) for (const fn of [...ownerListeners]) fn(id);
  return changed;
}
const ownerListeners = new Set<(owner: string) => void>();
/** Notified when another island takes the engine, so a player that lost it stops showing (and commanding) its transport. */
export function onOwnerChange(fn: (owner: string) => void): () => void { ownerListeners.add(fn); return () => { ownerListeners.delete(fn); }; }
export function currentOwner() { return owner; }
