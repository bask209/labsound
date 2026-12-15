/**
 * Small shared helpers for the format visuals (formats lane): DPR-aware canvas setup,
 * theme colours from CSS custom properties and a theme-change hook.
 */
import { useEffect, useState } from 'preact/hooks';

export function prepCanvas(c: HTMLCanvasElement, cssHeight?: number) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = c.clientWidth || 600, h = cssHeight ?? (c.clientHeight || 300);
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

export function cssVar(el: Element, name: string, fallback: string) {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

export interface Palette { ink: string; ink2: string; ink3: string; grid: string; paper: string; a: string; b: string; c: string; d: string; uv: string; pink: string; lemon: string; line: string }
export function palette(el: Element): Palette {
  const v = (n: string, f: string) => cssVar(el, n, f);
  return {
    ink: v('--ink', '#1A0B47'), ink2: v('--ink-2', '#463A75'), ink3: v('--ink-3', '#6A5F96'), grid: v('--data-grid', '#ECE7FF'), paper: v('--paper', '#fff'),
    a: v('--data-a', '#0072B2'), b: v('--data-b', '#D55E00'), c: v('--data-c', '#009E73'), d: v('--data-d', '#CC79A7'),
    uv: v('--uv', '#5B2EFF'), pink: v('--pink', '#FF3D8B'), lemon: v('--lemon', '#FFE14D'), line: v('--line', '#DCD4FA'),
  };
}

/** Re-render on theme switches and on element resize. Returns a counter to put in effect deps. */
export function useRedraw(el: { current: Element | null }): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const on = () => setTick((x) => x + 1);
    addEventListener('labsound:theme', on);
    const node = el.current;
    let ro: ResizeObserver | null = null;
    if (node && typeof ResizeObserver !== 'undefined') {
      let w = 0;
      ro = new ResizeObserver(([e]) => { const nw = Math.round(e.contentRect.width); if (nw !== w) { w = nw; on(); } });
      ro.observe(node);
    }
    return () => { removeEventListener('labsound:theme', on); ro?.disconnect(); };
  }, []);
  return tick;
}

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
