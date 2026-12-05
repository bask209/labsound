export const paneBounds = {
  files: { min: 200, max: 360, initial: 236 },
  inspector: { min: 300, max: 520, initial: 350 },
} as const;
export type Pane = keyof typeof paneBounds;

const storageKey = 'labsound.lab.panes';

export function paneWidth(pane: Pane, width: number): number {
  const { min, max, initial } = paneBounds[pane];
  return Number.isFinite(width) ? Math.min(max, Math.max(min, Math.round(width))) : initial;
}

function storedWidths(): Partial<Record<Pane, number>> {
  const value = JSON.parse(window.localStorage.getItem(storageKey) ?? '{}');
  return value && typeof value === 'object' ? value : {};
}

export function restoreWidth(pane: Pane): number {
  try {
    return paneWidth(pane, storedWidths()[pane] ?? NaN);
  } catch {
    return paneBounds[pane].initial;
  }
}

export function persistWidth(pane: Pane, width: number): void {
  try {
    let previous: Partial<Record<Pane, number>>;
    try {
      previous = storedWidths();
    } catch {
      previous = {};
    }
    window.localStorage.setItem(storageKey, JSON.stringify({ ...previous, [pane]: width }));
  } catch {
    // Keep the in-memory width when storage is unavailable.
  }
}

export function paintWidth(element: HTMLElement, pane: Pane, width: number): void {
  element.closest<HTMLElement>('.lab__bench')?.style.setProperty(`--lab-${pane}-width`, `${width}px`);
}
