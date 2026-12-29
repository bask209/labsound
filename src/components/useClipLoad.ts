import { useEffect, useRef, useState } from 'preact/hooks';
import { failureCode } from './games/failure';
import { loadVariant, type Clip, type FileAudio, type LoadOptions, type PcmPrefix, type Variant } from '../lib/state/library';

type Loader<A> = (clip: Clip, v: Variant, signal: AbortSignal, options: LoadOptions) => Promise<A>;
interface Loaded<A> { clip?: Clip; prefix: PcmPrefix | null; full: A | null; progress: number; error: string | null }

export interface ClipLoad<A = FileAudio> extends Omit<Loaded<A>, 'clip'> {
  loading: boolean;
  /** Start the download again from zero; a prefix that already arrived stays. */
  retry: () => void;
}

/** Load a clip's FLAC: its first seconds as soon as they decode, then the whole file. */
export function useClipLoad<A = FileAudio>(clip: Clip | undefined, prefixSeconds: number, load = loadVariant as unknown as Loader<A>): ClipLoad<A> {
  const empty: Loaded<A> = { clip, prefix: null, full: null, progress: 0, error: null };
  const [state, setState] = useState(empty);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!clip) return;
    const request = new AbortController();
    const patch = (next: Partial<Loaded<A>>) => {
      if (request.signal.aborted) return;
      setState((old) => {
        const current = old.clip === clip ? old : { ...empty, clip };
        // A retry must not replace a prefix that may be playing.
        return { ...current, ...next, prefix: current.prefix ?? next.prefix ?? null };
      });
    };
    let steps = 0;
    patch({ error: null, progress: 0 });
    load(clip, clip.variants.find((v) => v.id === 'flac')!, request.signal, {
      prefixSeconds: prefixSeconds || undefined,
      onPrefix: (prefix) => patch({ prefix }),
      onProgress: (received, total) => {
        const step = Math.floor(received / total * 25);
        if (step !== steps) { steps = step; patch({ progress: step / 25 }); }
      },
    }).then((full) => patch({ full, error: null }), (error) => patch({ error: failureCode(error) }));
    return () => request.abort();
  }, [clip, attempt]);
  const { prefix, full, progress, error } = state.clip === clip ? state : empty;
  return { prefix, full, progress, error, loading: !!clip && !full && !error, retry: () => setAttempt(attempt + 1) };
}

/** The latest value, frozen while `active`: what the visitor is hearing never changes under them. */
export function useHeld<T>(latest: T, active: boolean): T {
  const held = useRef(latest);
  if (!active) held.current = latest;
  return held.current;
}
