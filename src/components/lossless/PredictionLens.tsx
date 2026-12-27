/** @jsxImportSource preact */
/**
 * Prediction lens: a magnifier over the real 24-bit samples. Each sample is predicted from the ones
 * before it (FLAC fixed predictor of the chosen order); only the small miss (the residual) is stored,
 * Rice-coded. Columns underneath compare the bits PCM spends on a sample with the bits this Rice code
 * spends, using the block's best Rice parameter, exactly as the size bars above are computed.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { prepCanvas, palette, useRedraw, clamp } from '../spectro/vizkit';
import './formats-viz.css';

const LENS = 32, BLOCK = 1024;
const COEF = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]];

export function predictAt(x: ArrayLike<number>, n: number, order: number): number {
  let p = 0; const c = COEF[order];
  for (let k = 0; k < order; k++) p += c[k] * x[n - 1 - k];
  return p;
}
export const zigzag = (e: number) => (e >= 0 ? 2 * e : -2 * e - 1);
/** Best Rice parameter for a run of residuals (exhaustive over 0…30, ties to the lower k). */
export function bestK(res: ArrayLike<number>): number {
  let best = Infinity, bk = 0;
  for (let k = 0; k <= 30; k++) {
    let bits = 0;
    for (let i = 0; i < res.length; i++) bits += 1 + k + Math.floor(zigzag(res[i]) / 2 ** k);
    if (bits < best) { best = bits; bk = k; }
  }
  return bk;
}
/** Rice code of one residual as text: quotient in unary (zeros then a 1), then k remainder bits. */
export function riceCode(e: number, k: number): { unary: string; rem: string; bits: number } {
  const u = zigzag(e), q = Math.floor(u / 2 ** k);
  const unary = q > 24 ? `0×${q} 1` : `${'0'.repeat(q)}1`;
  const rem = k ? (u % 2 ** k).toString(2).padStart(k, '0') : '';
  return { unary, rem, bits: q + 1 + k };
}

export default function PredictionLens({ locale, x, order, bits }: { locale: Locale; x: Int32Array; order: number; bits: number }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [start, setStart] = useState(1200);
  const [hover, setHover] = useState<number | null>(null);
  const over = useRef<HTMLCanvasElement>(null), main = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null);
  const tick = useRedraw(box);
  const s0 = clamp(start, order, x.length - LENS);

  const residual = useMemo(() => { const e = new Int32Array(x.length); for (let n = order; n < x.length; n++) e[n] = x[n] - predictAt(x, n, order); return e; }, [x, order]);
  const k = useMemo(() => { const b = Math.floor(s0 / BLOCK) * BLOCK; return bestK(residual.subarray(Math.max(order, b), Math.min(x.length, b + BLOCK))); }, [residual, s0, order]);
  const lensBits = useMemo(() => { let s = 0; for (let i = s0; i < s0 + LENS; i++) s += riceCode(residual[i], k).bits; return s / LENS; }, [residual, s0, k]);
  const focus = hover ?? s0 + Math.floor(LENS / 2);

  /* overview with draggable lens */
  useEffect(() => {
    const c = over.current; if (!c) return;
    const { ctx, w, h } = prepCanvas(c, 64); const P = palette(c);
    let m = 1; for (const v of x) m = Math.max(m, Math.abs(v));
    ctx.strokeStyle = P.a; ctx.lineWidth = 1; ctx.beginPath();
    const per = x.length / w;
    for (let px = 0; px < w; px++) {
      let lo = Infinity, hi = -Infinity;
      for (let i = Math.floor(px * per); i < Math.floor((px + 1) * per); i++) { lo = Math.min(lo, x[i]); hi = Math.max(hi, x[i]); }
      ctx.moveTo(px + 0.5, h / 2 - (hi / m) * (h / 2 - 4)); ctx.lineTo(px + 0.5, h / 2 - (lo / m) * (h / 2 - 4) + 0.5);
    }
    ctx.stroke();
    const lx = (s0 / x.length) * w, lw = Math.max(10, (LENS / x.length) * w);
    ctx.fillStyle = P.lemon; ctx.globalAlpha = 0.55; ctx.fillRect(lx, 0, lw, h); ctx.globalAlpha = 1;
    ctx.strokeStyle = P.ink; ctx.lineWidth = 2; ctx.strokeRect(lx + 1, 1, lw - 2, h - 2);
  }, [x, s0, tick]);

  /* magnified samples, predictions, residuals and bit columns */
  useEffect(() => {
    const c = main.current; if (!c) return;
    const narrow = c.clientWidth < 520;
    const { ctx, w, h } = prepCanvas(c, narrow ? 380 : 440); const P = palette(c);
    const colH = narrow ? 100 : 120, bandH = narrow ? 56 : 64, top = 16, bottom = h - colH - bandH - 40;
    let lo = Infinity, hi = -Infinity;
    for (let i = s0 - order; i < s0 + LENS; i++) { const pv = i >= order ? predictAt(x, i, order) : x[i]; lo = Math.min(lo, x[i], pv); hi = Math.max(hi, x[i], pv); }
    const pad = (hi - lo) * 0.12 + 1; lo -= pad; hi += pad;
    const cw = (w - 20) / LENS, X = (i: number) => 10 + (i - s0 + 0.5) * cw, Y = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
    // gridline at zero if visible
    if (lo < 0 && hi > 0) { ctx.strokeStyle = P.grid; ctx.beginPath(); ctx.moveTo(10, Y(0) + 0.5); ctx.lineTo(w - 10, Y(0) + 0.5); ctx.stroke(); }
    // actual waveform line through the samples
    ctx.strokeStyle = P.a; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.5; ctx.beginPath();
    for (let i = s0; i < s0 + LENS; i++) { if (i === s0) ctx.moveTo(X(i), Y(x[i])); else ctx.lineTo(X(i), Y(x[i])); }
    ctx.stroke(); ctx.globalAlpha = 1;
    // focus: the extrapolation from the previous `order` samples
    if (order > 0 && focus >= s0 && focus < s0 + LENS) {
      ctx.strokeStyle = P.d; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.beginPath();
      ctx.moveTo(X(focus - order), Y(x[focus - order]));
      for (let j = order - 1; j >= 1; j--) ctx.lineTo(X(focus - j), Y(x[focus - j]));
      ctx.lineTo(X(focus), Y(predictAt(x, focus, order))); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = P.lemon; ctx.globalAlpha = 0.35; ctx.fillRect(X(focus) - cw / 2, top - 8, cw, h - top); ctx.globalAlpha = 1;
    }
    for (let i = s0; i < s0 + LENS; i++) {
      const pv = predictAt(x, i, order), yA = Y(x[i]), yP = Y(pv);
      // residual: the miss between prediction and truth (the only thing stored)
      ctx.strokeStyle = P.pink; ctx.lineWidth = Math.max(2, Math.min(5, cw * 0.25));
      ctx.beginPath(); ctx.moveTo(X(i), yP); ctx.lineTo(X(i), yA); ctx.stroke();
      ctx.strokeStyle = P.d; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X(i), yP, Math.min(6, cw * 0.32), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = P.a; ctx.beginPath(); ctx.arc(X(i), yA, Math.min(5, cw * 0.26), 0, Math.PI * 2); ctx.fill();
    }
    // the misses on their own, magnified to fill a band (they are far too small to see at sample scale)
    let em = 1; for (let i = s0; i < s0 + LENS; i++) em = Math.max(em, Math.abs(residual[i]));
    const bandMid = bottom + 14 + bandH / 2;
    ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(10, bandMid + 0.5); ctx.lineTo(w - 10, bandMid + 0.5); ctx.stroke();
    for (let i = s0; i < s0 + LENS; i++) {
      const hh = (residual[i] / em) * (bandH / 2 - 4);
      ctx.fillStyle = i === focus ? P.ink : P.pink;
      ctx.fillRect(X(i) - cw * 0.22, hh > 0 ? bandMid - hh : bandMid, cw * 0.44, Math.max(1, Math.abs(hh)));
    }
    ctx.fillStyle = P.ink2; ctx.font = '12px Onest Variable, system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(t('fmt.lens.band', { x: formatNumber(Math.round((hi - lo) / (2 * em)), locale) }), 10, bottom + 12);
    // bit columns: PCM (faint, full height) vs Rice-coded residual (solid)
    const cy = h - 22, cell = Math.max(2, (colH - 4) / bits);
    for (let i = s0; i < s0 + LENS; i++) {
      const b = Math.min(bits, riceCode(residual[i], k).bits), bx = X(i) - cw * 0.36, bw = cw * 0.72;
      ctx.fillStyle = P.line; ctx.fillRect(bx, cy - bits * cell, bw, bits * cell);
      ctx.fillStyle = i === focus ? P.pink : P.uv;
      for (let j = 0; j < b; j++) ctx.fillRect(bx, cy - (j + 1) * cell + 0.5, bw, Math.max(1, cell - 1));
      if (riceCode(residual[i], k).bits > bits) { ctx.fillStyle = P.b; ctx.fillRect(bx, cy - bits * cell - 4, bw, 3); }
    }
    ctx.fillStyle = P.ink2; ctx.font = '12px Onest Variable, system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(t('fmt.lens.columns', { bits }), 10, cy + 16);
  }, [x, s0, order, residual, k, focus, bits, tick, locale]);

  /* interaction: drag the lens on the overview; drag (pan) or hover in the magnifier */
  const dragOver = useRef(false), pan = useRef<{ x: number; s: number } | null>(null);
  const fromOverview = (ev: PointerEvent) => { const r = over.current!.getBoundingClientRect(); setStart(Math.round(((ev.clientX - r.left) / r.width) * x.length - LENS / 2)); };
  const sampleAt = (ev: PointerEvent) => { const r = main.current!.getBoundingClientRect(); return s0 + Math.floor(((ev.clientX - r.left - 10) / (r.width - 20)) * LENS); };
  const keyPan = (ev: KeyboardEvent) => {
    const d = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0; if (!d) return;
    ev.preventDefault(); setStart(s0 + d * (ev.shiftKey ? LENS : 1));
  };

  const f = clamp(focus, order, x.length - 1), pv = predictAt(x, f, order), code = riceCode(residual[f], k);
  return (
    <section class="fz fz--lens room-key-scope" aria-labelledby="fmt-lens" ref={box}>
      <h3 id="fmt-lens">{t('fmt.lens.title')}</h3>
      <p>{t('fmt.lens.intro')}</p>
      <canvas ref={over} class="fz__canvas fz__canvas--drag fz__over room-key-target" tabIndex={0} role="slider" aria-label={t('fmt.lens.where')} aria-describedby="fmt-lens-keys"
        aria-valuemin={0} aria-valuemax={x.length - LENS} aria-valuenow={s0} aria-valuetext={t('fmt.lens.whereValue', { a: formatNumber(s0, locale), b: formatNumber(s0 + LENS - 1, locale) })}
        onPointerDown={(e) => { dragOver.current = true; (e.currentTarget as Element).setPointerCapture?.(e.pointerId); fromOverview(e as PointerEvent); }}
        onPointerMove={(e) => dragOver.current && fromOverview(e as PointerEvent)} onPointerUp={() => { dragOver.current = false; }} onKeyDown={keyPan as any} />
      <canvas ref={main} class="fz__canvas fz__canvas--pan" role="img"
        aria-label={t('fmt.lens.chart', { order, k, bits: formatFixed(lensBits, 1, locale), pcm: bits })}
        onPointerDown={(e) => { pan.current = { x: (e as PointerEvent).clientX, s: s0 }; (e.currentTarget as Element).setPointerCapture?.((e as PointerEvent).pointerId); }}
        onPointerMove={(e) => {
          const ev = e as PointerEvent;
          if (pan.current) { const r = main.current!.getBoundingClientRect(); setStart(Math.round(pan.current.s - ((ev.clientX - pan.current.x) / (r.width - 20)) * LENS)); }
          else setHover(clamp(sampleAt(ev), s0, s0 + LENS - 1));
        }}
        onPointerUp={(e) => { const ev = e as PointerEvent; if (pan.current && Math.abs(ev.clientX - pan.current.x) < 4) setHover(clamp(sampleAt(ev), s0, s0 + LENS - 1)); pan.current = null; }}
        onPointerLeave={() => setHover(null)} />
      <p class="small"><span class="k k--a">{t('fmt.lens.kActual')}</span> · <span class="k k--d">{t('fmt.lens.kPredicted')}</span> · <span class="k k--pink">{t('fmt.lens.kResidual')}</span></p>
      <div class="fz__sample" aria-live="polite">
        <p><strong>{t('fmt.lens.sample', { n: formatNumber(f, locale) })}</strong> {t('fmt.lens.values', { x: formatNumber(x[f], locale), p: formatNumber(pv, locale), e: formatNumber(residual[f], locale) })}</p>
        <p class="fz__bits" data-depth-min="understand"><span>{t('fmt.lens.code', { k })}</span> <code><span class="fz__unary">{code.unary}</span><span class="fz__rem">{code.rem}</span></code> <span>{t('fmt.lens.codeBits', { n: code.bits, pcm: bits })}</span></p>
      </div>
      <p class="readout-line">{t('fmt.lens.window', { rice: formatFixed(lensBits, 1, locale), pcm: bits, pct: formatFixed((lensBits / bits) * 100, 0, locale) })}</p>
      <p class="small fz__hint">{t('fmt.lens.hint')}</p>
      <p class="small room-key-hint" id="fmt-lens-keys">{t('fmt.lens.keys')}</p>
    </section>
  );
}
