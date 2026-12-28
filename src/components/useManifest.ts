import { useEffect, useRef, useState } from 'preact/hooks';
import { failureCode } from './games/failure';
import { loadManifest, type Clip } from '../lib/state/library';

const LOADED = 'labsound:manifest';

/** The Retry button is gone once the list is here: hand focus to the room's first control instead of the page. */
function keepFocus() {
  const now = document.activeElement;
  if (now && now !== document.body && now.isConnected) return;
  const visible = [...document.querySelectorAll<HTMLElement>('main select:not(:disabled), main button:not(:disabled):not([aria-disabled="true"])')].find((e) => e.getClientRects().length);
  visible?.focus();
}

export interface ManifestLoad {
  clips: Clip[];
  /** Error code for the list of recordings, `E_CONNECTION` when the network is to blame. */
  error: string | null;
  /** The list is being asked for again after a failure. */
  retrying: boolean;
  retry: () => void;
}

/** The list of recordings, filtered, with a retry. Every caller shares the one request in `loadManifest`. */
export function useManifest(select?: (clip: Clip) => boolean): ManifestLoad {
  const [clips, setClips] = useState<Clip[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const filter = useRef(select);
  filter.current = select;
  const refocus = useRef(false);
  const failed = useRef(false);
  failed.current = error !== null;
  useEffect(() => {
    let live = true;
    loadManifest().then((m) => {
      if (!live) return;
      setClips(filter.current ? m.clips.filter(filter.current) : m.clips); setError(null); setRetrying(false);
      if (refocus.current) { refocus.current = false; requestAnimationFrame(() => requestAnimationFrame(keepFocus)); }
      dispatchEvent(new Event(LOADED));
    }).catch((e) => { if (live) { setError(failureCode(e)); setRetrying(false); } });
    // Another part of the page got the list: this one does not need its own Retry.
    const again = () => { if (failed.current) setAttempt((n) => n + 1); };
    addEventListener(LOADED, again);
    return () => { live = false; removeEventListener(LOADED, again); };
  }, [attempt]);
  return { clips, error, retrying, retry: () => { refocus.current = true; setRetrying(true); setAttempt((n) => n + 1); } };
}
