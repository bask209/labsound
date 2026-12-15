/** Global progressive-disclosure preference + per-island persisted state helpers. */
import { useEffect, useState } from 'preact/hooks';

export type Depth = 'explore' | 'understand' | 'investigate';
/** Lightest to deepest. Explore = play + plain words; Understand = concepts, measurements, the key formula;
 *  Investigate = full equations, parameters, raw data and limitations. */
export const DEPTHS: readonly Depth[] = ['explore', 'understand', 'investigate'];
const KEY = 'labsound.depth';
const EVT = 'labsound:depth';

/** Mirror the level on <html data-depth> so server-rendered, CSS-gated blocks follow it too. */
export function applyDepthToDocument(d: Depth = getDepth()) {
  if (typeof document !== 'undefined') document.documentElement.dataset.depth = d;
}

export function getDepth(): Depth {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'explore' || v === 'understand' || v === 'investigate') return v;
  } catch { /* storage blocked */ }
  return 'explore';
}
export function setDepth(d: Depth) {
  try { localStorage.setItem(KEY, d); } catch { /* ignore */ }
  applyDepthToDocument(d);
  window.dispatchEvent(new CustomEvent(EVT, { detail: d }));
}
export function useDepth(): [Depth, (d: Depth) => void] {
  const [d, setD] = useState<Depth>('explore');
  useEffect(() => {
    setD(getDepth());
    const on = (e: Event) => setD((e as CustomEvent<Depth>).detail);
    window.addEventListener(EVT, on);
    return () => window.removeEventListener(EVT, on);
  }, []);
  return [d, setDepth];
}
export const depthIndex = (d: Depth) => DEPTHS.indexOf(d);
export const atLeast = (d: Depth, min: Depth) => depthIndex(d) >= depthIndex(min);
/** True only at exactly this level or lighter (e.g. plain-language notes that deeper levels replace). */
export const atMost = (d: Depth, max: Depth) => depthIndex(d) <= depthIndex(max);

/**
 * Session-scoped state that survives a language switch (same tab), keyed by a
 * stable id. Never stores audio or file names.
 */
export function usePersisted<T>(id: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(initial);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(`labsound.state.${id}`);
      if (raw) setV({ ...initial, ...JSON.parse(raw) });
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    try { sessionStorage.setItem(`labsound.state.${id}`, JSON.stringify(v)); } catch { /* ignore */ }
  }, [v]);
  return [v, setV];
}

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Trigger a file download of JSON/CSV produced locally. */
export function downloadText(name: string, text: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
