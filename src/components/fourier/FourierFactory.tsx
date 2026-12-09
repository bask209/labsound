/** @jsxImportSource preact */
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, dict, formatFixed, formatNumber } from '../../lib/i18n';
import { seriesCoefficients, synthesize } from '../../lib/dsp/fourier';
import { normalizePeak } from '../../lib/state/synth';
import { SpatialToggle, SpatialView, useSpatialView } from '../spatial/SpatialView';
import { useRoomLoop } from '../spatial/useRoomLoop';
import { harmonicAngle, mixTime } from './helixMath';
import { useDepth, atLeast, usePersisted, prefersReducedMotion, downloadText } from '../../lib/state/depth';
import { setupPlot, drawSeries, drawStems, themeColors } from '../../lib/viz/plot2d';

type Shape = 'sine' | 'square' | 'triangle' | 'sawtooth' | 'custom';
const MAX_H = 24;
const SR = 48000;
const AUDIBLE_LIMIT = 20000;

interface MixState { shape: Shape; count: number; amps: number[]; phases: number[]; f0: number }

function preset(shape: Exclude<Shape, 'custom'>, count: number): Pick<MixState, 'amps' | 'phases'> {
  const amps = new Array(MAX_H).fill(0), phases = new Array(MAX_H).fill(0);
  if (shape === 'sine') { amps[0] = 1; return { amps, phases }; }
  for (const p of seriesCoefficients(shape, count)) { amps[p.n - 1] = p.amp; phases[p.n - 1] = p.phase; }
  return { amps, phases };
}
const INITIAL: MixState = { shape: 'square', count: 9, f0: 220, ...preset('square', 9) };

export default function FourierFactory({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [depth] = useDepth();
  const [mix, setMix] = usePersisted<MixState>('fourier.mix', INITIAL);
  const [moving, setMoving] = useState(true);
  const spatial = useSpatialView(locale);
  const { mode, setMode } = spatial;
  const [selection, setSelection] = useState<number>();
  const labels = dict(locale).spatial;
  const phasorCanvas = useRef<HTMLCanvasElement>(null);
  const waveCanvas = useRef<HTMLCanvasElement>(null);
  const specCanvas = useRef<HTMLCanvasElement>(null);
  const [themeTick, setThemeTick] = useState(0);

  const partials = useMemo(() => mix.amps.map((a, i) => ({ n: i + 1, amp: a, phase: mix.phases[i] })).filter((p) => p.amp > 1e-6), [mix]);

  const selected = partials.find((p) => p.n === selection);
  const audioSignal = useCallback(() => {
    const audible = partials.filter((p) => p.n * mix.f0 < Math.min(AUDIBLE_LIMIT, SR / 2));
    // The integer-Hz fundamental completes an integer number of periods in a one-second buffer.
    const pcm = Float32Array.from(normalizePeak(synthesize(audible, mix.f0, SR, SR), 0.9));
    return { sourceId: 'fourier-mix', sampleRate: SR, channels: 2, frames: pcm.length, float: [pcm, pcm], bitsPerSample: null };
  }, [partials, mix.f0]);
  const { playing, busy, error, toggle, stop, positions } = useRoomLoop('fourier-mix', audioSignal, -6);
  const loadHelix = useCallback(async (host: HTMLElement) => {
    const { makeHelix } = await import('./helixScene');
    return makeHelix(host, partials, mix.f0, selected?.n, positions, labels, setSelection);
  }, [partials, mix.f0, selected, positions, labels]);

  useEffect(() => {
    setMoving(!prefersReducedMotion());
    const on = () => setThemeTick((x) => x + 1);
    window.addEventListener('labsound:theme', on);
    const mq = matchMedia('(prefers-color-scheme: dark)'); mq.addEventListener('change', on);
    return () => { window.removeEventListener('labsound:theme', on); mq.removeEventListener('change', on); };
  }, []);

  /* ---------- Waveform + spectrum (static, exact) ---------- */
  useEffect(() => {
    const draw = () => {
      const wc = waveCanvas.current, sc = specCanvas.current;
      if (!wc || !sc) return;
      const N = 800, xs = new Float64Array(N), ys = new Float64Array(N);
      let peak = 0;
      for (let i = 0; i < N; i++) {
        const tt = (i / (N - 1)) * 2; xs[i] = tt;
        let y = 0; for (const p of partials) y += p.amp * Math.sin(2 * Math.PI * p.n * tt + p.phase);
        ys[i] = y; peak = Math.max(peak, Math.abs(y));
      }
      const lim = Math.max(1.25, Math.ceil(peak * 4) / 4);
      const f = setupPlot(wc, { min: 0, max: 2, label: t('fourier.axisTime') }, { min: -lim, max: lim, label: t('fourier.axisAmp') }, { padding: { l: 48 } });
      drawSeries(f, xs, ys, f.colors.room, 2.5);
      const sf = setupPlot(sc, { min: 0, max: MAX_H + 1, label: t('fourier.axisHarm'), ticks: [1, 4, 8, 12, 16, 20, 24] }, { min: 0, max: 1.4, label: t('fourier.axisAmp') }, { padding: { l: 48 } });
      drawStems(sf, partials.map((p) => p.n), partials.map((p) => p.amp), 0, sf.colors.room, 3);
      if (selected) drawStems(sf, [selected.n], [selected.amp], 0, sf.colors.ink, 7);
    };
    draw();
    const ro = new ResizeObserver(draw);
    waveCanvas.current && ro.observe(waveCanvas.current);
    return () => ro.disconnect();
  }, [partials, selected, themeTick, locale]);

  /* ---------- Phasor animation ---------- */
  useEffect(() => {
    if (!phasorCanvas.current || mode !== '2d') return;
    const c = phasorCanvas.current;
    let raf = 0, visible = true, phase = 0, last = performance.now();
    const trail: number[] = [];
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && moving && !raf) raf = requestAnimationFrame(frame); });
    io.observe(c);
    const colors = () => themeColors(c);
    function render() {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      const g = c.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const col = colors();
      const total = partials.reduce((s, p) => s + p.amp, 0) || 1;
      const R = Math.min(h * 0.44, w * 0.22);
      const scale = R / Math.max(total, 1);
      let x = R + 16, y = h / 2;
      g.lineWidth = 1;
      for (const p of partials) {
        const r = p.amp * scale;
        const ang = harmonicAngle(p, mix.f0, phase / mix.f0);
        g.strokeStyle = col.grid; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
        // sine convention: projection on vertical axis = amp·sin(angle)
        const nx = x + r * Math.cos(ang), ny = y - r * Math.sin(ang);
        g.strokeStyle = col.ink2; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        x = nx; y = ny;
      }
      const traceX0 = 2 * R + 48;
      trail.unshift(y); if (trail.length > w) trail.length = Math.max(0, Math.floor(w - traceX0));
      g.setLineDash([3, 4]); g.strokeStyle = col.ink2; g.beginPath(); g.moveTo(x, y); g.lineTo(traceX0, y); g.stroke(); g.setLineDash([]);
      g.fillStyle = col.room; g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
      g.strokeStyle = col.room; g.lineWidth = 2.5; g.beginPath();
      for (let i = 0; i < trail.length && traceX0 + i < w; i++) g.lineTo(traceX0 + i, trail[i]);
      g.stroke();
    }
    function frame(now: number) {
      raf = 0;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const position = positions.get();
      phase = position?.status === 'playing'
        ? (mixTime(position.positionFrames, position.contextRate) * mix.f0) % 1
        : (phase + dt * 0.25) % 1; // one fundamental period per 4 s
      render();
      if (moving && visible) raf = requestAnimationFrame(frame);
    }
    // Populate one period analytically instead of redrawing the whole canvas for each pixel.
    const radius = Math.min(c.clientHeight * 0.44, c.clientWidth * 0.22);
    const scale = radius / Math.max(1, partials.reduce((sum, p) => sum + p.amp, 0));
    const steps = Math.max(1, Math.floor(c.clientWidth - 2 * radius - 48));
    for (let k = 1; k < steps; k++) {
      const y = partials.reduce((sum, p) => sum + p.amp * Math.sin(harmonicAngle(p, mix.f0, -k / (steps * mix.f0))), 0);
      trail.push(c.clientHeight / 2 - scale * y);
    }
    render();
    if (moving) { last = performance.now(); raf = requestAnimationFrame(frame); }
    return () => { cancelAnimationFrame(raf); io.disconnect(); };
  }, [partials, moving, themeTick, mode, mix.f0, positions]);

  /* ---------- Controls ---------- */
  const choose = (shape: Shape) => {
    if (shape === 'custom') { setMix({ ...mix, shape }); return; }
    setMix({ ...mix, shape, ...preset(shape, mix.count) });
  };
  const setCount = (count: number) => {
    setMix(mix.shape === 'custom' || mix.shape === 'sine' ? { ...mix, count } : { ...mix, count, ...preset(mix.shape, count) });
  };
  const setAmp = (i: number, v: number) => { const amps = [...mix.amps]; amps[i] = v; setMix({ ...mix, amps, shape: 'custom' }); };
  const setPhase = (i: number, v: number) => { const phases = [...mix.phases]; phases[i] = v; setMix({ ...mix, phases, shape: 'custom' }); };
  const reset = () => { stop(); setMix(INITIAL); setSelection(undefined); };

  // Discovery moment: a hand-made mix that matches a canonical shape's coefficients (relative L2 error < 8 %).
  const built = useMemo(() => {
    if (mix.shape !== 'custom') return null;
    for (const sh of ['square', 'triangle', 'sawtooth'] as const) {
      const ref = new Array(MAX_H).fill(0); const refPh = new Array(MAX_H).fill(0);
      for (const p of seriesCoefficients(sh, 9)) { ref[p.n - 1] = p.amp; refPh[p.n - 1] = p.phase; }
      let num = 0, den = 0;
      for (let i = 0; i < 9; i++) {
        // compare complex coefficients so phase matters too
        const re = mix.amps[i] * Math.cos(mix.phases[i]) - ref[i] * Math.cos(refPh[i]);
        const im = mix.amps[i] * Math.sin(mix.phases[i]) - ref[i] * Math.sin(refPh[i]);
        num += re * re + im * im; den += ref[i] * ref[i];
      }
      for (let i = 9; i < MAX_H; i++) num += mix.amps[i] * mix.amps[i];
      const err = Math.sqrt(num / den);
      if (err < 0.08) return { sh, err };
    }
    return null;
  }, [mix]);
  const shown = Math.max(mix.count, mix.shape === 'custom' ? MAX_H : mix.count);
  const coefRows = partials.map((p) => {
    const ang = p.phase - Math.PI / 2;
    return { n: p.n, f: p.n * mix.f0, a: p.amp, ph: p.phase, re: (p.amp / 2) * Math.cos(ang), im: (p.amp / 2) * Math.sin(ang) };
  });
  const exportJson = () => downloadText('labsound-fourier-coefficients.json', JSON.stringify({
    method: 'labsound.fourier.series@1',
    convention: 'x(t) = sum_n a_n sin(2*pi*n*f0*t + phi_n); c_{±n} = (a_n/2) e^{±i(phi_n - pi/2)}',
    f0Hz: mix.f0, shape: mix.shape,
    partials: coefRows.map((r) => ({ n: r.n, frequencyHz: r.f, a_n: r.a, phi_n_rad: r.ph, c_n_re: r.re, c_n_im: r.im })),
  }, null, 2));

  return (
    <div class="ff">
      <div class="ff__stage">
        <figure class="ff__phasors panel">
          <figcaption class="ff__figtitle">
            <h3>{t('fourier.phasorsTitle')}</h3>
            <SpatialToggle locale={locale} mode={mode} setMode={setMode} />
          </figcaption>
          {mode === '3d' && <p class="small">{labels.fourierIntro}</p>}
          {spatial.mountScene && <SpatialView locale={locale} label={labels.fourierTitle} load={loadHelix}
              presets={[labels.fourierQuarter, labels.fourierSide, labels.fourierEnd]}
              hidden={mode === '2d'} onFallback={spatial.onFallback} onContextChange={spatial.onContextChange}
              readout={selected ? t('spatial.fourierReadout', {
                n: selected.n, hz: formatFixed(selected.n * mix.f0, 0, locale),
                amp: formatFixed(selected.amp, 5, locale), phase: formatFixed(selected.phase, 4, locale),
                period: formatFixed(1000 / (selected.n * mix.f0), 3, locale),
              }) : ''} />}
          {mode === '2d' && <>
            {spatial.notice && <p role="status">{spatial.notice}</p>}
            <canvas ref={phasorCanvas} class="ff__phasor-canvas" role="img" aria-label={t('fourier.phasorsCaption')} />
            <p class="ff__caption">{t('fourier.phasorsCaption')}</p>
            <button type="button" class="btn btn--small" aria-pressed={!moving} onClick={() => setMoving(!moving)}>
              {moving ? t('fourier.pauseMotion') : t('fourier.resumeMotion')}
            </button>
          </>}
          <details class="spatial__data"><summary>{labels.fourierTable}</summary>
            <label class="field">{labels.fourierSelect}
              <select value={selected?.n ?? ''} onChange={(e) => setSelection(Number(e.currentTarget.value) || undefined)}>
                <option value="">—</option>
                {partials.map((p) => <option key={p.n} value={p.n}>{p.n}</option>)}
              </select>
            </label>
            <div class="table-wrap table-wrap--scroll" role="region" tabIndex={0} aria-label={labels.fourierTable}><table class="data">
              <thead><tr>
                <th scope="col">{t('fourier.colN')}</th><th scope="col">{t('fourier.colFreq')}</th>
                <th scope="col">{t('fourier.colAmp')}</th><th scope="col">{t('fourier.colPhase')}</th>
                <th scope="col">{labels.period}</th>
              </tr></thead>
              <tbody>{coefRows.map((row) => <tr key={row.n}>
                <th scope="row">{row.n}</th><td>{formatNumber(row.f, locale)}</td>
                <td>{formatFixed(row.a, 5, locale)}</td><td>{formatFixed(row.ph, 4, locale)}</td>
                <td>{formatFixed(1000 / row.f, 3, locale)}</td>
              </tr>)}{coefRows.length === 0 && <tr><td colSpan={5}>{t('fourier.silentTerms')}</td></tr>}</tbody>
            </table></div>
          </details>
        </figure>

        <div class="ff__mixer panel" role="group" aria-labelledby="ff-mixer-title">
          <h3 id="ff-mixer-title">{t('fourier.harmonics')}</h3>
          <div class="field">
            <span class="label" id="ff-shape">{t('fourier.shape')}</span>
            <div class="seg" role="group" aria-labelledby="ff-shape">
              {(['sine', 'square', 'triangle', 'sawtooth', 'custom'] as Shape[]).map((s) => (
                <button type="button" aria-pressed={mix.shape === s} onClick={() => choose(s)}>{t(`fourier.shapes.${s}`)}</button>
              ))}
            </div>
          </div>
          {mix.shape !== 'sine' && mix.shape !== 'custom' && (
            <div class="field">
              <label for="ff-count">{t('fourier.count')}</label>
              <div class="ff__row"><input id="ff-count" type="range" min={1} max={MAX_H} value={mix.count} onInput={(e) => setCount(+(e.target as HTMLInputElement).value)} /><output for="ff-count">{mix.count}</output></div>
            </div>
          )}
          <div class="ff__faders">
            {Array.from({ length: Math.min(shown, MAX_H) }, (_, i) => (
              <div class={selected?.n === i + 1 ? "ff__fader spatial__selection" : "ff__fader"}>
                <input type="range" min={0} max={1.3} step={0.005} value={mix.amps[i]} aria-label={t('fourier.harmonicAmp', { n: i + 1 })}
                  aria-valuetext={formatFixed(mix.amps[i], 3, locale)} onInput={(e) => setAmp(i, +(e.target as HTMLInputElement).value)} />
                <span aria-hidden="true">{i + 1}</span>
              </div>
            ))}
          </div>
          {atLeast(depth, 'investigate') && (
            <details class="ff__phases">
              <summary>{t('fourier.colPhase')}</summary>
              <div class="ff__phase-grid">
                {partials.slice(0, 12).map((p) => (
                  <label>
                    <span>{t('fourier.harmonicN', { n: p.n })}</span>
                    <input type="range" min={-Math.PI} max={Math.PI} step={Math.PI / 36} value={p.phase} aria-label={t('fourier.harmonicPhase', { n: p.n })}
                      aria-valuetext={`${formatFixed(p.phase, 3, locale)} rad`} onInput={(e) => setPhase(p.n - 1, +(e.target as HTMLInputElement).value)} />
                    <output>{formatFixed(p.phase, 2, locale)}</output>
                  </label>
                ))}
              </div>
            </details>
          )}
          <div class="ff__listen">
            <div class="field">
              <label for="ff-f0">{t('fourier.f0')}</label>
              <div class="ff__row"><input id="ff-f0" type="range" min={55} max={880} step={1} value={mix.f0} onInput={(e) => setMix({ ...mix, f0: +(e.target as HTMLInputElement).value })} /><output for="ff-f0">{formatNumber(mix.f0, locale)} Hz</output></div>
            </div>
            <div class="cluster">
              <button type="button" class="btn btn--solid" disabled={busy} aria-pressed={playing} onClick={toggle}>{playing ? t('common.stop') : t('fourier.listen')}</button>
              <button type="button" class="btn" onClick={reset}>{t('common.reset')}</button>
            </div>
            {error && <p role="alert">{t('errors.E_NO_AUDIO_CONTEXT')}</p>}
            <p class="small note note--safety">{t('fourier.listenNote')}</p>
          </div>
        </div>
      </div>

      <div class="ff__plots">
        <figure class="panel"><h3>{t('fourier.waveTitle')}</h3><canvas ref={waveCanvas} class="ff__plot" role="img" aria-label={t('fourier.waveTitle')} /></figure>
        <figure class="panel"><h3>{t('fourier.spectrumTitle')}</h3><canvas ref={specCanvas} class="ff__plot" role="img" aria-label={t('fourier.spectrumCaption')} />
          <figcaption class="ff__caption">{t('fourier.spectrumCaption')} <span class="evidence" data-e="measured">{t('common.measured')}</span></figcaption></figure>
      </div>

      {built && <p class="stamp" role="status">{t('fourier.built', { shape: t(`fourier.shapes.${built.sh}`).toLowerCase(), err: formatFixed(built.err * 100, 1, locale) })}</p>}
      <div class="explain">
        <p>{t('fourier.explore')}</p>
        {atLeast(depth, 'understand') && <p>{t('fourier.understand')}</p>}
        {atLeast(depth, 'investigate') && <p>{t('fourier.investigate')}</p>}
      </div>

      {atLeast(depth, 'investigate') && (
        <div class="panel ff__coefficients">
          <div class="section-row"><h3 id="ff-coefficients">{t('fourier.coefTable')}</h3><button type="button" class="btn btn--small" onClick={exportJson}>{t('fourier.export')}</button></div>
          <div class="table-wrap table-wrap--scroll" role="region" tabIndex={0} aria-labelledby="ff-coefficients">
            <table class="data">
              <thead><tr><th scope="col">{t('fourier.colN')}</th><th scope="col">{t('fourier.colFreq')}</th><th scope="col">{t('fourier.colAmp')}</th><th scope="col">{t('fourier.colPhase')}</th><th scope="col">{t('fourier.colRe')}</th><th scope="col">{t('fourier.colIm')}</th></tr></thead>
              <tbody>{coefRows.map((r) => (
                <tr><td>{r.n}</td><td>{formatNumber(r.f, locale)}</td><td>{formatFixed(r.a, 5, locale)}</td><td>{formatFixed(r.ph, 4, locale)}</td><td>{formatFixed(r.re, 5, locale)}</td><td>{formatFixed(r.im, 5, locale)}</td></tr>
              ))}{coefRows.length === 0 && <tr><td colSpan={6}>{t('fourier.silentTerms')}</td></tr>}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
