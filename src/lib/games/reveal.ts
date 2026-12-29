/**
 * What a game shows after the answer. Every picture is computed from the samples that were just played:
 * 'spectrum' lays the measured difference over the original, 'scope' puts two versions side by side as
 * left-right maps, 'levels' draws two copies of one recording on top of each other.
 */
import { spectrum, type Picture } from '../tricks/pictures';

export type RevealPicture =
  | Extract<Picture, { kind: 'spectrum' }>
  /** x, y pairs per version, -1..1. x: right minus left. y: left plus right, so a mono sound is a vertical line. */
  | { kind: 'scope'; versions: [Float32Array, Float32Array] }
  /** One peak per column, 0..1, for the louder and the quieter copy. */
  | { kind: 'levels'; loud: Float32Array; quiet: Float32Array };

const COLS = 320, ROWS = 120, RANGE = 72;

function rms(channels: Float32Array[]): number {
  let sum = 0, n = 0;
  for (const channel of channels) { for (const v of channel) sum += v * v; n += channel.length; }
  return Math.sqrt(sum / Math.max(1, n));
}
function peak(channels: Float32Array[]): number {
  let max = 0;
  for (const channel of channels) for (const v of channel) max = Math.max(max, Math.abs(v));
  return max;
}

function drawDifference(original: Float32Array[], difference: Float32Array[], sampleRate: number, top: number, raise: boolean) {
  const view = { lo: 0, hi: Math.min(top, sampleRate / 2 - sampleRate / 1024), log: false, fft: 1024 };
  // The louder channel wins in each cell: averaging the waveforms would hide changes that are opposite left and right.
  const layer = (channels: Float32Array[]) => channels.map((x) => spectrum(x, view, sampleRate, COLS, ROWS)).reduce((a, b) => a.map((v, i) => Math.max(v, b[i])));
  const layers = [layer(original), layer(difference)];
  // Shades follow the level with a gentle curve: quiet notes stay visible, and silence stays dark.
  const [max, strongest] = layers.map((cells) => cells.reduce((a, b) => Math.max(a, b), -Infinity));
  const raisedDb = raise ? Math.max(0, Math.floor((max - 10 - strongest) / 10) * 10) : 0;
  const picture = { kind: 'spectrum' as const, cols: COLS, rows: ROWS, layers: layers.map((cells, i) =>
    Uint8Array.from(cells, (v) => 255 * Math.min(1, Math.max(0, 1 + (v + i * raisedDb - max) / RANGE)) ** 0.7)) };
  return { picture, raisedDb };
}

/** Original and difference on one shared scale, so a faint difference looks faint. */
export const differencePicture = (original: Float32Array[], difference: Float32Array[], sampleRate: number): RevealPicture =>
  drawDifference(original, difference, sampleRate, 20000, false).picture;

/**
 * For differences far too faint to draw: raised in steps of 10 dB until its strongest spot is 10 to 20 dB below the
 * music's, and placed under the music instead of over it, so neither hides the other. The caller says by how much.
 */
export function raisedPicture(original: Float32Array[], difference: Float32Array[], sampleRate: number): { picture: RevealPicture; raisedDb: number } {
  const { picture: { cols, rows, layers }, raisedDb } = drawDifference(original, difference, sampleRate, 24000, true);
  const GAP = 6, tall = rows * 2 + GAP;
  const stacked = layers.map((cells, i) => { const out = new Uint8Array(cols * tall); out.set(cells, i * (rows + GAP) * cols); return out; });
  return { picture: { kind: 'spectrum', cols, rows: tall, layers: stacked }, raisedDb };
}

/**
 * How far a very faint difference can be raised to be heard on its own: whole steps of 10 dB, still at least 22 dB
 * below the music on average, and never peaking above -18 dBFS.
 */
export function safeBoostDb(music: Float32Array[], difference: Float32Array[]): number {
  const db = (v: number) => 20 * Math.log10(Math.max(v, 1e-12));
  const room = Math.min(db(rms(music)) - 22 - db(rms(difference)), -18 - db(peak(difference)));
  return Math.max(0, Math.floor(room / 10) * 10);
}

export function amplify(channels: Float32Array[], gainDb: number): Float32Array[] {
  const gain = 10 ** (gainDb / 20);
  return channels.map((channel) => Float32Array.from(channel, (v) => v * gain));
}

export function subtract(a: Float32Array[], b: Float32Array[]): Float32Array[] {
  return a.map((channel, c) => Float32Array.from(channel, (v, i) => v - b[c][i]));
}

type Stereo = Float32Array[];
/** Both versions at the gains they were played with, on one scale. */
export function scopePicture(versions: [Stereo, Stereo], gainsDb: [number, number], points = 3000): RevealPicture {
  const maps = versions.map(([left, right], v) => {
    const gain = 10 ** (gainsDb[v] / 20), step = left.length / points, out = new Float32Array(points * 2);
    for (let p = 0; p < points; p++) {
      const i = Math.floor(p * step);
      out[p * 2] = (right[i] - left[i]) * gain;
      out[p * 2 + 1] = (left[i] + right[i]) * gain;
    }
    return out;
  });
  // The loudest 1 % of the dots may touch the edge; otherwise one peak would shrink the whole picture.
  const reach = Float32Array.from([...maps[0], ...maps[1]], Math.abs).sort();
  const scale = 1 / Math.max(1e-9, reach[Math.floor(reach.length * 0.99)]);
  const [a, b] = maps.map((map) => map.map((v) => Math.min(1, Math.max(-1, v * scale))));
  return { kind: 'scope', versions: [a, b] };
}

/** One recording at two levels. The quieter copy is the louder one times a constant, so only the edge differs. */
export function levelsPicture(channels: Float32Array[], deltaDb: number, cols = 120): RevealPicture {
  const loud = new Float32Array(cols), n = channels[0].length;
  for (const channel of channels) for (let i = 0; i < n; i++) {
    const c = Math.floor(i * cols / n);
    loud[c] = Math.max(loud[c], Math.abs(channel[i]));
  }
  const max = loud.reduce((a, b) => Math.max(a, b), 1e-9), ratio = 10 ** (-deltaDb / 20);
  return { kind: 'levels', loud: loud.map((v) => v / max), quiet: loud.map((v) => v / max * ratio) };
}
