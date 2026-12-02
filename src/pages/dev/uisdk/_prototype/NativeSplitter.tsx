import { useEffect, useRef, useState } from 'preact/hooks';
import { initialWidth, largeStep, maxWidth, minWidth, paintWidth, panelLabel, persistWidth, restoreWidth, size, smallStep, type Side } from './workspace';

export function NativeSplitter({ side }: { side: Side }) {
  const element = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(initialWidth);
  const drag = useRef<{ id: number; start: number; original: number; current: number } | undefined>(undefined);
  const direction = side === 'left' ? 1 : -1;

  useEffect(() => {
    const el = element.current!;
    setWidth(restoreWidth(el, side));
  }, [side]);
  useEffect(() => paintWidth(element.current!, side, width), [side, width]);

  function commit(el: HTMLElement, next: number) {
    const clamped = size(next);
    setWidth(clamped);
    persistWidth(el, side, clamped);
  }

  return <div
    ref={element}
    class="splitter"
    role="separator"
    tabIndex={0}
    aria-label={panelLabel(side)}
    aria-controls={`pane-${side}`}
    aria-orientation="vertical"
    aria-valuemin={minWidth}
    aria-valuemax={maxWidth}
    aria-valuenow={width}
    onKeyDown={(event) => {
      const el = event.currentTarget;
      const step = event.shiftKey ? largeStep : smallStep;
      if (event.key === 'Home') commit(el, minWidth);
      else if (event.key === 'End') commit(el, maxWidth);
      else if (event.key === 'ArrowRight') commit(el, width + step * direction);
      else if (event.key === 'ArrowLeft') commit(el, width - step * direction);
      else if (event.key === 'Escape' && drag.current) {
        const { id, original } = drag.current;
        drag.current = undefined;
        el.releasePointerCapture(id);
        setWidth(original);
      } else return;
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
      active.current = size(active.original + (event.clientX - active.start) * direction);
      setWidth(active.current);
    }}
    onPointerUp={(event) => {
      if (drag.current?.id !== event.pointerId) return;
      commit(event.currentTarget, drag.current.current);
      drag.current = undefined;
    }}
    onLostPointerCapture={(event) => {
      if (drag.current?.id !== event.pointerId) return;
      setWidth(drag.current.original);
      drag.current = undefined;
    }}
  />;
}
