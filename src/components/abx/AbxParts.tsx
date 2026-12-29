/** @jsxImportSource preact */
/**
 * Presentational pieces of the formal ABX test: stepper, trial timeline, guessing
 * distribution chart and refusal help. None of them can see the hidden assignment.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Locale } from '../../contracts';
import { formatFixed } from '../../lib/i18n';
import { guessDistribution, criticalScore } from './abx-ui';

type T = (k: string, p?: Record<string, string | number>) => string;

export function Stepper({ t, current }: { t: T; current: 0 | 1 | 2 | 3 }) {
  const steps = ['abx.stepChoose', 'abx.stepCheck', 'abx.stepListen'];
  return (
    <ol class="abx-steps" aria-label={t('abx.stepsLabel')}>
      {steps.map((k, i) => (
        <li class={i < current ? 'is-done' : i === current ? 'is-now' : ''} aria-current={i === current ? 'step' : undefined}>
          <span class="abx-steps__n" aria-hidden="true">{i < current ? '✓' : i + 1}</span>
          <span class="abx-steps__label">{t(k)}</span>
          {i < current && <span class="visually-hidden">{t('abx.stepDone')}</span>}
        </li>
      ))}
    </ol>
  );
}

export const Key = ({ children }: { children: ComponentChildren }) => <kbd class="abx-key" aria-hidden="true">{children}</kbd>;

export interface PosSample { frames: number; at: number; playing: boolean; rate: number }

/**
 * Neutral timeline (no waveform: nothing about A, B or X is drawn). A draggable playhead seeks; two
 * handles set an optional loop region applied identically to every slot. All three are keyboard sliders.
 */
export function Timeline({ t, locale, total, rate, pos, loop, loopOn, onSeek, onLoop, onLoopToggle, disabled }: {
  t: T; locale: Locale; total: number; rate: number; pos: { current: PosSample };
  loop: [number, number]; loopOn: boolean; disabled: boolean;
  onSeek: (frame: number) => void; onLoop: (r: [number, number]) => void; onLoopToggle: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const timeOut = useRef<HTMLSpanElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const drag = useRef<null | 'head' | 'start' | 'end'>(null);
  const preview = useRef<number | null>(null);
  const minLen = Math.round(rate * 0.25);
  const sec = (f: number) => formatFixed(f / rate, 1, locale);

  // 60 fps playhead: interpolate between the worklet's ~30 Hz reports.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const p = pos.current;
      let f = preview.current ?? p.frames;
      if (preview.current === null && p.playing) {
        f = p.frames + ((performance.now() - p.at) / 1000) * p.rate;
        if (loopOn && f >= loop[1]) f = loop[0] + ((f - loop[0]) % Math.max(1, loop[1] - loop[0]));
        f = Math.min(f, total);
      }
      const frac = total ? Math.max(0, Math.min(1, f / total)) : 0;
      root.current?.style.setProperty('--abx-p', String(frac));
      if (timeOut.current) timeOut.current.textContent = `${sec(f)} / ${sec(total)} s`;
      head.current?.setAttribute('aria-valuenow', String(Math.round(f)));
      head.current?.setAttribute('aria-valuetext', `${sec(f)} s`);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [total, rate, loopOn, loop[0], loop[1]]);

  useEffect(() => {
    root.current?.style.setProperty('--abx-ls', String(total ? loop[0] / total : 0));
    root.current?.style.setProperty('--abx-le', String(total ? loop[1] / total : 1));
  }, [loop[0], loop[1], total]);

  const frameAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * total);
  };
  const setRegion = (which: 'start' | 'end', f: number) => {
    if (which === 'start') onLoop([Math.max(0, Math.min(f, loop[1] - minLen)), loop[1]]);
    else onLoop([loop[0], Math.min(total, Math.max(f, loop[0] + minLen))]);
  };
  const down = (which: 'head' | 'start' | 'end') => (e: PointerEvent) => {
    if (disabled) return;
    e.preventDefault(); e.stopPropagation();
    drag.current = which;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    if (which === 'head') preview.current = frameAt(e.clientX);
  };
  const move = (e: PointerEvent) => {
    const which = drag.current;
    if (!which) return;
    const f = frameAt(e.clientX);
    if (which === 'head') preview.current = f; else setRegion(which, f);
  };
  const up = () => {
    if (drag.current === 'head' && preview.current !== null) onSeek(preview.current);
    drag.current = null; preview.current = null;
  };
  const trackDown = (e: PointerEvent) => {
    if (disabled) return;
    drag.current = 'head'; preview.current = frameAt(e.clientX);
    track.current?.setPointerCapture?.(e.pointerId);
  };
  const keys = (which: 'head' | 'start' | 'end') => (e: KeyboardEvent) => {
    if (disabled) return;
    const step = Math.round(rate * (e.shiftKey ? 1 : 0.1));
    const cur = which === 'head' ? Math.round(pos.current.frames) : which === 'start' ? loop[0] : loop[1];
    let f: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') f = cur + step;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') f = cur - step;
    else if (e.key === 'PageUp') f = cur + rate;
    else if (e.key === 'PageDown') f = cur - rate;
    else if (e.key === 'Home') f = 0;
    else if (e.key === 'End') f = total;
    if (f === null) return;
    e.preventDefault();
    f = Math.max(0, Math.min(total, f));
    if (which === 'head') onSeek(f); else setRegion(which, f);
  };

  return (
    <div class={`abx-tl${loopOn ? ' is-looping' : ''}${disabled ? ' is-disabled' : ''}`} ref={root}>
      <div class="abx-tl__track" ref={track} onPointerDown={trackDown} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div class="abx-tl__rail" aria-hidden="true"><div class="abx-tl__fill" /></div>
        <div class="abx-tl__region" aria-hidden="true" />
        <div class="abx-tl__handle abx-tl__handle--start" role="slider" tabIndex={disabled ? -1 : 0} aria-label={t('abx.loopStart')}
          aria-valuemin={0} aria-valuemax={total} aria-valuenow={loop[0]} aria-valuetext={`${sec(loop[0])} s`} aria-disabled={disabled}
          onPointerDown={down('start')} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys('start')} />
        <div class="abx-tl__handle abx-tl__handle--end" role="slider" tabIndex={disabled ? -1 : 0} aria-label={t('abx.loopEnd')}
          aria-valuemin={0} aria-valuemax={total} aria-valuenow={loop[1]} aria-valuetext={`${sec(loop[1])} s`} aria-disabled={disabled}
          onPointerDown={down('end')} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys('end')} />
        <div class="abx-tl__head" ref={head} role="slider" tabIndex={disabled ? -1 : 0} aria-label={t('abx.position')}
          aria-valuemin={0} aria-valuemax={total} aria-disabled={disabled}
          onPointerDown={down('head')} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys('head')} />
      </div>
      <div class="abx-tl__row">
        <span class="abx-tl__time small" ref={timeOut} aria-hidden="true" />
        <button type="button" class="btn btn--small abx-tl__loop" aria-pressed={loopOn} onClick={onLoopToggle} disabled={disabled}>
          {loopOn ? t('abx.loopOnLabel', { a: sec(loop[0]), b: sec(loop[1]) }) : t('abx.loopOffLabel')}
        </button>
      </div>
    </div>
  );
}

/** Where a score falls among the outcomes of pure guessing (exact binomial, p = 0.5). */
export function GuessChart({ t, locale, n, k }: { t: T; locale: Locale; n: number; k: number }) {
  const fig = useRef<HTMLElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = fig.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pmf = guessDistribution(n);
  const crit = criticalScore(n);
  const max = Math.max(...pmf);
  const H = W < 480 ? 190 : 220, padL = 8, padR = 8, top = 34, base = H - 40;
  const bw = (W - padL - padR) / (n + 1);
  const x = (i: number) => padL + i * bw;
  const capId = `abx-chart-cap-${n}-${k}`;
  const ticks = [...new Set([0, Math.round(n / 2), n, crit <= n ? crit : -1, k])].filter((v) => v >= 0).sort((a, b) => a - b);
  // The label clears every bar it hangs over, not only its own.
  const under = Math.max(...pmf.filter((_, i) => Math.abs(i - k) * bw < 30 + bw / 2));
  return (
    <figure class="abx-chart" ref={fig}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={capId} preserveAspectRatio="xMidYMid meet">
        {crit <= n && (
          <g class="abx-chart__zone">
            <rect x={x(crit)} y={top - 22} width={W - padR - x(crit)} height={base - top + 22} rx="10" />
            <text x={W - padR - 8} y={top - 6} text-anchor="end">{t('abx.chartZone')}</text>
          </g>
        )}
        {pmf.map((v, i) => {
          const h = max ? (v / max) * (base - top) : 0;
          return <rect class={`abx-chart__bar${i === k ? ' is-you' : ''}${i >= crit ? ' is-zone' : ''}`}
            x={x(i) + bw * 0.12} y={base - h} width={bw * 0.76} height={Math.max(h, 1.5)} rx={Math.min(4, bw * 0.2)} />;
        })}
        <line class="abx-chart__axis" x1={padL} x2={W - padR} y1={base + 0.5} y2={base + 0.5} />
        {ticks.map((i) => <text class={`abx-chart__tick${i === k ? ' is-you' : ''}`} x={x(i) + bw / 2} y={base + 20} text-anchor="middle">{i}</text>)}
        <text class="abx-chart__you" x={Math.min(W - 36, Math.max(36, x(k) + bw / 2))} y={base - (max ? (under / max) * (base - top) : 0) - 8} text-anchor="middle">{t('abx.chartYou', { k })}</text>
      </svg>
      <figcaption id={capId} class="small">{t('abx.chartCaption', { n, k })}</figcaption>
    </figure>
  );
}

const FIX: Record<string, string> = {
  E_LEVEL_MISMATCH: 'abx.fixLevel', E_POLARITY_INVERTED: 'abx.fixPolarity',
  E_ABX_CHANNEL_SWAP: 'abx.fixChannelSwap',
  E_ALIGNMENT_UNCERTAIN: 'abx.fixAlignment', E_LOUDNESS_UNDEFINED: 'abx.fixLoudness',
};
export const isRefusal = (code: string | null) => !!code && code in FIX;

/** A refusal keeps its exact message (role=alert) and adds what to do next. */
export function RefusalHelp({ t, code, onLibrary }: { t: T; code: string; onLibrary?: () => void }) {
  return (
    <div class="abx-refusal">
      <p class="abx-refusal__title">{t('abx.refusalTitle')}</p>
      <p class="error" role="alert">{t(`errors.${code}`)}</p>
      <p class="abx-refusal__fix"><strong>{t('abx.refusalNext')}</strong> {t(FIX[code])}</p>
      <p class="small abx-refusal__why">{t('abx.refusalWhy')}</p>
      {onLibrary && <button type="button" class="btn btn--small" onClick={onLibrary}>{t('abx.useLibrary')}</button>}
    </div>
  );
}
