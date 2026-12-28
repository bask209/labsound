/**
 * Minimal, accurate Canvas 2D plotting core for measurement views.
 * - Explicit axis ranges (paired plots share ranges; never auto-scale silently).
 * - Linear or log10 x axis (log axes require xMin > 0; DC is not plotted on log axes
 *   — callers state that in the caption).
 * - Colours read from CSS custom properties so plots follow the theme.
 */
export type Scale = 'linear' | 'log';

export interface AxisSpec {
  min: number;
  max: number;
  scale?: Scale;
  label: string;        // already localized, includes unit e.g. "Frequency (Hz)"
  format?: (v: number) => string;
  ticks?: number[];
}

export interface PlotFrame {
  ctx: CanvasRenderingContext2D;
  width: number;   // CSS px
  height: number;
  plot: { x: number; y: number; w: number; h: number };
  xToPx(v: number): number;
  yToPx(v: number): number;
  pxToX(px: number): number;
  colors: ThemeColors;
}

export interface ThemeColors {
  ink: string; ink2: string; grid: string; axis: string; paper: string;
  a: string; b: string; c: string; d: string; room: string;
}

export function themeColors(el: Element): ThemeColors {
  const cs = getComputedStyle(el);
  const v = (n: string, f: string) => cs.getPropertyValue(n).trim() || f;
  return {
    ink: v('--ink', '#181C34'), ink2: v('--ink-2', '#4A5070'), grid: v('--data-grid', '#E3E6EE'),
    axis: v('--data-axis', '#4A5070'), paper: v('--paper', '#fff'),
    a: v('--data-a', '#0072B2'), b: v('--data-b', '#D55E00'), c: v('--data-c', '#009E73'), d: v('--data-d', '#CC79A7'),
    room: v('--room', '#2340D8'),
  };
}

export function niceTicks(min: number, max: number, target = 6): number[] {
  const span = max - min;
  if (!(span > 0)) return [min];
  const raw = span / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= target) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

export function logTicks(min: number, max: number): number[] {
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(min)); e <= Math.ceil(Math.log10(max)); e++) {
    for (const m of [1, 2, 5]) {
      const v = m * Math.pow(10, e);
      if (v >= min * 0.999 && v <= max * 1.001) out.push(v);
    }
  }
  return out;
}

export function formatHz(v: number): string {
  if (v >= 1000) return `${+(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k`;
  return `${+v.toFixed(v < 10 ? 2 : 0)}`;
}

/** Prepare a canvas (DPR aware), draw grid/axes, return coordinate mappers. */
export function setupPlot(canvas: HTMLCanvasElement, x: AxisSpec, y: AxisSpec, opts: { padding?: Partial<{ l: number; r: number; t: number; b: number }>; colors?: ThemeColors; grid?: boolean } = {}): PlotFrame {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = canvas.clientWidth || 600, height = canvas.clientHeight || 300;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const colors = opts.colors ?? themeColors(canvas);
  const pad = { l: 58, r: 14, t: 12, b: 44, ...opts.padding };
  const plot = { x: pad.l, y: pad.t, w: Math.max(10, width - pad.l - pad.r), h: Math.max(10, height - pad.t - pad.b) };
  const xs = x.scale ?? 'linear', ys = y.scale ?? 'linear';
  const fx = (v: number) => (xs === 'log' ? Math.log10(v) : v);
  const fy = (v: number) => (ys === 'log' ? Math.log10(v) : v);
  const x0 = fx(x.min), x1 = fx(x.max), y0 = fy(y.min), y1 = fy(y.max);
  const xToPx = (v: number) => plot.x + ((fx(v) - x0) / (x1 - x0)) * plot.w;
  const yToPx = (v: number) => plot.y + plot.h - ((fy(v) - y0) / (y1 - y0)) * plot.h;
  const pxToX = (px: number) => { const f = x0 + ((px - plot.x) / plot.w) * (x1 - x0); return xs === 'log' ? Math.pow(10, f) : f; };

  const xt = x.ticks ?? (xs === 'log' ? logTicks(x.min, x.max) : niceTicks(x.min, x.max));
  const yt = y.ticks ?? (ys === 'log' ? logTicks(y.min, y.max) : niceTicks(y.min, y.max, 5));
  ctx.font = '12px "Atkinson Hyperlegible Next Variable", system-ui, sans-serif';
  ctx.lineWidth = 1;
  if (opts.grid !== false) {
    ctx.strokeStyle = colors.grid;
    ctx.beginPath();
    for (const v of xt) { const p = Math.round(xToPx(v)) + 0.5; ctx.moveTo(p, plot.y); ctx.lineTo(p, plot.y + plot.h); }
    for (const v of yt) { const p = Math.round(yToPx(v)) + 0.5; ctx.moveTo(plot.x, p); ctx.lineTo(plot.x + plot.w, p); }
    ctx.stroke();
  }
  ctx.strokeStyle = colors.axis;
  ctx.strokeRect(plot.x + 0.5, plot.y + 0.5, plot.w, plot.h);
  ctx.fillStyle = colors.ink2;
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const xf = x.format ?? ((v: number) => (xs === 'log' ? formatHz(v) : `${+v.toPrecision(6)}`));
  const yf = y.format ?? ((v: number) => `${+v.toPrecision(6)}`);
  let lastRight = -Infinity;
  for (const v of xt) {
    const p = xToPx(v), s = xf(v), w = ctx.measureText(s).width;
    if (p - w / 2 > lastRight + 4) { ctx.fillText(s, p, plot.y + plot.h + 6); lastRight = p + w / 2; }
  }
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (const v of yt) ctx.fillText(yf(v), plot.x - 6, yToPx(v));
  ctx.fillStyle = colors.ink;
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  ctx.fillText(x.label, plot.x + plot.w / 2, height - 4);
  ctx.save();
  ctx.translate(14, plot.y + plot.h / 2); ctx.rotate(-Math.PI / 2);
  ctx.textBaseline = 'middle';
  ctx.fillText(y.label, 0, 0);
  ctx.restore();
  return { ctx, width, height, plot, xToPx, yToPx, pxToX, colors };
}

/** Clip drawing to the plot area while fn runs. */
export function clipped(f: PlotFrame, fn: () => void) {
  f.ctx.save();
  f.ctx.beginPath(); f.ctx.rect(f.plot.x, f.plot.y, f.plot.w, f.plot.h); f.ctx.clip();
  fn();
  f.ctx.restore();
}

/** Polyline of y(x) samples with min/max decimation per pixel column (no aliasing of peaks). */
export function drawSeries(f: PlotFrame, xs: ArrayLike<number>, ys: ArrayLike<number>, color: string, width = 1.5, dash: number[] = []) {
  const { ctx } = f;
  // Where many samples share a pixel column the line is a solid band: dashes would be invisible and very slow to draw.
  const dense = xs.length > 8 * f.plot.w;
  clipped(f, () => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dense ? [] : dash); ctx.lineJoin = dense ? 'bevel' : 'round';
    ctx.beginPath();
    let col = -Infinity, lo = 0, hi = 0, first = true;
    const flush = () => {
      if (col === -Infinity) return;
      if (first) { ctx.moveTo(col, lo); first = false; } else ctx.lineTo(col, lo);
      if (hi !== lo) ctx.lineTo(col, hi);
    };
    for (let i = 0; i < xs.length; i++) {
      const px = Math.round(f.xToPx(xs[i]) * 2) / 2, py = f.yToPx(ys[i]);
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      if (px !== col) { flush(); col = px; lo = hi = py; } else { lo = Math.min(lo, py); hi = Math.max(hi, py); }
    }
    flush();
    ctx.stroke();
    ctx.setLineDash([]);
  });
}

/** Stems (line spectrum). */
export function drawStems(f: PlotFrame, xs: number[], ys: number[], base: number, color: string, width = 3) {
  const { ctx } = f;
  clipped(f, () => {
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round';
    for (let i = 0; i < xs.length; i++) {
      const x = f.xToPx(xs[i]);
      ctx.beginPath(); ctx.moveTo(x, f.yToPx(base)); ctx.lineTo(x, f.yToPx(ys[i])); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, f.yToPx(ys[i]), width + 1, 0, Math.PI * 2); ctx.fill();
    }
  });
}

/** Perceptually ordered colour map (viridis-like, from published anchor points) to RGB bytes. */
const VIRIDIS = [[68, 1, 84], [72, 40, 120], [62, 74, 137], [49, 104, 142], [38, 130, 142], [31, 158, 137], [53, 183, 121], [110, 206, 88], [181, 222, 43], [253, 231, 37]];
export function colormap(t: number, out: Uint8ClampedArray, o: number) {
  const x = Math.max(0, Math.min(1, t)) * (VIRIDIS.length - 1);
  const i = Math.min(VIRIDIS.length - 2, Math.floor(x)), f = x - i;
  const a = VIRIDIS[i], b = VIRIDIS[i + 1];
  out[o] = a[0] + (b[0] - a[0]) * f; out[o + 1] = a[1] + (b[1] - a[1]) * f; out[o + 2] = a[2] + (b[2] - a[2]) * f; out[o + 3] = 255;
}
