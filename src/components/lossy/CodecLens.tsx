/** @jsxImportSource preact */
/**
 * Codec lens: one moment of the recording, its spectrum before (master) and after the lossy round trip,
 * and the parts the encoder dropped, shaded. A dashed curve sketches where the loud parts of the master
 * would mask quieter sounds nearby (an illustrative spreading-function model, not the encoder's own model).
 * The bitrate ladder switches between the real pre-encoded files of this clip.
 * Spectra: 4096-point Hann FFT of the aligned, level-matched mid signals (src/lib/dsp/spectrum).
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { amplitudeSpectrumDb } from '../../lib/dsp/spectrum';
import { prepCanvas, palette, useRedraw, clamp } from '../spectro/vizkit';
import { nearestNote } from '../spectro/landmarks';
import '../lossless/formats-viz.css';

const N = 4096, AVG = 5, DB_MIN = -120, F_MIN = 40, DROP_DB = 12;

export interface Rung { id: string; label: string; kbps: number }

/** Bark (Traunmüller 1990). */
export const bark = (f: number) => (26.81 * f) / (1960 + f) - 0.53;
/** Schroeder et al. (1979) spreading function in dB for a Bark distance dz (masker → maskee). */
export const spread = (dz: number) => 15.81 + 7.5 * (dz + 0.474) - 17.5 * Math.sqrt(1 + (dz + 0.474) ** 2);

/** Illustrative masking threshold: per-Bark maskers from the master spectrum, spread and lowered by an offset. */
export function maskingCurve(freqs: ArrayLike<number>, db: ArrayLike<number>, offsetDb = 10): Float64Array {
  const bands = new Float64Array(25).fill(-Infinity);
  for (let i = 1; i < freqs.length; i++) { const z = Math.floor(clamp(bark(freqs[i]), 0, 24)); bands[z] = Math.max(bands[z], db[i]); }
  const out = new Float64Array(freqs.length);
  for (let i = 0; i < freqs.length; i++) {
    const z = bark(freqs[i]); let m = -Infinity;
    for (let b = 0; b < 25; b++) if (bands[b] > -200) m = Math.max(m, bands[b] + spread(z - (b + 0.5)) - offsetDb);
    out[i] = m;
  }
  return out;
}

/** Averaged magnitude spectrum (dBFS) around a sample position. */
function spectrumAt(x: Float32Array, centre: number, fs: number, avg = AVG) {
  const AVG_ = avg; const hop = N / 2; let acc: Float64Array | null = null, freqs: Float64Array | null = null;
  for (let k = 0; k < AVG_; k++) {
    const s = clamp(Math.round(centre - N / 2 + (k - (AVG_ - 1) / 2) * hop), 0, Math.max(0, x.length - N));
    const r = amplitudeSpectrumDb(x.subarray(s, s + N), fs, { window: 'hann', fftSize: N, dbFloor: -200 });
    freqs = r.freqs;
    if (!acc) acc = new Float64Array(r.db.length);
    for (let i = 0; i < r.db.length; i++) acc[i] += 10 ** (r.db[i] / 10);
  }
  const db = Float64Array.from(acc!, (p) => 10 * Math.log10(p / AVG_ + 1e-30));
  return { freqs: freqs!, db };
}

export interface LensStats { droppedShare: number; cutoffHz: number | null }
/** Share of audible-ish bins (master above −100 dBFS) lost by more than DROP_DB, and the highest kept frequency. */
export function lensStats(freqs: ArrayLike<number>, a: ArrayLike<number>, b: ArrayLike<number>): LensStats {
  let n = 0, d = 0, cutoff: number | null = null;
  for (let i = 1; i < freqs.length; i++) {
    if (a[i] < -100) continue;
    n++;
    if (b[i] < a[i] - DROP_DB) d++; else cutoff = freqs[i];
  }
  return { droppedShare: n ? d / n : 0, cutoffHz: cutoff };
}

export default function CodecLens({ locale, refSig, candSig, sampleRate, rungs, busy = null, current, onRung, time: time0, onTime }: {
  locale: Locale; refSig: Float32Array; candSig: Float32Array; sampleRate: number; rungs: Rung[]; busy?: { id: string; step: number } | null; current: string; onRung: (id: string) => void;
  /** Kept by the parent so switching bitrate keeps the same moment. */ time?: number; onTime?: (t: number) => void;
}) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const dur = refSig.length / sampleRate;
  const [time, setTimeState] = useState(time0 != null ? Math.min(time0, dur) : dur * 0.4);
  const setTime = (v: number | ((p: number) => number)) => setTimeState((p) => { const n = typeof v === 'function' ? v(p) : v; onTime?.(n); return n; });
  const [probe, setProbe] = useState<number | null>(null);
  const strip = useRef<HTMLCanvasElement>(null), main = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null);
  const tick = useRedraw(box);
  const geom = useRef<{ x0: number; x1: number; fx: (f: number) => number; inv: (px: number) => number } | null>(null);

  const A = useMemo(() => spectrumAt(refSig, time * sampleRate, sampleRate), [refSig, time, sampleRate]);
  const B = useMemo(() => spectrumAt(candSig, time * sampleRate, sampleRate), [candSig, time, sampleRate]);
  const mask = useMemo(() => maskingCurve(A.freqs, A.db), [A]);
  const stats = useMemo(() => lensStats(A.freqs, A.db, B.db), [A, B]);
  // Loss over time (for the scrub strip): dropped share at 48 positions.
  const lossTrack = useMemo(() => Array.from({ length: 48 }, (_, i) => {
    const c = ((i + 0.5) / 48) * refSig.length;
    const a = spectrumAt(refSig, c, sampleRate, 1), b = spectrumAt(candSig, c, sampleRate, 1);
    return lensStats(a.freqs, a.db, b.db).droppedShare;
  }), [refSig, candSig, sampleRate]);

  useEffect(() => {
    const c = strip.current; if (!c) return;
    const { ctx, w, h } = prepCanvas(c, 46); const P = palette(c);
    const bw = w / lossTrack.length;
    lossTrack.forEach((v, i) => { ctx.fillStyle = P.pink; ctx.globalAlpha = 0.25 + 0.75 * v; const hh = Math.max(2, v * (h - 8)); ctx.fillRect(i * bw + 1, h - 4 - hh, bw - 2, hh); });
    ctx.globalAlpha = 1;
    const x = (time / dur) * w;
    ctx.fillStyle = P.ink; ctx.fillRect(x - 1.5, 0, 3, h);
    ctx.beginPath(); ctx.arc(x, 8, 6, 0, Math.PI * 2); ctx.fill();
  }, [lossTrack, time, dur, tick]);

  useEffect(() => {
    const c = main.current; if (!c) return;
    const narrow = c.clientWidth < 520;
    const { ctx, w, h } = prepCanvas(c, narrow ? 300 : 360); const P = palette(c);
    const nyq = sampleRate / 2, x0 = 48, x1 = w - 12, top = 12, bottom = h - 34;
    const lf0 = Math.log10(F_MIN), lf1 = Math.log10(nyq);
    const fx = (f: number) => x0 + ((Math.log10(Math.max(F_MIN, f)) - lf0) / (lf1 - lf0)) * (x1 - x0);
    const inv = (px: number) => 10 ** (lf0 + ((px - x0) / (x1 - x0)) * (lf1 - lf0));
    const Y = (db: number) => top + (1 - (clamp(db, DB_MIN, 0) - DB_MIN) / -DB_MIN) * (bottom - top);
    geom.current = { x0, x1, fx, inv };
    // grid
    ctx.strokeStyle = P.grid; ctx.lineWidth = 1; ctx.fillStyle = P.ink2; ctx.font = '12px Onest Variable, system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) if (f < nyq) {
      const x = Math.round(fx(f)) + 0.5; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke();
      ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, bottom + 16);
    }
    ctx.textAlign = 'right';
    for (const d of [0, -30, -60, -90, -120]) { const y = Math.round(Y(d)) + 0.5; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); ctx.fillText(`${d}`, x0 - 6, y + 4); }
    ctx.textAlign = 'left'; ctx.fillText(t('fmt.lossy.axis'), x0, h - 2);
    // dropped area: between master and encoded where encoded is lower by more than DROP_DB
    const path = (arr: ArrayLike<number>) => { ctx.beginPath(); let first = true; for (let i = 1; i < A.freqs.length; i++) { if (A.freqs[i] < F_MIN) continue; const X = fx(A.freqs[i]), Yv = Y(arr[i]); if (first) { ctx.moveTo(X, Yv); first = false; } else ctx.lineTo(X, Yv); } };
    ctx.fillStyle = P.pink; ctx.globalAlpha = 0.45;
    for (let i = 1; i < A.freqs.length - 1; i++) {
      if (A.freqs[i] < F_MIN || A.db[i] < -100 || B.db[i] >= A.db[i] - DROP_DB) continue;
      const xa = fx(A.freqs[i]), xb = fx(A.freqs[i + 1]);
      ctx.fillRect(xa, Y(A.db[i]), Math.max(1, xb - xa), Y(B.db[i]) - Y(A.db[i]));
    }
    ctx.globalAlpha = 1;
    // masking sketch
    ctx.strokeStyle = P.uv; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); path(mask); ctx.stroke(); ctx.setLineDash([]);
    // master and encoded
    ctx.lineJoin = 'round';
    ctx.strokeStyle = P.a; ctx.lineWidth = 1.6; path(A.db); ctx.stroke();
    ctx.strokeStyle = P.b; ctx.lineWidth = 1.6; path(B.db); ctx.stroke();
    if (probe != null) {
      const x = fx(probe); ctx.strokeStyle = P.ink; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke(); ctx.setLineDash([]);
    }
  }, [A, B, mask, probe, sampleRate, tick, locale]);

  const scrub = (ev: PointerEvent) => { const r = strip.current!.getBoundingClientRect(); setTime(clamp(((ev.clientX - r.left) / r.width) * dur, 0, dur)); };
  const drag = useRef(false);
  const at = probe != null ? Math.max(1, Math.min(A.freqs.length - 1, Math.round((probe / (sampleRate / 2)) * (A.freqs.length - 1)))) : -1;
  // The note names the same FFT bin frequency the readout shows (not the raw pointer frequency).
  const note = at > 0 ? nearestNote(A.freqs[at], locale) : null;
  const ix = rungs.findIndex((r) => r.id === current);

  return (
    <section class="panel fz fz--codec room-key-scope" aria-labelledby="fmt-lossy" ref={box}>
      <h3 id="fmt-lossy">{t('fmt.lossy.title')}</h3>
      <p>{t('fmt.lossy.intro')}</p>
      <div class="fz__rate">
        <label for="fmt-rate"><strong>{t('fmt.lossy.rate', { name: rungs[ix]?.label ?? '' })}</strong></label>
        <div class="room-range"><input id="fmt-rate" type="range" min={0} max={rungs.length - 1} step={1} value={Math.max(0, ix)}
          aria-valuetext={rungs[ix] ? `${rungs[ix].label}, ${rungs[ix].kbps} kbps` : ''} onChange={(e) => onRung(rungs[+(e.target as HTMLInputElement).value].id)} /><output aria-live="off" for="fmt-rate">{formatNumber(rungs[ix]?.kbps ?? 0, locale)} kbps</output></div>
        <div class="fz__ticks">{rungs.map((r) => <button type="button" aria-pressed={r.id === current} aria-busy={busy?.id === r.id ? 'true' : undefined} data-busy={busy?.id === r.id ? String(busy.step) : undefined} onClick={() => onRung(r.id)}>{r.label}</button>)}</div>
      </div>
      <canvas ref={strip} class="fz__canvas fz__time room-key-target" tabIndex={0} role="slider" aria-label={t('fmt.lossy.when')} aria-describedby="fmt-lossy-strip-keys"
        aria-valuemin={0} aria-valuemax={Math.round(dur * 10) / 10} aria-valuenow={Math.round(time * 10) / 10} aria-valuetext={`${formatFixed(time, 1, locale)} s`}
        onPointerDown={(e) => { drag.current = true; (e.currentTarget as Element).setPointerCapture?.((e as PointerEvent).pointerId); scrub(e as PointerEvent); }}
        onPointerMove={(e) => drag.current && scrub(e as PointerEvent)} onPointerUp={() => { drag.current = false; }}
        onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); setTime((v) => clamp(v + d * (e.shiftKey ? 1 : 0.1), 0, dur)); } }} />
      <p class="small fz__hint">{t('fmt.lossy.stripNote')}</p>
      <p class="small room-key-hint" id="fmt-lossy-strip-keys">{t('fmt.lossy.stripKeys')}</p>
      <canvas ref={main} class="fz__canvas fz__canvas--pan" role="img"
        aria-label={t('fmt.lossy.chart', { time: formatFixed(time, 1, locale), pct: formatFixed(stats.droppedShare * 100, 0, locale) })}
        onPointerMove={(e) => { const g = geom.current; if (!g) return; const r = main.current!.getBoundingClientRect(); const px = (e as PointerEvent).clientX - r.left; setProbe(px < g.x0 || px > g.x1 ? null : g.inv(px)); }}
        onPointerLeave={() => setProbe(null)} />
      <p class="small"><span class="k k--a">{t('fmt.lossy.kMaster')}</span> · <span class="k k--b">{t('fmt.lossy.kEncoded')}</span> · <span class="k k--pink">{t('fmt.lossy.kDropped', { db: DROP_DB })}</span> · <span class="k k--uv">{t('fmt.lossy.kMask')}</span></p>
      <p class="readout-line" aria-live="polite">{probe != null && at > 0
        ? t('fmt.lossy.probe', { freq: formatNumber(Math.round(A.freqs[at]), locale), note: note ? note.name : '—', a: formatFixed(A.db[at], 1, locale), b: formatFixed(B.db[at], 1, locale), m: formatFixed(mask[at], 1, locale) })
        : t('fmt.lossy.summary', { time: formatFixed(time, 1, locale), pct: formatFixed(stats.droppedShare * 100, 0, locale), cutoff: stats.cutoffHz ? formatFixed(stats.cutoffHz / 1000, 1, locale) : '—' })}</p>
      <p class="small"><span data-depth-min="understand"><span class="evidence" data-e="measured">{t('common.measured')}</span> {t('fmt.lossy.method')} </span><span class="evidence" data-e="inferred">{t('common.illustrative')}</span> {t('fmt.lossy.maskNote')}</p>
    </section>
  );
}
