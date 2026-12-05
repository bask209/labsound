/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../contracts';
import { translate } from '../lib/i18n';
import { seriesCoefficients, synthesize } from '../lib/dsp/fourier';
import { playLoop, normalizePeak, type LoopHandle } from '../lib/state/synth';

const F0 = 110;
const SR = 48000;
const POP = ['#FFE14D', '#FF3D8B', '#14E0B0', '#FF7A1A', '#38A8FF', '#C9B6FF'];

/**
 * Hero instrument: a square wave rebuilt live from odd harmonics (exact
 * coefficients 4/(πn)). Top: the summed waveform. Bottom: the "harmonic
 * skyline" — one bar per harmonic, height = its true amplitude.
 */
export default function HeroWave({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [h, setH] = useState(13);
  const [view, setView] = useState<'wave' | 'samples' | 'spectrum'>('wave');
  const target = useRef({ wave: 1, samples: 0, spectrum: 0 });
  const mixRef = useRef({ wave: 1, samples: 0, spectrum: 0 });
  const SPP = 16; // samples per period shown in the Samples view
  const [playing, setPlaying] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const loop = useRef<LoopHandle | null>(null);
  const odd = Math.ceil(h / 2);

  useEffect(() => {
    const c = canvas.current!;
    let raf = 0, phase = 0, last = performance.now();
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const draw = (dt = 1) => {
      // ease the view weights toward the target (instant under reduced motion)
      const mx = mixRef.current, tg = target.current, k = reduce ? 1 : Math.min(1, dt * 7);
      (['wave', 'samples', 'spectrum'] as const).forEach((key) => { mx[key] += (tg[key] - mx[key]) * k; });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = c.clientWidth, ht = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(ht * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(ht * dpr); }
      const g = c.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, ht);
      const ps = seriesCoefficients('square', h);
      const specGrow = mx.spectrum;
      const waveH = ht * (0.62 - 0.3 * specGrow), mid = waveH / 2 + 6, scale = waveH * 0.36;
      const waveAlpha = Math.max(0.12, 1 - 0.75 * specGrow) * (1 - 0.55 * mx.samples);
      const cycles = w < 640 ? 1.5 : 2.5;
      // ghost partials
      g.lineWidth = 1.2;
      ps.forEach((p, i) => {
        g.globalAlpha = mx.wave * (1 - specGrow);
        g.strokeStyle = POP[i % POP.length] + '66';
        g.beginPath();
        for (let x = 0; x <= w; x += 2) g.lineTo(x, mid - p.amp * Math.sin(2 * Math.PI * p.n * ((x / w) * cycles + phase) + p.phase) * scale);
        g.stroke();
      });
      g.globalAlpha = waveAlpha;
      // the sum
      g.strokeStyle = '#FFFFFF'; g.lineWidth = Math.max(3, w / 320); g.lineJoin = 'round'; g.lineCap = 'round';
      g.shadowColor = 'rgba(255,255,255,.45)'; g.shadowBlur = 14;
      g.beginPath();
      for (let x = 0; x <= w; x++) {
        const tt = (x / w) * cycles + phase;
        let y = 0; for (const p of ps) y += p.amp * Math.sin(2 * Math.PI * p.n * tt + p.phase);
        g.lineTo(x, mid - y * scale);
      }
      g.stroke(); g.shadowBlur = 0;
      // sample points (lollipops) at SPP per period of the fundamental
      if (mx.samples > 0.01) {
        g.globalAlpha = mx.samples;
        const nPts = Math.round(cycles * SPP);
        for (let j = 0; j <= nPts; j++) {
          const tt = j / SPP, x = (tt / cycles) * w;
          let y = 0; for (const p of ps) y += p.amp * Math.sin(2 * Math.PI * p.n * (tt + phase) + p.phase);
          const py = mid - y * scale;
          g.strokeStyle = '#FFE14D'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, mid); g.lineTo(x, py); g.stroke();
          g.fillStyle = '#FFE14D'; g.beginPath(); g.arc(x, py, Math.max(3.5, w / 260), 0, Math.PI * 2); g.fill();
        }
      }
      g.globalAlpha = 1;
      // harmonic skyline: bar k at harmonic n = 2k-1, height ∝ 4/(πn)
      const base = ht - 4, maxBar = (ht - waveH - 18), maxN = 49, slots = (maxN + 1) / 2;
      const bw = Math.min(28, (w - 8) / slots - 6);
      const gap = (w - slots * bw) / (slots + 1);
      for (let k = 0; k < slots; k++) {
        const n = 2 * k + 1, x = gap + k * (bw + gap);
        const on = n <= h, amp = 4 / (Math.PI * n);
        // sqrt scale keeps high harmonics visible; label states the true law 4/(πn)
        const bh = Math.max(6, Math.sqrt(amp / (4 / Math.PI)) * maxBar);
        const r = Math.min(bw / 2, 10);
        g.beginPath(); g.roundRect(x, base - bh, bw, bh, [r, r, 3, 3]);
        if (on) { g.fillStyle = POP[k % POP.length]; g.fill(); }
        else { g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 1.5; g.setLineDash([3, 4]); g.stroke(); g.setLineDash([]); }
      }
    };
    const frame = (now: number) => { const dt = (now - last) / 1000; phase = (phase + dt * 0.08 * (1 - 0.8 * mixRef.current.samples)) % 1; last = now; draw(dt); raf = requestAnimationFrame(frame); };
    redraw.current = () => { if (reduce) draw(); };
    if (reduce) draw(); else raf = requestAnimationFrame(frame);
    const ro = new ResizeObserver(() => reduce && draw()); ro.observe(c);
    const vis = () => { if (document.hidden) cancelAnimationFrame(raf); else if (!reduce) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    document.addEventListener('visibilitychange', vis);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', vis); };
  }, [h]);

  const redraw = useRef<() => void>(() => {});
  const pick = (v: 'wave' | 'samples' | 'spectrum') => { setView(v); target.current = { wave: v === 'wave' ? 1 : 0, samples: v === 'samples' ? 1 : 0, spectrum: v === 'spectrum' ? 1 : 0 }; redraw.current(); };

  const signal = (H: number) => normalizePeak(synthesize(seriesCoefficients('square', H), F0, SR, SR), 0.9);
  useEffect(() => { loop.current?.update(signal(h)); }, [h]);
  useEffect(() => () => loop.current?.stop(), []);
  const toggle = async () => {
    if (loop.current) { loop.current.stop(); return; }
    try {
      const hd = await playLoop('hero-wave', signal(h), SR, -26) as LoopHandle & { onstop?: () => void };
      hd.onstop = () => { loop.current = null; setPlaying(false); };
      loop.current = hd; setPlaying(true);
    } catch { setPlaying(false); }
  };

  return (
    <figure class="hero-inst">
      <div class="seg hero-inst__views" role="group" aria-label={t('home.heroViews')}>
        {(['wave', 'samples', 'spectrum'] as const).map((v) => (
          <button type="button" aria-pressed={view === v} onClick={() => pick(v)}>{t(v === 'wave' ? 'home.heroWave' : v === 'samples' ? 'home.heroSamples' : 'home.heroSpectrum')}</button>
        ))}
      </div>
      <canvas ref={canvas} class="hero-inst__canvas" role="img" aria-label={t('home.heroAria', { count: odd })} />
      <div class="hero-inst__bar">
        <label class="hero-inst__label" for="hero-h">{t('home.heroLabel')}</label>
        <input id="hero-h" type="range" min={1} max={49} step={2} value={h}
          onInput={(e) => setH(Number((e.target as HTMLInputElement).value))}
          aria-valuetext={t('home.heroAria', { count: odd })} />
        <output for="hero-h" class="hero-inst__count">{odd}</output>
        <button type="button" class="btn btn--lemon" aria-pressed={playing} onClick={toggle}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">{playing ? <rect x="3" y="3" width="10" height="10" rx="2" fill="currentColor" /> : <path d="M4 2.5v11l9-5.5z" fill="currentColor" />}</svg>
          {playing ? t('common.stop') : t('home.heroListen')}
        </button>
      </div>
      <figcaption aria-live="polite">{view === 'samples' ? t('home.heroSamplesNote', { count: SPP }) : view === 'spectrum' ? t('home.heroSpectrumNote') : t('home.heroCaption', { count: odd })}</figcaption>
    </figure>
  );
}
