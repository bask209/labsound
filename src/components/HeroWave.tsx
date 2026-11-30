/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../contracts';
import { translate } from '../lib/i18n';
import { seriesCoefficients, synthesize } from '../lib/dsp/fourier';
import { playLoop, normalizePeak, type LoopHandle } from '../lib/state/synth';

interface Props { locale: Locale }

const F0 = 110; // Hz, low A: rich but gentle when band-limited
const SR = 48000;

export default function HeroWave({ locale }: Props) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [h, setH] = useState(7);
  const [playing, setPlaying] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const loop = useRef<LoopHandle | null>(null);
  const oddCount = Math.ceil(h / 2);

  useEffect(() => {
    const c = canvas.current!;
    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = c.clientWidth, ht = c.clientHeight;
      c.width = Math.round(w * dpr); c.height = Math.round(ht * dpr);
      const g = c.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, ht);
      const partials = seriesCoefficients('square', h);
      const cycles = 2;
      const yAt = (x: number, upTo: number) => {
        const tt = (x / w) * cycles;
        let y = 0;
        for (const p of partials) if (p.n <= upTo) y += p.amp * Math.sin(2 * Math.PI * p.n * tt + p.phase);
        return y;
      };
      const mid = ht / 2, scale = ht * 0.33;
      // ideal square reference (dashed): what the series converges to
      g.setLineDash([4, 6]); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1;
      g.beginPath();
      for (let x = 0; x <= w; x++) { const s = Math.sin(2 * Math.PI * (x / w) * cycles) >= 0 ? 1 : -1; g.lineTo(x, mid - s * scale); }
      g.stroke(); g.setLineDash([]);
      // individual partials, faint
      g.lineWidth = 1;
      for (const p of partials) {
        g.strokeStyle = 'rgba(255,255,255,.18)';
        g.beginPath();
        for (let x = 0; x <= w; x += 2) g.lineTo(x, mid - p.amp * Math.sin(2 * Math.PI * p.n * (x / w) * cycles + p.phase) * scale);
        g.stroke();
      }
      // the sum
      g.strokeStyle = '#fff'; g.lineWidth = 3; g.lineJoin = 'round';
      g.beginPath();
      for (let x = 0; x <= w; x++) g.lineTo(x, mid - yAt(x, h) * scale);
      g.stroke();
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => ro.disconnect();
  }, [h]);

  const signal = (H: number) => {
    // exactly 1 second loop: integer number of periods (110 Hz) -> seamless
    const x = synthesize(seriesCoefficients('square', H), F0, SR, SR);
    return normalizePeak(x, 0.9);
  };

  useEffect(() => { loop.current?.update(signal(h)); }, [h]);
  useEffect(() => () => loop.current?.stop(), []);

  const toggle = async () => {
    if (loop.current) { loop.current.stop(); return; }
    try {
      const handle = await playLoop('hero-wave', signal(h), SR, -26) as LoopHandle & { onstop?: () => void };
      handle.onstop = () => { loop.current = null; setPlaying(false); };
      loop.current = handle; setPlaying(true);
    } catch { setPlaying(false); }
  };

  return (
    <figure class="hero-wave">
      <div class="hero-wave__controls">
        <label for="hero-h">{t('home.heroLabel')}</label>
        <input id="hero-h" type="range" min={1} max={49} step={2} value={h}
          onInput={(e) => setH(Number((e.target as HTMLInputElement).value))}
          aria-valuetext={t('home.heroAria', { count: oddCount })} />
        <output for="hero-h">{oddCount}</output>
        <button type="button" class="btn btn--small btn--on-wall" aria-pressed={playing} onClick={toggle}>
          {playing ? t('common.stop') : t('home.heroListen')}
        </button>
      </div>
      <canvas ref={canvas} class="hero-wave__canvas" role="img" aria-label={t('home.heroAria', { count: oddCount })} />
      <figcaption>
        <span>{t('home.heroCaption', { count: oddCount })}</span>
      </figcaption>
    </figure>
  );
}
