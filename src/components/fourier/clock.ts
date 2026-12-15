/**
 * Visual clock shared by every Fourier view (2D phasors, 3D helices, waveform cursor).
 * Time is measured in periods of the fundamental and runs in slow motion: a real
 * 220 Hz phasor turns 220 times a second, far beyond what a screen can show, so the
 * views turn at `speed` periods per second and say so.
 */
export interface FourierClock {
  /** Current time in fundamental periods. */
  readonly t: number;
  readonly running: boolean;
  speed: number;
  play(): void;
  pause(): void;
  set(t: number): void;
  subscribe(fn: () => void): () => void;
  dispose(): void;
}

export function createClock(opts: { speed?: number; running?: boolean; now?: () => number; raf?: (cb: FrameRequestCallback) => number; caf?: (id: number) => void } = {}): FourierClock {
  const now = opts.now ?? (() => performance.now());
  const raf = opts.raf ?? ((cb) => requestAnimationFrame(cb));
  const caf = opts.caf ?? ((id) => cancelAnimationFrame(id));
  const listeners = new Set<() => void>();
  let t = 0, running = Boolean(opts.running), last = now(), frame = 0;
  const emit = () => { for (const fn of listeners) fn(); };
  const tick = () => {
    frame = 0;
    if (!running) return;
    const at = now();
    // Clamp long gaps (background tab, debugger) so the motion never jumps.
    t += Math.min(0.05, Math.max(0, (at - last) / 1000)) * clock.speed;
    last = at;
    emit();
    if (listeners.size) frame = raf(tick);
  };
  const kick = () => { if (running && !frame && listeners.size) { last = now(); frame = raf(tick); } };
  const clock: FourierClock = {
    get t() { return t; },
    get running() { return running; },
    speed: opts.speed ?? 0.25,
    play() { if (running) return; running = true; kick(); emit(); },
    pause() { if (!running) return; running = false; if (frame) caf(frame); frame = 0; emit(); },
    set(v: number) { t = v; emit(); },
    subscribe(fn) {
      listeners.add(fn);
      kick();
      return () => { listeners.delete(fn); if (!listeners.size && frame) { caf(frame); frame = 0; } };
    },
    dispose() { listeners.clear(); if (frame) caf(frame); frame = 0; },
  };
  return clock;
}
