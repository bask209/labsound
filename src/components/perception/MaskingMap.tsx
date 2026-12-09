/** @jsxImportSource preact */
/**
 * Masking map (signature interaction of the Perception room).
 * A fixed band of noise (920–1080 Hz) plays continuously; the visitor moves a probe tone over a
 * frequency × level plane and marks where they can and cannot hear it. Their marks draw their own
 * masking pattern, which can be compared with a textbook spreading-function model (labelled illustrative).
 * Signals are exactly periodic in 1 s (integer-Hz components), so the loop is seamless.
 * Marks stay in memory only; nothing is saved or sent.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed } from '../../lib/i18n';
import { playLoop, type LoopHandle } from '../../lib/state/synth';
import { setupPlot, drawSeries, formatHz } from '../../lib/viz/plot2d';

const FS = 48000, F_LO = 920, F_HI = 1080, F_C = 1000;
const X_MIN = 200, X_MAX = 6000, Y_MIN = -60, Y_MAX = 6;
const MASKER_RMS = 0.1, GAIN_DB = -16; // masker plays at about −36 dBFS RMS

/** Bark scale (Zwicker & Terhardt 1980). */
export const bark = (f: number) => 13 * Math.atan(0.00076 * f) + 3.5 * Math.atan((f / 7500) ** 2);
/** Schroeder et al. (1979) spreading function in dB, for a Bark distance dz (maskee − masker). */
export const spreading = (dz: number) => 15.81 + 7.5 * (dz + 0.474) - 17.5 * Math.sqrt(1 + (dz + 0.474) ** 2);
/** Illustrative masked threshold re the masker's level (noise masker: about −4 dB at its centre). */
export const modelThreshold = (f: number) => spreading(bark(f) - bark(F_C)) - 4;

let maskerCache: Float32Array | null = null;
function masker(): Float32Array {
  if (maskerCache) return maskerCache;
  const x = new Float64Array(FS), rnd = new Uint32Array(F_HI - F_LO + 1); crypto.getRandomValues(rnd);
  for (let f = F_LO; f <= F_HI; f++) {
    const ph = (rnd[f - F_LO] / 2 ** 32) * 2 * Math.PI, w = (2 * Math.PI * f) / FS;
    for (let i = 0; i < FS; i++) x[i] += Math.sin(w * i + ph);
  }
  let s = 0; for (const v of x) s += v * v;
  const g = MASKER_RMS / Math.sqrt(s / FS);
  return (maskerCache = Float32Array.from(x, (v) => v * g));
}
function mix(f: number, levelDb: number, withMasker: boolean): Float32Array {
  const m = masker(), out = new Float32Array(FS), a = MASKER_RMS * Math.SQRT2 * 10 ** (levelDb / 20), w = (2 * Math.PI * Math.round(f)) / FS;
  for (let i = 0; i < FS; i++) out[i] = (withMasker ? m[i] : 0) + a * Math.sin(w * i);
  return out;
}

interface Mark { f: number; l: number; heard: boolean }

export default function MaskingMap({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [probe, setProbe] = useState({ f: 1400, l: -20 });
  const [marks, setMarks] = useState<Mark[]>([]);
  const [model, setModel] = useState(false);
  const [maskOn, setMaskOn] = useState(true);
  const [playing, setPlaying] = useState(false);
  const cv = useRef<HTMLCanvasElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const loop = useRef<(LoopHandle & { onstop?: () => void }) | null>(null);
  const drag = useRef(false);

  useEffect(() => () => loop.current?.stop(), []);
  useEffect(() => { loop.current?.update(mix(probe.f, probe.l, maskOn)); }, [probe.f, probe.l, maskOn]);

  const toggle = async () => {
    if (loop.current) { loop.current.stop(); return; }
    const h = (await playLoop('masking-map', mix(probe.f, probe.l, maskOn), FS, GAIN_DB)) as LoopHandle & { onstop?: () => void };
    h.onstop = () => { loop.current = null; setPlaying(false); };
    loop.current = h; setPlaying(true);
  };

  useEffect(() => {
    const draw = () => {
      const c = cv.current; if (!c) return;
      const f = setupPlot(c, { min: X_MIN, max: X_MAX, scale: 'log', label: t('perception.mmAxisF'), format: formatHz }, { min: Y_MIN, max: Y_MAX, label: t('perception.mmAxisL') });
      const { ctx } = f;
      // the masker band
      ctx.fillStyle = f.colors.b; ctx.globalAlpha = 0.25;
      ctx.fillRect(f.xToPx(F_LO), f.yToPx(0), f.xToPx(F_HI) - f.xToPx(F_LO), f.yToPx(Y_MIN) - f.yToPx(0)); ctx.globalAlpha = 1;
      if (model) {
        const xs: number[] = [], ys: number[] = [];
        for (let i = 0; i <= 300; i++) { const fr = X_MIN * (X_MAX / X_MIN) ** (i / 300); xs.push(fr); ys.push(modelThreshold(fr)); }
        drawSeries(f, xs, ys, f.colors.ink2, 2, [6, 4]);
      }
      for (const m of marks) {
        ctx.beginPath(); ctx.arc(f.xToPx(m.f), f.yToPx(m.l), 6, 0, 2 * Math.PI);
        ctx.lineWidth = 2.5; ctx.strokeStyle = m.heard ? f.colors.a : f.colors.ink;
        if (m.heard) { ctx.fillStyle = f.colors.a; ctx.fill(); } else ctx.stroke();
      }
      const h = handle.current;
      if (h) { h.style.left = `${f.xToPx(probe.f)}px`; h.style.top = `${f.yToPx(probe.l)}px`; }
    };
    draw();
    const ro = new ResizeObserver(draw); if (cv.current) ro.observe(cv.current);
    return () => ro.disconnect();
  }, [probe, marks, model, locale]);

  const fromPointer = (e: PointerEvent) => {
    const c = cv.current!, r = c.getBoundingClientRect();
    const f = setupPlot(c, { min: X_MIN, max: X_MAX, scale: 'log', label: '' }, { min: Y_MIN, max: Y_MAX, label: '' });
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const fr = Math.round(Math.max(X_MIN, Math.min(X_MAX, f.pxToX(px))));
    const l = Y_MIN + ((f.plot.y + f.plot.h - py) / f.plot.h) * (Y_MAX - Y_MIN);
    setProbe({ f: fr, l: Math.round(Math.max(Y_MIN, Math.min(Y_MAX, l))) });
  };
  const onDown = (e: PointerEvent) => { drag.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); fromPointer(e); e.preventDefault(); };
  const onMove = (e: PointerEvent) => { if (drag.current) fromPointer(e); };
  const onUp = () => { drag.current = false; };
  const onKey = (e: KeyboardEvent) => {
    const k = e.shiftKey ? 4 : 1;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d) return;
    e.preventDefault();
    setProbe((p) => ({ f: Math.round(Math.max(X_MIN, Math.min(X_MAX, p.f * 2 ** ((d[0] * k) / 12)))), l: Math.max(Y_MIN, Math.min(Y_MAX, p.l + d[1] * 2 * k)) }));
  };
  const mark = (heard: boolean) => setMarks((m) => [...m, { ...probe, heard }]);
  const desc = t('perception.mmProbe', { f: Math.round(probe.f), l: formatFixed(probe.l, 0, locale) });
  const nh = marks.filter((m) => m.heard).length;

  return (
    <section class="panel mm" aria-labelledby="mm-title">
      <h3 id="mm-title">{t('perception.mmTitle')}</h3>
      <p>{t('perception.mmIntro')}</p>
      <p class="small note note--safety">{t('perception.safety')}</p>
      <div class="cluster">
        <button type="button" class="btn btn--solid" aria-pressed={playing} onClick={toggle}>{playing ? t('perception.mmStop') : t('perception.mmPlay')}</button>
        <label class="lw__switch"><input type="checkbox" checked={maskOn} onChange={(e) => setMaskOn((e.target as HTMLInputElement).checked)} /> <span>{t('perception.mmMasker')}</span></label>
        <label class="lw__switch"><input type="checkbox" checked={model} onChange={(e) => setModel((e.target as HTMLInputElement).checked)} /> <span>{t('perception.mmModel')}</span></label>
      </div>
      <div class="mm__stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <canvas ref={cv} class="ff__plot mm__plot" role="img" aria-label={t('perception.mmChart', { n: marks.length, h: nh })} />
        <button ref={handle} type="button" class="mm__probe" aria-label={`${t('perception.mmHandle')}: ${desc}`} onKeyDown={onKey}><span aria-hidden="true">♪</span></button>
      </div>
      <p aria-live="polite" class="mm__readout"><strong>{desc}</strong></p>
      <div class="cluster">
        <button type="button" class="btn btn--solid" onClick={() => mark(true)}>{t('perception.mmHeard')}</button>
        <button type="button" class="btn" onClick={() => mark(false)}>{t('perception.mmNot')}</button>
        <button type="button" class="btn" disabled={!marks.length} onClick={() => setMarks([])}>{t('perception.mmClear')}</button>
      </div>
      <p class="small"><span class="k k--s">{t('perception.mmLegendHeard')}</span> · <span class="k k--muted">{t('perception.mmLegendNot')}</span> · {t('perception.mmLegendBand')}</p>
      {model && <p class="small"><span class="evidence" data-e="inferred">{t('common.illustrative')}</span> {t('perception.mmModelNote')}</p>}
      <p class="small">{t('perception.mmMethod')}</p>
    </section>
  );
}
