/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../contracts';
import { translate } from '../lib/i18n';
import { describeFrequency } from '../lib/music/notes';
import { ease, peakOf, slotWeight, squareAmps } from '../lib/music/additive';
import { startAdditiveVoice, type AdditiveVoice } from '../lib/music/voice';

const F0 = 110;
const MAXN = 49;
const SLOTS = (MAXN + 1) / 2;
const POP = ['#FFE14D', '#FF3D8B', '#14E0B0', '#FF7A1A', '#38A8FF', '#C9B6FF'];
const TAU_H = 0.09; // s: harmonics fade in/out over ~¼ s, in sight and in sound

/** Square-wave recipe for `odd` odd harmonics, scaled so the waveform peaks at 0.9 (as before). */
const recipe = (odd: number) => { const a = squareAmps(odd, MAXN); const k = 0.9 / (peakOf(a, 512) || 1); return a.map((v) => v * k); };

/**
 * Hero instrument: a square wave rebuilt live from odd harmonics (exact
 * coefficients 4/(πn)). Top: the summed waveform. Bottom: the "harmonic
 * skyline" — one bar per harmonic, height = its true amplitude (square-root scale).
 * Drag along the canvas (or use the slider) to choose how many harmonics sound.
 * One persistent animation loop: the phase is integrated and the harmonic count
 * eases toward its target, so changes morph instead of jumping.
 */
export default function HeroWave({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [h, setH] = useState(13);
  const [view, setView] = useState<'wave' | 'samples' | 'spectrum'>('wave');
  const [dragging, setDragging] = useState(false);
  const target = useRef({ wave: 1, samples: 0, spectrum: 0 });
  const SPP = 16; // samples per period shown in the Samples view
  const [playing, setPlaying] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const voice = useRef<AdditiveVoice | null>(null);
  const odd = Math.ceil(h / 2);
  const oddRef = useRef(odd); oddRef.current = odd;
  /** Skyline geometry from the last frame, so a pointer x maps to the bar under it. */
  const layout = useRef({ gap: 0, bw: 1 });
  const kick = useRef<() => void>(() => {});

  useEffect(() => {
    const c = canvas.current!;
    const g = c.getContext('2d'); if (!g) return;
    let raf = 0, phase = 0, last = performance.now(), visible = true;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mx = { wave: 1, samples: 0, spectrum: 0 };
    let idle = false;
    let cnt = oddRef.current; // eased number of odd harmonics (continuous)
    const draw = (now: number) => {
      // The idle drift is slow: 30 pictures a second look the same and spare the battery. Changes still get every frame.
      if (idle && now - last < 30) { raf = requestAnimationFrame(draw); return; }
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      const tg = target.current, k = reduce ? 0 : 1;
      (['wave', 'samples', 'spectrum'] as const).forEach((key) => { mx[key] = ease(mx[key], tg[key], dt, 0.14 * k); });
      cnt = ease(cnt, oddRef.current, dt, TAU_H * k);
      if (!reduce) phase = (phase + dt * 0.08 * (1 - 0.8 * mx.samples)) % 1;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = c.clientWidth, ht = c.clientHeight;
      if (!w || !ht) { raf = requestAnimationFrame(draw); return; }
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(ht * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(ht * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, ht);
      // partials with their (continuous) weights; slots that are fully off are skipped
      const ps: { n: number; amp: number; wt: number }[] = [];
      for (let s = 1; s <= SLOTS; s++) { const wt = slotWeight(s, cnt); if (wt > 0.001) { const n = 2 * s - 1; ps.push({ n, amp: 4 / (Math.PI * n), wt }); } }
      const specGrow = mx.spectrum;
      const waveH = ht * (0.62 - 0.3 * specGrow), mid = waveH / 2 + 6, scale = waveH * 0.36;
      const waveAlpha = Math.max(0.12, 1 - 0.75 * specGrow) * (1 - 0.55 * mx.samples);
      const cycles = w < 640 ? 1.5 : 2.5;
      const step = 1;
      // ghost partials
      g.lineWidth = 1.2;
      ps.forEach((p, i) => {
        g.globalAlpha = mx.wave * (1 - specGrow) * p.wt;
        g.strokeStyle = POP[i % POP.length] + '66';
        g.beginPath();
        for (let x = 0; x <= w + step; x += step) g.lineTo(x, mid - p.amp * Math.sin(2 * Math.PI * p.n * ((x / w) * cycles + phase)) * scale);
        g.stroke();
      });
      g.globalAlpha = waveAlpha;
      // the sum
      g.strokeStyle = '#FFFFFF'; g.lineWidth = Math.max(3, w / 320); g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath();
      for (let x = 0; x <= w + step; x += step) {
        const tt = (x / w) * cycles + phase;
        let y = 0; for (const p of ps) y += p.wt * p.amp * Math.sin(2 * Math.PI * p.n * tt);
        g.lineTo(x, mid - y * scale);
      }
      // The glow is two wide, faint strokes: a blurred shadow costs far more on phones.
      const core = g.lineWidth, alpha = g.globalAlpha;
      g.globalAlpha = alpha * 0.1; g.lineWidth = core + 14; g.stroke();
      g.globalAlpha = alpha * 0.16; g.lineWidth = core + 7; g.stroke();
      g.globalAlpha = alpha; g.lineWidth = core; g.stroke();
      // sample points (lollipops) at SPP per period of the fundamental
      if (mx.samples > 0.01) {
        g.globalAlpha = mx.samples;
        const nPts = Math.round(cycles * SPP);
        for (let j = 0; j <= nPts; j++) {
          const tt = j / SPP, x = (tt / cycles) * w;
          let y = 0; for (const p of ps) y += p.wt * p.amp * Math.sin(2 * Math.PI * p.n * (tt + phase));
          const py = mid - y * scale;
          g.strokeStyle = '#FFE14D'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, mid); g.lineTo(x, py); g.stroke();
          g.fillStyle = '#FFE14D'; g.beginPath(); g.arc(x, py, Math.max(3.5, w / 260), 0, Math.PI * 2); g.fill();
        }
      }
      g.globalAlpha = 1;
      // harmonic skyline: bar k at harmonic n = 2k-1, height ∝ 4/(πn); bars fade between dashed (off) and filled (on)
      const base = ht - 4, maxBar = (ht - waveH - 18);
      const bw = Math.min(28, (w - 8) / SLOTS - 6);
      const gap = (w - SLOTS * bw) / (SLOTS + 1);
      layout.current = { gap, bw };
      for (let k = 0; k < SLOTS; k++) {
        const n = 2 * k + 1, x = gap + k * (bw + gap);
        const wt = slotWeight(k + 1, cnt), amp = 4 / (Math.PI * n);
        // sqrt scale keeps high harmonics visible; label states the true law 4/(πn)
        const bh = Math.max(6, Math.sqrt(amp / (4 / Math.PI)) * maxBar);
        const grow = 0.55 + 0.45 * wt;
        const r = Math.min(bw / 2, 10);
        if (wt < 0.999) {
          g.globalAlpha = 1 - wt;
          g.beginPath(); g.roundRect(x, base - bh, bw, bh, [r, r, 3, 3]);
          g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 1.5; g.setLineDash([3, 4]); g.stroke(); g.setLineDash([]);
        }
        if (wt > 0.001) {
          g.globalAlpha = wt;
          g.beginPath(); g.roundRect(x, base - bh * grow, bw, bh * grow, [r, r, 3, 3]);
          g.fillStyle = POP[k % POP.length]; g.fill();
        }
      }
      g.globalAlpha = 1;
      const settling = Math.abs(cnt - oddRef.current) > 1e-3 || (['wave', 'samples', 'spectrum'] as const).some((key) => Math.abs(mx[key] - tg[key]) > 1e-3);
      idle = !settling;
      raf = visible && (!reduce || settling) ? requestAnimationFrame(draw) : 0;
    };
    const start = () => { if (!raf && visible) { last = performance.now(); raf = requestAnimationFrame(draw); } };
    kick.current = start;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); else { cancelAnimationFrame(raf); raf = 0; } });
    io.observe(c);
    const ro = new ResizeObserver(start); ro.observe(c);
    start();
    return () => { cancelAnimationFrame(raf); raf = 0; io.disconnect(); ro.disconnect(); kick.current = () => {}; };
  }, []);
  useEffect(() => kick.current(), [h, view]);

  const pick = (v: 'wave' | 'samples' | 'spectrum') => { setView(v); target.current = { wave: v === 'wave' ? 1 : 0, samples: v === 'samples' ? 1 : 0, spectrum: v === 'spectrum' ? 1 : 0 }; };

  useEffect(() => { voice.current?.set({ f: F0, amps: recipe(odd) }, 0.03, TAU_H / 2); }, [odd]);
  useEffect(() => () => voice.current?.stop(), []);
  const toggle = async () => {
    if (voice.current) { voice.current.stop(); return; }
    try {
      const v = await startAdditiveVoice('hero-wave', { f: F0, amps: recipe(oddRef.current) }, -26);
      v.onstop = () => { voice.current = null; setPlaying(false); };
      voice.current = v; setPlaying(true);
    } catch { setPlaying(false); }
  };

  // Direct manipulation: drag along the canvas to light the skyline up to the bar under the pointer.
  const fromPointer = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const { gap, bw } = layout.current;
    const k = Math.max(0, Math.min(SLOTS - 1, Math.round((e.clientX - r.left - gap - bw / 2) / (bw + gap))));
    setH(2 * k + 1);
  };

  const fund = describeFrequency(F0, locale);
  return (
    <figure class="hero-inst">
      <div class="hero-inst__top">
        <div class="seg hero-inst__views" role="group" aria-label={t('home.heroViews')}>
          {(['wave', 'samples', 'spectrum'] as const).map((v) => (
            <button type="button" aria-pressed={view === v} onClick={() => pick(v)}>{t(v === 'wave' ? 'home.heroWave' : v === 'samples' ? 'home.heroSamples' : 'home.heroSpectrum')}</button>
          ))}
        </div>
        <span class="hero-inst__hint" aria-hidden="true">{t('heroLane.dragHint')}</span>
      </div>
      <canvas ref={canvas} class={`hero-inst__canvas${dragging ? ' is-dragging' : ''}`} role="img" aria-label={t('home.heroAria', { count: odd })}
        onPointerDown={(e) => { if (e.button > 0) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); setDragging(true); fromPointer(e); }}
        onPointerMove={(e) => { if (dragging) fromPointer(e); }}
        onPointerUp={() => setDragging(false)} onPointerCancel={() => setDragging(false)} onLostPointerCapture={() => setDragging(false)} />
      <div class="hero-inst__bar">
        <label class="hero-inst__label" for="hero-h">{t('home.heroLabel')}</label>
        <input id="hero-h" type="range" min={1} max={MAXN} step={2} value={h}
          onInput={(e) => setH(Number((e.target as HTMLInputElement).value))}
          aria-valuetext={t('home.heroAria', { count: odd })} />
        <output for="hero-h" class="hero-inst__count">{odd}</output>
        <span class="hero-inst__fund">{t('heroLane.fundamental', { freq: fund })}</span>
        <button type="button" class="btn btn--lemon" aria-pressed={playing} onClick={toggle}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">{playing ? <rect x="3" y="3" width="10" height="10" rx="2" fill="currentColor" /> : <path d="M4 2.5v11l9-5.5z" fill="currentColor" />}</svg>
          {playing ? t('common.stop') : t('home.heroListen')}
        </button>
      </div>
      <figcaption aria-live="polite">{view === 'samples' ? t('home.heroSamplesNote', { count: SPP }) : view === 'spectrum' ? t('home.heroSpectrumNote') : t('home.heroCaption', { count: odd })}</figcaption>
    </figure>
  );
}
