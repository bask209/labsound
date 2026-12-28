/**
 * Digital Microscope (E04): one continuous zoom from a long stretch of signal down to individual samples.
 * Every curve is computed: the analytic tone, its quantized samples (Sol's quantizationStats), the band-limited
 * reconstruction (reconstructSinc, Kaiser half-width 32) and, only on request, the zero-order-hold "staircase".
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { aliasFrequency, sampleAnalytic, reconstructSinc, zeroOrderHold, quantizationStats, snrIdeal } from '../../lib/dsp/sampling';
import { setupPlot, drawSeries, drawStems } from '../../lib/viz/plot2d';
import { playLoop, type LoopHandle } from '../../lib/state/synth';

import { quantize } from '../../lib/dsp/quantize';
import { resample } from '../../lib/dsp/resample';
import { stampRoom } from '../../lib/engagement/progress';
import RoomOpening, { RoomPlayButton } from '../waves/RoomOpening';

const OUTPUT_RATE = 48000;
const HW = 32; // reconstruction half-width (samples)
const AMP = 0.8;
const ALIAS_ZOOM = 0.97; // about 11 samples in view: three to four cycles of the 3 kHz fold, so the alias is visible
const RATES = [8000, 16000, 44100, 48000];

export default function Microscope({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [f, setF] = useState(5000); // the 8 kHz step then folds this tone down to 3 kHz
  const [fs, setFs] = useState(48000);
  const [zoom, setZoom] = useState(0.35); // 0 = widest (2000 samples), 1 = closest (10 samples)
  const [bits, setBits] = useState(16);
  const [dither, setDither] = useState<'none' | 'tpdf'>('none');
  const [quadrature, setQuadrature] = useState(false);
  const [stair, setStair] = useState(false);
  const [tick, setTick] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [heard, setHeard] = useState<{ text: string; confirmsPitchDrop: boolean }>();
  const stampedRef = useRef(false);
  const mounted = useRef(true);
  const pending = useRef(false);
  const audioSettings = useRef<object | undefined>(undefined);
  const main = useRef<HTMLCanvasElement>(null), err = useRef<HTMLCanvasElement>(null);
  const loop = useRef<LoopHandle | null>(null);

  const span = Math.round(10 * Math.pow(200, 1 - zoom)); // samples in view: 2000 → 10
  const ny = fs / 2;
  const atNyquist = f === ny;
  const oscillator = quadrature ? Math.cos : Math.sin;
  const settings = useMemo(() => ({ fs, bits, f, dither, oscillator }), [fs, bits, f, dither, oscillator]);
  const apparent = `${formatNumber(Math.round(aliasFrequency(f, fs)), locale)} Hz`;
  const nyquist = `${formatNumber(ny, locale)} Hz`;
  const aliasReadout = atNyquist
    ? t(quadrature ? 'microscope.nyquistCosine' : 'microscope.nyquistSine', { ny: nyquist, amp: formatNumber(AMP, locale) })
    : f > ny ? t('microscope.aliasWarn', { ny: nyquist, f: apparent }) : t('microscope.alias', { f: apparent });
  useEffect(() => { const on = () => setTick((x) => x + 1); addEventListener('labsound:theme', on); addEventListener('resize', on); return () => { removeEventListener('labsound:theme', on); removeEventListener('resize', on); }; }, []);

  const view = useMemo(() => {
    const n = span + 2 * HW;
    // At exactly Nyquist the phase determines the sampled amplitude.
    const x = atNyquist
      ? Float64Array.from({ length: n }, (_, i) => quadrature ? (i % 2 === 0 ? AMP : -AMP) : 0)
      : sampleAnalytic((tt) => AMP * oscillator(2 * Math.PI * f * tt), fs, 0, n);
    const q = quantizationStats(x, bits, { dither, seed: 7 });
    const t0 = HW / fs, t1 = (HW + span) / fs;
    const P = 900, tp = new Float64Array(P);
    for (let i = 0; i < P; i++) tp[i] = t0 + ((t1 - t0) * i) / (P - 1);
    const analog = new Float64Array(P); for (let i = 0; i < P; i++) analog[i] = AMP * oscillator(2 * Math.PI * f * tp[i]);
    const recon = reconstructSinc(q.y, fs, tp, { kernel: 'kaiser', halfWidth: HW }).values;
    // Above Nyquist the samples are exactly those of a slower tone: draw that fold so it can be seen against the true tone.
    const fold = f - Math.round(f / fs) * fs;
    const alias = !atNyquist && f > fs / 2 ? Float64Array.from(tp, (v) => AMP * oscillator(2 * Math.PI * fold * v)) : null;
    const zoh = stair ? zeroOrderHold(q.y, fs, tp) : null;
    const sx: number[] = [], sy: number[] = [];
    for (let i = HW; i < HW + span; i++) { sx.push((i / fs) * 1000); sy.push(q.y[i]); }
    return { tp, analog, recon, alias, zoh, sx, sy, t0, t1 };
  }, [f, fs, span, bits, dither, stair, atNyquist, quadrature, oscillator]);

  // Quantization error statistics on a longer full-scale tone (independent of zoom).
  const qstats = useMemo(() => {
    const n = 8192, fr = 997.3; // non-harmonic so the error does not repeat
    const full = 1 - Math.pow(2, 1 - bits); // largest symmetric code
    const x = sampleAnalytic((tt) => full * Math.sin(2 * Math.PI * fr * tt), fs, 0, n);
    const q = quantizationStats(x, bits, { dither, seed: 11 });
    let ps = 0; for (let i = 0; i < n; i++) ps += x[i] * x[i];
    const measured = 10 * Math.log10(ps / n / Math.max(1e-30, q.variance ?? 1e-30));
    // Theory for THIS tone and condition: 6.02b + 1.76 dB is for a unit-peak sine without dither; correct for the
    // tone's actual peak and for TPDF (error variance Δ²/4 instead of Δ²/12 → −4.77 dB). Astra A2.
    const peakDb = 20 * Math.log10(full);
    const theory = snrIdeal(bits) + peakDb - (dither === 'tpdf' ? 10 * Math.log10(3) : 0);
    return { q, measured, peakDb, theory };
  }, [bits, dither, fs]);

  useEffect(() => {
    const c = main.current; if (!c) return;
    const msT0 = view.t0 * 1000, msT1 = view.t1 * 1000;
    const fr = setupPlot(c, { min: msT0, max: msT1, label: t('microscope.axisTime'), format: (v) => formatFixed(v, span < 60 ? 3 : 1, locale) }, { min: -1.05, max: 1.05, label: t('microscope.axisAmp') }, { padding: { r: 28 } });
    const ms = Array.from(view.tp, (v) => v * 1000);
    drawSeries(fr, ms, view.analog, fr.colors.ink2, 1.5, [6, 5]);
    if (view.zoh) drawSeries(fr, ms, view.zoh, fr.colors.b, 1.5);
    if (view.alias) drawSeries(fr, ms, view.alias, fr.colors.c, 7);
    drawSeries(fr, ms, view.recon, fr.colors.room, 2.5);
    if (span <= 240) drawStems(fr, view.sx, view.sy, 0, fr.colors.a, span <= 40 ? 3 : 1.5);
  }, [view, tick, locale]);

  useEffect(() => {
    const c = err.current; if (!c) return;
    const { freqs, db } = qstats.q.spectrum;
    const hz = Array.from(freqs, (v) => v * fs);
    const fr = setupPlot(c, { min: 0, max: fs / 2, label: t('spectro.axisFreq'), format: (v) => formatNumber(Math.round(v / 1000), locale) + ' k' }, { min: -160, max: 0, label: 'dBFS' });
    drawSeries(fr, hz, db, fr.colors.room, 1);
  }, [qstats, tick, locale]);

  const tone = () => {
    const x = sampleAnalytic((tt) => 0.5 * oscillator(2 * Math.PI * f * tt), fs, 0, fs);
    const q = Float32Array.from(quantize(x, bits, { dither, seed: 3 }).y);
    if (fs === OUTPUT_RATE) return q;
    // Extend the loop at both ends so the reconstruction filter sees the adjacent cycle.
    const pad = fs / 100;
    const loopPcm = new Float32Array(q.length + 2 * pad);
    loopPcm.set(q.subarray(q.length - pad));
    loopPcm.set(q, pad);
    loopPcm.set(q.subarray(0, pad), pad + q.length);
    const outPad = OUTPUT_RATE / 100;
    return resample(loopPcm, fs, OUTPUT_RATE, { quality: 'medium' }).subarray(outPad, outPad + OUTPUT_RATE);
  };
  useEffect(() => {
    if (!playing || !loop.current) return;
    if (audioSettings.current !== settings) {
      loop.current.update(tone());
      audioSettings.current = settings;
    }
    if (fs === 48000 && bits === 16 && f < ny) return;
    const rate = formatNumber(fs / 1000, locale);
    setHeard({
      text: f > ny
        ? t('engRoomsA.mReveal', { input: formatNumber(f, locale), rate, heard: formatNumber(aliasFrequency(f, fs), locale) })
        : atNyquist ? aliasReadout : bits !== 16 ? t('engRoomsA.mBits', { bits }) : t('engRoomsA.mRate', { rate }),
      confirmsPitchDrop: f > ny,
    });
    if (!stampedRef.current && (fs !== 48000 || bits !== 16)) { stampedRef.current = true; stampRoom('exhibit.microscope'); }
  }, [playing, settings, locale]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; loop.current?.stop(); };
  }, []);
  const toggle = async () => {
    if (loop.current) { loop.current.stop(); return; }
    if (pending.current) return;
    pending.current = true;
    setLoading(true);
    setError(false);
    try {
      const h = await playLoop('microscope', tone(), OUTPUT_RATE, -24) as LoopHandle & { onstop?: () => void };
      if (!mounted.current) { h.stop(); return; }
      audioSettings.current = settings;
      h.onstop = () => { loop.current = null; setPlaying(false); };
      loop.current = h;
      setPlaying(true);
    } catch {
      if (mounted.current) setError(true);
    } finally {
      pending.current = false;
      if (mounted.current) setLoading(false);
    }
  };

  return (
    <div class="mic">
      <RoomOpening locale={locale} question={t('engRoomsA.mQuestion')}
        options={[{ id: 'yes', label: t('engRoomsA.mYes') }, { id: 'no', label: t('engRoomsA.mNo') }]}
        correct={heard?.confirmsPitchDrop ? 'yes' : undefined} reveal={heard?.text}
        action={<>
          <RoomPlayButton play={t('engRoomsA.mPlay')} stop={t('waves.stop')} playing={playing} disabled={loading} onClick={toggle} />
          <button type="button" class="btn mic__preset" aria-pressed={fs === 8000 && f === 5000}
            onClick={() => { setFs(8000); setF(5000); setZoom(ALIAS_ZOOM); }}>{t('engRoomsA.mDemo')}</button>
        </>}>
        <div class="mic__scope">
          <div class="mic__lens" aria-hidden="true"><span>{t('microscope.zoomBadge', { factor: formatNumber(Math.round(2000 / span), locale) })}</span></div>
          <canvas ref={main} class="ff__plot ff__plot--tall" role="img"
            aria-label={`${t('microscope.analog')}, ${t('microscope.recon')}, ${span} ${t('microscope.samples').toLowerCase()}. ${aliasReadout}`} />
          <div class="wr__legend"><span class="k k--muted">{t('microscope.analog')}</span><span class="k k--s">{t('microscope.recon')}</span>{span <= 240 && <span class="k k--a">{t('microscope.samples')}</span>}{view.alias && <span class="k k--c">{t('engRoomsA.mAliasLegend', { f: apparent })}</span>}{stair && <span class="k k--b">{t('microscope.stair')}</span>}</div>
        </div>
      </RoomOpening>
      {error && <p role="alert">{t('errors.E_NO_AUDIO_CONTEXT')}</p>}
      <label class="field mic__zoom"><span class="label">{t('microscope.zoom')}</span>
        <span class="room-range"><input type="range" aria-label={t('microscope.zoom')} min={0} max={1} step={0.001} value={zoom} onInput={(e) => setZoom(+(e.target as HTMLInputElement).value)} /><output aria-live="off">{t('microscope.zoomOut', { n: formatNumber(span, locale), ms: formatFixed((span / fs) * 1000, 2, locale) })}</output></span></label>
      <div class="mic__controls">
        <label class="field"><span class="label">{t('microscope.signalF')}</span>
          <span class="room-range"><input type="range" aria-label={t('microscope.signalF')} min={50} max={30000} step={10} value={f} onInput={(e) => setF(+(e.target as HTMLInputElement).value)} /><output aria-live="off">{formatNumber(f, locale)} Hz</output></span></label>
        <div class="seg" role="group" aria-label={t('microscope.sampleRate')}>
          {RATES.map((r) => <button type="button" aria-pressed={fs === r} onClick={() => setFs(r)}>{formatNumber(r / 1000, locale)} kHz</button>)}
        </div>
        <label class="if__check"><input type="checkbox" checked={quadrature} onChange={(e) => setQuadrature((e.target as HTMLInputElement).checked)} /> {t('microscope.phase')}</label>
        <p class={`mic__alias ${f >= ny ? 'mic__alias--warn' : ''}`} role="status">
          {aliasReadout} {atNyquist && t('microscope.nyquistLimit')}
        </p>
        <label class="if__check"><input type="checkbox" checked={stair} onChange={(e) => setStair((e.target as HTMLInputElement).checked)} /> {t('microscope.showStair')}</label>
        {stair && <p class="small">{t('microscope.stairNote')}</p>}
      </div>
      <div class="mic__quant">
        <div class="mic__qctl">
          <h3>{t('microscope.errorTitle')}</h3>
          <p>{t('microscope.errorBody')}</p>
          <label class="field"><span class="label">{t('microscope.bits')}</span>
            <span class="room-range"><input type="range" aria-label={t('microscope.bits')} min={2} max={24} step={1} value={bits} onInput={(e) => setBits(+(e.target as HTMLInputElement).value)} /><output aria-live="off">{bits}</output></span></label>
          <div class="seg" role="group" aria-label={t('microscope.dither')}>
            <button type="button" aria-pressed={dither === 'none'} onClick={() => setDither('none')}>{t('microscope.ditherNone')}</button>
            <button type="button" aria-pressed={dither === 'tpdf'} onClick={() => setDither('tpdf')}>{t('microscope.ditherTpdf')}</button>
          </div>
          <p class="readout-line" aria-live="polite">{t(dither === 'tpdf' ? 'microscope.snrTpdf' : 'microscope.snr', { db: formatFixed(qstats.theory, 1, locale), pk: formatFixed(qstats.peakDb, 2, locale), meas: formatFixed(qstats.measured, 1, locale) })}</p>
          <p class="small note note--safety">{t('microscope.hearNote')} {t('safety.short')}</p>
        </div>
        <figure class="panel"><figcaption class="small">{t('microscope.errorSpectrum')}</figcaption>
          <canvas ref={err} class="ff__plot" role="img" aria-label={t('microscope.errorSpectrum')} /></figure>
      </div>
    </div>
  );
}
