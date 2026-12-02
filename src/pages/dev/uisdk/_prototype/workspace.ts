export type Side = 'left' | 'right';
export const minWidth = 144;
export const maxWidth = 280;
export const initialWidth = 196;
export const smallStep = 1;
export const largeStep = 16;

export function size(width: number): number {
  return Math.min(maxWidth, Math.max(minWidth, Math.round(width)));
}

function storageKey(el: HTMLElement, side: Side): string {
  const variant = el.closest<HTMLElement>('[data-variant]')?.dataset.variant;
  return `labsound:uisdk:${variant}:${side}`;
}

export function restoreWidth(el: HTMLElement, side: Side): number {
  try {
    const stored = window.localStorage.getItem(storageKey(el, side));
    if (stored !== null && Number.isFinite(Number(stored))) return size(Number(stored));
  } catch {
    // Storage can be disabled in private browsing.
  }
  return initialWidth;
}

export function persistWidth(el: HTMLElement, side: Side, width: number): void {
  try {
    window.localStorage.setItem(storageKey(el, side), String(width));
  } catch {
    // Keep the in-memory layout when storage is blocked.
  }
}

export function paintWidth(el: HTMLElement, side: Side, width: number): void {
  el.closest<HTMLElement>('.workspace')?.style.setProperty(`--${side}-pane`, `${width}px`);
}

export function panelLabel(side: Side): string {
  return side === 'left' ? 'Library files' : 'Inspector';
}
