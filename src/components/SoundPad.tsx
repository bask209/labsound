/**
 * Homepage first-discovery toy: touch and drag. x = pitch (110–880 Hz = A2…A5, logarithmic, one semitone per
 * 1/36 of the width), y = number of harmonics (1 = pure sine … 24, amplitudes 1/n: a band-limited sawtooth).
 * You hear it and see the wave or its spectrum. A short guide ends with Fourier synthesis. Sound only on a user gesture, −24 dB,
 * with a brief preview for taps and release for held notes; keyboard: Space/Enter toggles, ←/→ one
 * semitone (Shift: 10 cents), ↑/↓ one harmonic.
 *
 * Motion model (why it feels physical): pointer input only sets targets. One persistent animation loop eases
 * the shown pitch, harmonic count and marker toward them with time constants matched to the audio glide, and
 * advances the wave's phase continuously, so nothing restarts or jumps while dragging. The audio is a live
 * additive voice (see lib/music/voice.ts): phase-continuous glides, harmonics faded by gain, no buffer swaps.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../contracts';
import { translate, pathFor } from '../lib/i18n';
import { describeFrequency, frequencyToNote, midiToFrequency, noteLabel, frequencyToMidi } from '../lib/music/notes';
import { ease, hzToPosition, magnetHz, positionToHz, sawAmps, slotWeight } from '../lib/music/additive';
import { createAdditiveVoice, type AdditiveVoice } from '../lib/music/voice';
import { dbToGain, getAudioContext, stopAllGeneration, synthOutput } from '../lib/state/audio';

const F0 = 110, F1 = 880, HMAX = 24;
const SEMI = 1 / (12 * Math.log2(F1 / F0)); // x per semitone
const TAU_F = 0.035, TAU_H = 0.06, TAU_XY = 0.045; // s; visual easing matches the audio glide
type View = 'wave' | 'spectrum';
/** Marker travel insets (px) so it never sits on the pitch ruler at the bottom. */
const PAD_T = 18, PAD_B = 46;
/** A tap rings this long, counted from the press; a slide ends when the finger lifts. */
const PREVIEW_SECONDS = 0.8;
const MIN_SLIDE_SECONDS = 0.13;
const PAD_PEAK = dbToGain(-18);
const padOutputs = new WeakMap<AudioContext, WaveShaperNode>();
function padOutput(ctx: AudioContext): WaveShaperNode {
  let output = padOutputs.get(ctx);
  if (!output) {
    output = ctx.createWaveShaper();
    // Unity below the ceiling, with a fixed bound even if successive releases overlap.
    output.curve = Float32Array.from({ length: 1025 }, (_, i) =>
      Math.max(-PAD_PEAK, Math.min(PAD_PEAK, i / 512 - 1)));
    output.connect(synthOutput(ctx));
    padOutputs.set(ctx, output);
  }
  return output;
}
const ACTIVATION_WAIT_MS = 650;
const LATE_START_MS = 4000;
const SLIDE_PX = 18;
type Gesture = {
  mode: 'held' | 'released' | 'keyboard';
  generation: number;
  slide: boolean;
  up: boolean;
};

const harmonicsAt = (y: number) => 1 + Math.max(0, Math.min(1, y)) * (HMAX - 1); // continuous
/** Level so the perceived loudness stays roughly steady as harmonics are added (a toy, not a measurement). */
const levelFor = (count: number) => { let norm = 0; for (let n = 1; n <= HMAX; n++) norm += slotWeight(n, count) / n; return { norm, g: 0.6 / Math.max(1, Math.min(norm, 2.2)) }; };

export default function SoundPad({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [pos, setPos] = useState({ x: 0.25, y: 2 / (HMAX - 1) }); // F♯3 exactly, 3 harmonics
  const [on, setOn] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [view, setView] = useState<View>('wave');
  const [snap, setSnap] = useState(false);
  const [steps, setSteps] = useState({ touch: false, slide: false, up: false, spectrum: false });
  const cv = useRef<HTMLCanvasElement>(null);
  const voice = useRef<AdditiveVoice | null>(null);
  const dragOrigin = useRef(pos);
  /** How strongly the snap magnet pulls right now (1 when the pointer is slow, 0 when it sweeps). */
  const snapPull = useRef(1);

  const fRaw = positionToHz(pos.x, F0, F1);
  const f = snap ? magnetHz(fRaw, snapPull.current) : fRaw;
  const hCont = harmonicsAt(pos.y);
  const h = Math.round(hCont);

  // Everything the animation loop and audio need, without re-running effects on every move.
  const live = useRef({ f, hCont, x: pos.x, y: pos.y, on, view, dragging, snap });
  live.current = { f, hCont, x: hzToPosition(f, F0, F1), y: pos.y, on, view, dragging, snap };

  const params = (fq: number, count: number) => { const { g } = levelFor(count); return { f: fq, amps: sawAmps(count, HMAX).map((a) => a * g) }; };
  useEffect(() => { voice.current?.set(params(f, hCont)); }, [f, hCont]);

  const creditPlay = (slide: boolean, up: boolean) => setSteps((s) => {
    if (s.touch && (!slide || s.slide) && (!up || s.up)) return s;
    return { ...s, touch: true, slide: s.slide || slide, up: s.up || up };
  });
  const surface = useRef<HTMLDivElement>(null);
  const enable = useRef<HTMLButtonElement>(null);
  const pointer = useRef<number | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const activationTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const target = useRef(pos);
  target.current = pos;

  const stop = () => {
    gesture.current = null;
    clearTimeout(activationTimer.current);
    voice.current?.stop();
  };
  useEffect(() => () => { stop(); clearTimeout(settle.current); }, []);

  const activate = (request: Gesture) => {
    const started = performance.now();
    const current = () => gesture.current === request && stopAllGeneration() === request.generation;
    // Call resume in the event handler's trusted turn, even if pointerdown's resume is still pending.
    void getAudioContext().then((ctx) => {
      if (!current() || ctx.state !== 'running' || voice.current) return;
      // A slow audio start (seconds) should not surprise the visitor with a late tone: past the grace, they use the button.
      if (performance.now() - started > LATE_START_MS) { gesture.current = null; return; }
      clearTimeout(activationTimer.current);
      if (document.activeElement === enable.current) surface.current?.focus();
      setBlocked(false);
      const { x, y } = target.current;
      const hz = positionToHz(x, F0, F1);
      const v = createAdditiveVoice(ctx, 'sound-pad', params(snap ? magnetHz(hz, snapPull.current) : hz, harmonicsAt(y)), -24, {
        output: padOutput(ctx),
        duration: request.mode === 'released' ? PREVIEW_SECONDS : undefined,
      });
      v.onstop = () => {
        voice.current = null;
        gesture.current = null;
        setOn(false);
      };
      voice.current = v;
      setOn(true);
      creditPlay(request.slide, request.up);
    }).catch(() => { /* The activation timer exposes the retry button. */ });

    if (request.mode !== 'held') {
      clearTimeout(activationTimer.current);
      activationTimer.current = setTimeout(() => {
        if (!current() || voice.current) return;
        // Show the retry button, but keep this press alive: a slow resume (busy devices, some Firefox builds)
        // still plays it if audio comes up within LATE_START_MS.
        setBlocked(true);
      }, ACTIVATION_WAIT_MS);
    }
  };

  const start = (mode: Gesture['mode']) => {
    stop();
    const request = { mode, generation: stopAllGeneration(), slide: false, up: false };
    gesture.current = request;
    activate(request);
  };

  // One persistent animation loop.
  useEffect(() => {
    const c = cv.current; if (!c) return;
    const ctx = c.getContext('2d'); if (!ctx) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const L0 = live.current;
    const s = { f: L0.f, h: L0.hCont, x: L0.x, y: L0.y, phase: 0, glow: 0, mix: L0.view === 'spectrum' ? 1 : 0, pulse: 0 };
    const trail: { x: number; y: number }[] = [];
    let raf = 0, last = performance.now(), visible = true;
    const draw = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      const L = live.current;
      const k = reduced ? 0 : 1;
      s.f = Math.exp(ease(Math.log(s.f), Math.log(L.f), dt, TAU_F * k));
      s.h = ease(s.h, L.hCont, dt, TAU_H * k);
      s.x = ease(s.x, L.x, dt, TAU_XY * k); s.y = ease(s.y, L.y, dt, TAU_XY * k);
      s.glow = ease(s.glow, L.on || L.dragging ? 1 : 0, dt, 0.065 * k);
      s.mix = ease(s.mix, L.view === 'spectrum' ? 1 : 0, dt, 0.11 * k);
      const dpr = Math.min(2, devicePixelRatio || 1), cw = c.clientWidth, ch = c.clientHeight;
      const W = Math.round(cw * dpr), H = Math.round(ch * dpr);
      if (!W || !H) { raf = requestAnimationFrame(draw); return; }
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      // Pitch ruler: a tick per semitone, labelled at every C and A, the nearest note lit while playing.
      const nearMidi = Math.round(frequencyToMidi(s.f));
      const m0 = frequencyToMidi(F0), m1 = frequencyToMidi(F1);
      ctx.font = `700 ${Math.max(10, Math.min(12, cw / 50))}px Onest Variable, system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      for (let m = Math.ceil(m0); m <= m1; m++) {
        const x = ((m - m0) / (m1 - m0)) * cw, pc = ((m % 12) + 12) % 12, major = pc === 0 || pc === 9;
        const isNear = m === nearMidi;
        const a = isNear ? 0.35 + 0.6 * s.glow : major ? 0.34 : 0.16;
        ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = isNear ? 2 : 1;
        ctx.beginPath(); ctx.moveTo(x, ch - (major ? 14 : 8)); ctx.lineTo(x, ch); ctx.stroke();
        if (pc === 0 && x > 18 && x < cw - 18) { ctx.fillStyle = 'rgba(255,255,255,.72)'; ctx.fillText(noteLabel(frequencyToNote(midiToFrequency(m), locale)!), x, ch - 18); }
      }

      const vis = 0.55 + 0.45 * s.glow;
      const { norm } = levelFor(s.h);
      // Wave: a fixed time window, so higher pitch shows more cycles; phase is integrated, never reset.
      if (s.mix < 0.999) {
        const cycles = (s.f / F0) * 1.25 * Math.min(1, cw / 560);
        if (!reduced) s.phase = (s.phase + dt * cycles * (L.on ? 0.16 : 0.07)) % 1;
        const mid = ch * 0.47, amp = ch * 0.3, nN = Math.ceil(s.h) + 1;
        const ws: number[] = [];
        for (let n = 1; n <= Math.min(HMAX, nN); n++) {
          // fade out detail finer than ~3 px per cycle so the drawing never aliases
          const ppc = cw / (cycles * n);
          ws.push((slotWeight(n, s.h) / n) * Math.max(0, Math.min(1, (ppc - 3) / 3)));
        }
        const scale = amp / Math.max(1, Math.min(norm, 1.9));
        ctx.globalAlpha = 1 - s.mix;
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.strokeStyle = `rgba(255,225,77,${vis})`; ctx.lineWidth = 3.5;
        ctx.shadowColor = `rgba(255,225,77,${0.5 * s.glow})`; ctx.shadowBlur = 16 * s.glow;
        ctx.beginPath();
        const step = 1 / dpr;
        for (let px = 0; px <= cw + step; px += step) {
          const th = 2 * Math.PI * (cycles * (px / cw - 0.5) - s.phase); let y = 0;
          for (let i = 0; i < ws.length; i++) if (ws[i]) y += ws[i] * Math.sin((i + 1) * th);
          const yy = mid - y * scale;
          px === 0 ? ctx.moveTo(px, yy) : ctx.lineTo(px, yy);
        }
        ctx.stroke(); ctx.shadowBlur = 0; ctx.globalAlpha = 1;
      }
      if (s.mix > 0.001) {
        ctx.globalAlpha = s.mix;
        const bw = cw / (HMAX + 2), base = ch - 30;
        for (let n = 1; n <= HMAX; n++) {
          const w = slotWeight(n, s.h), bh = (w / n) * (base - 16) * 0.92;
          const x = bw * n + bw * 0.15, r = Math.min(bw * 0.35, 6);
          ctx.fillStyle = 'rgba(255,255,255,.1)';
          ctx.beginPath(); ctx.roundRect(x, base - 3, bw * 0.7, 3, 1.5); ctx.fill();
          if (bh > 0.5) {
            ctx.fillStyle = `rgba(20,224,176,${vis})`;
            ctx.beginPath(); ctx.roundRect(x, base - bh, bw * 0.7, bh, [r, r, 1.5, 1.5]); ctx.fill();
          }
        }
        ctx.globalAlpha = 1;
      }

      // Finger marker with a short fading trail; idle "pick me up" pulse when not playing.
      const mx = s.x * cw, my = PAD_T + (1 - s.y) * (ch - PAD_T - PAD_B);
      if (L.dragging && !reduced) { trail.push({ x: mx, y: my }); if (trail.length > 14) trail.shift(); } else if (trail.length) trail.shift();
      trail.forEach((p, i) => { const a = (i + 1) / trail.length; ctx.fillStyle = `rgba(255,61,139,${0.28 * a})`; ctx.beginPath(); ctx.arc(p.x, p.y, 4 + 9 * a, 0, Math.PI * 2); ctx.fill(); });
      const r = 12 + 5 * s.glow;
      if (s.glow > 0.01) { ctx.fillStyle = `rgba(255,61,139,${0.22 * s.glow})`; ctx.beginPath(); ctx.arc(mx, my, r + 12 * s.glow, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = s.glow > 0.5 ? '#FF3D8B' : '#FFFFFF';
      ctx.beginPath(); ctx.arc(mx, my, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = s.glow > 0.5 ? '#FFFFFF' : '#FF3D8B'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(mx, my, r - 4.5, 0, Math.PI * 2); ctx.stroke();
      if (!L.on && !reduced) {
        s.pulse = (s.pulse + dt / 1.4) % 1;
        ctx.strokeStyle = `rgba(255,255,255,${0.9 * (1 - s.pulse)})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(mx, my, 14 + 26 * s.pulse, 0, Math.PI * 2); ctx.stroke();
      }
      // Note chip above the finger while playing.
      if (s.glow > 0.02) {
        const n = frequencyToNote(s.f, locale)!;
        const label = noteLabel(n);
        ctx.font = `800 15px Unbounded Variable, system-ui, sans-serif`;
        const tw = ctx.measureText(label).width + 18, cx = Math.max(tw / 2 + 4, Math.min(cw - tw / 2 - 4, mx)), cy = my - r - 26 < 4 ? my + r + 12 : my - r - 26;
        ctx.globalAlpha = s.glow;
        ctx.fillStyle = n.exact || Math.abs(n.cents) < 5 ? '#FFE14D' : '#FFFFFF';
        ctx.beginPath(); ctx.roundRect(cx - tw / 2, cy - 2, tw, 24, 12); ctx.fill();
        ctx.fillStyle = '#1A0B47'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(label, cx, cy + 10.5);
        ctx.globalAlpha = 1;
      }
      const settling = Math.abs(Math.log(s.f / L.f)) > 1e-4 || Math.abs(s.h - L.hCont) > 1e-3 || Math.abs(s.x - L.x) > 1e-4 || Math.abs(s.y - L.y) > 1e-4 || Math.abs(s.mix - (L.view === 'spectrum' ? 1 : 0)) > 1e-3;
      raf = (visible && (!reduced || settling || L.on)) ? requestAnimationFrame(draw) : 0;
    };
    const kick = () => { if (!raf && visible) { last = performance.now(); raf = requestAnimationFrame(draw); } };
    kickRef.current = kick;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); });
    io.observe(c);
    const ro = new ResizeObserver(kick); ro.observe(c);
    kick();
    return () => { cancelAnimationFrame(raf); raf = 0; io.disconnect(); ro.disconnect(); kickRef.current = () => {}; };
  }, [locale]);
  const kickRef = useRef<() => void>(() => {});
  useEffect(() => kickRef.current(), [pos.x, pos.y, on, view, snap, dragging]);

  // Pointer: capture on press, follow coalesced moves, track speed for the snap magnet.
  const lastMove = useRef({ x: 0, t: 0 });
  const toPos = (e: PointerEvent, down = false) => {
    const el = e.currentTarget as HTMLElement, r = el.getBoundingClientRect();
    const evs = (e as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] }).getCoalescedEvents?.() ?? [];
    const pe = evs.length ? evs[evs.length - 1] : e;
    const x = Math.max(0, Math.min(1, (pe.clientX - r.left) / r.width)), y = Math.max(0, Math.min(1, 1 - (pe.clientY - r.top - PAD_T) / (r.height - PAD_T - PAD_B)));
    const now = e.timeStamp || performance.now(), dtm = Math.max(1, now - lastMove.current.t);
    const speed = Math.abs(x - lastMove.current.x) / SEMI / (dtm / 1000); // semitones per second
    lastMove.current = { x, t: now };
    snapPull.current = Math.max(0, Math.min(1, 1 - (speed - 4) / 10)); // full pull below 4 st/s, none above 14
    target.current = { x, y };
    setPos(target.current);
    if (down) dragOrigin.current = target.current;
    else if (gesture.current?.mode === 'held') {
      const request = gesture.current;
      request.slide ||= Math.abs(x - dragOrigin.current.x) * r.width >= SLIDE_PX;
      request.up ||= (y - dragOrigin.current.y) * (r.height - PAD_T - PAD_B) >= SLIDE_PX;
      if (voice.current) creditPlay(request.slide, request.up);
    }
    // a finger that stops sends no more moves: let the magnet settle onto the note
    clearTimeout(settle.current);
    if (snapPull.current < 1) settle.current = setTimeout(() => { snapPull.current = 1; setPos((p) => ({ ...p })); }, 90) as unknown as number;
  };
  const settle = useRef(0);
  const release = (e: PointerEvent, cancelled: boolean) => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    setDragging(false);
    snapPull.current = 1;
    const request = gesture.current;
    if (cancelled || !request || !e.isTrusted) { stop(); return; }
    request.mode = 'released';
    if (voice.current) voice.current.releaseTap(request.slide || request.up ? MIN_SLIDE_SECONDS : PREVIEW_SECONDS);
    else activate(request);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') stop();
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      // Toggle only real sound: a press still waiting for audio to start is replaced by this one.
      if (!e.repeat && e.isTrusted) voice.current ? stop() : start('keyboard');
      return;
    }
    const dx = e.shiftKey ? SEMI / 10 : SEMI, dy = 1 / (HMAX - 1);
    const d = ({ ArrowLeft: [-dx, 0], ArrowRight: [dx, 0], ArrowUp: [0, dy], ArrowDown: [0, -dy] } as Record<string, number[]>)[e.key];
    if (!d) return; e.preventDefault();
    snapPull.current = 1;
    const p = target.current;
    let x = p.x + d[0];
    // Whole-semitone keys land on whole notes when snapping.
    if (snap && !e.shiftKey && d[0]) x = Math.round(x / SEMI) * SEMI;
    const next = {
      x: Math.max(0, Math.min(1, x)),
      y: Math.max(0, Math.min(1, Math.round((p.y + d[1]) * (HMAX - 1)) / (HMAX - 1))),
    };
    target.current = next;
    setPos(next);
    if (voice.current) creditPlay(d[0] !== 0 && next.x !== p.x, d[1] > 0 && next.y > p.y);
  };
  const done = steps.touch && steps.slide && steps.up && steps.spectrum;
  const [reward, setReward] = useState(false);
  useEffect(() => { if (done && !dragging && !on) setReward(true); }, [done, dragging, on]);
  const list: [keyof typeof steps, string][] = [
    ['touch', t('engAudio.play')], ['slide', t('engAudio.slide')],
    ['up', t('engAudio.up')], ['spectrum', t('engAudio.spectrum')],
  ];
  const reading = describeFrequency(f, locale);

  return (
    <div class="pad">
      <div class="pad__play">
        <div ref={surface} class={`pad__surface${dragging ? ' is-dragging' : ''}`} role="application" tabIndex={0} aria-roledescription={t('pad.role')}
          aria-label={`${t('pad.label')} ${reading}, ${t('pad.harmonics', { n: h })}. ${on ? t('pad.playing') : t('pad.keys')}`}
          aria-describedby="pad-keys"
          onPointerDown={(e) => {
            if (!e.isTrusted || e.button !== 0 || pointer.current !== null) return;
            pointer.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            lastMove.current = { x: pos.x, t: e.timeStamp };
            setDragging(true);
            toPos(e, true);
            start('held');
          }}
          onPointerMove={(e) => { if (pointer.current === e.pointerId) toPos(e); }}
          onPointerUp={(e) => release(e, false)}
          onPointerCancel={(e) => release(e, true)}
          onLostPointerCapture={(e) => release(e, true)}
          onClick={(e) => {
            const request = gesture.current;
            if (e.isTrusted && request?.mode === 'released' && !voice.current) activate(request);
          }}
          onKeyDown={onKey} onBlur={stop}>
          <canvas ref={cv} class="pad__canvas" aria-hidden="true" />
          {!steps.touch && <span class="pad__hint" aria-hidden="true">{t('engAudio.play')}</span>}
          <span class="pad__axis pad__axis--x" aria-hidden="true">{t('pad.axisX')} →</span>
          <span class="pad__axis pad__axis--y" aria-hidden="true">↑ {t('pad.axisY')}</span>
          <span id="pad-keys" class="visually-hidden">{t('heroLane.keysHelp')}</span>
        </div>
        {blocked && <button ref={enable} type="button" class="pad__enable btn btn--lemon"
          onClick={(e) => { if (e.isTrusted) start('released'); }}>{t('engAudio.enable')}</button>}
      </div>
      <div class="pad__bar">
        <output class="pad__read" aria-live="polite">{reading} · {t('pad.harmonics', { n: h })}</output>
        <div class="pad__ctl">
          <button type="button" class="pad__snap" aria-pressed={snap} onClick={() => setSnap((v) => !v)}>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1v6a4 4 0 0 0 8 0V1" fill="none" stroke="currentColor" stroke-width="2.4" /><path d="M1.5 3.5h3M9.5 3.5h3" stroke="currentColor" stroke-width="2" /></svg>
            {t('heroLane.snap')}
          </button>
          <div class="seg" role="group" aria-label={t('pad.view')}>
            <button type="button" aria-pressed={view === 'wave'} onClick={() => setView('wave')}>{t('home.heroWave')}</button>
            <button type="button" aria-pressed={view === 'spectrum'} onClick={() => {
              setView('spectrum');
              setSteps((s) => s.spectrum ? s : { ...s, spectrum: true });
            }}>{t('home.heroSpectrum')}</button>
          </div>
        </div>
      </div>
      <div class="pad__coach">
        {reward ? <p class="pad__win" role="status"><strong>{t('engAudio.discovered')}</strong> {t('engAudio.recipe')}</p> : (
          <ol class="pad__steps" aria-label={t('pad.guide')}>
            {list.map(([key, label]) => <li key={key} class={steps[key] ? 'is-done' : ''}>
              <span aria-hidden="true">{steps[key] ? '✓' : '•'}</span>{label}
              <span class="visually-hidden">{steps[key] ? ` (${t('pad.done')})` : ''}</span>
            </li>)}
          </ol>
        )}
        <a class="pad__next" href={pathFor('exhibit.fourier', locale)}>{t('engAudio.next')} <span aria-hidden="true">→</span></a>
      </div>
    </div>
  );
}
