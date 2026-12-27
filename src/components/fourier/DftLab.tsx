/** @jsxImportSource preact */
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { Locale, WindowName } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { amplitudeSpectrumDb } from '../../lib/dsp/spectrum';
import { useDepth, atLeast, usePersisted } from '../../lib/state/depth';
import { setupPlot, drawSeries } from '../../lib/viz/plot2d';
import { Formula, Rich } from '../math/Rich';

export const DFT_TEX = 'X[k] = \\sum_{n=0}^{N-1} w[n]\\, x[n]\\, e^{-i 2\\pi k n / N}, \\qquad \\Delta f = \\frac{f_s}{N}';

const FS = 48000;
const WINDOWS: WindowName[] = ['rectangular', 'hann', 'hamming', 'blackman', 'blackman-harris', 'flattop'];
const SIZES = [256, 512, 1024, 2048, 4096, 8192];

interface S { freq: number; window: WindowName; n: number }

export default function DftLab({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [depth] = useDepth();
  const [s, setS] = usePersisted<S>('fourier.dft', { freq: 1000, window: 'hann', n: 2048 });
  const canvas = useRef<HTMLCanvasElement>(null);
  const df = FS / s.n;

  const result = useMemo(() => {
    const x = new Float64Array(s.n);
    for (let i = 0; i < s.n; i++) x[i] = Math.sin((2 * Math.PI * s.freq * i) / FS);
    const { freqs, db } = amplitudeSpectrumDb(x, FS, { window: s.window, fftSize: s.n, dbFloor: -200 });
    let k = 0; for (let i = 1; i < db.length; i++) if (db[i] > db[k]) k = i;
    const nearest = Math.round(s.freq / df);
    return { freqs, db, peakDb: db[k], peakBin: k, offset: s.freq / df - nearest };
  }, [s]);

  useEffect(() => {
    const draw = () => {
      if (!canvas.current) return;
      const span = 24 * df;
      const lo = Math.max(0, s.freq - span), hi = Math.min(FS / 2, s.freq + span);
      const f = setupPlot(canvas.current, { min: lo, max: hi, label: t('fourier.dftAxisF'), format: (v) => formatNumber(Math.round(v), locale) }, { min: -160, max: 6, label: t('fourier.dftAxisDb'), ticks: [-160, -120, -80, -40, 0] });
      const i0 = Math.max(0, Math.floor(lo / df)), i1 = Math.min(result.db.length - 1, Math.ceil(hi / df));
      const xs: number[] = [], ys: number[] = [];
      for (let i = i0; i <= i1; i++) { xs.push(result.freqs[i]); ys.push(Math.max(-170, result.db[i])); }
      // bins as stems + connecting line
      const g = f.ctx;
      g.save(); g.beginPath(); g.rect(f.plot.x, f.plot.y, f.plot.w, f.plot.h); g.clip();
      g.strokeStyle = f.colors.room; g.globalAlpha = 0.35; g.lineWidth = 2;
      for (let j = 0; j < xs.length; j++) { const X = f.xToPx(xs[j]); g.beginPath(); g.moveTo(X, f.yToPx(-160)); g.lineTo(X, f.yToPx(ys[j])); g.stroke(); }
      g.restore();
      drawSeries(f, xs, ys, f.colors.room, 2);
      // true frequency marker
      g.strokeStyle = f.colors.b; g.setLineDash([4, 4]); g.lineWidth = 1.5;
      const X = f.xToPx(s.freq); g.beginPath(); g.moveTo(X, f.plot.y); g.lineTo(X, f.plot.y + f.plot.h); g.stroke(); g.setLineDash([]);
    };
    draw();
    const ro = new ResizeObserver(draw); canvas.current && ro.observe(canvas.current);
    return () => ro.disconnect();
  }, [result, locale]);

  const snap = (half: boolean) => {
    const k = Math.max(1, Math.round(s.freq / df));
    setS({ ...s, freq: (k + (half ? 0.5 : 0)) * df });
  };

  return (
    <div class="dft">
      <div class="dft__controls">
        <div class="field">
          <label for="dft-f">{t('fourier.dftFreq')}</label>
          <div class="room-range"><input id="dft-f" type="range" min={100} max={4000} step={0.5} value={s.freq} onInput={(e) => setS({ ...s, freq: +(e.target as HTMLInputElement).value })} /><output aria-live="off" for="dft-f">{formatFixed(s.freq, 2, locale)} Hz</output></div>
        </div>
        {atLeast(depth, 'understand') && <div class="field">
          <label for="dft-w">{t('fourier.dftWindow')}</label>
          <select id="dft-w" value={s.window} onChange={(e) => setS({ ...s, window: (e.target as HTMLSelectElement).value as WindowName })}>
            {WINDOWS.map((w) => <option value={w}>{t(`fourier.windows.${w}`)}</option>)}
          </select>
        </div>}
        {atLeast(depth, 'understand') && <div class="field">
          <label for="dft-n">{t('fourier.dftSize')}</label>
          <select id="dft-n" value={s.n} onChange={(e) => setS({ ...s, n: +(e.target as HTMLSelectElement).value })}>
            {SIZES.map((n) => <option value={n}>{formatNumber(n, locale)}</option>)}
          </select>
        </div>}
        <div class="cluster">
          <button type="button" class="btn btn--small" onClick={() => snap(false)}>{t('fourier.dftSnapBin')}</button>
          <button type="button" class="btn btn--small" onClick={() => snap(true)}>{t('fourier.dftSnapHalf')}</button>
        </div>
      </div>
      <figure class="panel">
        <canvas ref={canvas} class="ff__plot ff__plot--tall" role="img" aria-label={`${t('fourier.dftPeak')}: ${formatFixed(result.peakDb, 2, locale)} dBFS`} />
        {atLeast(depth, 'understand') && <figcaption class="ff__caption">{t('fourier.dftCaption')} <span class="evidence" data-e="measured">{t('common.measured')}</span></figcaption>}
      </figure>
      {atLeast(depth, 'understand') && <dl class="readouts" aria-live="polite">
        <div><dt>{t('fourier.dftBinSpacing')}</dt><dd>{formatFixed(df, 3, locale)} Hz</dd></div>
        <div><dt>{t('fourier.dftDuration')}</dt><dd>{formatFixed((s.n / FS) * 1000, 2, locale)} ms</dd></div>
        <div><dt>{t('fourier.dftOffset')}</dt><dd>{formatFixed(result.offset, 3, locale)} bin</dd></div>
        <div><dt>{t('fourier.dftPeak')}</dt><dd>{formatFixed(result.peakDb, 2, locale)} dBFS</dd></div>
      </dl>}
      <div class="explain">
        <p>{t('fourier.dftExplore')}</p>
        {atLeast(depth, 'investigate') && <div class="ff__depth">
          <Formula tex={DFT_TEX} caption={t('fourier.ui.dftFormulaCaption')} />
          <Rich as="p" text={t('fourier.dftInvestigate')} />
        </div>}
      </div>
    </div>
  );
}
