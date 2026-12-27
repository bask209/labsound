import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { dict, formatFixed, translate } from '../../lib/i18n';
import {
  DSD_AUDIBLE, DSD_HIGH, DSD_LOW, DSD_ORDERS, LANDSCAPE_WORK_BYTES, PSD_CEILING, PSD_FLOOR,
  noiseCsv, type NoiseLandscapeData,
} from '../../lib/dsd/noiseLandscape';
import { requireBudget } from '../../lib/memory/budget';
import { downloadText } from '../../lib/state/depth';
import { drawSeries, formatHz, setupPlot } from '../../lib/viz/plot2d';
import { SpatialToggle, SpatialView, useSpatialView } from '../spatial/SpatialView';

let sessionNoise: NoiseLandscapeData | undefined;
const noiseCacheKey = 'labsound.dsd.noiseLandscape.v1';
type NoiseResponse = { completed: number } | { result: NoiseLandscapeData } | { error: true };

export default function NoiseLandscape({ locale }: { locale: Locale }) {
  const text = dict(locale).spatial;
  const spatial = useSpatialView(locale);
  const { mode, setMode } = spatial;
  const [data, setData] = useState(sessionNoise);
  const [started, setStarted] = useState(Boolean(sessionNoise));
  const [failed, setFailed] = useState(false);
  const [progress, setProgress] = useState(0);
  const [selected, select] = useState<[number, number] | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const order = selected?.[0] ?? 0, band = selected?.[1] ?? 58;

  useEffect(() => {
    if (sessionNoise) return;
    try {
      const cached = sessionStorage.getItem(noiseCacheKey);
      if (!cached) return;
      const { frequency, levels } = JSON.parse(cached) as { frequency: number[]; levels: number[][] };
      if (frequency.length <= band || levels.length !== DSD_ORDERS.length ||
          levels.some((row) => row.length !== frequency.length)) return;
      sessionNoise = { frequency: Float64Array.from(frequency), levels: levels.map((row) => Float64Array.from(row)) };
      setData(sessionNoise);
      setStarted(true);
    } catch { /* The landscape also works when session storage is unavailable. */ }
  }, []);

  useEffect(() => {
    if (!started || data || failed) return;
    let worker: Worker | undefined;
    try {
      requireBudget(LANDSCAPE_WORK_BYTES);
      worker = new Worker(new URL('../../lib/dsd/noiseLandscape.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<NoiseResponse>) => {
        const response = event.data;
        if ('result' in response) {
          sessionNoise = response.result;
          setData(response.result);
          try {
            const { frequency, levels } = response.result;
            sessionStorage.setItem(noiseCacheKey, JSON.stringify({
              frequency: Array.from(frequency), levels: levels.map((row) => Array.from(row)),
            }));
          } catch { /* Keep the in-memory result. */ }
        } else if ('error' in response) setFailed(true);
        else setProgress(response.completed);
      };
      worker.onerror = () => setFailed(true);
      worker.postMessage(null);
    } catch {
      setFailed(true);
    }
    return () => worker?.terminate();
  }, [started, data, failed]);

  const load = useCallback(async (host: HTMLElement) => {
    const { makeNoiseScene } = await import('./noiseScene');
    return makeNoiseScene(host, data!, selected, { order: text.dsdOrder,
      level: text.dsdLevel, audible: text.dsdAudible }, select);
  }, [data, selected, text]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !data || mode !== '2d') return;
    const draw = () => {
      const plot = setupPlot(c, { min: DSD_LOW, max: DSD_HIGH, scale: 'log', label: text.frequency, format: formatHz,
        ticks: [20, 200, 2000, 20000, 200000, DSD_HIGH] },
      { min: PSD_FLOOR, max: PSD_CEILING, label: text.dsdLevel }, { padding: { l: 66 } });
      const { ctx, xToPx, yToPx } = plot;
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = plot.colors.c;
      ctx.fillRect(plot.plot.x, plot.plot.y, xToPx(DSD_AUDIBLE) - plot.plot.x, plot.plot.h);
      ctx.globalAlpha = 1;
      drawSeries(plot, data.frequency, data.levels[order], plot.colors.room, 2.3);
      if (selected) {
        ctx.fillStyle = plot.colors.room;
        ctx.beginPath();
        ctx.arc(xToPx(data.frequency[band]), yToPx(data.levels[order][band]), 5, 0, 2 * Math.PI);
        ctx.fill();
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => ro.disconnect();
  }, [data, mode, text, band, order, selected]);

  const readout = selected && data ? translate(locale, 'spatial.dsdReadout', {
    hz: formatFixed(data.frequency[band], 2, locale), order: order + 1,
    db: formatFixed(data.levels[order][band], 2, locale),
  }) : '';
  return <section class="panel dsd__landscape" aria-labelledby="dsd-landscape">
    <div class="spatial__header">
      <h3 id="dsd-landscape">{text.dsdTitle}</h3>
      <SpatialToggle locale={locale} mode={mode} setMode={(next) => {
        setMode(next);
        if (next === '3d') { setStarted(true); setFailed(false); }
      }} />
    </div>
    <p>{text.dsdIntro}</p>
    {spatial.notice && <p role="status">{spatial.notice}</p>}
    {!data && <div class="lw__controls">
      {started && !failed
        ? <><p role="status">{translate(locale, 'spatial.dsdProgress', { order: progress })}</p>
          <button type="button" class="btn btn--small" onClick={() => { setProgress(0); setStarted(false); setMode('2d'); }}>
            {dict(locale).common.cancel}</button></>
        : <button type="button" class="btn btn--small" onClick={() => { setFailed(false); setProgress(0); setStarted(true); }}>{text.dsdStart}</button>}
    </div>}
    {failed && <p role="status">{text.dsdError}</p>}
    {data && <>
      {spatial.mountScene && <SpatialView locale={locale} label={text.dsdTitle} load={load}
        presets={[text.dsdQuarter, text.dsdFront, text.dsdAbove]}
        hidden={mode === '2d'} onFallback={spatial.onFallback} onContextChange={spatial.onContextChange} readout={readout} />}
      {mode === '2d' && <><canvas class="ff__plot dsd__plot" ref={canvas} role="img" aria-label={text.dsdTitle} data-testid="dsd-landscape-2d" />
          <p class="small"><span class="k k--c">{text.dsdAudible} · 20 Hz–20 kHz</span></p>
          <p role="status">{readout}</p></>}
      <div class="lw__controls">
        <label class="field">{text.dsdOrder}
          <select value={order} onChange={(e) => select([Number(e.currentTarget.value), band])}>
            {DSD_ORDERS.map((n) => <option key={n} value={n - 1}>{n}</option>)}
          </select>
        </label>
        <label class="field">{text.frequency}
          <span class="room-range"><input type="range" min={0} max={data.frequency.length - 1} value={band}
            aria-valuetext={`${formatFixed(data.frequency[band], 2, locale)} Hz`}
            onInput={(e) => select([order, e.currentTarget.valueAsNumber])} /><output aria-live="off">{formatFixed(data.frequency[band], 2, locale)} Hz</output></span>
        </label>
        <button type="button" class="btn btn--small" onClick={() => downloadText('labsound-dsd64-noise-shaping.csv', noiseCsv(data), 'text/csv')}>
          {text.csv}</button>
      </div>
    </>}
    {data && <p class="small">{text.dsdMethod}</p>}
  </section>;
}
