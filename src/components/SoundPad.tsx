/**
 * Homepage first-discovery toy: touch and drag. x = pitch (110–880 Hz, logarithmic), y = number of harmonics
 * (1 = pure sine … 24, amplitudes 1/n: a band-limited sawtooth). You hear it and see the wave or its spectrum.
 * Optional 4-step guide (~60 s) ends with "you just did Fourier synthesis". Sound only on a user gesture,
 * −24 dB, stops on release; keyboard: Space/Enter toggles, arrows move.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../contracts';
import { translate, formatNumber, pathFor } from '../lib/i18n';
import { playLoop, type LoopHandle } from '../lib/state/synth';

const FS = 48000, LEN = FS / 2; // 0.5 s loop
const F0 = 110, F1 = 880, HMAX = 24;
type View = 'wave' | 'spectrum';

function synth(f: number, h: number): Float32Array {
  const out = new Float32Array(LEN); let norm = 0;
  for (let n = 1; n <= h; n++) norm += 1 / n;
  const g = 0.6 / Math.max(1, Math.min(norm, 2.2)); // keep perceived level roughly steady; a toy, not a measurement
  for (let n = 1; n <= h; n++) {
    if (n * f > 20000) break;
    const a = g / n, w = (2 * Math.PI * n * f) / FS;
    for (let i = 0; i < LEN; i++) out[i] += a * Math.sin(w * i);
  }
  return out;
}

export default function SoundPad({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [pos, setPos] = useState({ x: 0.25, y: 0.1 });
  const [on, setOn] = useState(false);
  const [view, setView] = useState<View>('wave');
  const [steps, setSteps] = useState({ touch: false, slide: false, up: false, spectrum: false });
  const cv = useRef<HTMLCanvasElement>(null);
  const loop = useRef<LoopHandle | null>(null);
  const firstF = useRef<number | null>(null);
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // integer cycles in the 0.5 s loop → seamless: f in 2 Hz steps
  const f = Math.round((F0 * Math.pow(F1 / F0, pos.x)) / 2) * 2;
  const h = Math.max(1, Math.round(1 + pos.y * (HMAX - 1)));

  useEffect(() => { if (loop.current) loop.current.update(synth(f, h)); }, [f, h]);
  useEffect(() => {
    if (!on) return;
    setSteps((s) => {
      const n = { ...s, touch: true };
      if (firstF.current === null) firstF.current = f;
      if (Math.max(f / firstF.current, firstF.current / f) >= 1.5) n.slide = true;
      if (h >= 8) n.up = true;
      return n;
    });
  }, [on, f, h]);
  useEffect(() => { if (view === 'spectrum') setSteps((s) => ({ ...s, spectrum: true })); }, [view]);
  useEffect(() => () => { wanted.current = false; loop.current?.stop(); }, []);

  // Latest pitch/harmonics, so moves made while the audio is still starting are neither lost nor played stale.
  const latest = useRef({ f, h }); latest.current = { f, h };
  const starting = useRef(false);
  /** Whether the gesture still asks for sound: release, cancel, blur, Stop or unmount clear it, so a start that was
   *  still waiting on the audio context is disposed instead of sounding after the visitor let go. */
  const wanted = useRef(false);
  const start = async () => {
    wanted.current = true;
    if (loop.current || starting.current) return;
    starting.current = true;
    if (firstF.current === null) firstF.current = f; // the pitch the visitor started from, not where it got to by the time audio ran
    try {
      const hdl = await playLoop('sound-pad', synth(f, h), FS, -24) as LoopHandle & { onstop?: () => void };
      if (!wanted.current) { hdl.stop(); return; }
      hdl.onstop = () => { loop.current = null; setOn(false); };
      loop.current = hdl; setOn(true);
      if (latest.current.f !== f || latest.current.h !== h) hdl.update(synth(latest.current.f, latest.current.h));
    } finally { starting.current = false; }
  };
  const stop = () => { wanted.current = false; loop.current?.stop(); };

  // Drawing
  useEffect(() => {
    const c = cv.current; if (!c) return;
    const ctx = c.getContext('2d')!; let raf = 0; const t0 = performance.now();
    const draw = (now: number) => {
      const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(c.clientWidth * dpr), H = Math.round(c.clientHeight * dpr);
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      ctx.clearRect(0, 0, W, H);
      // pad grid
      ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = dpr;
      for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo((W * i) / 4, 0); ctx.lineTo((W * i) / 4, H); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, (H * i) / 4); ctx.lineTo(W, (H * i) / 4); ctx.stroke(); }
      const live = on ? 1 : 0.55;
      if (view === 'wave') {
        const cycles = 3, mid = H / 2, amp = H * 0.32;
        let norm = 0; for (let n = 1; n <= h; n++) norm += 1 / n;
        const phase = reduced || !on ? 0 : ((now - t0) / 900) * 2 * Math.PI;
        ctx.strokeStyle = `rgba(255,225,77,${live})`; ctx.lineWidth = 3.5 * dpr; ctx.lineJoin = 'round'; ctx.beginPath();
        for (let px = 0; px <= W; px += 2) {
          const th = (px / W) * cycles * 2 * Math.PI - phase; let y = 0;
          for (let n = 1; n <= h; n++) y += Math.sin(n * th) / n;
          const yy = mid - (y / Math.max(1, Math.min(norm, 1.9))) * amp;
          px === 0 ? ctx.moveTo(px, yy) : ctx.lineTo(px, yy);
        }
        ctx.stroke();
      } else {
        const bw = W / (HMAX + 2);
        for (let n = 1; n <= HMAX; n++) {
          const a = n <= h ? 1 / n : 0; const bh = a * H * 0.8;
          ctx.fillStyle = n <= h ? `rgba(20,224,176,${live})` : 'rgba(255,255,255,.08)';
          ctx.fillRect(bw * n, H - bh - 8 * dpr, bw * 0.7, Math.max(2 * dpr, bh));
        }
      }
      // finger marker
      const mx = pos.x * W, my = (1 - pos.y) * H;
      ctx.fillStyle = on ? '#FF3D8B' : 'rgba(255,255,255,.85)';
      ctx.beginPath(); ctx.arc(mx, my, (on ? 16 : 12) * dpr, 0, Math.PI * 2); ctx.fill();
      if (!on && !reduced) { const r = (14 + ((now - t0) / 30) % 26) * dpr; ctx.strokeStyle = `rgba(255,255,255,${1 - ((now - t0) / 30 % 26) / 26})`; ctx.lineWidth = 2 * dpr; ctx.beginPath(); ctx.arc(mx, my, r, 0, Math.PI * 2); ctx.stroke(); }
      if (on || !reduced) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [pos.x, pos.y, on, view, h]);

  const toPos = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setPos({ x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height)) });
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); on ? stop() : start(); return; }
    const d = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key];
    if (!d) return; e.preventDefault();
    setPos((p) => ({ x: Math.max(0, Math.min(1, p.x + d[0])), y: Math.max(0, Math.min(1, p.y + d[1])) }));
  };
  const done = steps.touch && steps.slide && steps.up && steps.spectrum;
  const list: [keyof typeof steps, string][] = [['touch', t('pad.s1')], ['slide', t('pad.s2')], ['up', t('pad.s3')], ['spectrum', t('pad.s4')]];

  return (
    <div class="pad">
      <div class="pad__surface" role="application" tabIndex={0} aria-roledescription={t('pad.role')}
        aria-label={`${t('pad.label')} ${formatNumber(f, locale)} Hz, ${t('pad.harmonics', { n: h })}. ${on ? t('pad.playing') : t('pad.keys')}`}
        onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); toPos(e); start(); }}
        onPointerMove={(e) => { if (on || e.buttons) toPos(e); }}
        onPointerUp={stop} onPointerCancel={stop} onKeyDown={onKey} onBlur={stop}>
        <canvas ref={cv} class="pad__canvas" aria-hidden="true" />
        {!steps.touch && <span class="pad__hint" aria-hidden="true">{t('pad.hint')}</span>}
        <span class="pad__axis pad__axis--x" aria-hidden="true">{t('pad.axisX')} →</span>
        <span class="pad__axis pad__axis--y" aria-hidden="true">↑ {t('pad.axisY')}</span>
      </div>
      <div class="pad__bar">
        <output class="pad__read" aria-live="polite">{formatNumber(f, locale)} Hz · {t('pad.harmonics', { n: h })}</output>
        <div class="seg" role="group" aria-label={t('pad.view')}>
          <button type="button" aria-pressed={view === 'wave'} onClick={() => setView('wave')}>{t('home.heroWave')}</button>
          <button type="button" aria-pressed={view === 'spectrum'} onClick={() => setView('spectrum')}>{t('home.heroSpectrum')}</button>
        </div>
      </div>
      <ol class="pad__steps" aria-label={t('pad.guide')}>
        {list.map(([k, label]) => <li class={steps[k] ? 'is-done' : ''}><span aria-hidden="true">{steps[k] ? '✓' : '•'}</span> {label}<span class="visually-hidden">{steps[k] ? ` (${t('pad.done')})` : ''}</span></li>)}
      </ol>
      {done && (
        <div class="pad__win" role="status">
          <p><strong>{t('pad.win')}</strong></p>
          <div class="cluster"><a class="btn btn--lemon btn--small" href={pathFor('exhibit.fourier', locale)}>{t('pad.next1')}</a><a class="btn btn--white btn--small" href={pathFor('challenge.spot', locale)}>{t('pad.next2')}</a></div>
        </div>
      )}
    </div>
  );
}
