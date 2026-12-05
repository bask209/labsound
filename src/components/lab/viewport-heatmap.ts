import type { Spectrogram } from '../../contracts';
import { colormap } from '../../lib/viz/plot2d';
import { frameAtTime, frequencyAtRow, visibleBin } from '../spectro/coordinates';

/** Pool frequency rows once so an interaction only has to pool the visible time columns. */
export function createViewportHeatmap(spec: Spectrogram, width: number, height: number, minHz: number, dbMin: number, dbMax: number) {
  const { frames, bins, db, sampleRate } = spec;
  const nyquist = sampleRate / 2;
  const levels = new Float32Array(height * frames);
  const rowBin = (row: number) => visibleBin(spec, frequencyAtRow(row / height, minHz, nyquist), minHz > 0);
  for (let y = 0; y < height; y++) {
    const lo = rowBin(y + 1), hi = rowBin(y);
    for (let frame = 0; frame < frames; frame++) {
      const offset = frame * bins;
      let level = -Infinity;
      for (let bin = lo; bin <= hi; bin++) level = Math.max(level, db[offset + bin]);
      levels[y * frames + frame] = level;
    }
  }
  const raster = new OffscreenCanvas(width, height);
  const ctx = raster.getContext('2d')!;
  const image = ctx.createImageData(width, height);
  const rgba = new Uint32Array(image.data.buffer);
  const colors = new Uint32Array(1024);
  const bytes = new Uint8ClampedArray(colors.buffer);
  for (let i = 0; i < colors.length; i++) colormap(i / (colors.length - 1), bytes, i * 4);
  const first = new Int32Array(width), last = new Int32Array(width);
  const scale = (colors.length - 1) / (dbMax - dbMin);

  return (start: number, end: number) => {
    const step = (end - start) / width;
    for (let x = 0; x < width; x++) {
      first[x] = frameAtTime(spec, start + x * step);
      last[x] = frameAtTime(spec, start + (x + 1) * step, true);
    }
    for (let y = 0; y < height; y++) {
      const row = y * frames;
      for (let x = 0; x < width; x++) {
        let level = levels[row + first[x]];
        for (let frame = first[x] + 1; frame <= last[x]; frame++) level = Math.max(level, levels[row + frame]);
        rgba[y * width + x] = colors[Math.max(0, Math.min(colors.length - 1, Math.round((level - dbMin) * scale)))];
      }
    }
    ctx.putImageData(image, 0, 0);
    return raster;
  };
}
