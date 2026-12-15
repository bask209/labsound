/** @jsxImportSource preact */
/**
 * Live picture of an adaptive staircase: one dot per trial (filled = correct, ring = wrong),
 * reversals circled, and a dashed line at the running estimate. Log-scaled vertical axis,
 * because the staircase steps multiplicatively. Pure SVG, sized to its container.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { StaircaseState } from '../../lib/experiments/staircase';

interface Props {
  state: StaircaseState;
  /** Value the next pair will use (the newest, still unanswered point). */
  next: number | null;
  estimate: number | null;
  /** Final threshold: drawn as a solid line. */
  final?: number | null;
  start: number;
  unit: string;
  format: (v: number) => string;
  label: string;
  estimateLabel: string;
}

const NICE = [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100];

export default function StaircaseTrack({ state, next, estimate, final = null, start, unit, format, label, estimateLabel }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(560);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(240, Math.round(el.clientWidth))));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const h = w < 420 ? 150 : 180;
  const pad = { l: 44, r: 14, t: 12, b: 22 };
  const pts = state.history;
  const values = [...pts.map((p) => p.value), ...(next !== null ? [next] : []), start];
  const hi = Math.max(...values) * 1.5;
  const lo = Math.min(Math.min(...values) / 1.6, start / 6);
  const n = Math.max(24, pts.length + 4);
  const x = (i: number) => pad.l + ((w - pad.l - pad.r) * (i + 0.5)) / n;
  const y = (v: number) => pad.t + ((h - pad.t - pad.b) * (Math.log(hi) - Math.log(v))) / (Math.log(hi) - Math.log(lo));
  const ticks = NICE.filter((v) => v >= lo && v <= hi);
  const reversalAt = new Set<number>();
  {
    // a reversal is the level of the trial whose answer turned the track around: find it by walking the history
    let dir = 0;
    for (let i = 1; i < pts.length; i++) {
      const d = Math.sign(pts[i].value - pts[i - 1].value);
      if (d !== 0) { if (dir !== 0 && d !== dir) reversalAt.add(i - 1); dir = d; }
    }
    if (next !== null && pts.length) { const d = Math.sign(next - pts[pts.length - 1].value); if (d !== 0 && dir !== 0 && d !== dir) reversalAt.add(pts.length - 1); }
  }
  const path = [...pts.map((p, i) => [x(i), y(p.value)]), ...(next !== null ? [[x(pts.length), y(next)]] : [])]
    .map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)},${b.toFixed(1)}`).join(' ');
  const line = final ?? estimate;
  return (
    <div class="sct" ref={box}>
      <svg class="sct__svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label}>
        {ticks.map((v) => (
          <g key={v}>
            <line class="sct__grid" x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} />
            <text class="sct__tick" x={pad.l - 6} y={y(v) + 4} text-anchor="end">{format(v)}</text>
          </g>
        ))}
        <text class="sct__tick" x={pad.l - 6} y={h - 6} text-anchor="end">{unit}</text>
        {line !== null && (
          <g class={final !== null ? 'sct__est is-final' : 'sct__est'}>
            <line x1={pad.l} x2={w - pad.r} y1={y(line)} y2={y(line)} />
            <text x={w - pad.r - 4} y={y(line) - 6} text-anchor="end">{estimateLabel}</text>
          </g>
        )}
        <path class="sct__path" d={path} />
        {pts.map((p, i) => (
          <g key={i} class="sct__pt" transform={`translate(${x(i).toFixed(1)},${y(p.value).toFixed(1)})`}>
            {reversalAt.has(i) && <circle class="sct__rev" r="9" />}
            <circle class={p.correct ? 'sct__dot is-ok' : 'sct__dot is-miss'} r="5" />
          </g>
        ))}
        {next !== null && (
          <g class="sct__pt" transform={`translate(${x(pts.length).toFixed(1)},${y(next).toFixed(1)})`}>
            <circle class="sct__now" r="7" />
          </g>
        )}
      </svg>
    </div>
  );
}
