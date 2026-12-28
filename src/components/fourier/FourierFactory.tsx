/** @jsxImportSource preact */
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, dict, formatFixed, formatNumber } from '../../lib/i18n';
import { seriesCoefficients, synthesize } from '../../lib/dsp/fourier';
import { normalizePeak } from '../../lib/state/synth';
import { SpatialToggle, SpatialView, useSpatialView } from '../spatial/SpatialView';
import { useRoomLoop } from '../spatial/useRoomLoop';
import { useDepth, atLeast, usePersisted, prefersReducedMotion, downloadText } from '../../lib/state/depth';
import { Formula, Rich } from '../math/Rich';
import { createClock } from './clock';
import { observeVisibility } from './visibleAnimation';
import { wrapPhase, type Harmonic } from './helixMath';
import type { HelixState } from './helixScene';
import { PhasorStage, MAX_AMP } from './PhasorStage';
import { SpectrumPlot, WavePlot } from './FourierPlots';

import { stampRoom } from '../../lib/engagement/progress';
import RoomOpening, { RoomPlayButton } from '../waves/RoomOpening';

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
const SPEEDS = [0.05, 0.1, 0.25, 0.5, 1];

export const SERIES_TEX = (locale: Locale) =>
  `x(t) = \\sum_{n=1}^{H} a_n \\${locale === 'es' ? 'operatorname{sen}' : 'sin'}(2\\pi n f_0 t + \\varphi_n)`;
const COMPLEX_TEX = 'x(t) = \\sum_{n=-H}^{H} c_n\\, e^{i 2\\pi n f_0 t}, \\quad c_{\\pm n} = \\frac{a_n}{2}\\, e^{\\pm i(\\varphi_n - \\pi/2)}';

export default function FourierFactory({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [depth] = useDepth();
  const understand = atLeast(depth, 'understand');
  const investigate = atLeast(depth, 'investigate');
  const [mix, setMix] = usePersisted<MixState>('fourier.mix', INITIAL);
  const clock = useMemo(() => createClock({ visible: false }), []);
  const room = useRef<HTMLDivElement>(null);
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(2);
  const spatial = useSpatialView(locale);
  const { mode, setMode } = spatial;
  const [selection, setSelection] = useState<number>();
  const [hover, setHover] = useState<number>();
  const labels = dict(locale).spatial;
  const [edited, setEdited] = useState(false);
  const [heardEdit, setHeardEdit] = useState(false);

  const partials = useMemo(() => mix.amps.map((a, i) => ({ n: i + 1, amp: a, phase: mix.phases[i] })).filter((p) => p.amp > 1e-6), [mix]);
  const focus = hover ?? selection;

  // Motion: reduced-motion users start paused and press Play; everyone else starts moving.
  useEffect(() => {
    const off = clock.subscribe(() => setRunning((r) => (r === clock.running ? r : clock.running)));
    if (!prefersReducedMotion()) clock.play();
    setRunning(clock.running);
    // Turning on "reduce motion" while the page is open stops the motion at once (Play still works).
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const onPref = () => { if (mq.matches) clock.pause(); };
    mq.addEventListener('change', onPref);
    return () => { off(); mq.removeEventListener('change', onPref); clock.dispose(); };
  }, [clock]);
  useEffect(() => {
    if (!room.current) return;
    return observeVisibility(room.current.querySelectorAll('.ff__plot--scrub, .ff__phasors'), clock.setVisible);
  }, [clock]);
  useEffect(() => { clock.speed = SPEEDS[speed]; }, [speed, clock]);
  const toggleMotion = () => (clock.running ? clock.pause() : clock.play());

  const audioSignal = useCallback(() => {
    const audible = partials.filter((p) => p.n * mix.f0 < Math.min(AUDIBLE_LIMIT, SR / 2));
    // The integer-Hz fundamental completes an integer number of periods in a one-second buffer.
    const pcm = Float32Array.from(normalizePeak(synthesize(audible, mix.f0, SR, SR), 0.9));
    return { sourceId: 'fourier-mix', sampleRate: SR, channels: 2, frames: pcm.length, float: [pcm, pcm], bitsPerSample: null };
  }, [partials, mix.f0]);
  const { playing, busy, error, toggle, stop, positions } = useRoomLoop('fourier-mix', audioSignal, -6);
  useEffect(() => {
    if (playing && edited && !heardEdit && partials.some((p) => p.n * mix.f0 < AUDIBLE_LIMIT)) {
      setHeardEdit(true);
      stampRoom('exhibit.fourier');
    }
  }, [playing, edited, heardEdit, partials, mix.f0]);

  // The 3D scene reads live state through a ref, so editing never rebuilds the WebGL scene.
  const helixState = useRef<HelixState>({ partials, focus, selected: selection });
  helixState.current = { partials, focus, selected: selection };
  const helixListeners = useRef(new Set<() => void>());
  useEffect(() => { for (const fn of helixListeners.current) fn(); }, [partials, focus, selection]);
  const sceneText = useRef({ time: labels.time, real: labels.real, imaginary: labels.imaginary, wave: t('fourier.waveTitle') });
  const loadHelix = useCallback(async (host: HTMLElement) => {
    const { makeHelix } = await import('./helixScene');
    return makeHelix(host, () => helixState.current, clock, positions, sceneText.current, setSelection, (fn) => {
      helixListeners.current.add(fn);
      return () => { helixListeners.current.delete(fn); };
    });
  }, [clock, positions]);

  /* ---------- Edits ---------- */
  const choose = (shape: Shape) => {
    if (shape === 'custom') { setMix({ ...mix, shape }); return; }
    if (shape !== mix.shape) setEdited(true);
    setMix({ ...mix, shape, ...preset(shape, mix.count) });
  };
  const setCount = (count: number) => {
    if (count !== mix.count && mix.shape !== 'custom' && mix.shape !== 'sine') setEdited(true);
    setMix(mix.shape === 'custom' || mix.shape === 'sine' ? { ...mix, count } : { ...mix, count, ...preset(mix.shape, count) });
  };
  const setAmp = (i: number, value: number) => {
    const amp = Math.min(MAX_AMP, Math.max(0, value));
    if (amp === mix.amps[i]) return;
    setEdited(true);
    setMix((m) => { const amps = [...m.amps]; amps[i] = amp; return { ...m, amps, shape: 'custom' }; });
  };
  const setPhase = (i: number, v: number) => editPhasor(i + 1, mix.amps[i], wrapPhase(v));
  const editPhasor = (n: number, amp: number, phase: number) => {
    if (amp === mix.amps[n - 1] && phase === mix.phases[n - 1]) return;
    setEdited(true);
    setMix((m) => {
      const amps = [...m.amps], phases = [...m.phases];
      amps[n - 1] = amp; phases[n - 1] = phase;
      return { ...m, amps, phases, shape: 'custom' };
    });
  };
  const reset = () => { stop(); setEdited(false); setMix(INITIAL); setSelection(undefined); clock.set(0); };

  /** Shared keyboard model for the stage and the spectrum. */
  const keyEdit = (e: KeyboardEvent, allowPhase: boolean) => {
    const list = allowPhase ? partials.map((p) => p.n) : Array.from({ length: MAX_H }, (_, i) => i + 1);
    const cur = selection ?? list[0];
    const at = Math.max(0, list.indexOf(cur ?? 1));
    let handled = true;
    if (e.key === 'ArrowRight') setSelection(list[Math.min(list.length - 1, at + 1)]);
    else if (e.key === 'ArrowLeft') setSelection(list[Math.max(0, at - 1)]);
    else if (cur && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { setSelection(cur); setAmp(cur - 1, mix.amps[cur - 1] + (e.key === 'ArrowUp' ? 0.02 : -0.02)); }
    else if (allowPhase && cur && (e.key === '[' || e.key === ']')) { setSelection(cur); setPhase(cur - 1, mix.phases[cur - 1] + (e.key === ']' ? Math.PI / 12 : -Math.PI / 12)); }
    else if (allowPhase && e.key === ' ') toggleMotion();
    else handled = false;
    if (handled) e.preventDefault();
  };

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
  const shown = Math.max(mix.count, partials.at(-1)?.n ?? 1, selection ?? 1);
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

  /* ---------- Readouts ---------- */
  const fp = partials.find((p) => p.n === focus);
  const fRow = coefRows.find((r) => r.n === focus);
  const readout = !fp ? t('fourier.ui.hintIdle')
    : !understand ? (fp.n === 1 ? t('fourier.ui.focusExploreOne') : t('fourier.ui.focusExplore', { n: fp.n }))
    : t('fourier.ui.focusUnderstand', { n: fp.n, hz: formatNumber(fp.n * mix.f0, locale), amp: formatFixed(fp.amp, 3, locale) })
      + (investigate && fRow ? ` · ${t('fourier.ui.focusInvestigate', { phase: formatFixed(fp.phase, 3, locale), re: formatFixed(fRow.re, 4, locale), im: formatFixed(fRow.im, 4, locale) })}` : '');
  const turnSeconds = 1 / SPEEDS[speed];
  const highest = partials.length ? partials[partials.length - 1].n * mix.f0 : 0;
  const plotLabels = {
    time: t('fourier.axisTime'), amp: t('fourier.axisAmp'), harm: t('fourier.axisHarm'),
    waveAria: t('fourier.ui.waveAria'), specAria: t('fourier.ui.specAria'), stemTag: '',
  };
  const stageLabels = useMemo(() => ({
    aria: t('fourier.ui.stageAria'), harmonicTag: t('fourier.ui.tag'),
    ticks: [t('fourier.ui.now'), t('fourier.ui.ago', { count: 1 }), t('fourier.ui.ago', { count: 2 })],
  }), [locale]);

  return (
    <div class="ff" ref={room}>
      <RoomOpening locale={locale} question={t('engRoomsA.fQuestion')} correct="change"
        options={[{ id: 'change', label: t('engRoomsA.fChange') }, { id: 'same', label: t('engRoomsA.fSame') }]}
        reveal={heardEdit ? t('engRoomsA.fReveal', { count: formatNumber(partials.length, locale) }) : undefined}
        action={<>
          <RoomPlayButton play={t('fourier.listen')} stop={t('common.stop')} disabled={busy} playing={playing} onClick={toggle} />
          <button type="button" class="btn ff__extra" onClick={() => setAmp(1, mix.amps[1] > 0 ? 0 : 0.65)}>
            {t(mix.amps[1] > 0 ? 'engRoomsA.fUndo' : 'engRoomsA.fEdit')}
          </button>
        </>}>
        <WavePlot partials={partials} clock={clock} focus={focus} labels={plotLabels} showCursor />
      </RoomOpening>
      {error && <p role="alert">{t('errors.E_NO_AUDIO_CONTEXT')}</p>}
      <p class="small note note--safety">{t('fourier.listenNote')}</p>
      <div class="ff__stage">
        <figure class="ff__phasors panel room-key-scope">
          <figcaption class="ff__figtitle">
            <h3>{t('fourier.phasorsTitle')}</h3>
            <SpatialToggle locale={locale} mode={mode} setMode={setMode} />
          </figcaption>
          {mode === '3d' && <p class="small">{labels.fourierIntro}</p>}
          {spatial.mountScene && <SpatialView locale={locale} label={labels.fourierTitle} load={loadHelix}
              presets={[labels.fourierQuarter, labels.fourierSide, labels.fourierEnd]}
              hidden={mode === '2d'} onFallback={spatial.onFallback} onContextChange={spatial.onContextChange}
              readout={selection && partials.some((p) => p.n === selection) ? t('spatial.fourierReadout', {
                n: selection, hz: formatFixed(selection * mix.f0, 0, locale),
                amp: formatFixed(mix.amps[selection - 1], 5, locale), phase: formatFixed(mix.phases[selection - 1], 4, locale),
                period: formatFixed(1000 / (selection * mix.f0), 3, locale),
              }) : ''} />}
          {mode === '2d' && <>
            {spatial.notice && <p role="status">{spatial.notice}</p>}
            <p class="small ff__drag-hint">{t('fourier.ui.dragDots')}</p>
            <PhasorStage partials={partials} f0={mix.f0} clock={clock} hover={hover} selected={selection}
              showLabels={understand} labels={stageLabels} formatHz={(hz) => formatNumber(hz, locale)}
              setHover={setHover} select={setSelection} onEdit={editPhasor} onKey={(e) => keyEdit(e, true)} />
            <p id="ff-stage-keys" class="small room-key-hint">{t('fourier.ui.stageKeys')}</p>
          </>}
          <div class="ff__transport">
            <button type="button" class="btn btn--small ff__play" aria-pressed={running} onClick={toggleMotion}>
              <span class="ff__play-icon" aria-hidden="true" data-state={running ? 'pause' : 'play'} />
              {running ? t('fourier.pauseMotion') : t('fourier.ui.playMotion')}
            </button>
            {understand && <label class="ff__speed">
              <span>{t('fourier.ui.speed')}</span>
              <span class="room-range"><input type="range" min={0} max={SPEEDS.length - 1} step={1} value={speed}
                aria-valuetext={t('fourier.ui.speedValue', { value: formatNumber(SPEEDS[speed], locale) })}
                onInput={(e) => setSpeed(+(e.target as HTMLInputElement).value)} /><output aria-live="off">{t('fourier.ui.speedValue', { value: formatNumber(SPEEDS[speed], locale) })}</output></span>
            </label>}
          </div>
          {mode === '2d' && <p class="ff__readout" aria-live="polite" data-focus={fp ? fp.n : undefined}>{readout}</p>}
          {understand && <p class="ff__caption">{t('fourier.ui.slowMo', {
            sec: formatNumber(turnSeconds, locale), hz: formatNumber(mix.f0, locale),
            factor: formatNumber(Math.round(mix.f0 * turnSeconds), locale),
          })}</p>}
          {!understand && <p class="ff__caption">{t('fourier.phasorsCaption')}</p>}
          {investigate && <details class="spatial__data"><summary>{labels.fourierTable}</summary>
            <label class="field">{labels.fourierSelect}
              <select value={selection ?? ''} onChange={(e) => setSelection(Number(e.currentTarget.value) || undefined)}>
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
          </details>}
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
          {mix.shape !== 'sine' && (
            <div class="field">
              <label for="ff-count">{t('fourier.count')}</label>
              <div class="room-range"><input id="ff-count" type="range" min={mix.shape === 'custom' ? partials.at(-1)?.n ?? 1 : 1} max={MAX_H} value={mix.shape === 'custom' ? shown : mix.count} onInput={(e) => setCount(+(e.target as HTMLInputElement).value)} /><output aria-live="off" for="ff-count">{mix.count}</output></div>
            </div>
          )}
          <div class="ff__faders">
            {Array.from({ length: Math.min(shown, MAX_H) }, (_, i) => (
              <div class={`ff__fader${selection === i + 1 ? ' spatial__selection' : ''}${hover === i + 1 ? ' ff__fader--hot' : ''}`}
                onPointerEnter={() => setHover(i + 1)} onPointerLeave={() => setHover(undefined)}>
                <input type="range" min={0} max={MAX_AMP} step={0.005} value={mix.amps[i]} aria-label={t('fourier.harmonicAmp', { n: i + 1 })}
                  aria-valuetext={formatFixed(mix.amps[i], 3, locale)} onInput={(e) => setAmp(i, +(e.target as HTMLInputElement).value)}
                  onFocus={() => setSelection(i + 1)} />
                <span aria-hidden="true">{i + 1}</span>
              </div>
            ))}
          </div>
          {understand && (
            <details class="ff__phases" open={investigate}>
              <summary>{t('fourier.colPhase')}</summary>
              <div class="ff__phase-grid">
                {partials.slice(0, investigate ? MAX_H : 12).map((p) => (
                  <label onPointerEnter={() => setHover(p.n)} onPointerLeave={() => setHover(undefined)}>
                    <span>{t('fourier.harmonicN', { n: p.n })}</span>
                    <span class="room-range"><input type="range" min={-Math.PI} max={Math.PI} step={Math.PI / 36} value={p.phase} aria-label={t('fourier.harmonicPhase', { n: p.n })}
                      aria-valuetext={`${formatFixed(p.phase, 3, locale)} rad`} onInput={(e) => setPhase(p.n - 1, +(e.target as HTMLInputElement).value)} />
                    <output aria-live="off">{formatFixed(p.phase, 2, locale)} rad</output></span>
                  </label>
                ))}
              </div>
            </details>
          )}
          <div class="ff__listen">
            <div class="field">
              <label for="ff-f0">{t('fourier.f0')}</label>
              <div class="room-range"><input id="ff-f0" type="range" min={55} max={880} step={1} value={mix.f0} onInput={(e) => setMix({ ...mix, f0: +(e.target as HTMLInputElement).value })} /><output aria-live="off" for="ff-f0">{formatNumber(mix.f0, locale)} Hz</output></div>
            </div>
            {understand && <p class="small ff__stats">{t('fourier.ui.stats', { count: partials.length, hz: formatNumber(highest, locale) })}</p>}
            <div class="cluster"><button type="button" class="btn" onClick={reset}>{t('common.reset')}</button></div>
          </div>
        </div>
      </div>

      <div class="ff__plots ff__plots--wide">
        <figure class="panel"><h3>{t('fourier.spectrumTitle')}</h3>
          <SpectrumPlot amps={mix.amps} maxH={MAX_H} focus={focus} selected={selection} labels={plotLabels} showValues={understand}
            formatTag={(n, a) => t('fourier.ui.stemTag', { n, amp: formatFixed(a, 3, locale) })}
            setHover={setHover} select={setSelection} setAmp={(n, a) => setAmp(n - 1, a)} onKey={(e) => keyEdit(e, false)} />
          <p id="ff-spec-keys" class="visually-hidden">{t('fourier.ui.specKeys')}</p>
          <figcaption class="ff__caption">{t('fourier.spectrumCaption')} <span class="evidence" data-e="measured">{t('common.measured')}</span></figcaption></figure>
      </div>

      {built && <p class="stamp" role="status">{t('fourier.built', { shape: t(`fourier.shapes.${built.sh}`).toLowerCase(), err: formatFixed(built.err * 100, 1, locale) })}</p>}
      <div class="explain ff__explain">
        <p>{t('fourier.explore')}</p>
        {understand && <div class="ff__depth" data-level="understand">
          <Formula tex={SERIES_TEX(locale)} caption={t('fourier.ui.formulaCaption')} />
          <Rich as="p" text={t('fourier.understand')} />
        </div>}
        {investigate && <div class="ff__depth" data-level="investigate">
          <Formula tex={COMPLEX_TEX} caption={t('fourier.ui.complexCaption')} />
          <Rich as="p" text={t('fourier.investigate')} />
        </div>}
      </div>

      {investigate && (
        <div class="panel ff__coefficients">
          <div class="section-row"><h3 id="ff-coefficients">{t('fourier.coefTable')}</h3><button type="button" class="btn btn--small" onClick={exportJson}>{t('fourier.export')}</button></div>
          <div class="table-wrap table-wrap--scroll" role="region" tabIndex={0} aria-labelledby="ff-coefficients">
            <table class="data">
              <thead><tr><th scope="col">{t('fourier.colN')}</th><th scope="col">{t('fourier.colFreq')}</th><th scope="col">{t('fourier.colAmp')}</th><th scope="col">{t('fourier.colPhase')}</th><th scope="col">{t('fourier.colRe')}</th><th scope="col">{t('fourier.colIm')}</th></tr></thead>
              <tbody>{coefRows.map((r) => (
                <tr class={r.n === focus ? 'ff__row--hot' : undefined} onPointerEnter={() => setHover(r.n)} onPointerLeave={() => setHover(undefined)}>
                  <td>{r.n}</td><td>{formatNumber(r.f, locale)}</td><td>{formatFixed(r.a, 5, locale)}</td><td>{formatFixed(r.ph, 4, locale)}</td><td>{formatFixed(r.re, 5, locale)}</td><td>{formatFixed(r.im, 5, locale)}</td></tr>
              ))}{coefRows.length === 0 && <tr><td colSpan={6}>{t('fourier.silentTerms')}</td></tr>}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
