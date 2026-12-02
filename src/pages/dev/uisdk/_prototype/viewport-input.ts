import type { ComponentChildren, ComponentType } from 'preact';
import { homeView, type View, type XY } from './coordinates';

export const viewEvent = 'labviewchange';
export type Surface = ComponentType<{ children: ComponentChildren }>;
export type Viewport = {
  get(): View;
  set(view: View): void;
  pan(dx: number, dy: number): void;
  zoom(factor: number, at: XY): void;
};

export function relativePoint(element: HTMLElement, event: { clientX: number; clientY: number }): XY {
  const rect = element.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

export function selectionDrag(element: HTMLElement, event: PointerEvent): boolean {
  return event.shiftKey || element.closest('.plot')?.getAttribute('data-select-mode') === 'true';
}

export function publishView(element: HTMLElement, view: View): void {
  const event = new CustomEvent(viewEvent, { detail: view, bubbles: true });
  element.dispatchEvent(event);
}

export function bindViewportKeys(element: HTMLElement, viewport: Viewport): () => void {
  const center = () => {
    const { width, height } = element.getBoundingClientRect();
    return { x: width / 2, y: height / 2 };
  };
  const actions: Record<string, () => void> = {
    '+': () => viewport.zoom(1.25, center()),
    '=': () => viewport.zoom(1.25, center()),
    '-': () => viewport.zoom(0.8, center()),
    '0': () => viewport.set(homeView),
    ArrowLeft: () => viewport.pan(24, 0),
    ArrowRight: () => viewport.pan(-24, 0),
    ArrowUp: () => viewport.pan(0, 24),
    ArrowDown: () => viewport.pan(0, -24),
  };
  function key(event: KeyboardEvent) {
    const action = Object.hasOwn(actions, event.key) && actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }
  function wheel(event: WheelEvent) {
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1;
    viewport.zoom(Math.exp(-event.deltaY * units * 0.002), relativePoint(element, event));
  }
  const observer = new ResizeObserver(() => {
    viewport.set(viewport.get());
    publishView(element, viewport.get());
  });
  observer.observe(element);
  element.addEventListener('keydown', key);
  element.addEventListener('wheel', wheel, { passive: false });
  return () => {
    observer.disconnect();
    element.removeEventListener('keydown', key);
    element.removeEventListener('wheel', wheel);
  };
}
