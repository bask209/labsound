import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, PlaybackState } from '../../contracts';
import { PlaybackEngine } from '../../lib/playback/engine';
import { requireBudget } from '../../lib/memory/budget';
import { stopAllGeneration } from '../../lib/state/audio';
import { claim, currentOwner, getEngine, onOwnerChange } from '../../lib/state/session';

export type RoomPosition = Pick<PlaybackState, 'positionFrames' | 'contextRate' | 'underruns' | 'status'>;

export function useRoomLoop(id: string, audio: (() => DecodedAudio) | null, gainDb: number, loopMode: 'exact' | 'click-reduced' = 'exact') {
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const player = useRef<PlaybackEngine | undefined>(undefined);
  const state = useRef<PlaybackState | undefined>(undefined);
  const scopes = useRef(new Map<string, ReturnType<typeof PlaybackEngine.scopeSource>>());
  const positions = useMemo(() => {
    const listeners = new Set<() => void>();
    return {
      get: (): RoomPosition | undefined => state.current,
      getAudio: () => scopes.current.get(state.current?.activeSlot ?? '')?.audio,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      },
      notify() { for (const listener of listeners) listener(); },
    };
  }, []);
  const unsubscribe = useRef<(() => void) | undefined>(undefined);
  const wanted = useRef(audio);
  wanted.current = audio;
  const loaded = useRef<(() => DecodedAudio) | undefined>(undefined);
  const loading = useRef(false);
  const pendingSlot = useRef<string | undefined>(undefined);
  const generation = useRef(0);
  /** Stop All, or a sound started since the press, cancels a start that is still loading. */
  const pressedAt = useRef(0);

  function release() {
    generation.current++;
    unsubscribe.current?.();
    unsubscribe.current = undefined;
    loaded.current = undefined;
    pendingSlot.current = undefined;
    player.current = undefined;
    state.current = undefined;
    for (const scope of scopes.current.values()) scope.release();
    scopes.current.clear();
    positions.notify();
    setPlaying(false);
    setBusy(false);
  }

  async function sync() {
    const engine = player.current;
    const source = wanted.current;
    if (!engine || !source || currentOwner() !== id || loading.current || pendingSlot.current || loaded.current === source) return;
    const version = generation.current;
    const first = !loaded.current;
    const a = `${id}-a`, b = `${id}-b`;
    const slot = state.current?.activeSlot === a ? b : a;
    loading.current = true;
    try {
      const next = source();
      const scope = PlaybackEngine.scopeSource(next, (bytes) => requireBudget(bytes + PlaybackEngine.sharedPcmBytes()));
      const previous = scopes.current.get(slot);
      scopes.current.set(slot, scope);
      try {
        await engine.load(slot, scope.audio, gainDb);
      } catch (cause) {
        previous?.release();
        throw cause;
      }
      previous?.release();
      if (version !== generation.current) return;
      if (first && stopAllGeneration() !== pressedAt.current) { release(); return; }
      loaded.current = source;
      if (state.current?.activeSlot !== slot) {
        pendingSlot.current = slot;
        engine.switchTo(slot);
      }
      if (first) {
        const rate = engine.diagnostics().contextRate.value ?? next.sampleRate;
        engine.setLoop({ start: 0, end: Math.round(next.frames * rate / next.sampleRate), sampleRate: rate }, loopMode);
        engine.seek(0);
        await engine.play();
      }
    } catch {
      if (version === generation.current) { release(); setError(true); }
    } finally {
      loading.current = false;
      if (player.current && wanted.current !== loaded.current) void sync();
    }
  }

  useEffect(() => {
    const off = onOwnerChange((owner) => { if (owner !== id) release(); });
    return () => { off(); release(); };
  }, [id]);

  useEffect(() => {
    if (!audio && player.current) release();
    else if (state.current?.status === 'playing') void sync();
  }, [audio]);

  async function toggle() {
    if (busy || !wanted.current) return;
    if (player.current) { release(); return; }
    setBusy(true);
    setError(false);
    const version = ++generation.current;
    pressedAt.current = stopAllGeneration();
    try {
      const engine = await getEngine();
      if (version !== generation.current) return;
      claim(id);
      engine.stop();
      engine.setLoop(null);
      player.current = engine;
      unsubscribe.current = engine.onState((snapshot) => {
        const stopped = state.current?.status === 'playing' && snapshot.status === 'paused';
        state.current = snapshot;
        if (stopped) queueMicrotask(() => {
          if (generation.current === version && state.current?.status === 'paused') release();
        });
        if (pendingSlot.current === snapshot.activeSlot) pendingSlot.current = undefined;
        setPlaying(snapshot.status === 'playing');
        positions.notify();
        if (snapshot.status === 'playing') void sync();
      });
      await sync();
    } catch {
      if (version === generation.current) { release(); setError(true); }
    } finally {
      if (version === generation.current) setBusy(false);
    }
  }

  return { playing, busy, error, toggle, stop: release, positions };
}
export type RoomPositions = ReturnType<typeof useRoomLoop>['positions'];
