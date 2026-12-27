/** @jsxImportSource preact */
/**
 * Linked spectrogram view: precise 2D heatmap (default) + optional 3D landscape,
 * spectrum slice at the cursor, shared settings. All pixels come from the real
 * STFT of the decoded samples (src/lib/dsp/stft) — no synthetic textures.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale, Spectrogram, WindowName } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { stft } from '../../lib/dsp/stft';
import { useDisplayPreference } from '../../lib/gpu/preference';
import type { DisplayResult } from '../../lib/gpu/display';
import type { AnalysisClient } from '../../lib/worker-client';
import { setupPlot, drawSeries, colormap, formatHz, themeColors, type PlotFrame } from '../../lib/viz/plot2d';
import { onPosition, requestSeek } from '../../lib/state/transport';
import { differenceReadout, poolSpectroPixel, type DifferenceSpectrogram } from './difference';
import { boundedView, frameAtTime, framesInPixel, frequencyAtRow, homeView, measure, plotExtent, project, visibleBin, visibleTime, type View } from './coordinates';
import { bindViewportInput } from '../lab/viewport-input';
import { createViewportHeatmap } from '../lab/viewport-heatmap';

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
  /** Full recording duration when the grid covers only part of it. */
  fullSourceDuration?: number;
  /** Second of the recording where the grid starts. Views, seeks and selections use the recording's own time. */
  timeOffset?: number;
  /** GPU grids supply pixels. The cursor reads the matching original PCM frame on CPU. */
  workspaceBytes?: number;
  displayBackend?: 'cpu' | 'gpu';
  readSamples?: (start: number, end: number) => Float32Array;
  title?: string;
  height?: number;
  allow3d?: boolean;
  /** Shared cursor across linked views: [timeSeconds, freqHz] */
  cursor?: [number, number] | null;
  onCursor?: (c: [number, number] | null) => void;
  showSlice?: boolean;
  /** Show the shared playhead and let clicks/Enter seek the linked player. */
  linkTransport?: boolean;
  viewport?: {
    view: View;
    onView: (view: View) => void;
    selection: [number, number] | null;
    onSelect: (selection: [number, number]) => void;
  };
}

const FMIN_LOG = 20;

function spectroConfig({ fftSize, hop, window }: SpectroSettings) {
  return { fftSize, hopSize: hop, window, scaling: 'amplitude' as const, center: true, dbFloor: -200 };
}

export function computeSpectro(x: Float32Array, sr: number, settings: SpectroSettings): Spectrogram {
  return stft(x, sr, spectroConfig(settings));
}

export default function SpectroView(p: Props) {
  const t = (k: string, prm?: Record<string, string | number>) => translate(p.locale, k, prm);
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const [backend, setBackend] = useState<string | null>(null);
  const [no3d, setNo3d] = useState(false);
  const [keyboardProbe, setKeyboardProbe] = useState(false);
  const readoutId = useId();
  const keysId = useId();
  const [localCursor, setLocalCursor] = useState<[number, number] | null>(null);
  const cursorRaw = p.cursor !== undefined ? p.cursor : localCursor;
  const setCursor = p.onCursor ?? setLocalCursor;
  const canvas = useRef<HTMLCanvasElement>(null);
  const slice = useRef<HTMLCanvasElement>(null);
  const host3d = useRef<HTMLDivElement>(null);
  const view3d = useRef<{ dispose(): void; reset(): void } | null>(null);
  const [tick, setTick] = useState(0);
  const playhead = useRef<HTMLDivElement>(null);
  const plotFrame = useRef<PlotFrame | null>(null);
  const position = useRef(0);
  const [plotBox, setPlotBox] = useState<PlotFrame['plot'] | null>(null);
  const [preview, setPreview] = useState<[number, number] | null>(null);
  const viewport = useRef(p.viewport);
  viewport.current = p.viewport;
  const view = p.viewport?.view ?? homeView;
  const liveView = useRef(view);
  liveView.current = view;
  const heatmap = useRef<{ spec: Spectrogram; key: string; render: ReturnType<typeof createViewportHeatmap> } | null>(null);

  const preference = useDisplayPreference();
  const client = useRef<Promise<AnalysisClient> | null>(null);
  const getClient = () => client.current ??= import('../../lib/worker-client').then(({ AnalysisClient }) => new AnalysisClient());
  const [display, setDisplay] = useState<{ request: object; result?: DisplayResult; error?: string } | null>(null);
  const { fftSize, hop, window: windowName } = p.settings;
  const request = useMemo(() => ({ input: p.signal, sampleRate: p.sampleRate, config: spectroConfig(p.settings), preference, workspaceBytes: p.workspaceBytes }),
    [p.signal, p.sampleRate, fftSize, hop, windowName, preference, p.workspaceBytes]);
  useEffect(() => () => { void client.current?.then((analysis) => analysis.dispose()); }, []);
  useEffect(() => {
    if (!request.input || p.spectrogram) return;
    const controller = new AbortController();
    const { input, sampleRate, config, preference, workspaceBytes } = request;
    void getClient().then((analysis) => analysis.displayStft(input, sampleRate, config, preference, { signal: controller.signal, workspaceBytes }))
      .then((result) => {
        if (!controller.signal.aborted) setDisplay({ request, result });
      }).catch((error) => {
        if (!controller.signal.aborted) setDisplay({ request, error: error?.code ?? 'E_INTERNAL' });
      });
    return () => controller.abort();
  }, [request, p.spectrogram]);
  const displayed = display?.request === request ? display : null;
  const spec: Spectrogram | DifferenceSpectrogram | null = p.spectrogram ?? displayed?.result?.spectrogram ?? null;
  const gpuPixels = (p.displayBackend ?? displayed?.result?.evidence.backend) === 'gpu';
  const difference = spec && 'bounds' in spec ? spec as DifferenceSpectrogram : null;
  const sr = spec?.sampleRate ?? p.sampleRate;
  const nyq = sr / 2;
  const fMin = p.settings.log ? Math.min(FMIN_LOG, nyq / 2) : 0;
  const offset = p.timeOffset ?? 0;
  const duration = p.sourceDuration ?? (p.signal?.length ?? 0) / sr;
  const extent = spec ? plotExtent(spec, duration) : 0;
  // Default probe point so the slice/readout are informative before any interaction.
  const cursor: [number, number] | null = cursorRaw ?? (spec ? [duration * 0.35, 1000] : null);
  const interactive = Boolean(p.viewport && !difference);
  const cursorOnCanvas = interactive ? null : cursor;
  const cpuProbe = gpuPixels;
  const [startTime, endTime] = visibleTime(view, extent);

  function paintPlayhead(f: PlotFrame, sourceSec: number) {
    const el = playhead.current, sec = sourceSec - offset;
    if (!el || !duration) return;
    const x = f.xToPx(Math.max(0, Math.min(duration, sec)));
    el.style.transform = `translateX(${x}px)`;
    el.style.top = `${f.plot.y}px`;
    el.style.height = `${f.plot.h}px`;
    el.hidden = sec <= 0 || (p.fullSourceDuration !== undefined && sec > duration) || x < f.plot.x || x > f.plot.x + f.plot.w;
  }

  useEffect(() => {
    const on = () => setTick((x) => x + 1);
    window.addEventListener('labsound:theme', on);
    return () => window.removeEventListener('labsound:theme', on);
  }, []);

  /* ---- 2D heatmap ---- */
  useEffect(() => {
    if (mode !== '2d' || !spec || !canvas.current) return;
    const c = canvas.current;
    let lastWidth = 0, lastHeight = 0;
    const draw = () => {
      const width = c.clientWidth, height = c.clientHeight;
      if (!width || !height || (width === lastWidth && height === lastHeight)) return;
      lastWidth = width;
      lastHeight = height;
      const f = setupPlot(c,
        { min: startTime, max: endTime, label: t('spectro.axisTime'), format: (v) => formatNumber(+(v + offset).toFixed(3), p.locale) },
        { min: fMin, max: nyq, scale: p.settings.log ? 'log' : 'linear', label: t('spectro.axisFreq'), format: formatHz },
        { padding: { l: 58, r: 14 } });
      const W = Math.max(1, Math.floor(f.plot.w)), H = Math.max(1, Math.floor(f.plot.h));
      const { dbMin, dbMax } = p.settings;
      plotFrame.current = f;
      if (p.linkTransport) paintPlayhead(f, position.current);
      if (interactive) {
        const key = `${W}/${H}/${fMin}/${dbMin}/${dbMax}`;
        if (heatmap.current?.spec !== spec || heatmap.current.key !== key) {
          heatmap.current = { spec, key, render: createViewportHeatmap(spec, W, H, fMin, dbMin, dbMax) };
        }
        f.ctx.imageSmoothingEnabled = false;
        f.ctx.drawImage(heatmap.current.render(startTime, endTime), f.plot.x, f.plot.y, f.plot.w, f.plot.h);
        setPlotBox((old) => old?.w === f.plot.w && old.h === f.plot.h ? old : f.plot);
        return;
      }
      heatmap.current = null;
      const img = new ImageData(W, H);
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
      if (cursorOnCanvas) {
        const X = f.xToPx(Math.max(0, Math.min(extent, cursorOnCanvas[0])));
        const Y = f.yToPx(Math.max(fMin, Math.min(nyq, cursorOnCanvas[1])));
        f.ctx.strokeStyle = '#fff'; f.ctx.lineWidth = 1; f.ctx.setLineDash([3, 3]);
        f.ctx.beginPath(); f.ctx.moveTo(X, f.plot.y); f.ctx.lineTo(X, f.plot.y + f.plot.h); f.ctx.moveTo(f.plot.x, Y); f.ctx.lineTo(f.plot.x + f.plot.w, Y); f.ctx.stroke(); f.ctx.setLineDash([]);
      }
    };
    const animation = requestAnimationFrame(draw);
    const ro = new ResizeObserver(draw); ro.observe(c);
    return () => { cancelAnimationFrame(animation); ro.disconnect(); };
  }, [spec, mode, startTime, endTime, interactive, p.settings.log, p.settings.dbMin, p.settings.dbMax, cursorOnCanvas, tick, p.locale]);

  /* ---- playhead overlay (linked transport; no heatmap redraw) ---- */
  useEffect(() => {
    if (!p.linkTransport) return;
    return onPosition((sec) => {
      position.current = sec;
      if (plotFrame.current) paintPlayhead(plotFrame.current, sec);
    });
  }, [p.linkTransport, duration, spec, offset]);

  /* ---- slice at cursor ---- */
  const frame = spec && cursor ? frameAtTime(spec, cursor[0]) : -1;
  const [cpuFrame, setCpuFrame] = useState<{ spec: Spectrogram; frame: number; db: Float32Array } | null>(null);
  useEffect(() => {
    if (!cpuProbe || !spec || frame < 0 || (!p.signal && !p.readSamples)) return;
    const controller = new AbortController();
    const config = spec.config;
    const start = spec.frameCentres[frame] - Math.floor(config.fftSize / 2);
    const from = Math.max(0, start);
    const end = start + config.fftSize;
    const samples = p.readSamples ? p.readSamples(from, end) : p.signal!.subarray(from, end);
    const input = new Float32Array(config.fftSize);
    input.set(samples, from - start);
    void getClient().then((analysis) => analysis.stft(input, spec.sampleRate, { ...config, center: false }, { signal: controller.signal }))
      .then(({ db }) => {
        if (!controller.signal.aborted) setCpuFrame({ spec, frame, db });
      }).catch(() => { /* A cancelled or unavailable frame has no numeric readout. */ });
    return () => controller.abort();
  }, [spec, frame, cpuProbe, p.signal, p.readSamples]);

  const frequencies = useMemo(() => spec && Float64Array.from({ length: spec.bins }, (_, bin) => nyq * bin / (spec.bins - 1)), [spec, nyq]);
  const sliceData = useMemo(() => {
    if (!spec || !frequencies || !cursor || frame < 0) return null;
    const levels = cpuProbe
      ? cpuFrame?.spec === spec && cpuFrame.frame === frame ? cpuFrame.db : null
      : spec.db.subarray(frame * spec.bins, (frame + 1) * spec.bins);
    if (!levels) return null;
    const bin = visibleBin(spec, cursor[1], p.settings.log);
    const cell = frame * spec.bins + bin;
    return { xs: frequencies, ys: levels, level: levels[bin], bound: difference?.bounds[cell] ?? 0, binHz: frequencies[bin], timeS: spec.frameCentres[frame] / sr };
  }, [spec, frequencies, cursor, frame, difference, p.settings.log, cpuProbe, cpuFrame, sr]);

  useEffect(() => {
    if (!p.showSlice || !slice.current || !spec) return;
    const f = setupPlot(slice.current,
      { min: fMin || 0, max: nyq, scale: p.settings.log ? 'log' : 'linear', label: t('spectro.axisFreq'), format: formatHz },
      { min: p.settings.dbMin, max: p.settings.dbMax, label: t('spectro.axisLevel') });
    if (sliceData) {
      const start = p.settings.log ? 1 : 0;
      drawSeries(f, sliceData.xs.subarray(start), sliceData.ys.subarray(start), f.colors.a, 1.5);
    }
  }, [sliceData, spec, p.settings.log, p.settings.dbMin, p.settings.dbMax, tick, p.locale]);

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

  useEffect(() => {
    const element = canvas.current;
    if (!interactive || !element || mode !== '2d') return;
    const extentHz = { duration: extent, minHz: fMin, maxHz: nyq };
    return bindViewportInput(element, {
      plot: () => plotFrame.current?.plot,
      get: () => liveView.current,
      set: (next) => {
        if (liveView.current.x === next.x && liveView.current.zoom === next.zoom) return;
        liveView.current = next;
        viewport.current?.onView(next);
      },
      seconds: (point) => measure(point, liveView.current, extentHz).seconds,
      probe: (point, seek) => {
        setKeyboardProbe(false);
        const { seconds, hz } = measure(point, liveView.current, extentHz);
        setCursor([seconds, hz]);
        if (seek && p.linkTransport) requestSeek(offset + Math.min(seconds, duration));
      },
      preview: setPreview,
      select: ([from, to]) => viewport.current?.onSelect([from + offset, to + offset]),
    });
  }, [interactive, mode, extent, fMin, nyq, duration, offset, p.linkTransport, p.onCursor]);

  const onMove = (e: PointerEvent) => {
    if (interactive) return;
    const f = plotFrame.current;
    if (!f || !spec) return;
    const r = canvas.current!.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (x < f.plot.x || x > f.plot.x + f.plot.w || y < f.plot.y || y > f.plot.y + f.plot.h) return;
    const time = f.pxToX(x);
    const hz = frequencyAtRow((y - f.plot.y) / f.plot.h, fMin, nyq);
    setCursor([time, hz]);
    if (e.type === 'pointerdown' && p.linkTransport) requestSeek(offset + Math.min(time, duration));
  };
  const onKey = (e: KeyboardEvent) => {
    if (!spec || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (interactive && e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) return;
    const cur = cursor ?? [duration / 2, 1000];
    const dt = interactive ? Math.max((endTime - startTime) / 100, spec.config.hopSize / sr) : duration / 100;
    const mul = e.shiftKey ? 10 : 1;
    let next: [number, number] | null = null;
    if (e.key === 'ArrowRight') next = [Math.min(duration, cur[0] + dt * mul), cur[1]];
    if (e.key === 'ArrowLeft') next = [Math.max(0, cur[0] - dt * mul), cur[1]];
    if (e.key === 'ArrowUp') next = [cur[0], Math.min(nyq, cur[1] * Math.pow(2, mul / 12))];
    if (e.key === 'ArrowDown') next = [cur[0], Math.max(fMin || 1, cur[1] / Math.pow(2, mul / 12))];
    if (next) {
      e.preventDefault();
      setKeyboardProbe(true);
      setCursor(next);
      if (p.viewport && interactive && (next[0] < startTime || next[0] > endTime)) {
        const edge = next[0] < startTime ? 0 : 1;
        p.viewport.onView(boundedView({ ...view, x: edge - next[0] / extent * view.zoom }));
      }
    }
    if (e.key === 'Enter' && p.linkTransport) { e.preventDefault(); requestSeek(offset + Math.max(0, Math.min(duration, cur[0]))); }
  };

  const readout = sliceData ? t(difference ? 'spectro.differenceCursor' : 'spectro.cursor', {
    time: formatFixed(offset + sliceData.timeS, 3, p.locale),
    freq: formatNumber(Math.round(sliceData.binHz), p.locale),
    level: difference ? differenceReadout(sliceData.level, sliceData.bound, p.locale) : formatFixed(sliceData.level, 1, p.locale),
  }) : '';
  const extentHz = { duration: extent, minHz: fMin, maxHz: nyq };
  const marker = interactive && cursor && project({ seconds: cursor[0], hz: Math.max(fMin, Math.min(nyq, cursor[1])) }, view, extentHz);
  const selected = p.viewport?.selection;
  const interval = interactive && (preview ?? (selected && [selected[0] - offset, selected[1] - offset]));
  const intervalX = interval && interval.map((seconds) => project({ seconds, hz: nyq }, view, extentHz).x);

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
      {!spec && <p class="spectro__loading" role="status">{t(displayed?.error ? 'lab.analysisFailed' : 'spectro.computing')}</p>}
      {mode === '2d' ? (
        <div class="spectro__stage">
        <div ref={playhead} class="spectro__playhead" hidden aria-hidden="true" />
        <canvas ref={canvas} class="spectro__canvas" style={undefined} tabIndex={0}
          role={interactive ? 'application' : 'img'}
          aria-label={interactive ? [t('spectro.probeLabel'), p.title].filter(Boolean).join(' · ') : `${p.title ?? ''} ${readout}`}
          aria-describedby={interactive ? `${readoutId} ${keysId}` : undefined}
          onPointerMove={onMove as any} onPointerDown={onMove as any} onKeyDown={onKey as any} />
        {interactive && plotBox && <div class="lab__spectro-overlay" aria-hidden="true"
          style={{ left: `${plotBox.x}px`, top: `${plotBox.y}px`, width: `${plotBox.w}px`, height: `${plotBox.h}px` }}>
          {interval && intervalX && <div class="lab__spectro-selection" data-start={interval[0] + offset} data-end={interval[1] + offset}
            style={{ left: `${intervalX[0] * 100}%`, width: `${(intervalX[1] - intervalX[0]) * 100}%` }} />}
          {marker && marker.x >= 0 && marker.x <= 1 && <>
            <i class="lab__probe-time" style={{ left: `${marker.x * 100}%` }} />
            <i class="lab__probe-frequency" style={{ top: `${marker.y * 100}%` }} />
          </>}
        </div>}
        </div>
      ) : (
        <div class="spectro__3d" ref={host3d}>
          <button type="button" class="btn btn--small spectro__reset" onClick={() => view3d.current?.reset()}>{t('spectro.resetView')}</button>
        </div>
      )}
      <figcaption class="spectro__caption">
        {displayed?.error && <span role="alert">{t(`errors.${displayed.error}`)}</span>}
        <span class="spectro__readout" id={readoutId} aria-live={interactive ? undefined : 'polite'}>{readout}</span>
        {interactive && <span class="visually-hidden" aria-live="polite" aria-atomic="true">{keyboardProbe ? readout : ''}</span>}
        {interactive && mode === '2d' && (
          <details class="spectro__keys">
            <summary>{t('lab.viewportKeys')}</summary>
            <span id={keysId}>{t('lab.viewportHint')}</span>
          </details>
        )}
        {p.linkTransport && !interactive && <span>{t('spectro.seekHint')}</span>}
        <span>{difference ? t('spectro.divergingLegend', { max: Math.max(Math.abs(p.settings.dbMin), Math.abs(p.settings.dbMax)) }) : t('spectro.legend', { min: p.settings.dbMin, max: p.settings.dbMax })}</span>
        {p.fullSourceDuration !== undefined && <span>{t('spectro.sourceRange', {
          start: formatFixed(offset, offset ? 3 : 0, p.locale), end: formatFixed(offset + duration, 3, p.locale), total: formatFixed(p.fullSourceDuration, 3, p.locale),
        })}</span>}
        {p.settings.log && <span class="spectro__method">{t('spectro.logNote')}</span>}
        {mode === '3d' && backend && <span>{t('spectro.gpuNote', { backend })} {t('spectro.rotateHint')}</span>}
        {no3d && <span>{t('spectro.noWebgl')}</span>}
        {spec && <span class="spectro__method">{t('spectro.gridSpacing', { df: formatFixed(sr / p.settings.fftSize, 2, p.locale), dt: formatFixed((p.settings.hop / sr) * 1000, 2, p.locale) })}</span>}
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
