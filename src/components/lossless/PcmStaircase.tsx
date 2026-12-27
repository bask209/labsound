/** @jsxImportSource preact */
/**
 * "How PCM stores a sound": a smooth wave, the moments it is sampled, and the ladder of levels each
 * sample must snap to. Drag a sample dot to move it (it can only land on a rung), drag the ruler or use
 * the slider to change bit depth, and listen to the real quantised tone or to its error alone.
 * Quantisation uses src/lib/dsp/quantize (round-to-nearest, optional TPDF dither): the same code the
 * rest of LabSound uses. The wave window itself is a drawing aid; the SNR readout is measured.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { quantize } from '../../lib/dsp/quantize';
import { snrIdeal } from '../../lib/dsp/sampling';
import { playLoop, type LoopHandle } from '../../lib/state/synth';
import { RoomPlayButton } from '../waves/RoomOpening';
import { prepCanvas, palette, useRedraw, clamp } from '../spectro/vizkit';
import './formats-viz.css';

const CYCLES = 2, TONE_HZ = 440, FS = 48000, AMP = 0.92;

/** Measured SNR (dB) of a full-scale-ish sine quantised to `bits` with LabSound's quantiser. */
export function measuredSnr(bits: number, dither: boolean): { snr: number; error: Float64Array; y: Float64Array } {
  const n = FS; // 1 s: an integer number of 440 Hz cycles, so the loop is seamless
  const x = Float64Array.from({ length: n }, (_, i) => AMP * Math.sin((2 * Math.PI * TONE_HZ * i) / FS));
  const { y } = quantize(x, bits, { dither: dither ? 'tpdf' : 'none', seed: 7 });
  const error = new Float64Array(n);
  let ps = 0, pe = 0;
  for (let i = 0; i < n; i++) { error[i] = y[i] - x[i]; ps += x[i] * x[i]; pe += error[i] * error[i]; }
  return { snr: 10 * Math.log10(ps / Math.max(pe, 1e-30)), error, y };
}

/** The selected sample index kept inside the n samples on screen (review #15: fewer samples per cycle must not leave it outside). */
export const clampSel = (sel: number, n: number) => Math.max(0, Math.min(n - 1, Math.round(sel)));

export default function PcmStaircase({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [bits, setBits] = useState(3);
  const [spc, setSpc] = useState(12); // samples per cycle
  const [dither, setDither] = useState(false);
  const [edits, setEdits] = useState<Record<number, number>>({}); // sample index → chosen code
  const [sel, setSel] = useState(3);
  const [playing, setPlaying] = useState<null | 'tone' | 'error'>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const loop = useRef<LoopHandle | null>(null);
  const tick = useRedraw(box);
  const geom = useRef<{ x0: number; x1: number; yMid: number; yAmp: number; ruler: number; n: number; top: number; bottom: number } | null>(null);

  const n = spc * CYCLES + 1;
  const cur = clampSel(sel, n); // render, edit and describe the clamped index, even before the effect below runs
  useEffect(() => { setSel((s) => clampSel(s, n)); }, [n]);
  const scale = 2 ** (bits - 1);
  const analog = (s: number) => AMP * Math.sin(2 * Math.PI * s * CYCLES); // s: 0…1 across the window
  const codes = useMemo(() => {
    const x = Float64Array.from({ length: n }, (_, i) => analog(i / (n - 1)));
    const q = quantize(x, bits, { dither: dither ? 'tpdf' : 'none', seed: 11 }).codes;
    for (const [k, v] of Object.entries(edits)) if (+k < n) q[+k] = clamp(v, -scale, scale - 1);
    return q;
  }, [n, bits, dither, edits]);
  const meas = useMemo(() => measuredSnr(bits, dither), [bits, dither]);

  /* ---- draw ---- */
  useEffect(() => {
    const c = cv.current; if (!c) return;
    const { ctx, w, h } = prepCanvas(c, c.clientWidth < 520 ? 300 : 340);
    const P = palette(c);
    const errH = 54, pad = { l: 16, r: 64, t: 14 };
    const top = pad.t, bottom = h - errH - 26;
    const yMid = (top + bottom) / 2, yAmp = (bottom - top) / 2;
    const x0 = pad.l, x1 = w - pad.r, ruler = w - pad.r + 18;
    geom.current = { x0, x1, yMid, yAmp, ruler, n, top, bottom };
    const X = (s: number) => x0 + s * (x1 - x0);
    const Yv = (v: number) => yMid - v * yAmp;
    const Yc = (code: number) => Yv(code / scale);
    // ladder of levels
    const levels = 2 ** bits;
    const step = (yAmp * 2) / levels;
    if (step >= 3) {
      ctx.strokeStyle = P.grid; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = -scale; k < scale; k++) { const y = Math.round(Yc(k)) + 0.5; ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
      ctx.stroke();
    } else {
      ctx.fillStyle = P.grid; ctx.fillRect(x0, top, x1 - x0, bottom - top);
    }
    // ruler (drag to change bit depth)
    ctx.fillStyle = P.uv; ctx.globalAlpha = 0.12; ctx.fillRect(ruler - 12, top, 24, bottom - top); ctx.globalAlpha = 1;
    ctx.strokeStyle = P.uv; ctx.lineWidth = 1;
    ctx.beginPath();
    const rungs = Math.min(levels, 128);
    for (let k = 0; k <= rungs; k++) { const y = Math.round(top + (k / rungs) * (bottom - top)) + 0.5; ctx.moveTo(ruler - (rungs <= 16 ? 10 : 6), y); ctx.lineTo(ruler + (rungs <= 16 ? 10 : 6), y); }
    ctx.stroke();
    ctx.fillStyle = P.ink; ctx.font = '700 13px Onest Variable, system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${bits} bit`, ruler, bottom + 18);
    // analog wave
    ctx.strokeStyle = P.a; ctx.lineWidth = 2; ctx.globalAlpha = 0.75;
    ctx.beginPath();
    for (let px = 0; px <= x1 - x0; px++) { const s = px / (x1 - x0); const y = Yv(analog(s)); if (px) ctx.lineTo(x0 + px, y); else ctx.moveTo(x0, y); }
    ctx.stroke(); ctx.globalAlpha = 1;
    // staircase (what a zero-order hold would output; real DACs filter it smooth)
    ctx.strokeStyle = P.ink; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const xa = X(i / (n - 1)), xb = X(Math.min(1, (i + 1) / (n - 1))), y = Yc(codes[i]);
      if (i) ctx.lineTo(xa, y); else ctx.moveTo(xa, y);
      ctx.lineTo(xb, y);
    }
    ctx.stroke();
    // samples
    for (let i = 0; i < n; i++) {
      const x = X(i / (n - 1)), y = Yc(codes[i]), ya = Yv(analog(i / (n - 1)));
      ctx.strokeStyle = P.b; ctx.lineWidth = 1.5; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(x, ya); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = edits[i] != null ? P.pink : P.b;
      ctx.beginPath(); ctx.arc(x, y, i === cur ? 7 : 5, 0, Math.PI * 2); ctx.fill();
      if (i === cur) { ctx.strokeStyle = P.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.stroke(); }
    }
    // error strip: analog − stored at each sample, in LSBs
    const ey = bottom + 34, eh = errH / 2 - 4;
    ctx.strokeStyle = P.line; ctx.beginPath(); ctx.moveTo(x0, ey + 0.5); ctx.lineTo(x1, ey + 0.5); ctx.stroke();
    ctx.fillStyle = P.ink2; ctx.font = '12px Onest Variable, system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(t('fmt.pcm.errorStrip'), x0, bottom + 18 + errH);
    const bw = Math.max(2, Math.min(10, ((x1 - x0) / n) * 0.5));
    for (let i = 0; i < n; i++) {
      const e = codes[i] - analog(i / (n - 1)) * scale; // in LSB
      const hh = clamp(e, -2, 2) / 2 * eh;
      ctx.fillStyle = Math.abs(e) > 0.5001 ? P.pink : P.d;
      ctx.fillRect(X(i / (n - 1)) - bw / 2, hh > 0 ? ey - hh : ey, bw, Math.abs(hh));
    }
  }, [codes, n, bits, cur, tick, locale]);

  /* ---- pointer: drag dots, drag ruler ---- */
  const drag = useRef<null | { kind: 'dot'; i: number } | { kind: 'ruler'; y0: number; b0: number }>(null);
  const toLocal = (ev: PointerEvent) => { const r = cv.current!.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  const onDown = (ev: PointerEvent) => {
    const g = geom.current; if (!g) return;
    const { x, y } = toLocal(ev);
    if (Math.abs(x - g.ruler) < 22 && y >= g.top - 6 && y <= g.bottom + 24) {
      drag.current = { kind: 'ruler', y0: y, b0: bits };
    } else {
      const i = Math.round(((x - g.x0) / (g.x1 - g.x0)) * (g.n - 1));
      if (i < 0 || i >= g.n) return;
      drag.current = { kind: 'dot', i }; setSel(i);
      moveDot(i, y);
    }
    (ev.currentTarget as Element).setPointerCapture?.(ev.pointerId);
    ev.preventDefault();
  };
  const moveDot = (i: number, y: number) => {
    const g = geom.current!; const v = (g.yMid - y) / g.yAmp;
    setEdits((e) => ({ ...e, [i]: clamp(Math.round(v * scale), -scale, scale - 1) }));
  };
  const onMove = (ev: PointerEvent) => {
    const d = drag.current; if (!d) return;
    const { y } = toLocal(ev);
    if (d.kind === 'dot') moveDot(d.i, y);
    else setBits(clamp(Math.round(d.b0 + (d.y0 - y) / 18), 1, 16));
  };
  const onUp = () => { drag.current = null; };
  const onKey = (ev: KeyboardEvent) => {
    let handled = true;
    if (ev.key === 'ArrowLeft') setSel((s) => Math.max(0, clampSel(s, n) - 1));
    else if (ev.key === 'ArrowRight') setSel((s) => clampSel(s + 1, n));
    else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
      const d = ev.key === 'ArrowUp' ? 1 : -1;
      setEdits((e) => ({ ...e, [cur]: clamp(codes[cur] + d, -scale, scale - 1) }));
    } else if (ev.key === ']' || ev.key === '+') setBits((b) => Math.min(16, b + 1));
    else if (ev.key === '[' || ev.key === '-') setBits((b) => Math.max(1, b - 1));
    else handled = false;
    if (handled) ev.preventDefault();
  };
  useEffect(() => { setEdits({}); }, [bits, spc, dither]);

  /* ---- listening: the real quantised 440 Hz tone, or its error alone (made audible) ---- */
  const errorGainDb = useMemo(() => { let m = 0; for (const v of meas.error) m = Math.max(m, Math.abs(v)); return m > 0 ? 20 * Math.log10(0.5 / m) : 0; }, [meas]);
  const signalFor = (what: 'tone' | 'error') => {
    if (what === 'tone') return Float32Array.from(meas.y);
    const g = 10 ** (errorGainDb / 20);
    return Float32Array.from(meas.error, (v) => v * g);
  };
  useEffect(() => { if (playing && loop.current) loop.current.update(signalFor(playing)); }, [meas, playing]);
  useEffect(() => () => loop.current?.stop(), []);
  async function hear(what: 'tone' | 'error') {
    if (playing === what) { loop.current?.stop(); loop.current = null; setPlaying(null); return; }
    loop.current?.stop();
    const h = await playLoop('fmt-pcm', signalFor(what), FS, -24);
    (h as LoopHandle & { onstop?: () => void }).onstop = () => { if (loop.current === h) { loop.current = null; setPlaying(null); } };
    loop.current = h; setPlaying(what);
  }

  const levels = 2 ** bits;
  const label = t('fmt.pcm.chart', { bits, levels: formatNumber(levels, locale), spc, code: codes[cur], i: cur + 1 });
  return (
    <section class="panel fz room-key-scope" aria-labelledby="fmt-pcm">
      <h3 id="fmt-pcm">{t('fmt.pcm.title')}</h3>
      <p>{t('fmt.pcm.intro')}</p>
      <div class="fz__stage" ref={box}>
        <canvas ref={cv} class="fz__canvas fz__canvas--drag room-key-target" tabIndex={0} role="img" aria-label={label} aria-describedby="fmt-pcm-hint fmt-pcm-keys"
          onPointerDown={onDown as any} onPointerMove={onMove as any} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey as any} />
      </div>
      <p class="small fz__hint" id="fmt-pcm-hint">{t('fmt.pcm.hint')}</p>
      <p class="small room-key-hint" id="fmt-pcm-keys">{t('fmt.pcm.keys')}</p>
      <div class="lw__controls fz__controls">
        <div class="field"><label for="fmt-bits">{t('lab.bits')}</label>
          <div class="room-range"><input id="fmt-bits" type="range" min="1" max="16" step="1" value={bits} aria-valuetext={`${bits} bit`} onInput={(e) => setBits(+(e.target as HTMLInputElement).value)} /><output aria-live="off" for="fmt-bits">{t('fmt.pcm.bits', { bits, levels: formatNumber(levels, locale) })}</output></div></div>
        <div class="field"><label for="fmt-spc">{t('fmt.pcm.spc')}</label>
          <div class="room-range"><input id="fmt-spc" type="range" min="3" max="32" step="1" value={spc} onInput={(e) => setSpc(+(e.target as HTMLInputElement).value)} /><output aria-live="off" for="fmt-spc">{formatNumber(spc, locale)}</output></div></div>
        <label class="fu__check"><input type="checkbox" checked={dither} onChange={(e) => setDither((e.target as HTMLInputElement).checked)} /> {t('fmt.pcm.dither')}</label>
        {Object.keys(edits).length > 0 && <button type="button" class="btn btn--small" onClick={() => setEdits({})}>{t('fmt.pcm.resetDots')}</button>}
      </div>
      <dl class="readouts fz__nums">
        <div><dt>{t('fmt.pcm.levels')}</dt><dd>{formatNumber(levels, locale)}</dd></div>
        <div><dt>{t('fmt.pcm.ideal')}</dt><dd>{formatFixed(snrIdeal(bits), 1, locale)} dB</dd></div>
        <div><dt>{t('fmt.pcm.measured')}</dt><dd data-testid="fmt-pcm-snr">{formatFixed(meas.snr, 1, locale)} dB</dd></div>
        <div><dt>{t('fmt.pcm.rate')}</dt><dd>{formatNumber(Math.round((FS * bits) / 1000), locale)} kbit/s</dd></div>
      </dl>
      <div class="cluster">
        <RoomPlayButton play={t('fmt.pcm.hearTone', { bits })} stop={t('loudness.warStop')} playing={playing === 'tone'} onClick={() => hear('tone')} />
        <RoomPlayButton play={t('fmt.pcm.hearError', { db: formatFixed(errorGainDb, 0, locale) })} stop={t('loudness.warStop')} playing={playing === 'error'} secondary onClick={() => hear('error')} />
      </div>
      <p class="small">{t('fmt.pcm.note')} <span class="evidence" data-e="measured">{t('common.measured')}</span> {t('fmt.pcm.method')}</p>
    </section>
  );
}
