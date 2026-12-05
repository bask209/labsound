import type { Spectrogram } from '../../contracts';

export function plotExtent(spec: Spectrogram, sourceDuration: number): number {
  return sourceDuration || spec.config.hopSize / spec.sampleRate;
}

/** Nearest centre, choosing the later frame at a midpoint unless it is an exclusive edge. */
export function frameAtTime(spec: Spectrogram, time: number, exclusive = false): number {
  const { frameCentres, frames, sampleRate } = spec;
  let first = 0, last = frames - 1;
  while (first < last) {
    const mid = Math.floor((first + last) / 2);
    const boundary = (frameCentres[mid] + frameCentres[mid + 1]) / (2 * sampleRate);
    if (time < boundary || (exclusive && time === boundary)) last = mid;
    else first = mid + 1;
  }
  return first;
}

export function framesInPixel(spec: Spectrogram, pixel: number, width: number, extent: number): [number, number] {
  return [
    frameAtTime(spec, pixel / width * extent),
    frameAtTime(spec, (pixel + 1) / width * extent, true),
  ];
}

export function visibleBin(spec: Spectrogram, hz: number, log: boolean): number {
  const bin = Math.round((hz / (spec.sampleRate / 2)) * (spec.bins - 1));
  return Math.min(spec.bins - 1, Math.max(log ? 1 : 0, bin));
}

export function frequencyAtRow(fraction: number, min: number, max: number): number {
  return min > 0 ? min * Math.pow(max / min, 1 - fraction) : max * (1 - fraction);
}

// Horizontal offsets and pointer positions use fractions of the plot width.
// A splitter resize therefore preserves the visible time interval.
export type View = { x: number; zoom: number };
type Point = { x: number; y: number };
type PlotExtent = { duration: number; minHz: number; maxHz: number };
type Measurement = { seconds: number; hz: number };
export const homeView: View = { x: 0, zoom: 1 };
const maxZoom = 8;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function boundedView(view: View): View {
  const zoom = clamp(view.zoom, 1, maxZoom);
  return { zoom, x: clamp(view.x, 1 - zoom, 0) };
}

export function zoomAround(view: View, nextZoom: number, anchor: number, nextAnchor = anchor): View {
  const zoom = clamp(nextZoom, 1, maxZoom);
  return boundedView({ x: nextAnchor - (anchor - view.x) * zoom / view.zoom, zoom });
}

export function visibleTime(view: View, duration: number): [number, number] {
  return [(-view.x / view.zoom) * duration, ((1 - view.x) / view.zoom) * duration];
}

export function measure(point: Point, view: View, extent: PlotExtent): Measurement {
  return {
    seconds: clamp((point.x - view.x) / view.zoom, 0, 1) * extent.duration,
    hz: frequencyAtRow(clamp(point.y, 0, 1), extent.minHz, extent.maxHz),
  };
}

export function project(point: Measurement, view: View, extent: PlotExtent): Point {
  const { duration, minHz, maxHz } = extent;
  return {
    x: view.x + point.seconds / duration * view.zoom,
    y: minHz > 0 ? Math.log(maxHz / point.hz) / Math.log(maxHz / minHz) : 1 - point.hz / maxHz,
  };
}
