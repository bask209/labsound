import { frequencyAtRow } from '../../../../components/spectro/coordinates';

export type XY = { x: number; y: number };
export type View = XY & { zoom: number };
export type Extent = { width: number; height: number; duration: number; nyquist: number; log: boolean };
export type Measurement = { seconds: number; hz: number };
export const homeView: View = { x: 0, y: 0, zoom: 1 };
export const logFloor = 20;
export const maxZoom = 8;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function boundedView(view: View, width: number, height: number): View {
  const zoom = clamp(view.zoom, 1, maxZoom);
  return {
    zoom,
    x: clamp(view.x, width * (1 - zoom), 0),
    y: clamp(view.y, height * (1 - zoom), 0),
  };
}

export function zoomAround(view: View, nextZoom: number, anchor: XY, nextAnchor = anchor): View {
  const zoom = clamp(nextZoom, 1, maxZoom);
  const factor = zoom / view.zoom;
  return { x: nextAnchor.x - (anchor.x - view.x) * factor, y: nextAnchor.y - (anchor.y - view.y) * factor, zoom };
}

export function measure(point: XY, view: View, extent: Extent): Measurement {
  const time = clamp((point.x - view.x) / (extent.width * view.zoom), 0, 1);
  const row = clamp((point.y - view.y) / (extent.height * view.zoom), 0, 1);
  return { seconds: time * extent.duration, hz: frequencyAtRow(row, extent.log ? logFloor : 0, extent.nyquist) };
}

export function project(point: Measurement, view: View, extent: Extent): XY {
  const row = extent.log
    ? Math.log(extent.nyquist / Math.max(logFloor, point.hz)) / Math.log(extent.nyquist / logFloor)
    : 1 - point.hz / extent.nyquist;
  return {
    x: view.x + point.seconds / extent.duration * extent.width * view.zoom,
    y: view.y + row * extent.height * view.zoom,
  };
}
