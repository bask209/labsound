/**
 * Short-term loudness (3 s window, BS.1770 K-weighting, EBU Tech 3341 "S") sampled every 100 ms,
 * plus a simple look-ahead peak limiter used to build a "loudness war" master in the browser.
 */
import { kWeighting } from './bs1770.ts';

const CAL = -0.691;

/** Short-term loudness in LUFS for each 100 ms hop ending at t = (i + 1) * 0.1 s, from the first full 3 s window. */
export function shortTermSeries(channels: Float32Array[], sampleRate: number): { t: number[]; lufs: number[] } {
  const n = channels[0]?.length ?? 0;
  const hop = Math.round(sampleRate / 10);
  const hops = Math.floor(n / hop);
  const e = new Float64Array(hops);
  const [s, h] = kWeighting(sampleRate);
  for (const ch of channels) {
    let sz1 = 0, sz2 = 0, hz1 = 0, hz2 = 0;
    for (let k = 0; k < hops; k++) {
      let acc = 0;
      for (let i = k * hop, end = i + hop; i < end; i++) {
        const x = ch[i];
        const y = s[0] * x + sz1; sz1 = s[1] * x - s[3] * y + sz2; sz2 = s[2] * x - s[4] * y;
        const z = h[0] * y + hz1; hz1 = h[1] * y - h[3] * z + hz2; hz2 = h[2] * y - h[4] * z;
        acc += z * z;
      }
      e[k] += acc;
    }
  }
  const t: number[] = [], lufs: number[] = [];
  let win = 0;
  for (let k = 0; k < hops; k++) {
    win += e[k] - (k >= 30 ? e[k - 30] : 0);
    if (k >= 29) { t.push((k + 1) / 10); lufs.push(win > 0 ? CAL + 10 * Math.log10(win / (30 * hop)) : -Infinity); }
  }
  return { t, lufs };
}

/**
 * Drive the signal by `driveDb`, then limit it to `ceilingDb` sample peak with a look-ahead limiter
 * (linked channels, `lookMs` look-ahead, exponential attack inside that window, exponential release,
 * hard safety clamp so no sample exceeds the ceiling).
 * Output length equals input length (the look-ahead delay is compensated).
 */
export function limit(channels: Float32Array[], sampleRate: number, driveDb: number, ceilingDb = -1, lookMs = 1.5, releaseMs = 60): Float32Array[] {
  const n = channels[0].length, drive = 10 ** (driveDb / 20), ceil = 10 ** (ceilingDb / 20);
  const look = Math.max(1, Math.round((lookMs / 1000) * sampleRate));
  const rel = Math.exp(-1 / ((releaseMs / 1000) * sampleRate));
  const att = Math.exp(-4 / look); // reaches ~98 % of a new reduction within the look-ahead window
  // required gain per sample (≤ 1), then a running minimum over the look-ahead window
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let p = 0; for (const ch of channels) p = Math.max(p, Math.abs(ch[i]) * drive);
    need[i] = p > ceil ? ceil / p : 1;
  }
  // sliding-window minimum (monotonic deque) over [i, i + look]
  const minAhead = new Float32Array(n), dq = new Int32Array(n + look + 1);
  let head = 0, tail = 0;
  for (let j = 0; j < n + look; j++) {
    if (j < n) { while (tail > head && need[dq[tail - 1]] >= need[j]) tail--; dq[tail++] = j; }
    const i = j - look;
    if (i >= 0) { while (dq[head] < i) head++; minAhead[i] = need[dq[head]]; }
  }
  const out = channels.map(() => new Float32Array(n));
  let g = 1;
  for (let i = 0; i < n; i++) {
    const target = minAhead[i];
    g = target - (target - g) * (target < g ? att : rel); // smooth attack within the look-ahead, slower release
    if (g > need[i]) g = need[i]; // never exceed the ceiling
    for (let c = 0; c < channels.length; c++) out[c][i] = channels[c][i] * drive * g;
  }
  return out;
}
