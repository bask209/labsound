/**
 * Level lab model: what turning a recording up does to its peak, its loudness and the gap between them.
 *
 * The full meter (measureLoudness) also oversamples for true peak, which takes about a second for a few
 * seconds of stereo: too slow to follow a finger. While dragging, this module measures the same BS.1770
 * integrated loudness (the library's K-weighting, 400 ms blocks every 100 ms, −70 LUFS absolute gate,
 * −10 LU relative gate) plus sample peak and RMS in a few milliseconds; tests/unit/level-model.test.ts checks
 * it against measureLoudness to 0.01 LU. A second shortcut is exact: while nothing reaches the ceiling, the
 * output is the input times a constant, so every level shifts by exactly the gain and the gaps stay put.
 */
import { kWeighting } from '../../lib/loudness/bs1770';
import { limit } from '../../lib/loudness/series';

/** The subset of a loudness report this exhibit shows live. */
export interface FastReport { integratedLufs: number | null; samplePeakDbfs: number; rmsDbfs: number; crestFactorDb: number }
type LoudnessReport = FastReport;

const DB_FLOOR = -200;
const dbfs = (a: number) => Math.max(DB_FLOOR, 20 * Math.log10(a));

/** BS.1770-5 integrated loudness (gated), sample peak, RMS and crest factor of planar channels (weights 1). */
export function measureFast(ch: Float32Array[], rate: number): FastReport {
  const n = ch[0]?.length ?? 0;
  const hops = Math.floor(n / (rate / 10));
  const hopEnergy = new Float64Array(hops);
  const [s, h] = kWeighting(rate);
  let peak = 0, sq = 0;
  for (const c of ch) {
    let sZ1 = 0, sZ2 = 0, hZ1 = 0, hZ2 = 0, hop = 0, acc = 0, next = Math.round(rate / 10);
    for (let i = 0; i < n; i++) {
      const x = c[i];
      const a = x < 0 ? -x : x; if (a > peak) peak = a;
      sq += x * x;
      const y = s[0] * x + sZ1; sZ1 = s[1] * x - s[3] * y + sZ2; sZ2 = s[2] * x - s[4] * y;
      const z = h[0] * y + hZ1; hZ1 = h[1] * y - h[3] * z + hZ2; hZ2 = h[2] * y - h[4] * z;
      acc += z * z;
      if (i + 1 === next) { if (hop < hops) hopEnergy[hop] += acc; hop++; acc = 0; next = Math.round((hop + 1) * rate / 10); }
    }
  }
  const gate = 10 ** ((-70 + 0.691) / 10);
  const blocks: number[] = [];
  for (let k = 3; k < hops; k++) {
    const len = Math.round((k + 1) * rate / 10) - Math.round((k - 3) * rate / 10);
    const e = (hopEnergy[k] + hopEnergy[k - 1] + hopEnergy[k - 2] + hopEnergy[k - 3]) / len;
    if (e >= gate) blocks.push(e);
  }
  let integratedLufs: number | null = null;
  if (blocks.length) {
    const rel = blocks.reduce((a, b) => a + b, 0) / blocks.length / 10;
    let sum = 0, cnt = 0; for (const b of blocks) if (b >= rel) { sum += b; cnt++; }
    if (cnt) integratedLufs = -0.691 + 10 * Math.log10(sum / cnt);
  }
  const rms = Math.sqrt(sq / Math.max(1, n * ch.length));
  return { integratedLufs, samplePeakDbfs: dbfs(peak), rmsDbfs: dbfs(rms), crestFactorDb: rms === 0 ? 0 : 20 * Math.log10(peak / rms) };
}

export type OverMode = 'clip' | 'limit';
/** Hard clipping happens at digital full scale; the limiter uses the usual −1 dBFS sample-peak ceiling. */
export const CEILING_DB: Record<OverMode, number> = { clip: 0, limit: -1 };
export const GAIN_MIN = -24, GAIN_MAX = 18;

export interface LevelPoint {
  integratedLufs: number | null; samplePeakDbfs: number; crestFactorDb: number;
  /** Gap between sample peak and integrated loudness (a sample-peak version of EBU's peak-to-loudness ratio). */
  plrDb: number | null;
  /** Share of samples changed by clipping or limiting (0 when untouched). */
  touched: number;
  /** True when this point came from a full measurement of processed audio. */
  processed: boolean;
}

const point = (r: LoudnessReport, touched: number, processed: boolean): LevelPoint => ({
  integratedLufs: r.integratedLufs, samplePeakDbfs: r.samplePeakDbfs, crestFactorDb: r.crestFactorDb,
  plrDb: r.integratedLufs === null ? null : r.samplePeakDbfs - r.integratedLufs, touched, processed,
});

/** True if `gainDb` pushes no sample past the ceiling: the output is then a pure scaling of the input. */
export function untouched(base: LoudnessReport, gainDb: number, mode: OverMode): boolean {
  return base.samplePeakDbfs + gainDb <= CEILING_DB[mode];
}

/** Exact levels for a pure gain change (valid only when `untouched`). */
export function shifted(base: LoudnessReport, gainDb: number): LevelPoint {
  return point({ ...base, integratedLufs: base.integratedLufs === null ? null : base.integratedLufs + gainDb, samplePeakDbfs: base.samplePeakDbfs + gainDb, rmsDbfs: base.rmsDbfs + gainDb }, 0, false);
}

/** The audio as it would leave the device: gain, then hard clipping at full scale or the look-ahead limiter. */
export function render(ch: Float32Array[], rate: number, gainDb: number, mode: OverMode): { ch: Float32Array[]; touched: number } {
  const n = ch[0]?.length ?? 0;
  if (mode === 'limit') {
    const out = limit(ch, rate, gainDb, CEILING_DB.limit);
    const g = 10 ** (gainDb / 20);
    let changed = 0;
    for (let i = 0; i < n; i++) if (ch.some((c, k) => Math.abs(out[k][i] - c[i] * g) > 1e-6)) changed++;
    return { ch: out, touched: n ? changed / n : 0 };
  }
  const g = 10 ** (gainDb / 20);
  let clipped = 0;
  const out = ch.map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    let hit = false;
    for (let k = 0; k < ch.length; k++) {
      const v = ch[k][i] * g;
      const c = v > 1 ? 1 : v < -1 ? -1 : v;
      if (c !== v) hit = true;
      out[k][i] = c;
    }
    if (hit) clipped++;
  }
  return { ch: out, touched: n ? clipped / n : 0 };
}

/** Measure a setting: exact shift when nothing reaches the ceiling, otherwise render and measure the result. */
export function measureSetting(ch: Float32Array[], rate: number, base: LoudnessReport, gainDb: number, mode: OverMode): LevelPoint {
  if (untouched(base, gainDb, mode)) return shifted(base, gainDb);
  const r = render(ch, rate, gainDb, mode);
  return point(measureFast(r.ch, rate), r.touched, true);
}

/** Peak envelope (max |x| over all channels) in `cols` columns. */
export function envelope(ch: Float32Array[], cols: number): Float32Array {
  const n = ch[0]?.length ?? 0, env = new Float32Array(cols);
  for (let k = 0; k < cols; k++) {
    let p = 0;
    for (let i = Math.floor((k * n) / cols), e = Math.floor(((k + 1) * n) / cols); i < e; i++) for (const c of ch) { const v = Math.abs(c[i]); if (v > p) p = v; }
    env[k] = p;
  }
  return env;
}
