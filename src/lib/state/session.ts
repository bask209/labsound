/**
 * The single playback session for the app (spec 06: one AudioContext, one
 * common worklet transport). Islands borrow it; the last owner to claim it
 * decides what is loaded. Global "stop all" pauses it.
 */
import { PlaybackEngine } from '../playback/engine';
import type { PlaybackState } from '../../contracts';
import { getAudioContext, registerSound, unregisterSound } from './audio';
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
    const applyVol = (v: number) => { if (Number.isFinite(v)) engine.setVolumeDb(Math.min(-6, Math.max(-60, v))); };
    try { const v = localStorage.getItem('labsound.volumeDb'); if (v !== null) applyVol(Number(v)); } catch { /* ignore */ }
    window.addEventListener('labsound:volume', (e) => applyVol((e as CustomEvent<number>).detail));
    engine.onState((state: PlaybackState, event) => {
      if (state.underruns > lastUnderruns) { reportUnderrun(state.underruns - lastUnderruns); lastUnderruns = state.underruns; }
      if (event?.type === 'route-change') emitRouteChange(event.source);
      if (state.status === 'playing') registerSound('playback-engine', () => engine.pause());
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
  return changed;
}
export function currentOwner() { return owner; }
