import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { boundedView, homeView, zoomAround, type View, type XY } from './coordinates';
import { bindViewportKeys, publishView, relativePoint, selectionDrag, type Viewport } from './viewport-input';

function midpoint(a: XY, b: XY): XY {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function NativeSurface({ children }: { children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current!;
    let view = homeView;
    const points = new Map<number, XY>();
    const viewport: Viewport = {
      get: () => view,
      set(next: View) {
        const { width, height } = element.getBoundingClientRect();
        view = boundedView(next, width, height);
        publishView(element, view);
      },
      pan(dx, dy) {
        viewport.set({ ...view, x: view.x + dx, y: view.y + dy });
      },
      zoom(factor, at) {
        viewport.set(zoomAround(view, view.zoom * factor, at));
      },
    };
    function start(event: PointerEvent) {
      if (event.button !== 0 || selectionDrag(element, event) || points.size === 2) return;
      element.setPointerCapture(event.pointerId);
      element.focus({ preventScroll: true });
      points.set(event.pointerId, relativePoint(element, event));
    }
    function move(event: PointerEvent) {
      const old = points.get(event.pointerId);
      if (!old) return;
      const point = relativePoint(element, event);
      points.set(event.pointerId, point);
      const other = [...points].find(([id]) => id !== event.pointerId)?.[1];
      if (!other) {
        viewport.pan(point.x - old.x, point.y - old.y);
        return;
      }
      const distance = Math.hypot(old.x - other.x, old.y - other.y);
      if (!distance) return;
      const factor = Math.hypot(point.x - other.x, point.y - other.y) / distance;
      viewport.set(zoomAround(view, view.zoom * factor, midpoint(old, other), midpoint(point, other)));
    }
    function end(event: PointerEvent) {
      points.delete(event.pointerId);
    }
    const unbind = bindViewportKeys(element, viewport);
    element.addEventListener('pointerdown', start);
    element.addEventListener('pointermove', move);
    element.addEventListener('lostpointercapture', end);
    return () => {
      unbind();
      element.removeEventListener('pointerdown', start);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('lostpointercapture', end);
    };
  }, []);
  return <div ref={ref} class="plot-frame" role="region" tabIndex={0} aria-label="Spectrogram viewport" aria-describedby="plot-help">{children}</div>;
}
