/**
 * Signature interaction for the Wave Room: a living interference field.
 * Physics (ideal simulation, labelled as such): two monopole point sources in a free field, same frequency,
 * observed in a horizontal plane. Complex pressure at x:  C(x) = Σ A_i · e^{i(φ_i − k·r_i)} / max(r_i, r0),
 * instantaneous pressure p(x,t) = Re(C(x)·e^{iωt}). Level at the listener is |C| relative to one source alone at 1 m.
 * No reflections, no air absorption, no directivity. Rendering is visual slow motion; the audio is real time.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { playLoop, type LoopHandle } from '../../lib/state/synth';

import { animateWhenVisible } from '../fourier/visibleAnimation';
import { stampRoom } from '../../lib/engagement/progress';
import RoomOpening, { RoomPlayButton } from './RoomOpening';
import { fieldAt, findQuietSpot, C_AIR, W, H, R0, QUIET_DB, type Pt } from './fieldPhysics';

const FS = 48000;
const GLIDE_MS = 2500;
const AUDIO_STEP_MS = 90; // while gliding, rebuild the looped tone about 11 times a second, not every frame
type Key = 's1' | 's2' | 'ear';

export { fieldAt };

export default function InterferenceField({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [f, setF] = useState(343);
  const [opp, setOpp] = useState(false);
  const [pos, setPos] = useState<Record<Key, Pt>>({ s1: { x: 2.6, y: 1.3 }, s2: { x: 2.6, y: 3.7 }, ear: { x: 6.2, y: 2.5 } });
  const [mode, setMode] = useState<'pressure' | 'level'>('pressure');
  const [playing, setPlaying] = useState(false);
  const [quietDip, setQuietDip] = useState<number>();
  const [measuredWidth, setMeasuredWidth] = useState<number>();
  const width = measuredWidth ?? W;
  const fieldWidth = useRef(W);
  const [paintVersion, setPaintVersion] = useState(0);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState(false);
  const starting = useRef(false);
  const mounted = useRef(true);
  const cv = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const loop = useRef<LoopHandle | null>(null);
  const drag = useRef<Key | null>(null);
  const quietDuringDrag = useRef<number | null>(null);
  const glide = useRef<{ raf: number } | null>(null);
  const lastAudio = useRef(0);
  const refDb = useRef<number | null>(null);
  const [found, setFound] = useState<'quiet' | 'none' | null>(null);
  const [delta, setDelta] = useState<number | null>(null);

  const ph: [number, number] = [0, opp ? Math.PI : 0];
  const amp: [number, number] = [1, 1];
  const c = fieldAt(pos.ear, pos.s1, pos.s2, f, amp, ph);
  const mag = Math.hypot(c.re, c.im);
  const levelDb = 20 * Math.log10(Math.max(1e-6, mag)); // re one source (A=1) at 1 m
  const r1 = Math.hypot(pos.ear.x - pos.s1.x, pos.ear.y - pos.s1.y), r2 = Math.hypot(pos.ear.x - pos.s2.x, pos.ear.y - pos.s2.y);
  const lambda = C_AIR / f;
  const dCycles = (r1 - r2) / lambda;
  const single = 20 * Math.log10(1 / Math.max(R0, Math.min(r1, r2))); // the nearer source alone
  const dip = levelDb - single;
  const finishDiscovery = (quiet: number) => {
    setQuietDip(quiet);
    stampRoom('exhibit.waves');
  };
  useEffect(() => {
    // The stamp needs the quiet spot found WHILE the tone is playing: the visitor has to hear the cancellation.
    if (!playing || !changed || dip >= QUIET_DB || quietDip !== undefined) return;
    const quiet = mag < 1e-6 ? Infinity : -dip;
    if (drag.current || glide.current) {
      // Keep the field in place until the pointer is released.
      quietDuringDrag.current = Math.max(quietDuringDrag.current ?? 0, quiet);
    } else {
      finishDiscovery(quiet);
    }
  }, [playing, changed, dip, mag, quietDip]);

  useEffect(() => {
    const repaint = () => setPaintVersion((v) => v + 1);
    const observer = new ResizeObserver(([entry]) => {
      const { width: pixels, height } = entry.contentRect;
      if (!pixels || !height) return;
      // The wide stage retains five metres vertically and extends the field horizontally.
      const metres = Math.max(W, pixels / height * H);
      // A narrower field can move the listener: a quiet spot found before is no longer where they stand.
      if (Math.abs(metres - fieldWidth.current) > 0.01) { cancelGlide(); setFound(null); fieldWidth.current = metres; }
      setMeasuredWidth(metres);
      setPos((previous) => ({
        ...previous,
        s1: { ...previous.s1, x: Math.min(previous.s1.x, metres - 0.1) },
        s2: { ...previous.s2, x: Math.min(previous.s2.x, metres - 0.1) },
        ear: { ...previous.ear, x: Math.min(previous.ear.x, metres - 0.1) },
      }));
      repaint();
    });
    if (box.current) observer.observe(box.current);
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    motion.addEventListener('change', repaint);
    addEventListener('labsound:theme', repaint);
    return () => {
      observer.disconnect();
      motion.removeEventListener('change', repaint);
      removeEventListener('labsound:theme', repaint);
    };
  }, []);
  // Render: precompute complex field on a coarse grid, animate phase.
  useEffect(() => {
    const canvas = cv.current; if (!canvas) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const wide = width > W + 0.01;
    // Keep roughly the same number of samples as the compact desktop field.
    // The loudness map is drawn once, not animated, so it can be fine enough to show the narrow silent lines.
    const gw = mode === 'level' ? Math.round(Math.sqrt(60_000 * width / H)) : wide ? Math.round(Math.sqrt(12_500 * width / H)) : Math.max(80, Math.min(260, Math.round(rect.width / 4)));
    const gh = Math.round(gw * H / width) | 1; // odd: one row lies exactly on the line between two level speakers
    const re = new Float32Array(gw * gh), im = new Float32Array(gw * gh);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const v = fieldAt({ x: ((i + 0.5) / gw) * width, y: ((j + 0.5) / gh) * H }, pos.s1, pos.s2, f, amp, ph);
      re[j * gw + i] = v.re; im[j * gw + i] = v.im;
    }
    const off = document.createElement('canvas'); off.width = gw; off.height = gh;
    const octx = off.getContext('2d')!; const img = octx.createImageData(gw, gh);
    // Cap the wide backing surface too. CSS scales the smooth field to the full stage.
    const dpr = wide ? Math.min(1, Math.sqrt(200_000 / (rect.width * rect.height))) : 1;
    canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d')!;
    const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
    const norm = 1 / (2 / 1.0); // colour scale fixed: ±(two sources at 1 m)
    // Pressure colours, looked up instead of computed for every point of every frame: pink (+), paper (0), ultraviolet (−).
    const lut = new Uint8ClampedArray(513 * 3);
    const paper = dark ? [22, 14, 58] : [250, 248, 255], plus = [255, 61, 139], minus = [91, 46, 255];
    for (let i = 0; i <= 512; i++) {
      const v = i / 256 - 1, w = Math.abs(v) ** 0.8, col = v >= 0 ? plus : minus;
      for (let k = 0; k < 3; k++) lut[i * 3 + k] = paper[k]! + (col[k]! - paper[k]!) * w;
    }
    const grid = new Path2D();
    for (let x = 1; x < width; x++) {
      const px = x / width * canvas.width;
      grid.moveTo(px, 0); grid.lineTo(px, canvas.height);
    }
    for (let y = 1; y < H; y++) {
      const py = y / H * canvas.height;
      grid.moveTo(0, py); grid.lineTo(canvas.width, py);
    }
    ctx.strokeStyle = dark ? 'rgba(255,255,255,.12)' : 'rgba(26,11,71,.10)';
    ctx.lineWidth = dpr;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const frame = (elapsed: number) => {
      const th = (elapsed / 1400) * 2 * Math.PI;
      const cs = Math.cos(th), sn = Math.sin(th);
      const d = img.data;
      for (let n = 0; n < gw * gh; n++) {
        let r: number, g: number, b: number;
        if (mode === 'pressure') {
          const v = Math.max(-1, Math.min(1, (re[n] * cs - im[n] * sn) * norm * 1.6));
          const at = Math.round((v + 1) * 256) * 3;
          r = lut[at]!; g = lut[at + 1]!; b = lut[at + 2]!;
        } else {
          const L = 20 * Math.log10(Math.max(1e-6, Math.hypot(re[n], im[n]))); // dB re one source at 1 m
          const u = Math.max(0, Math.min(1, (L + 30) / 36));
          r = 20 + 235 * u; g = 12 + 213 * u ** 1.6; b = 70 + 10 * (1 - u) + 7 * u;
        }
        d[n * 4] = r; d[n * 4 + 1] = g; d[n * 4 + 2] = b; d[n * 4 + 3] = 255;
      }
      octx.putImageData(img, 0, 0);
      ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
      ctx.stroke(grid);
    };
    frame(0);
    if (mode !== 'pressure' || reduced) return;
    let elapsed = 0;
    return animateWhenVisible(canvas, (delta) => { elapsed += delta; frame(elapsed); }, 32);
  }, [pos.s1.x, pos.s1.y, pos.s2.x, pos.s2.y, f, opp, mode, width, paintVersion]);

  // Audio: tone at f whose level follows |C| at the listener (fixed mapping, never normalised).
  const toneFor = (m: number) => {
    const out = new Float32Array(FS); const g = Math.min(1, m / 2) * 0.5; // two in-phase sources at 1 m → 0.5 full scale before −20 dB
    for (let i = 0; i < FS; i++) out[i] = g * Math.sin((2 * Math.PI * f * i) / FS);
    return out;
  };
  useEffect(() => {
    if (!loop.current) return;
    if (glide.current) {
      const now = performance.now();
      if (now - lastAudio.current < AUDIO_STEP_MS) return;
      lastAudio.current = now;
    }
    loop.current.update(toneFor(mag));
  }, [mag, f, found]);
  // How the level changed since the move began, in plain words next to the stage.
  useEffect(() => {
    if (refDb.current === null) return;
    setDelta(Math.round(levelDb - refDb.current));
  }, [levelDb]);
  const cancelGlide = () => {
    if (!glide.current) return;
    cancelAnimationFrame(glide.current.raf);
    glide.current = null;
    lastAudio.current = 0;
  };
  const markStart = () => { refDb.current = levelDb; setDelta(0); setFound(null); };
  const toggle = async () => {
    if (loop.current) { cancelGlide(); loop.current.stop(); return; }
    await start();
  };
  const start = async () => {
    if (loop.current || starting.current) return;
    starting.current = true;
    setError(false);
    try {
      const h = await playLoop('wave-field', toneFor(mag), FS, -20) as LoopHandle & { onstop?: () => void };
      if (!mounted.current) { h.stop(); return; }
      h.onstop = () => { loop.current = null; setPlaying(false); };
      loop.current = h;
      setPlaying(true);
    } catch {
      if (mounted.current) setError(true);
    } finally {
      starting.current = false;
    }
  };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; cancelGlide(); loop.current?.stop(); };
  }, []);

  const toMetres = (e: PointerEvent): Pt => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.max(0.1, Math.min(width - 0.1, ((e.clientX - r.left) / r.width) * width)), y: Math.max(0.1, Math.min(H - 0.1, ((e.clientY - r.top) / r.height) * H)) };
  };
  const onDown = (k: Key) => (e: PointerEvent) => { cancelGlide(); markStart(); drag.current = k; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); e.preventDefault(); };
  const onMove = (e: PointerEvent) => { const k = drag.current; if (k) { const point = toMetres(e); setChanged(true); setPos((p) => ({ ...p, [k]: point })); } };
  const onUp = () => {
    drag.current = null;
    const quiet = quietDuringDrag.current;
    quietDuringDrag.current = null;
    if (quiet !== null && quietDip === undefined) finishDiscovery(quiet);
  };
  const onKey = (k: Key) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.5 : 0.1; const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return; e.preventDefault(); cancelGlide(); if (refDb.current === null || found) markStart(); setChanged(true);
    setPos((p) => ({ ...p, [k]: { x: Math.max(0.1, Math.min(width - 0.1, p[k].x + d[0])), y: Math.max(0.1, Math.min(H - 0.1, p[k].y + d[1])) } }));
  };
  const handle = (k: Key, label: string) => (
    <button type="button" class={`if__h if__h--${k} room-key-target`}
      // CSSOM, not a style attribute: the strict CSP blocks server-rendered style attributes
      ref={(el) => { if (el) { el.style.left = `${(pos[k].x / width) * 100}%`; el.style.top = `${(pos[k].y / H) * 100}%`; } }}
      aria-label={`${label}: ${formatFixed(pos[k].x, 1, locale)} m, ${formatFixed(pos[k].y, 1, locale)} m`} aria-describedby="if-keys"
      onPointerDown={onDown(k)} onKeyDown={onKey(k)}>
      <span aria-hidden="true">{k === 'ear' ? '◉' : k === 's1' ? '1' : '2'}</span>
    </button>
  );
  const showQuiet = async () => {
    cancelGlide();
    await start(); // a press is a user gesture: the tone starts here if it was not playing
    if (!mounted.current) return;
    const target = findQuietSpot(pos.ear, pos.s1, pos.s2, f, amp, ph, width);
    markStart();
    setChanged(true);
    if (!target) { setFound('none'); return; }
    const from = pos.ear, to = target.point;
    const done = () => {
      glide.current = null;
      lastAudio.current = 0;
      setFound('quiet');
      const quiet = quietDuringDrag.current ?? -target.dip;
      quietDuringDrag.current = null;
      if (loop.current && quietDip === undefined) finishDiscovery(quiet);
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setPos((p) => ({ ...p, ear: to }));
      glide.current = { raf: 0 };
      requestAnimationFrame(done);
      return;
    }
    const t0 = performance.now();
    glide.current = { raf: 0 };
    const tick = (now: number) => {
      if (!glide.current || !mounted.current) return;
      const u = Math.min(1, (now - t0) / GLIDE_MS), e = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) ** 2;
      setPos((p) => ({ ...p, ear: { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e } }));
      if (u < 1) glide.current.raf = requestAnimationFrame(tick); else done();
    };
    glide.current.raf = requestAnimationFrame(tick);
  };
  const verdict = dip < -10 ? t('field.destructive') : dip > 3 ? t('field.constructive') : t('field.between');

  return (
    <div class="if__opening">
      <RoomOpening locale={locale} question={t('engRoomsA.wQuestion')} nextAction={t('engRoomsA.wNext')} correct="yes"
        options={[{ id: 'yes', label: t('engRoomsA.wYes') }, { id: 'no', label: t('engRoomsA.wNo') }]}
        reveal={quietDip === undefined ? undefined : quietDip === Infinity
          ? t('engRoomsA.wSilent') : t('engRoomsA.wReveal', { dip: formatFixed(quietDip, 0, locale) })}
        action={<>
          <RoomPlayButton play={t('engRoomsA.wPlay')} stop={t('field.stop')} playing={playing} onClick={toggle} />
          <button type="button" class="btn if__show" onClick={showQuiet}>{t('engRoomsA.wQuietBtn')}</button>
        </>}>
        <div class="if room-key-scope">
          <div class="if__stage" data-measured={measuredWidth !== undefined || undefined} ref={box} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            <canvas ref={cv} class="if__canvas" role="img" aria-label={`${t('field.canvasLabel')} ${verdict}`} />
            {handle('s1', t('field.source1'))}
            {handle('s2', t('field.source2'))}
            {handle('ear', t('field.listener'))}
            <span class="if__scale" aria-hidden="true" ref={(el) => { if (el) el.style.width = `${100 / width}%`; }}>1 m</span>
          </div>
          <div class="if__note small">
            <p class="if__level" aria-hidden="true">{delta === null || delta === 0 ? '\u00a0' : delta < 0 ? t('engRoomsA.wLevelDown', { db: Math.abs(delta) }) : t('engRoomsA.wLevelUp', { db: delta })}</p>
            <p class="if__found" role="status">{found === 'quiet' ? t('engRoomsA.wQuietFound') : found === 'none' ? t('engRoomsA.wQuietNone') : ''}</p>
          </div>
          <div class="if__side">
            <p class="small if__try">{t('engRoomsA.wTry')}</p>
            <p class="small room-key-hint" id="if-keys">{t('field.moveHint')}</p>
            <div class="cluster">
              {error && <p role="alert">{t('errors.E_NO_AUDIO_CONTEXT')}</p>}
              <div class="seg" role="group" aria-label={t('field.view')}>
                <button type="button" aria-pressed={mode === 'pressure'} onClick={() => setMode('pressure')}>{t('field.pressure')}</button>
                <button type="button" aria-pressed={mode === 'level'} onClick={() => setMode('level')}>{t('field.level')}</button>
              </div>
            </div>
            <label class="field"><span class="label">{t('waves.frequency')}</span>
              <span class="room-range"><input type="range" aria-label={t('waves.frequency')} min={100} max={1500} step={1} value={f} onInput={(e) => { cancelGlide(); setFound(null); setChanged(true); setF(+(e.target as HTMLInputElement).value); }} /><output aria-live="off">{formatNumber(f, locale)} Hz</output></span></label>
            <p class="small" data-depth-min="understand">λ = {formatFixed(lambda, 2, locale)} m</p>
            <label class="if__check"><input type="checkbox" checked={opp} onChange={(e) => { cancelGlide(); setFound(null); setChanged(true); setOpp((e.target as HTMLInputElement).checked); }} /> {t('field.opposite')}</label>
            <dl class="readouts" aria-live="polite">
              <div><dt>{t('field.pathDiff')}</dt><dd>{formatFixed(r1 - r2, 2, locale)} m<span data-depth-min="understand"> = {formatFixed(dCycles, 2, locale)} λ</span></dd></div>
              <div><dt>{t('field.atEar')}</dt><dd>{formatFixed(dip, 1, locale)} dB</dd><dd>{verdict}</dd></div>
            </dl>
          </div>
        </div>
      </RoomOpening>
      <p class="small">{t('field.task')}</p>
      <p class="small"><span class="evidence">{t('common.illustrative')}</span> {t('field.simNote')}</p>
    </div>
  );
}
