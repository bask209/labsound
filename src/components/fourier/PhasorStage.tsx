/** @jsxImportSource preact */
import { useEffect, useRef } from 'preact/hooks';
import { themeColors } from '../../lib/viz/plot2d';
import type { FourierClock } from './clock';
import { angleAtPeriods, editFromDrag, phasorChain, sumAt, type Harmonic } from './helixMath';

export const MAX_AMP = 1.3;
const SPAN = 2; // periods of the trace drawn to the right of the circles
const HIT = 18; // px, mouse
const HIT_TOUCH = 24; // px, finger or pen: the nearest dot within this reach wins
const DOT = 4; // dot radius (8 px across)

export interface StageLabels {
  aria: string; harmonicTag: string;
  /** Tick labels along the trace: now, one period ago, two periods ago. */
  ticks: string[];
}

interface Props {
  partials: Harmonic[];
  f0: number;
  clock: FourierClock;
  hover: number | undefined;
  selected: number | undefined;
  showLabels: boolean;
  labels: StageLabels;
  formatHz: (hz: number) => string;
  setHover: (n: number | undefined) => void;
  select: (n: number | undefined) => void;
  onEdit: (n: number, amp: number, phase: number) => void;
  onKey: (e: KeyboardEvent) => void;
}

interface Geometry { w: number; h: number; cx: number; cy: number; scale: number; x0: number; x1: number }

function geometry(w: number, h: number, total: number): Geometry {
  // Narrow screens give the trace more room: it is what the circles are for.
  const R = Math.max(36, w < 560 ? Math.min(h * 0.36, w * 0.2) : Math.min(h * 0.42, w * 0.24));
  const cx = R + 14, cy = h / 2;
  const scale = R / Math.max(1.15, total);
  const x0 = cx + R + Math.max(24, w * 0.05);
  return { w, h, cx, cy, scale, x0, x1: w - 10 };
}

/**
 * The 2D phasor stage: epicycles on the left, the sum they draw on the right.
 * Drag a dot to resize/turn that harmonic; drag the wave to scrub time.
 */
export function PhasorStage(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  live.current = props;
  const frozenScale = useRef<number | undefined>(undefined);
  const draw = useRef<() => void>(() => {});

  useEffect(() => {
    const c = canvas.current!;
    let colors = themeColors(c);
    let hl = getComputedStyle(c).getPropertyValue('--pink').trim() || '#FF3D8B';
    const onTheme = () => { colors = themeColors(c); hl = getComputedStyle(c).getPropertyValue('--pink').trim() || hl; render(); };
    let visible = true;

    function current(): Geometry {
      const { partials } = live.current;
      const total = partials.reduce((s, p) => s + p.amp, 0);
      const g = geometry(c.clientWidth || 600, c.clientHeight || 300, total);
      if (frozenScale.current) g.scale = frozenScale.current;
      return g;
    }

    function render() {
      if (!visible) return;
      const { partials, clock, hover, selected, showLabels, labels, f0, formatHz } = live.current;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const g = current();
      if (c.width !== Math.round(g.w * dpr) || c.height !== Math.round(g.h * dpr)) { c.width = Math.round(g.w * dpr); c.height = Math.round(g.h * dpr); }
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, g.w, g.h);
      const t = clock.t;
      const focus = hover ?? selected;
      const chain = phasorChain(partials, t);
      const px = (i: number) => g.cx + chain[i].x * g.scale;
      const py = (i: number) => g.cy - chain[i].y * g.scale;

      // Axis of the trace and period ticks ("now" is at the left edge of the trace).
      ctx.lineWidth = 1;
      ctx.strokeStyle = colors.grid;
      ctx.beginPath(); ctx.moveTo(g.x0, g.cy + 0.5); ctx.lineTo(g.x1, g.cy + 0.5); ctx.stroke();
      const tw = g.x1 - g.x0;
      ctx.font = '600 11px "Onest Variable", system-ui, sans-serif';
      ctx.textBaseline = 'top';
      for (let k = 0; k <= SPAN; k++) {
        const x = Math.round(g.x0 + (k / SPAN) * tw) + 0.5;
        ctx.strokeStyle = colors.grid;
        ctx.beginPath(); ctx.moveTo(x, 8); ctx.lineTo(x, g.h - 22); ctx.stroke();
        if (showLabels && (k === 0 || tw > 260)) {
          ctx.fillStyle = colors.ink2;
          ctx.textAlign = k === 0 ? 'left' : k === SPAN ? 'right' : 'center';
          ctx.fillText(labels.ticks[k] ?? '', x + (k === 0 ? 4 : k === SPAN ? -4 : 0), g.h - 18);
        }
      }

      // Orbits.
      partials.forEach((p, i) => {
        const r = p.amp * g.scale;
        const on = p.n === focus;
        ctx.strokeStyle = on ? hl : colors.ink2;
        ctx.lineWidth = on ? 2 : 1;
        ctx.globalAlpha = on ? 1 : 0.3;
        ctx.beginPath(); ctx.arc(px(i), py(i), Math.max(r, 0.5), 0, Math.PI * 2); ctx.stroke();
      });
      ctx.globalAlpha = 1;

      // The focused harmonic on its own, drawn faintly along the trace.
      const fp = partials.find((p) => p.n === focus);
      if (fp) {
        ctx.strokeStyle = hl; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
        ctx.beginPath();
        for (let x = 0; x <= tw; x += 2) {
          const y = fp.amp * Math.sin(angleAtPeriods(fp, t - (x / tw) * SPAN));
          if (x === 0) ctx.moveTo(g.x0 + x, g.cy - y * g.scale); else ctx.lineTo(g.x0 + x, g.cy - y * g.scale);
        }
        ctx.stroke(); ctx.setLineDash([]);
      }

      // The sum, drawn from now (left) into the past (right).
      ctx.strokeStyle = colors.room; ctx.lineWidth = 2.75; ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let x = 0; x <= tw; x += 1.5) {
        const y = sumAt(partials, t - (x / tw) * SPAN);
        if (x === 0) ctx.moveTo(g.x0, g.cy - y * g.scale); else ctx.lineTo(g.x0 + x, g.cy - y * g.scale);
      }
      ctx.stroke();

      // Arms.
      partials.forEach((p, i) => {
        const on = p.n === focus;
        ctx.strokeStyle = on ? hl : colors.ink2;
        ctx.lineWidth = on ? 3 : 1.6;
        ctx.beginPath(); ctx.moveTo(px(i), py(i)); ctx.lineTo(px(i + 1), py(i + 1)); ctx.stroke();
      });

      // Tip-to-trace connector.
      const last = chain.length - 1;
      ctx.setLineDash([3, 4]); ctx.strokeStyle = colors.ink2; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(px(last), py(last)); ctx.lineTo(g.x0, py(last)); ctx.stroke(); ctx.setLineDash([]);

      // Handles: every tip can be dragged.
      partials.forEach((p, i) => {
        const on = p.n === focus;
        ctx.fillStyle = on ? hl : colors.paper;
        ctx.strokeStyle = on ? hl : colors.ink2;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(px(i + 1), py(i + 1), on ? 6 : DOT, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
      ctx.fillStyle = colors.room;
      ctx.beginPath(); ctx.arc(px(last), py(last), 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(g.x0, py(last), 4.5, 0, Math.PI * 2); ctx.fill();

      // Label of the focused phasor (Understand and deeper).
      if (fp && showLabels) {
        const i = partials.indexOf(fp);
        const text = labels.harmonicTag.replace('{n}', String(fp.n)).replace('{hz}', formatHz(fp.n * f0));
        ctx.font = '650 12px "Onest Variable", system-ui, sans-serif';
        const wText = ctx.measureText(text).width + 12;
        let lx = px(i + 1) + 10, ly = py(i + 1) - 26;
        lx = Math.min(Math.max(4, lx), g.w - wText - 4); ly = Math.min(Math.max(4, ly), g.h - 24);
        ctx.fillStyle = hl; ctx.beginPath(); ctx.roundRect(lx, ly, wText, 20, 10); ctx.fill();
        ctx.fillStyle = '#1A0B47'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(text, lx + 6, ly + 10.5);
      }
    }
    draw.current = render;

    // Hit testing on the current frame.
    function hit(x: number, y: number, reach = HIT): { n: number; index: number } | undefined {
      const { partials, clock } = live.current;
      const g = current();
      const chain = phasorChain(partials, clock.t);
      let best: { n: number; index: number } | undefined, bestD = reach;
      partials.forEach((p, i) => {
        const d = Math.hypot(g.cx + chain[i + 1].x * g.scale - x, g.cy - chain[i + 1].y * g.scale - y);
        if (d <= bestD) { bestD = d; best = { n: p.n, index: i }; }
      });
      if (best) return best;
      // Otherwise the ring under the pointer.
      partials.forEach((p, i) => {
        const d = Math.abs(Math.hypot(g.cx + chain[i].x * g.scale - x, g.cy - chain[i].y * g.scale - y) - p.amp * g.scale);
        if (d <= 6 && d < bestD) { bestD = d; best = { n: p.n, index: i }; }
      });
      return best;
    }

    type Drag = { kind: 'tip'; n: number; index: number; resume: boolean } | { kind: 'scrub'; x: number; t: number; resume: boolean };
    let drag: Drag | undefined;
    const pos = (e: PointerEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

    function down(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0) return;
      const { x, y } = pos(e);
      const { clock } = live.current;
      const target = hit(x, y, e.pointerType === 'mouse' ? HIT : HIT_TOUCH);
      const g = current();
      if (target) {
        frozenScale.current = g.scale;
        drag = { kind: 'tip', n: target.n, index: target.index, resume: clock.running };
        live.current.select(target.n);
      } else if (x >= g.x0 - 8) {
        drag = { kind: 'scrub', x, t: clock.t, resume: clock.running };
      } else return;
      clock.pause();
      c.setPointerCapture(e.pointerId);
      c.dataset.dragging = drag.kind;
      e.preventDefault();
    }
    function move(e: PointerEvent) {
      const { x, y } = pos(e);
      if (!drag) {
        const target = hit(x, y);
        c.style.cursor = target ? 'grab' : x >= current().x0 - 8 ? 'ew-resize' : 'default';
        if (target?.n !== live.current.hover) live.current.setHover(target?.n);
        return;
      }
      const { clock, partials } = live.current;
      const g = current();
      if (drag.kind === 'scrub') {
        clock.set(drag.t + ((x - drag.x) / (g.x1 - g.x0)) * SPAN);
        return;
      }
      const chain = phasorChain(partials, clock.t);
      // The centre of harmonic n is the tip of every lower harmonic (still right if n's amplitude hits zero).
      const n = drag.n;
      const centre = chain[partials.filter((p) => p.n < n).length] ?? { x: 0, y: 0 };
      const dx = (x - g.cx) / g.scale - centre.x, dy = (g.cy - y) / g.scale - centre.y;
      const next = editFromDrag(drag.n, dx, dy, clock.t, MAX_AMP);
      live.current.onEdit(drag.n, next.amp, next.phase);
    }
    function up(e: PointerEvent) {
      if (!drag) return;
      const resume = drag.resume;
      drag = undefined;
      frozenScale.current = undefined;
      delete c.dataset.dragging;
      if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
      if (resume) live.current.clock.play();
      render();
    }
    const leave = () => { if (!drag && live.current.hover !== undefined) live.current.setHover(undefined); };

    const unsubscribe = live.current.clock.subscribe(render);
    const ro = new ResizeObserver(render);
    ro.observe(c);
    const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) render(); });
    io.observe(c);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    window.addEventListener('labsound:theme', onTheme);
    mq.addEventListener('change', onTheme);
    // A finger on a dot drags it in any direction; anywhere else it still scrolls the page.
    const touch = (e: TouchEvent) => { const r = c.getBoundingClientRect(), f = e.touches[0]; if (e.touches.length === 1 && hit(f.clientX - r.left, f.clientY - r.top, HIT_TOUCH) && e.cancelable) e.preventDefault(); };
    c.addEventListener('touchstart', touch, { passive: false });
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', leave);
    render();
    return () => {
      unsubscribe(); ro.disconnect(); io.disconnect();
      window.removeEventListener('labsound:theme', onTheme);
      mq.removeEventListener('change', onTheme);
      c.removeEventListener('touchstart', touch);
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      c.removeEventListener('pointerleave', leave);
    };
  }, [props.clock]);

  // Redraw on every prop change (amplitudes, hover, selection, depth labels).
  useEffect(() => { draw.current(); });

  return <canvas ref={canvas} class="ff__phasor-canvas room-key-target" tabIndex={0} role="application"
    aria-label={props.labels.aria} aria-describedby="ff-stage-keys" onKeyDown={(e) => props.onKey(e as unknown as KeyboardEvent)} />;
}
