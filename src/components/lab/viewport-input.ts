import { boundedView, homeView, zoomAround, type View } from '../spectro/coordinates';

type Point = { x: number; y: number };
type Interval = [number, number];
type Input = {
  plot(): { x: number; y: number; w: number; h: number } | undefined;
  get(): View;
  set(view: View): void;
  seconds(point: Point): number;
  probe(point: Point, seek?: boolean): void;
  preview(interval: Interval | null): void;
  select(interval: Interval): void;
};

export function bindViewportInput(element: HTMLCanvasElement, input: Input): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  const pointers = new Map<number, { clientX: number; clientY: number }>();
  let anchor = 0.5;
  let gesture: { view: View; start: Point; distance: number; selecting: boolean; moved: boolean } | null = null;

  function relative(event: { clientX: number; clientY: number }) {
    const plot = input.plot();
    if (!plot) return;
    const rect = element.getBoundingClientRect();
    return { x: (event.clientX - rect.left - plot.x) / plot.w, y: (event.clientY - rect.top - plot.y) / plot.h };
  }

  function inside(point: Point | undefined): point is Point {
    return !!point && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
  }

  function pinch() {
    if (pointers.size !== 2) return;
    const [a, b] = pointers.values();
    const center = relative({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 });
    if (center) return { center, distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)) };
  }

  function interval(start: Point, end: Point): Interval {
    const a = input.seconds(start), b = input.seconds(end);
    return a < b ? [a, b] : [b, a];
  }

  function probe(point: Point, seek = false) {
    anchor = point.x;
    input.probe(point, seek);
  }

  element.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const view = input.get();
    const width = input.plot()?.w;
    if (!width) return;
    let next: View;
    if (event.key === '+' || event.key === '=') next = zoomAround(view, view.zoom * 1.25, anchor);
    else if (event.key === '-') next = zoomAround(view, view.zoom * 0.8, anchor);
    else if (event.key === '0') next = homeView;
    else if (event.shiftKey && event.key === 'ArrowLeft') next = boundedView({ ...view, x: view.x + 24 / width });
    else if (event.shiftKey && event.key === 'ArrowRight') next = boundedView({ ...view, x: view.x - 24 / width });
    else return;
    event.preventDefault();
    input.set(next);
  }, { signal });

  element.addEventListener('wheel', (event) => {
    const point = relative(event);
    if (!inside(point)) return;
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1;
    const view = input.get();
    input.set(zoomAround(view, view.zoom * Math.exp(-event.deltaY * units * 0.002), point.x));
    probe(point);
  }, { passive: false, signal });

  element.addEventListener('pointerdown', (event) => {
    const point = relative(event);
    if (event.button !== 0 || !inside(point) || pointers.size >= 2) return;
    if (pointers.size && event.pointerType !== 'touch') return;
    pointers.set(event.pointerId, event);
    element.focus({ preventScroll: true });
    element.setPointerCapture(event.pointerId);
    const pair = pinch();
    if (pair) input.preview(null);
    gesture = { view: input.get(), start: pair?.center ?? point, distance: pair?.distance ?? 0, selecting: !pair && event.shiftKey, moved: !!pair };
    if (!pair) probe(point);
  }, { signal });

  element.addEventListener('pointermove', (event) => {
    const point = relative(event);
    if (!point) return;
    if (!gesture || !pointers.has(event.pointerId)) {
      if (!gesture && inside(point)) probe(point);
      return;
    }
    pointers.set(event.pointerId, event);
    const pair = pinch();
    if (pair && gesture.distance) {
      input.set(zoomAround(gesture.view, gesture.view.zoom * pair.distance / gesture.distance, gesture.start.x, pair.center.x));
      if (inside(pair.center)) probe(pair.center);
      return;
    }
    const dx = point.x - gesture.start.x;
    if (Math.abs(dx) * (input.plot()?.w ?? 0) >= 3) gesture.moved = true;
    if (!gesture.moved) return;
    if (gesture.selecting) input.preview(interval(gesture.start, point));
    else input.set(boundedView({ ...gesture.view, x: gesture.view.x + dx }));
    if (inside(point)) probe(point);
  }, { signal });

  function finish(event: PointerEvent) {
    if (!gesture || !pointers.delete(event.pointerId)) return;
    const point = relative(event);
    if (event.type === 'pointerup' && !gesture.distance && point) {
      if (gesture.selecting && gesture.moved) {
        const selected = interval(gesture.start, point);
        if (selected[1] > selected[0]) input.select(selected);
      } else if (!gesture.selecting && !gesture.moved && inside(point)) probe(point, true);
    }
    input.preview(null);
    const remaining = pointers.values().next().value;
    const start = remaining && relative(remaining);
    gesture = start ? { view: input.get(), start, distance: 0, selecting: false, moved: true } : null;
  }
  element.addEventListener('pointerup', finish, { signal });
  element.addEventListener('lostpointercapture', finish, { signal });
  return () => controller.abort();
}
