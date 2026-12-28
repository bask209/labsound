import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio } from '../contracts';
import { PlaybackEngine } from '../lib/playback/engine';
import { loopExcerpt } from '../lib/playback/loop';
import { stopAllGeneration } from '../lib/state/audio';
import { claim, currentOwner, getEngine, onOwnerChange } from '../lib/state/session';

interface Side {
  audio: DecodedAudio;
  gain: number;
}

type Prepared<V extends string> = Readonly<Record<V, Side>>;

/** Keep offline measurements independent of the shared, gesture-gated transport. */
export function useComparisonPlayback<V extends string>(
  owner: string,
  prepared: Prepared<V> | null,
  setError: (code: string | null) => void,
  /** Repeat a short excerpt until the visitor stops it. */
  loop = false,
) {
  const [now, setNow] = useState<V | null>(null);
  const [starting, setStarting] = useState(false);
  const positionSeconds = useRef(0);
  const latest = useRef(prepared);
  latest.current = prepared;
  const repeat = useRef(loop);
  repeat.current = loop;
  const transport = useRef<{
    engine?: PlaybackEngine;
    loaded?: Prepared<V>;
    playing: V | null;
    request: number;
    unsubscribe?: () => void;
    releases: (() => boolean)[];
  }>({ playing: null, request: 0, releases: [] });
  const state = transport.current;

  function release() {
    state.unsubscribe?.();
    state.unsubscribe = undefined;
    state.loaded = undefined;
    for (const releaseSlot of state.releases.splice(0)) releaseSlot();
  }

  function reset() {
    state.request++;
    if (currentOwner() === owner) state.engine?.stop();
    release();
    state.playing = null;
    setNow(null);
    setStarting(false);
  }

  function stop() {
    state.request++;
    if (!state.loaded) release();
    if (currentOwner() === owner) state.engine?.pause();
    state.playing = null;
    setNow(null);
    setStarting(false);
  }

  async function hear(side: V): Promise<void> {
    const version = latest.current;
    if (!version) return;
    const request = ++state.request;
    const generation = stopAllGeneration();
    const wanted = () => state.request === request && stopAllGeneration() === generation;
    const current = () => wanted() && latest.current === version;
    // The whole recording can replace its first seconds just as the visitor presses: the press then plays that.
    const superseded = () => { if (wanted() && latest.current) return hear(side); };
    const slot = (key: V) => `${owner}:${key}`;
    setError(null);
    setStarting(true);
    try {
      const engine = await getEngine();
      if (!current()) return superseded();
      state.engine = engine;
      if (claim(owner) || state.loaded !== version) {
        state.unsubscribe?.();
        engine.stop();
        engine.setLoop(null);
        release();
        for (const key of Object.keys(version) as V[]) {
          const { audio, gain } = version[key];
          const scoped = PlaybackEngine.scopeSource(audio, () => {});
          state.releases.push(scoped.release);
          await engine.load(slot(key), scoped.audio, gain);
          if (!current()) return superseded();
        }
        if (repeat.current) loopExcerpt(engine, Object.values<Side>(version).map(({ audio }) => audio));
        state.loaded = version;
      }
      state.unsubscribe?.();
      state.unsubscribe = engine.onState((s, event) => {
        if (event?.type === 'error') setError(event.code);
        positionSeconds.current = s.positionFrames / s.contextRate;
        state.playing = s.status === 'playing' ? side : null;
        setNow(state.playing);
      });
      engine.switchTo(slot(side));
      if (!state.playing) await engine.play();
    } catch (error) {
      if (!current()) return;
      reset();
      setError((error as { code?: string })?.code ?? 'E_NO_AUDIO_CONTEXT');
    } finally {
      if (state.request === request) setStarting(false);
    }
  }

  useEffect(() => {
    const off = onOwnerChange((next) => { if (next !== owner) reset(); });
    return () => { off(); reset(); };
  }, []);

  // Preserve live comparisons when an offline parameter change produces a new version.
  useEffect(() => {
    if (prepared && state.playing && currentOwner() === owner) void hear(state.playing);
  }, [prepared]);

  /** `active` covers the moment between a press and its sound: what was pressed must not be replaced under it. */
  return { now, positionSeconds, active: now !== null || starting, hear, stop, reset };
}
