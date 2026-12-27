export function observeVisibility(elements: Iterable<Element>, update: (visible: boolean) => void) {
  const intersecting = new Set<Element>();
  const sync = () => update(intersecting.size > 0 && !document.hidden);
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) intersecting.add(entry.target);
      else intersecting.delete(entry.target);
    }
    sync();
  });
  for (const element of elements) observer.observe(element);
  document.addEventListener('visibilitychange', sync);
  sync();
  return () => {
    observer.disconnect();
    document.removeEventListener('visibilitychange', sync);
  };
}

export function animateWhenVisible(element: Element, draw: (elapsedMs: number) => void) {
  let frame = 0;
  let last = 0;
  let visible = false;
  const tick = (now: number) => {
    frame = 0;
    if (!visible || document.hidden) return;
    draw(last ? Math.max(0, now - last) : 0);
    last = now;
    frame = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
  };
  const disconnect = observeVisibility([element], (next) => {
    visible = next;
    if (!visible) stop();
    else if (!frame) frame = requestAnimationFrame(tick);
  });
  return () => { disconnect(); stop(); };
}
