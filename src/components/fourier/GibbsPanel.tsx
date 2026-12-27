/** @jsxImportSource preact */
import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed } from '../../lib/i18n';
import { seriesCoefficients } from '../../lib/dsp/fourier';
import { setupPlot, drawSeries } from '../../lib/viz/plot2d';
import { atLeast, useDepth } from '../../lib/state/depth';
import { Formula } from '../math/Rich';

export const GIBBS_TEX = '\\lim_{H\\to\\infty} \\frac{\\max S_H - 1}{2} = \\frac{\\operatorname{Si}(\\pi)}{\\pi} - \\frac{1}{2} \\approx 0.0895';

/** Square wave ±1 (jump 2) partial sums near the discontinuity at t = 0. */
function overshoot(count: number) {
  const ps = seriesCoefficients('square', 2 * count - 1); // `count` odd harmonics
  const tMax = Math.min(0.25, 4 / (2 * (2 * count - 1)));
  const M = 4000;
  const ts = new Float64Array(M), ys = new Float64Array(M);
  let peak = -Infinity;
  for (let i = 0; i < M; i++) {
    const t = -tMax / 3 + (i / (M - 1)) * (tMax * 4 / 3);
    let y = 0; for (const p of ps) y += p.amp * Math.sin(2 * Math.PI * p.n * t + p.phase);
    ts[i] = t; ys[i] = y; if (t > 0) peak = Math.max(peak, y);
  }
  return { ts, ys, tMax, pct: ((peak - 1) / 2) * 100 };
}

export default function GibbsPanel({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [count, setCount] = useState(5);
  const [depth] = useDepth();
  const canvas = useRef<HTMLCanvasElement>(null);
  const limitId = useId();
  const data = useMemo(() => overshoot(count), [count]);
  useEffect(() => {
    const draw = () => {
      if (!canvas.current) return;
      const f = setupPlot(canvas.current, { min: data.ts[0], max: data.ts[data.ts.length - 1], label: t('fourier.axisTime'), format: (v) => formatFixed(v, 3, locale) }, { min: -1.4, max: 1.4, label: t('fourier.axisAmp') }, { padding: { l: 48 } });
      // ideal square
      const xs = [data.ts[0], 0, 0, data.ts[data.ts.length - 1]], ys = [-1, -1, 1, 1];
      drawSeries(f, xs, ys, f.colors.ink2, 1, [4, 5]);
      drawSeries(f, data.ts, data.ys, f.colors.room, 2.5);
      const g = f.ctx; g.strokeStyle = f.colors.b; g.setLineDash([2, 3]);
      const y = f.yToPx(1 + data.pct / 50); g.beginPath(); g.moveTo(f.plot.x, y); g.lineTo(f.plot.x + f.plot.w, y); g.stroke(); g.setLineDash([]);
    };
    draw();
    const ro = new ResizeObserver(draw); canvas.current && ro.observe(canvas.current);
    return () => ro.disconnect();
  }, [data, locale]);
  return (
    <div class="gibbs">
      <div class="field">
        <label for="gibbs-n">{t('fourier.count')}</label>
        <div class="room-range"><input id="gibbs-n" type="range" min={1} max={200} value={count} onInput={(e) => setCount(+(e.target as HTMLInputElement).value)} /><output aria-live="off" for="gibbs-n">{count}</output></div>
      </div>
      <canvas ref={canvas} class="ff__plot" role="img" aria-describedby={limitId} aria-label={t('fourier.gibbsReadout', { count, value: formatFixed(data.pct, 2, locale) })} />
      {atLeast(depth, 'understand')
        ? <p class="readout" aria-live="polite"><strong>{t('fourier.gibbsReadout', { count, value: formatFixed(data.pct, 2, locale) })}</strong><br /><span class="small" id={limitId}>{t('fourier.gibbsLimit')}</span></p>
        : <p class="readout" id={limitId}>{t('fourier.ui.gibbsExplore')}</p>}
      {atLeast(depth, 'investigate') && <Formula tex={GIBBS_TEX} caption={t('fourier.ui.gibbsFormulaCaption')} />}
    </div>
  );
}
