import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Spectrogram } from '../../../../contracts';
import { clamp, homeView, measure, project, type Extent, type Measurement, type View, type XY } from './coordinates';
import { paintSpectrum, paintWaveform, rasterWidth } from './raster';
import { relativePoint, selectionDrag, viewEvent, type Surface } from './viewport-input';

type Range = [Measurement, Measurement];
const seconds = (value: number) => value.toFixed(3);
const hz = (value: number) => value.toFixed(1);

export function Plot({ Surface, spectrogram, signal }: {
  Surface: Surface;
  spectrogram: Spectrogram | null;
  signal: Float32Array | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  const heatmap = useRef<HTMLCanvasElement>(null);
  const wave = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<View>(homeView);
  const [dimensions, setDimensions] = useState({ width: 1, height: 1 });
  const [pointer, setPointer] = useState<XY | null>(null);
  const [log, setLog] = useState(true);
  const [selectMode, setSelectMode] = useState(false);
  const [range, setRange] = useState<Range | null>(null);
  const drag = useRef<{ id: number; previous: Range | null; start: Measurement } | null>(null);
  const duration = spectrogram && signal ? signal.length / spectrogram.sampleRate : 1;
  const extent: Extent = { ...dimensions, duration, nyquist: (spectrogram?.sampleRate ?? 48000) / 2, log };
  const cursor = pointer && spectrogram ? measure(pointer, view, extent) : null;
  const projectedRange = range?.map((point) => project(point, view, extent));
  const left = projectedRange ? Math.min(...projectedRange.map((point) => point.x)) : 0;
  const right = projectedRange ? Math.max(...projectedRange.map((point) => point.x)) : 0;
  const top = projectedRange ? Math.min(...projectedRange.map((point) => point.y)) : 0;
  const bottom = projectedRange ? Math.max(...projectedRange.map((point) => point.y)) : 0;

  useLayoutEffect(() => {
    const element = root.current!;
    function update(event: Event) {
      const surface = event.target as HTMLElement;
      const next = (event as CustomEvent<View>).detail;
      setView((old) => old.x === next.x && old.y === next.y && old.zoom === next.zoom ? old : next);
      const { width, height } = surface.getBoundingClientRect();
      if (width && height) setDimensions((old) => old.width === width && old.height === height ? old : { width, height });
    }
    element.addEventListener(viewEvent, update);
    return () => element.removeEventListener(viewEvent, update);
  }, []);
  useEffect(() => {
    if (spectrogram) paintSpectrum(heatmap.current!, spectrogram, duration, log);
    else heatmap.current?.getContext('2d')?.clearRect(0, 0, rasterWidth, 240);
  }, [spectrogram, duration, log]);
  useEffect(() => {
    setRange(null);
    setPointer(null);
    if (signal) paintWaveform(wave.current!, signal);
    else wave.current?.getContext('2d')?.clearRect(0, 0, rasterWidth, 72);
  }, [signal]);

  function surfaceFrom(event: Event) {
    return (event.target as Element).closest<HTMLElement>('.plot-frame');
  }
  function cancel() {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    setRange(active.previous);
    const surface = root.current?.querySelector<HTMLElement>('.plot-frame');
    if (surface?.hasPointerCapture(active.id)) surface.releasePointerCapture(active.id);
  }

  return <div
    class="plot"
    ref={root}
    data-select-mode={selectMode}
    data-zoom={view.zoom}
    data-x={view.x}
    data-y={view.y}
    data-duration={duration}
    data-nyquist={extent.nyquist}
    onKeyDown={(event) => {
      if (event.key === 'Escape' && drag.current) cancel();
    }}
    onPointerDown={(event) => {
      const surface = surfaceFrom(event);
      if (!surface || !spectrogram || drag.current || event.button !== 0 || !selectionDrag(surface, event)) return;
      const point = relativePoint(surface, event);
      const start = measure(point, view, extent);
      drag.current = { id: event.pointerId, previous: range, start };
      setRange([start, start]);
      surface.focus({ preventScroll: true });
      surface.setPointerCapture(event.pointerId);
    }}
    onPointerMove={(event) => {
      const surface = surfaceFrom(event);
      if (!surface) return;
      const point = relativePoint(surface, event);
      setPointer(point);
      const active = drag.current;
      if (active?.id === event.pointerId) setRange([active.start, measure(point, view, extent)]);
    }}
    onPointerOut={(event) => {
      const surface = surfaceFrom(event);
      if (surface && !surface.contains(event.relatedTarget as Node | null) && !drag.current) setPointer(null);
    }}
    onPointerUp={(event) => {
      const active = drag.current;
      const surface = surfaceFrom(event);
      if (!surface || active?.id !== event.pointerId) return;
      setRange([active.start, measure(relativePoint(surface, event), view, extent)]);
      drag.current = null;
    }}
    onLostPointerCapture={(event) => {
      if (drag.current?.id === event.pointerId) cancel();
    }}
  >
    <div class="plot-controls">
      <button type="button" aria-pressed={log} onClick={() => setLog(!log)}>{log ? 'Log frequency' : 'Linear frequency'}</button>
      <button type="button" aria-pressed={selectMode} onClick={() => setSelectMode(!selectMode)}>Select region</button>
      {range && <button type="button" onClick={() => setRange(null)}>Clear selection</button>}
    </div>
    <p id="plot-help">Drag or use arrows to pan. Wheel, pinch, or +/− to zoom. Press 0 to reset. Shift-drag to select.</p>
    <Surface>
      <canvas
        ref={heatmap}
        width={rasterWidth}
        height={240}
        class="plot-image"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
        aria-hidden="true"
      />
      {range && <span class="plot-selection" style={{ left, top, width: right - left, height: bottom - top }} aria-hidden="true" />}
      {cursor && <span class="plot-crosshair" style={{ left: pointer!.x, top: pointer!.y }} aria-hidden="true" />}
    </Surface>
    <div class="wave-frame" aria-label="Linked waveform" role="img">
      <canvas
        ref={wave}
        width={rasterWidth}
        height={72}
        class="plot-image"
        style={{ transform: `translateX(${view.x}px) scaleX(${view.zoom})` }}
        aria-hidden="true"
      />
      {range && <span class="plot-selection wave-selection" style={{ left, width: right - left }} aria-hidden="true" />}
      {cursor && <span class="wave-marker" style={{ left: pointer!.x }} aria-hidden="true" />}
    </div>
    <div class="time-ruler" aria-label="Visible time range">
      {[0, 0.5, 1].map((fraction) => <span key={fraction}>{seconds(measure({ x: fraction * extent.width, y: 0 }, view, extent).seconds)} s</span>)}
    </div>
    <p class="plot-readout" data-cursor>
      {cursor ? `${seconds(cursor.seconds)} s · ${hz(cursor.hz)} Hz` : 'Move over the plot for time and frequency.'}
    </p>
    <output class="plot-readout" aria-label="Selected range" data-range>
      {range ? `${seconds(Math.min(...range.map((point) => point.seconds)))}–${seconds(Math.max(...range.map((point) => point.seconds)))} s · ${hz(Math.min(...range.map((point) => point.hz)))}–${hz(Math.max(...range.map((point) => point.hz)))} Hz` : 'No region selected'}
    </output>
  </div>;
}
