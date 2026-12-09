import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { paintWidth, paneBounds, paneWidth, persistWidth, restoreWidth, type Pane } from './workspace';

export function NativeSplitter({ pane, label }: { pane: Pane; label: string }) {
  const element = useRef<HTMLDivElement>(null);
  const { min, max, initial } = paneBounds[pane];
  const [width, setWidth] = useState(initial as number);
  const drag = useRef<{ id: number; start: number; original: number; current: number } | undefined>(undefined);
  const direction = pane === 'files' ? 1 : -1;

  useLayoutEffect(() => {
    const restored = restoreWidth(pane);
    if (element.current) paintWidth(element.current, pane, restored);
    setWidth(restored);
  }, [pane]);

  function resize(el: HTMLElement, next: number) {
    const clamped = paneWidth(pane, next);
    paintWidth(el, pane, clamped);
    setWidth(clamped);
    return clamped;
  }

  return <div
    ref={element}
    class="lab__splitter"
    role="separator"
    tabIndex={0}
    aria-label={label}
    aria-controls={`lab-${pane}-pane`}
    aria-orientation="vertical"
    aria-valuemin={min}
    aria-valuemax={max}
    aria-valuenow={width}
    onKeyDown={(event) => {
      const el = event.currentTarget;
      if (drag.current) {
        if (event.key !== 'Escape') return;
        const { id, original } = drag.current;
        drag.current = undefined;
        el.releasePointerCapture(id);
        resize(el, original);
      } else {
        const step = (event.shiftKey ? 48 : 8) * direction;
        let next: number;
        if (event.key === 'Home') next = min;
        else if (event.key === 'End') next = max;
        else if (event.key === 'ArrowRight') next = width + step;
        else if (event.key === 'ArrowLeft') next = width - step;
        else return;
        persistWidth(pane, resize(el, next));
      }
      event.preventDefault();
    }}
    onPointerDown={(event) => {
      if (event.button !== 0 || drag.current) return;
      const el = event.currentTarget;
      el.focus({ preventScroll: true });
      el.setPointerCapture(event.pointerId);
      drag.current = { id: event.pointerId, start: event.clientX, original: width, current: width };
    }}
    onPointerMove={(event) => {
      const active = drag.current;
      if (active?.id !== event.pointerId) return;
      active.current = resize(event.currentTarget, active.original + (event.clientX - active.start) * direction);
    }}
    onPointerUp={(event) => {
      if (drag.current?.id !== event.pointerId) return;
      persistWidth(pane, drag.current.current);
      drag.current = undefined;
    }}
    onLostPointerCapture={(event) => {
      if (drag.current?.id !== event.pointerId) return;
      resize(event.currentTarget, drag.current.original);
      drag.current = undefined;
    }}
  />;
}
