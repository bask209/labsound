import type { Spectrogram } from '../../../../contracts';
import { frameAtTime, frequencyAtRow, visibleBin } from '../../../../components/spectro/coordinates';
import { poolSpectroPixel } from '../../../../components/spectro/difference';
import { colormap } from '../../../../lib/viz/plot2d';
import { logFloor } from './coordinates';

export const rasterWidth = 720;

export function paintSpectrum(canvas: HTMLCanvasElement, spec: Spectrogram, duration: number, log: boolean) {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(width, height);
  const frequency = (row: number) => frequencyAtRow(row / height, log ? logFloor : 0, spec.sampleRate / 2);
  const rowBins = Array.from({ length: height + 1 }, (_, row) => visibleBin(spec, frequency(row), log));
  for (let x = 0; x < width; x++) {
    const start = frameAtTime(spec, x / width * duration);
    const end = frameAtTime(spec, (x + 1) / width * duration, true);
    for (let y = 0; y < height; y++) {
      const level = poolSpectroPixel(spec, start, end, rowBins[y + 1], rowBins[y], false);
      colormap((level + 120) / 120, image.data, 4 * (y * width + x));
    }
  }
  ctx.putImageData(image, 0, 0);
}

export function paintWaveform(canvas: HTMLCanvasElement, signal: Float32Array) {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = getComputedStyle(canvas).getPropertyValue('--data-a');
  ctx.beginPath();
  for (let x = 0; x < width; x++) {
    let low = 0;
    let high = 0;
    const start = Math.floor(x / width * signal.length);
    const end = Math.floor((x + 1) / width * signal.length);
    for (let i = start; i < end; i++) {
      low = Math.min(low, signal[i]);
      high = Math.max(high, signal[i]);
    }
    ctx.moveTo(x + 0.5, (1 - high) * height / 2);
    ctx.lineTo(x + 0.5, (1 - low) * height / 2);
  }
  ctx.stroke();
}
