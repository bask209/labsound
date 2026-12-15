/** @jsxImportSource preact */
import { useEffect, useRef } from 'preact/hooks';
import { setupPlot, drawSeries, type PlotFrame } from '../../lib/viz/plot2d';
import type { FourierClock } from './clock';
import { angleAtPeriods, sumAt, type Harmonic } from './helixMath';
import { MAX_AMP } from './PhasorStage';

const N = 720;

export interface PlotLabels {
  time: string; amp: string; harm: string; waveAria: string; specAria: string; stemTag: string;
}

interface WaveProps {
  partials: Harmonic[]; clock: FourierClock; focus: number | undefined; labels: PlotLabels; showCursor: boolean;
}

function pink(el: Element) { return getComputedStyle(el).getPropertyValue('--pink').trim() || '#FF3D8B'; }
function onThemeChange(fn: () => void) {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  window.addEventListener('labsound:theme', fn); mq.addEventListener('change', fn);
  return () => { window.removeEventListener('labsound:theme', fn); mq.removeEventListener('change', fn); };
}

/** Two periods of the mix; a cursor follows the shared clock and the focused harmonic is overlaid. Drag to scrub. */
export function WavePlot({ partials, clock, focus, labels, showCursor }: WaveProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ partials, focus, labels, showCursor });
  live.current = { partials, focus, labels, showCursor };
  const draw = useRef<() => void>(() => {});
  const frame = useRef<PlotFrame | undefined>(undefined);

  useEffect(() => {
    const c = canvas.current!;
    let cache: { key: unknown; xs: Float64Array; ys: Float64Array; lim: number } | undefined;
    function render() {
      const { partials, focus, labels, showCursor } = live.current;
      if (!cache || cache.key !== partials) {
        const xs = new Float64Array(N), ys = new Float64Array(N);
        let peak = 0;
        for (let i = 0; i < N; i++) { xs[i] = (i / (N - 1)) * 2; ys[i] = sumAt(partials, xs[i]); peak = Math.max(peak, Math.abs(ys[i])); }
        cache = { key: partials, xs, ys, lim: Math.max(1.25, Math.ceil(peak * 4) / 4) };
      }
      const f = setupPlot(c, { min: 0, max: 2, label: labels.time }, { min: -cache.lim, max: cache.lim, label: labels.amp }, { padding: { l: 48 } });
      frame.current = f;
      const fp = partials.find((p) => p.n === focus);
      if (fp) {
        const ys = cache.xs.map((x) => fp.amp * Math.sin(angleAtPeriods(fp, x)));
        drawSeries(f, cache.xs, ys, pink(c), 1.5, [5, 4]);
      }
      drawSeries(f, cache.xs, cache.ys, f.colors.room, 2.5);
      if (showCursor) {
        const t = ((clock.t % 2) + 2) % 2;
        const X = f.xToPx(t), Y = f.yToPx(sumAt(partials, t));
        const g = f.ctx;
        g.strokeStyle = f.colors.ink2; g.lineWidth = 1; g.setLineDash([3, 3]);
        g.beginPath(); g.moveTo(X, f.plot.y); g.lineTo(X, f.plot.y + f.plot.h); g.stroke(); g.setLineDash([]);
        g.fillStyle = f.colors.room; g.beginPath(); g.arc(X, Y, 5, 0, Math.PI * 2); g.fill();
      }
    }
    draw.current = render;
    let drag: { resume: boolean } | undefined;
    const toT = (e: PointerEvent) => {
      const f = frame.current; if (!f) return 0;
      const r = c.getBoundingClientRect();
      return Math.min(2, Math.max(0, f.pxToX(e.clientX - r.left)));
    };
    const down = (e: PointerEvent) => {
      if (!e.isPrimary || e.button !== 0) return;
      drag = { resume: clock.running };
      clock.pause();
      // Keep whole turns so other views do not jump: only the position within the 2-period window changes.
      clock.set(Math.floor(clock.t / 2) * 2 + toT(e));
      c.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => { if (drag) clock.set(Math.floor(clock.t / 2) * 2 + toT(e)); };
    const up = (e: PointerEvent) => {
      if (!drag) return;
      if (drag.resume) clock.play();
      drag = undefined;
      if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
    };
    c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    const off = clock.subscribe(() => { if (live.current.showCursor) render(); });
    const ro = new ResizeObserver(render); ro.observe(c);
    const offTheme = onThemeChange(render);
    render();
    return () => {
      off(); ro.disconnect(); offTheme();
      c.removeEventListener('pointerdown', down); c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up);
    };
  }, [clock]);
  useEffect(() => { draw.current(); });
  return <canvas ref={canvas} class="ff__plot ff__plot--scrub" role="img" aria-label={labels.waveAria} />;
}

interface SpecProps {
  amps: number[]; maxH: number; focus: number | undefined; selected: number | undefined; labels: PlotLabels;
  showValues: boolean; formatTag: (n: number, amp: number) => string;
  setHover: (n: number | undefined) => void; select: (n: number | undefined) => void; setAmp: (n: number, amp: number) => void;
  onKey: (e: KeyboardEvent) => void;
}

/** Line spectrum; every column is a handle: drag up/down to set that harmonic's amplitude. */
export function SpectrumPlot(props: SpecProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  live.current = props;
  const draw = useRef<() => void>(() => {});
  const frame = useRef<PlotFrame | undefined>(undefined);

  useEffect(() => {
    const c = canvas.current!;
    function render() {
      const { amps, maxH, focus, selected, labels, showValues, formatTag } = live.current;
      const f = setupPlot(c, { min: 0, max: maxH + 1, label: labels.harm, ticks: [1, 4, 8, 12, 16, 20, 24].filter((v) => v <= maxH) },
        { min: 0, max: 1.4, label: labels.amp }, { padding: { l: 48 } });
      frame.current = f;
      const g = f.ctx;
      const hl = pink(c);
      const base = f.yToPx(0);
      for (let i = 0; i < maxH; i++) {
        const n = i + 1, a = amps[i] ?? 0, X = f.xToPx(n), on = n === focus;
        if (on) { g.fillStyle = hl; g.globalAlpha = 0.14; g.fillRect(X - 9, f.plot.y, 18, f.plot.h); g.globalAlpha = 1; }
        if (a <= 1e-6) {
          // Empty slot: a faint handle shows it can be raised.
          g.strokeStyle = on ? hl : f.colors.grid; g.lineWidth = 1.5;
          g.beginPath(); g.arc(X, base - 1, 3, 0, Math.PI * 2); g.stroke();
          continue;
        }
        const Y = f.yToPx(a);
        g.strokeStyle = on ? hl : n === selected ? f.colors.ink : f.colors.room;
        g.lineWidth = on || n === selected ? 5 : 3;
        g.beginPath(); g.moveTo(X, base); g.lineTo(X, Y); g.stroke();
        g.fillStyle = g.strokeStyle; g.beginPath(); g.arc(X, Y, on ? 6 : 4.5, 0, Math.PI * 2); g.fill();
      }
      const tagN = focus ?? selected;
      if (showValues && tagN) {
        const a = amps[tagN - 1] ?? 0;
        const text = formatTag(tagN, a);
        g.font = '650 12px "Onest Variable", system-ui, sans-serif';
        const w = g.measureText(text).width + 12;
        let x = f.xToPx(tagN) + 10; if (x + w > f.plot.x + f.plot.w) x = f.xToPx(tagN) - 10 - w;
        const y = Math.max(f.plot.y + 2, f.yToPx(a) - 24);
        g.fillStyle = hl; g.beginPath(); g.roundRect(x, y, w, 20, 10); g.fill();
        g.fillStyle = '#1A0B47'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(text, x + 6, y + 10.5);
      }
    }
    draw.current = render;
    const at = (e: PointerEvent) => {
      const f = frame.current; if (!f) return undefined;
      const r = c.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const n = Math.round(f.pxToX(x));
      const amp = Math.min(MAX_AMP, Math.max(0, (f.plot.y + f.plot.h - y) / f.plot.h * 1.4));
      return n >= 1 && n <= live.current.maxH ? { n, amp } : undefined;
    };
    let dragging: number | undefined;
    const down = (e: PointerEvent) => {
      if (!e.isPrimary || e.button !== 0) return;
      const hit = at(e); if (!hit) return;
      dragging = hit.n;
      live.current.select(hit.n);
      live.current.setAmp(hit.n, hit.amp < 0.02 ? 0 : hit.amp);
      c.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    const move = (e: PointerEvent) => {
      const hit = at(e);
      if (dragging) { if (hit) live.current.setAmp(dragging, hit.amp < 0.02 ? 0 : hit.amp); return; }
      if (hit?.n !== live.current.focus) live.current.setHover(hit?.n);
    };
    const up = (e: PointerEvent) => { dragging = undefined; if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId); };
    const leave = () => { if (!dragging) live.current.setHover(undefined); };
    c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('pointerleave', leave);
    const ro = new ResizeObserver(render); ro.observe(c);
    const offTheme = onThemeChange(render);
    render();
    return () => {
      ro.disconnect(); offTheme();
      c.removeEventListener('pointerdown', down); c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); c.removeEventListener('pointerleave', leave);
    };
  }, []);
  useEffect(() => { draw.current(); });
  return <canvas ref={canvas} class="ff__plot ff__plot--handles" tabIndex={0} role="application" aria-label={props.labels.specAria}
    aria-describedby="ff-spec-keys" onKeyDown={(e) => props.onKey(e as unknown as KeyboardEvent)} />;
}

