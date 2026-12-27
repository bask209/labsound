/** @jsxImportSource preact */
/**
 * Density scope: a live, slowed-down one-bit stream. A wave goes in, LabSound's educational delta-sigma
 * modulator (src/lib/dsd/modulator, the one that made the room's DSD files) answers every tick with a
 * single 1 or 0, and a simple moving average of those bits rebuilds the wave. Drag the wave up or down
 * to change its size, sideways to change its pitch; watch the barcode get denser where the wave is high.
 * The clock is slowed for viewing (labelled); the bits themselves are the modulator's real output.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { createDeltaSigma } from '../../lib/dsd';
import { animateWhenVisible } from '../fourier/visibleAnimation';
import { prepCanvas, palette, useRedraw, clamp } from '../spectro/vizkit';
import '../lossless/formats-viz.css';

const VIEW = 384;          // bits visible at once
const AVG = 32;            // moving-average length for the rebuilt wave
const DSD64 = 2_822_400;

/** Generate n bits for a sine of amplitude a (≤ 0.5) and period p bits, with the moving-average rebuild. */
export function densityRun(a: number, p: number, order: 1 | 2, n: number, phase0 = 0) {
  const mod = createDeltaSigma(order);
  const x = new Float32Array(n), bits = new Uint8Array(n), avg = new Float32Array(n);
  let run = 0;
  for (let i = 0; i < n; i++) {
    x[i] = a * Math.sin((2 * Math.PI * (i + phase0)) / p);
    bits[i] = mod(x[i]);
    run += bits[i] ? 1 : -1;
    if (i >= AVG) run -= bits[i - AVG] ? 1 : -1;
    avg[i] = run / Math.min(AVG, i + 1); // mean of ±1 pulses = 2p − 1, which tracks the input level
  }
  return { x, bits, avg };
}

export default function DensityScope({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [amp, setAmp] = useState(0.4);
  const [period, setPeriod] = useState(192);
  const [order, setOrder] = useState<1 | 2>(2);
  const [running, setRunning] = useState(false);
  const cv = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null);
  const tick = useRedraw(box);
  const offset = useRef(0);
  const geom = useRef<{ waveTop: number; waveMid: number; waveAmp: number; w: number } | null>(null);

  // A long precomputed run (several cycles) that the view scrolls through; recomputed when inputs change.
  const run = useMemo(() => densityRun(amp, period, order, VIEW + period * 8 + AVG, 0), [amp, period, order]);

  function draw() {
    const c = cv.current; if (!c) return;
    const narrow = c.clientWidth < 520;
    const { ctx, w, h } = prepCanvas(c, narrow ? 300 : 340); const P = palette(c);
    const span = period * 8;
    const o = Math.floor(offset.current) % span;
    const pad = 12, laneH = (h - pad * 4) / 3;
    const waveTop = pad, barTop = pad * 2 + laneH, recTop = pad * 3 + laneH * 2;
    const waveMid = waveTop + laneH / 2, waveAmp = laneH / 2 - 4;
    geom.current = { waveTop, waveMid, waveAmp, w };
    const bw = w / VIEW;
    const idx = (i: number) => AVG + o + i;
    // lane labels
    ctx.font = '600 12px Onest Variable, system-ui, sans-serif'; ctx.fillStyle = P.ink2; ctx.textAlign = 'left';
    // 1. input wave
    ctx.strokeStyle = P.line; ctx.beginPath(); ctx.moveTo(0, waveMid + 0.5); ctx.lineTo(w, waveMid + 0.5); ctx.stroke();
    ctx.strokeStyle = P.a; ctx.lineWidth = 2.5; ctx.beginPath();
    for (let i = 0; i < VIEW; i++) { const y = waveMid - (run.x[idx(i)] / 0.5) * waveAmp; if (i) ctx.lineTo(i * bw, y); else ctx.moveTo(0, y); }
    ctx.stroke();
    ctx.fillText(t('fmt.dsd.laneIn'), 6, waveTop + 12);
    // 2. bits: tall lemon bar for 1, short dim bar for 0 (each tick is one bit)
    for (let i = 0; i < VIEW; i++) {
      const b = run.bits[idx(i)];
      ctx.fillStyle = b ? P.ink : P.line;
      const hh = b ? laneH : laneH * 0.18;
      ctx.fillRect(i * bw, barTop + (laneH - hh), Math.max(1, bw - (bw > 3 ? 0.6 : 0)), hh);
    }
    ctx.fillStyle = P.paper; ctx.globalAlpha = 0.85; ctx.fillRect(4, barTop + 2, ctx.measureText(t('fmt.dsd.laneBits')).width + 6, 16); ctx.globalAlpha = 1;
    ctx.fillStyle = P.ink2; ctx.fillText(t('fmt.dsd.laneBits'), 6, barTop + 14);
    // 3. rebuilt wave (moving average of the bits) over the input
    const recMid = recTop + laneH / 2;
    ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, recMid + 0.5); ctx.lineTo(w, recMid + 0.5); ctx.stroke();
    ctx.strokeStyle = P.a; ctx.globalAlpha = 0.35; ctx.lineWidth = 6; ctx.beginPath();
    for (let i = 0; i < VIEW; i++) { const y = recMid - (run.x[idx(i) - AVG / 2] / 0.5) * waveAmp; if (i) ctx.lineTo(i * bw, y); else ctx.moveTo(0, y); }
    ctx.stroke(); ctx.globalAlpha = 1;
    ctx.strokeStyle = P.b; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i < VIEW; i++) { const y = recMid - (run.avg[idx(i)] / 0.5) * waveAmp; if (i) ctx.lineTo(i * bw, y); else ctx.moveTo(0, y); }
    ctx.stroke();
    ctx.fillStyle = P.ink2; ctx.fillText(t('fmt.dsd.laneRebuilt', { n: AVG }), 6, recTop + 12);
  }

  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    setRunning(!motion.matches);
    const pause = () => { if (motion.matches) setRunning(false); };
    motion.addEventListener('change', pause);
    return () => motion.removeEventListener('change', pause);
  }, []);
  useEffect(() => {
    draw();
    if (!running || !cv.current) return;
    return animateWhenVisible(cv.current, (delta) => {
      offset.current += (delta / 1000) * 90;
      draw();
    });
  }, [run, running, tick, locale]);

  /* drag the input wave: vertical = size, horizontal = pitch */
  const drag = useRef<{ x: number; y: number; a: number; p: number } | null>(null);
  const onDown = (ev: PointerEvent) => { drag.current = { x: ev.clientX, y: ev.clientY, a: amp, p: period }; (ev.currentTarget as Element).setPointerCapture?.(ev.pointerId); };
  const onMove = (ev: PointerEvent) => {
    const d = drag.current, g = geom.current; if (!d || !g) return;
    setAmp(Math.round(clamp(d.a - (ev.clientY - d.y) / (g.waveAmp * 2), 0, 0.5) * 100) / 100);
    setPeriod(Math.round(clamp(d.p * Math.pow(2, (ev.clientX - d.x) / 160), 48, 768)));
  };
  const onKey = (ev: KeyboardEvent) => {
    const k = ev.key; let used = true;
    if (k === 'ArrowUp') setAmp((a) => Math.min(0.5, Math.round((a + 0.05) * 100) / 100));
    else if (k === 'ArrowDown') setAmp((a) => Math.max(0, Math.round((a - 0.05) * 100) / 100));
    else if (k === 'ArrowRight') setPeriod((p) => Math.min(768, Math.round(p * 1.19)));
    else if (k === 'ArrowLeft') setPeriod((p) => Math.max(48, Math.round(p / 1.19)));
    else if (k === ' ') setRunning((r) => !r);
    else used = false;
    if (used) ev.preventDefault();
  };

  const ones = useMemo(() => { let k = 0; for (let i = AVG; i < AVG + period * 8; i++) k += run.bits[i]; return k / (period * 8); }, [run, period]);
  const realHz = DSD64 / period;
  return (
    <section class="panel fz fz--dsd room-key-scope" aria-labelledby="fmt-dsd" ref={box}>
      <h3 id="fmt-dsd">{t('fmt.dsd.title')}</h3>
      <p>{t('fmt.dsd.intro')}</p>
      <canvas ref={cv} class="fz__canvas room-key-target" tabIndex={0} role="img" aria-describedby="fmt-dsd-hint fmt-dsd-keys"
        aria-label={t('fmt.dsd.chart', { a: formatFixed(amp, 2, locale), p: period, ones: formatFixed(ones * 100, 1, locale) })}
        onPointerDown={onDown as any} onPointerMove={onMove as any} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onKeyDown={onKey as any} />
      <p class="small fz__hint" id="fmt-dsd-hint">{t('fmt.dsd.hint')}</p>
      <p class="small room-key-hint" id="fmt-dsd-keys">{t('fmt.dsd.keys')}</p>
      <div class="lw__controls fz__controls">
        <div class="field"><label for="fmt-dsd-a">{t('fmt.dsd.amp')}</label>
          <div class="room-range"><input id="fmt-dsd-a" type="range" min="0" max="0.5" step="0.01" value={amp} onInput={(e) => setAmp(+(e.target as HTMLInputElement).value)} /><output aria-live="off" for="fmt-dsd-a">{formatFixed(amp, 2, locale)}</output></div></div>
        <div class="field"><label for="fmt-dsd-p">{t('fmt.dsd.period')}</label>
          <div class="room-range"><input id="fmt-dsd-p" type="range" min="48" max="768" step="1" value={period} onInput={(e) => setPeriod(+(e.target as HTMLInputElement).value)} /><output aria-live="off" for="fmt-dsd-p">{formatNumber(period, locale)}</output></div></div>
        <div class="seg" role="group" aria-label={t('dsd.order')}>
          {([1, 2] as const).map((o) => <button type="button" aria-pressed={order === o} onClick={() => setOrder(o)}>{t(`dsd.order${o}`)}</button>)}
        </div>
        <button type="button" class="btn btn--small" aria-pressed={!running} onClick={() => setRunning((r) => !r)}>{running ? t('fmt.dsd.pause') : t('fmt.dsd.play')}</button>
      </div>
      <p class="readout-line" aria-live="polite">{t('fmt.dsd.readout', { ones: formatFixed(ones * 100, 1, locale), hz: formatNumber(Math.round(realHz), locale) })}</p>
      <p class="small"><span class="evidence" data-e="inferred">{t('common.illustrative')}</span> {t('fmt.dsd.note')}</p>
    </section>
  );
}
