/** @jsxImportSource preact */
/**
 * Linked spectrogram view: precise 2D heatmap (default) + optional 3D landscape,
 * spectrum slice at the cursor, shared settings. All pixels come from the real
 * STFT of the decoded samples (src/lib/dsp/stft) — no synthetic textures.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale, Spectrogram, WindowName } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { stft } from '../../lib/dsp/stft';
import { setupPlot, drawSeries, colormap, formatHz, themeColors } from '../../lib/viz/plot2d';
import { onPosition, requestSeek } from '../../lib/state/transport';
import { AnalysisClient } from '../../lib/worker-client';
import { differenceReadout, poolSpectroPixel, type DifferenceSpectrogram } from './difference';
import { frameAtTime, framesInPixel, frequencyAtRow, plotExtent, visibleBin } from './coordinates';

export interface SpectroSettings { fftSize: number; hop: number; window: WindowName; log: boolean; dbMin: number; dbMax: number }
export const DEFAULT_SPECTRO: SpectroSettings = { fftSize: 2048, hop: 512, window: 'hann', log: true, dbMin: -120, dbMax: 0 };

interface Props {
  locale: Locale;
  signal: Float32Array | null;
  sampleRate: number;
  settings: SpectroSettings;
  /** Precomputed spectrogram (e.g. a difference); if given, `signal` is ignored. */
  spectrogram?: Spectrogram | DifferenceSpectrogram | null;
  /** Duration in seconds of the source for a precomputed spectrogram. */
  sourceDuration?: number;
  title?: string;
  height?: number;
  allow3d?: boolean;
  /** Shared cursor across linked views: [timeSeconds, freqHz] */
  cursor?: [number, number] | null;
  onCursor?: (c: [number, number] | null) => void;
  showSlice?: boolean;
  /** Show the shared playhead and let clicks/Enter seek the linked player. */
  linkTransport?: boolean;
}

const FMIN_LOG = 20;

export function computeSpectro(x: Float32Array, sr: number, s: SpectroSettings): Spectrogram {
  return stft(x, sr, { fftSize: s.fftSize, hopSize: s.hop, window: s.window, scaling: 'amplitude', center: true, dbFloor: -200 });
}

export default function SpectroView(p: Props) {
  const t = (k: string, prm?: Record<string, string | number>) => translate(p.locale, k, prm);
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const [backend, setBackend] = useState<string | null>(null);
  const [no3d, setNo3d] = useState(false);
  const [localCursor, setLocalCursor] = useState<[number, number] | null>(null);
  const cursorRaw = p.cursor !== undefined ? p.cursor : localCursor;
  const setCursor = p.onCursor ?? setLocalCursor;
  const canvas = useRef<HTMLCanvasElement>(null);
  const slice = useRef<HTMLCanvasElement>(null);
  const host3d = useRef<HTMLDivElement>(null);
  const view3d = useRef<{ dispose(): void; reset(): void } | null>(null);
  const [tick, setTick] = useState(0);
  const playhead = useRef<HTMLDivElement>(null);

  const request = useMemo(() => p.signal && !p.spectrogram ? {
    input: p.signal, sampleRate: p.sampleRate, fftSize: p.settings.fftSize,
    hopSize: p.settings.hop, window: p.settings.window,
  } : null, [p.signal, p.spectrogram, p.sampleRate, p.settings.fftSize, p.settings.hop, p.settings.window]);
  const [computed, setComputed] = useState<{ request: typeof request; spec?: Spectrogram } | null>(null);
  useEffect(() => {
    if (!request) return;
    const client = new AnalysisClient();
    const controller = new AbortController();
    const { input, sampleRate, ...geometry } = request;
    void client.stft(input, sampleRate, {
      ...geometry, scaling: 'amplitude', center: true, dbFloor: -200,
    }, { signal: controller.signal }).then((spec) => {
      if (!controller.signal.aborted) setComputed({ request, spec });
    }).catch(() => {
      if (!controller.signal.aborted) setComputed({ request });
    }).finally(() => client.dispose());
    return () => {
      controller.abort();
      client.dispose();
    };
  }, [request]);
  const local = computed?.request === request ? computed : null;
  const spec = p.spectrogram ?? local?.spec ?? null;
  const difference = spec && 'bounds' in spec ? spec as DifferenceSpectrogram : null;
  const sr = spec?.sampleRate ?? p.sampleRate;
  const nyq = sr / 2;
  const fMin = p.settings.log ? Math.min(FMIN_LOG, nyq / 2) : 0;
  const duration = p.sourceDuration ?? (p.signal?.length ?? 0) / sr;
  const extent = spec ? plotExtent(spec, duration) : 0;
  // Default probe point so the slice/readout are informative before any interaction.
  const cursor: [number, number] | null = cursorRaw ?? (spec ? [duration * 0.35, 1000] : null);

  useEffect(() => {
    const on = () => setTick((x) => x + 1);
    window.addEventListener('labsound:theme', on);
    return () => window.removeEventListener('labsound:theme', on);
  }, []);

  /* ---- 2D heatmap ---- */
  useEffect(() => {
    if (mode !== '2d' || !spec || !canvas.current) return;
    const c = canvas.current;
    const draw = () => {
      const f = setupPlot(c,
        { min: 0, max: extent, label: t('spectro.axisTime'), format: (v) => formatNumber(+v.toFixed(3), p.locale) },
        { min: fMin, max: nyq, scale: p.settings.log ? 'log' : 'linear', label: t('spectro.axisFreq'), format: formatHz },
        { padding: { l: 58, r: 14 } });
      const W = Math.max(1, Math.floor(f.plot.w)), H = Math.max(1, Math.floor(f.plot.h));
      const img = new ImageData(W, H);
      const { dbMin, dbMax } = p.settings;
      const span = dbMax - dbMin;
      // Pool all bins covered by a pixel so narrow lines remain visible.
      const binFor = (row: number) => visibleBin(spec, frequencyAtRow(row / H, fMin, nyq), p.settings.log);
      const rowLo = new Int32Array(H), rowHi = new Int32Array(H);
      for (let r = 0; r < H; r++) {
        rowLo[r] = binFor(r + 1);
        rowHi[r] = binFor(r);
      }
      const d = img.data;
      const hex = f.colors.paper.replace('#', '');
      const mid = hex.length === 6 ? [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) : [255, 255, 255];
      for (let x = 0; x < W; x++) {
        const [first, last] = framesInPixel(spec, x, W, extent);
        for (let r = 0; r < H; r++) {
          const m = poolSpectroPixel(spec, first, last, rowLo[r], rowHi[r], Boolean(difference));
          const o = (r * W + x) * 4;
          if (difference) {
            if (Number.isNaN(m)) {
              d[o] = d[o + 1] = d[o + 2] = 119;
              d[o + 3] = 255;
              continue;
            }
            const tt = Math.max(-1, Math.min(1, m / Math.max(Math.abs(dbMin), Math.abs(dbMax))));
            const k = Math.abs(tt);
            // blue (encoded lower) – theme panel colour – orange (encoded higher)
            const end = tt < 0 ? [0, 114, 178] : [213, 94, 0];
            const [R, G, B] = [0, 1, 2].map((j) => mid[j] + (end[j] - mid[j]) * k);
            d[o] = R; d[o + 1] = G; d[o + 2] = B; d[o + 3] = 255;
          } else colormap((m - dbMin) / span, d, o);
        }
      }
      const off = new OffscreenCanvas(W, H);
      off.getContext('2d')!.putImageData(img, 0, 0);
      f.ctx.imageSmoothingEnabled = false;
      f.ctx.drawImage(off, f.plot.x, f.plot.y, f.plot.w, f.plot.h);
      f.ctx.strokeStyle = f.colors.axis; f.ctx.strokeRect(f.plot.x + 0.5, f.plot.y + 0.5, f.plot.w, f.plot.h);
      if (cursor) {
        const X = f.xToPx(Math.max(0, Math.min(extent, cursor[0])));
        const Y = f.yToPx(Math.max(fMin, Math.min(nyq, cursor[1])));
        f.ctx.strokeStyle = '#fff'; f.ctx.lineWidth = 1; f.ctx.setLineDash([3, 3]);
        f.ctx.beginPath(); f.ctx.moveTo(X, f.plot.y); f.ctx.lineTo(X, f.plot.y + f.plot.h); f.ctx.moveTo(f.plot.x, Y); f.ctx.lineTo(f.plot.x + f.plot.w, Y); f.ctx.stroke(); f.ctx.setLineDash([]);
      }
      (c as any)._frame = f;
    };
    draw();
    const ro = new ResizeObserver(draw); ro.observe(c);
    return () => ro.disconnect();
  }, [spec, mode, extent, p.settings.log, p.settings.dbMin, p.settings.dbMax, cursor, tick, p.locale]);

  /* ---- playhead overlay (linked transport; no heatmap redraw) ---- */
  useEffect(() => {
    if (!p.linkTransport) return;
    return onPosition((sec) => {
      const el = playhead.current, f = (canvas.current as any)?._frame;
      if (!el || !f || !duration) return;
      const x = f.xToPx(Math.max(0, Math.min(duration, sec)));
      el.style.transform = `translateX(${x}px)`; el.style.top = `${f.plot.y}px`; el.style.height = `${f.plot.h}px`;
      el.hidden = sec <= 0;
    });
  }, [p.linkTransport, duration, spec]);

  /* ---- slice at cursor ---- */
  const sliceData = useMemo(() => {
    if (!spec || !cursor) return null;
    const fr = frameAtTime(spec, cursor[0]);
    const xs = new Float64Array(spec.bins), ys = new Float64Array(spec.bins);
    for (let b = 0; b < spec.bins; b++) { xs[b] = (b * sr) / ((spec.bins - 1) * 2); ys[b] = spec.db[fr * spec.bins + b]; }
    const bin = visibleBin(spec, cursor[1], p.settings.log);
    const cell = fr * spec.bins + bin;
    return { xs, ys, level: spec.db[cell], bound: difference?.bounds[cell] ?? 0, binHz: xs[bin], timeS: spec.frameCentres[fr] / sr };
  }, [spec, cursor, difference, p.settings.log]);

  useEffect(() => {
    if (!p.showSlice || !slice.current || !spec) return;
    const f = setupPlot(slice.current,
      { min: fMin || 0, max: nyq, scale: p.settings.log ? 'log' : 'linear', label: t('spectro.axisFreq'), format: formatHz },
      { min: p.settings.dbMin, max: p.settings.dbMax, label: t('spectro.axisLevel') });
    if (sliceData) {
      const start = p.settings.log ? 1 : 0;
      drawSeries(f, sliceData.xs.subarray(start), sliceData.ys.subarray(start), f.colors.a, 1.5);
    }
  }, [sliceData, p.settings.log, p.settings.dbMin, p.settings.dbMax, tick, p.locale]);

  /* ---- 3D (lazy) ---- */
  useEffect(() => {
    if (mode !== '3d' || !spec || !host3d.current) return;
    let cancelled = false;
    import('./spectro3d').then(async (m) => {
      if (cancelled || !host3d.current) return;
      try {
        const v = await m.createSpectro3D(host3d.current, spec, { log: p.settings.log, dbMin: p.settings.dbMin, dbMax: p.settings.dbMax, fMin: FMIN_LOG, colors: themeColors(host3d.current) });
        if (cancelled) { v.dispose(); return; }
        view3d.current = v; setBackend(v.backend);
      } catch { setNo3d(true); setMode('2d'); }
    }).catch(() => { setNo3d(true); setMode('2d'); });
    return () => { cancelled = true; view3d.current?.dispose(); view3d.current = null; };
  }, [mode, spec, p.settings.log, p.settings.dbMin, p.settings.dbMax]);

  const onMove = (e: PointerEvent) => {
    const f = (canvas.current as any)?._frame;
    if (!f || !spec) return;
    const r = canvas.current!.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (x < f.plot.x || x > f.plot.x + f.plot.w || y < f.plot.y || y > f.plot.y + f.plot.h) return;
    const time = f.pxToX(x);
    const hz = frequencyAtRow((y - f.plot.y) / f.plot.h, fMin, nyq);
    setCursor([time, hz]);
    if (e.type === 'pointerdown' && p.linkTransport) requestSeek(Math.min(time, duration));
  };
  const onKey = (e: KeyboardEvent) => {
    if (!spec) return;
    const cur = cursor ?? [duration / 2, 1000];
    const dt = duration / 100, mul = e.shiftKey ? 10 : 1;
    let next: [number, number] | null = null;
    if (e.key === 'ArrowRight') next = [Math.min(duration, cur[0] + dt * mul), cur[1]];
    if (e.key === 'ArrowLeft') next = [Math.max(0, cur[0] - dt * mul), cur[1]];
    if (e.key === 'ArrowUp') next = [cur[0], Math.min(nyq, cur[1] * Math.pow(2, mul / 12))];
    if (e.key === 'ArrowDown') next = [cur[0], Math.max(fMin || 1, cur[1] / Math.pow(2, mul / 12))];
    if (next) { e.preventDefault(); setCursor(next); }
    if (e.key === 'Enter' && p.linkTransport) { e.preventDefault(); requestSeek(Math.max(0, Math.min(duration, cur[0]))); }
  };

  const readout = sliceData ? t(difference ? 'spectro.differenceCursor' : 'spectro.cursor', {
    time: formatFixed(sliceData.timeS, 3, p.locale),
    freq: formatNumber(Math.round(sliceData.binHz), p.locale),
    level: difference ? differenceReadout(sliceData.level, sliceData.bound, p.locale) : formatFixed(sliceData.level, 1, p.locale),
  }) : '';

  return (
    <figure class="spectro" data-mode={mode}>
      <div class="spectro__bar">
        {p.title && <h3 class="spectro__title">{p.title}</h3>}
        {p.allow3d !== false && (
          <div class="seg" role="group" aria-label={p.title ?? ''}>
            <button type="button" aria-pressed={mode === '2d'} onClick={() => setMode('2d')}>{t('spectro.view2d')}</button>
            <button type="button" aria-pressed={mode === '3d'} onClick={() => setMode('3d')} disabled={no3d}>{t('spectro.view3d')}</button>
          </div>
        )}
      </div>
      {!spec && <p class="spectro__loading" role="status">{t(local ? 'lab.analysisFailed' : 'spectro.computing')}</p>}
      {mode === '2d' ? (
        <div class="spectro__stage">
        <div ref={playhead} class="spectro__playhead" hidden aria-hidden="true" />
        <canvas ref={canvas} class="spectro__canvas" style={undefined} tabIndex={0}
          role="img" aria-label={`${p.title ?? ''} ${readout}`}
          onPointerMove={onMove as any} onPointerDown={onMove as any} onKeyDown={onKey as any} />
        </div>
      ) : (
        <div class="spectro__3d" ref={host3d}>
          <button type="button" class="btn btn--small spectro__reset" onClick={() => view3d.current?.reset()}>{t('spectro.resetView')}</button>
        </div>
      )}
      <figcaption class="spectro__caption">
        <span aria-live="polite">{readout}</span>
        {p.linkTransport && <span>{t('spectro.seekHint')}</span>}
        <span>{difference ? t('spectro.divergingLegend', { max: Math.max(Math.abs(p.settings.dbMin), Math.abs(p.settings.dbMax)) }) : t('spectro.legend', { min: p.settings.dbMin, max: p.settings.dbMax })}</span>
        {p.settings.log && <span>{t('spectro.logNote')}</span>}
        {mode === '3d' && backend && <span>{t('spectro.gpuNote', { backend })} {t('spectro.rotateHint')}</span>}
        {no3d && <span>{t('spectro.noWebgl')}</span>}
        {spec && <span>{t('spectro.resolution', { df: formatFixed(sr / p.settings.fftSize, 2, p.locale), dt: formatFixed((p.settings.hop / sr) * 1000, 2, p.locale) })}</span>}
      </figcaption>
      {p.showSlice && (
        <div class="spectro__slice">
          <h4>{t('spectro.slice')}</h4>
          <canvas ref={slice} class="spectro__slice-canvas" role="img" aria-label={readout || t('spectro.slice')} />
        </div>
      )}
    </figure>
  );
}
