/** @jsxImportSource preact */
/**
 * Frequency Universe explorer: one landscape that morphs between the 2D spectrogram (seen from
 * above) and the 3D terrain, with a playhead synced to the clip player, labelled axes, hover
 * readouts with note names, and a guided tour whose callouts point at features measured in this
 * recording (attacks, the bass ridge, the loudest note, the noise floor region).
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale, Spectrogram } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { onPosition, requestSeek } from '../../lib/state/transport';
import { prefersReducedMotion } from '../../lib/state/depth';
import { colormap, formatHz, niceTicks, setupPlot, type PlotFrame } from '../../lib/viz/plot2d';
import type { AnalysisClient } from '../../lib/worker-client';
import { heightGrid, hzAt, nearestNote, uAt, type FreqAxis } from './landmarks';
import type { Landmarks } from './findLandmarks';
import type { Explorer, Hit, Pose, Region } from './explorerScene';
import './explorer.css';

interface Props {
  locale: Locale;
  signal: Float32Array | null;
  sampleRate: number;
  clipId: string;
  log: boolean;
  dbMin: number;
  dbMax: number;
  onExplore?: (readout: string) => void;
}

// 320 × 200 = 64 000 vertices: fits 16-bit indices and stays light on low-end GPUs.
const NX = 320, NZ = 200, FMIN = 20, STEP_MS = 6500;

type StepId = 'flat' | 'rise' | 'onset' | 'bass' | 'note' | 'noise' | 'yours';
interface Step { id: StepId; pose: Partial<Pose> | 'p2' | 'p3'; region?: Region; pin?: { s: number; u: number }; params?: Record<string, string | number> }

export function noteLabel(hz: number, locale: Locale): string {
  const n = nearestNote(hz, locale);
  if (!n) return '';
  const c = n.cents === 0 ? '' : ` ${n.cents > 0 ? '+' : '−'}${Math.abs(n.cents)} ${translate(locale, 'sx.cents')}`;
  return `${n.name}${c}`;
}

export function tourSteps(lm: Landmarks, duration: number, axis: FreqAxis, piano: boolean, locale: Locale): Step[] {
  const s = (t: number) => Math.max(0, Math.min(1, t / duration));
  const out: Step[] = [{ id: 'flat', pose: 'p2' }, { id: 'rise', pose: 'p3' }];
  if (lm.onset) {
    const t = lm.onset.t, w = 0.08 / duration;
    out.push({ id: 'onset', pose: { az: -0.2, pol: 1.02, dist: 3.2, tx: (s(t) - 0.5) * 0.6, ty: 0.08, tz: 0, morph: 1 },
      region: { t0: Math.max(0, s(t) - w), t1: Math.min(1, s(t) + w), u0: 0, u1: 1 }, pin: { s: s(t), u: uAt(1500, axis) },
      params: { time: formatFixed(t, 2, locale), piano: piano ? 1 : 0 } });
  }
  if (lm.bass) {
    const u = uAt(lm.bass.hz, axis), du = 0.045;
    out.push({ id: 'bass', pose: { az: -0.42, pol: 0.92, dist: 3.3, tx: 0, ty: 0.05, tz: 0.2, morph: 1 },
      region: { t0: 0, t1: 1, u0: Math.max(0, u - du), u1: Math.min(1, u + du) }, pin: { s: s(lm.bass.t), u },
      params: { freq: formatNumber(Math.round(lm.bass.hz), locale), note: noteLabel(lm.bass.hz, locale), piano: piano ? 1 : 0 } });
  }
  if (lm.peak) {
    const u0 = uAt(lm.peak.hz * 0.92, axis), u1 = uAt(Math.min(axis.nyq, lm.peak.hz * 8), axis), w = 0.3 / duration;
    out.push({ id: 'note', pose: { az: -0.95, pol: 0.98, dist: 3.4, tx: (s(lm.peak.t) - 0.5) * 0.5, ty: 0.08, tz: 0, morph: 1 },
      region: { t0: Math.max(0, s(lm.peak.t) - w), t1: Math.min(1, s(lm.peak.t) + w), u0, u1 }, pin: { s: s(lm.peak.t), u: uAt(lm.peak.hz, axis) },
      params: { freq: formatNumber(Math.round(lm.peak.hz), locale), note: noteLabel(lm.peak.hz, locale), f2: formatNumber(Math.round(lm.peak.hz * 2), locale), f3: formatNumber(Math.round(lm.peak.hz * 3), locale) } });
  }
  if (lm.noiseAboveHz) {
    const u = uAt(lm.noiseAboveHz, axis);
    out.push({ id: 'noise', pose: { az: -0.45, pol: 0.78, dist: 3.7, tx: 0, ty: 0.02, tz: -0.08, morph: 1 },
      region: { t0: 0, t1: 1, u0: u, u1: 1 }, pin: { s: 0.5, u: (u + 1) / 2 },
      params: { khz: formatFixed(lm.noiseAboveHz / 1000, 1, locale) } });
  }
  out.push({ id: 'yours', pose: 'p3' });
  return out;
}

/** Tallest grid value inside a region, so highlight boxes hug the terrain instead of walling it off. */
export function regionPeak(grid: Float32Array, nx: number, nz: number, r: Region): number {
  let m = 0;
  const x0 = Math.floor(r.t0 * (nx - 1)), x1 = Math.ceil(r.t1 * (nx - 1)), z0 = Math.floor(r.u0 * (nz - 1)), z1 = Math.ceil(r.u1 * (nz - 1));
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) m = Math.max(m, grid[z * nx + x] ?? 0);
  return m;
}

export default function SpectroExplorer(p: Props) {
  const t = (k: string, prm?: Record<string, string | number>) => translate(p.locale, k, prm);
  const reduce = useMemo(() => prefersReducedMotion(), []);
  const [spec, setSpec] = useState<(Spectrogram & { landmarks?: Landmarks }) | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [backend, setBackend] = useState<string | null>(null);
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const [flatOnly, setFlatOnly] = useState(false);
  const [step, setStep] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false); // tour autoplay
  const playingRef = useRef(false); playingRef.current = playing;
  const [readout, setReadout] = useState('');
  const stage = useRef<HTMLDivElement>(null);
  const map = useRef<HTMLCanvasElement>(null);
  const mapFrame = useRef<PlotFrame | null>(null);
  const mapHead = useRef<HTMLSpanElement>(null);
  const mapProbe = useRef<HTMLSpanElement>(null);
  const [sceneRequested, setSceneRequested] = useState(false);
  const labels = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const leader = useRef<SVGLineElement>(null);
  const pinEl = useRef<SVGCircleElement>(null);
  const ex = useRef<Explorer | null>(null);
  const client = useRef<Promise<AnalysisClient> | null>(null);
  const probe = useRef<{ s: number; u: number } | null>(null);
  const transport = useRef({ sec: 0, playing: false, at: 0 });
  const repaintMap = useRef<(() => void) | null>(null);

  const nyq = (spec?.sampleRate ?? p.sampleRate) / 2;
  const axis: FreqAxis = useMemo(() => ({ log: p.log, fMin: p.log ? FMIN : 0, nyq }), [p.log, nyq]);
  const duration = p.signal ? p.signal.length / p.sampleRate : 0;

  /* ---- STFT in the analysis worker (4096-point Hann, 512 hop: fine bass resolution) ---- */
  useEffect(() => {
    setSpec(null); setFailed(null);
    if (!p.signal) return;
    const controller = new AbortController();
    client.current ??= import('../../lib/worker-client').then(({ AnalysisClient }) => new AnalysisClient());
    void client.current.then((c) => c.stft(p.signal!, p.sampleRate, { fftSize: 4096, hopSize: 512, window: 'hann', scaling: 'amplitude', center: true, dbFloor: -200 }, { signal: controller.signal, landmarks: true }))
      .then((s) => { if (!controller.signal.aborted) setSpec(s); })
      .catch((e) => { if (!controller.signal.aborted) setFailed(e?.code ?? 'E_INTERNAL'); });
    return () => controller.abort();
  }, [p.signal, p.sampleRate]);
  useEffect(() => () => { void client.current?.then((c) => c.dispose()); }, []);

  // The landscape starts at −100 dBFS (or the chosen range, if narrower) so the recording's noise floor lies
  // flat and the music stands out as relief. The 2D view below keeps the full range.
  const dbLo = Math.max(p.dbMin, -100);
  const nx = spec ? Math.min(NX, spec.frames) : 0;
  const grid = useMemo(() => (spec ? heightGrid(spec, nx, NZ, axis, dbLo, p.dbMax) : null), [spec, nx, axis, dbLo, p.dbMax]);
  const landmarks = spec?.landmarks;
  const steps = useMemo(() => (landmarks ? tourSteps(landmarks, duration, axis, p.clipId.includes('piano'), p.locale) : []), [landmarks, duration, axis, p.clipId, p.locale]);
  const stepsRef = useRef(steps); stepsRef.current = steps;

  /* ---- CPU heatmap: the listening view also works without graphics acceleration ---- */
  useEffect(() => {
    const canvas = map.current;
    if (!canvas || !grid || !duration || nx < 1) return;
    const texture = document.createElement('canvas');
    texture.width = nx;
    texture.height = NZ;
    const ctx = texture.getContext('2d')!;
    const raster = ctx.createImageData(nx, NZ);
    for (let y = 0; y < NZ; y++) {
      for (let x = 0; x < nx; x++) colormap(grid[(NZ - 1 - y) * nx + x], raster.data, (y * nx + x) * 4);
    }
    const paint = () => {
      ctx.putImageData(raster, 0, 0); // every time: a graphics restart wipes this canvas as well
      const frame = setupPlot(canvas,
        { min: 0, max: duration, label: t('spectro.axisTime') },
        { min: axis.fMin, max: axis.nyq, scale: axis.log ? 'log' : 'linear', label: t('spectro.axisFreq'), format: formatHz },
        { padding: { l: 62, r: 14 } });
      mapFrame.current = frame;
      frame.ctx.imageSmoothingEnabled = false;
      frame.ctx.drawImage(texture, frame.plot.x, frame.plot.y, frame.plot.w, frame.plot.h);
      paintMapMarkers(transport.current.sec);
    };
    repaintMap.current = paint;
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    addEventListener('labsound:theme', paint);
    // When the graphics process restarts, the browser wipes 2D canvases too and says so once they can be painted again.
    canvas.addEventListener('contextrestored', paint);
    paint();
    return () => { observer.disconnect(); canvas.removeEventListener('contextrestored', paint); removeEventListener('labsound:theme', paint); mapFrame.current = null; repaintMap.current = null; };
  }, [grid, duration, axis, p.locale]);

  function paintMapMarkers(sec: number) {
    const f = mapFrame.current;
    const head = mapHead.current, marker = mapProbe.current, current = probe.current;
    if (!f || !head || !marker) return;
    head.hidden = sec <= 0;
    head.style.left = `${f.xToPx(Math.min(sec, duration))}px`;
    head.style.top = `${f.plot.y}px`;
    head.style.height = `${f.plot.h}px`;
    marker.hidden = !current;
    if (current) {
      marker.style.left = `${f.xToPx(current.s * duration)}px`;
      marker.style.top = `${f.yToPx(hzAt(current.u, axis))}px`;
    }
  }

  function pick(clientX: number, clientY: number): Hit | null {
    if (mode === '3d' || stepRef.current != null) return ex.current?.pick(clientX, clientY) ?? null;
    const f = mapFrame.current, bounds = map.current?.getBoundingClientRect();
    if (!f || !bounds) return null;
    const s = (clientX - bounds.left - f.plot.x) / f.plot.w;
    const u = 1 - (clientY - bounds.top - f.plot.y) / f.plot.h;
    return s >= 0 && s <= 1 && u >= 0 && u <= 1 ? { s, u, level: 0 } : null;
  }

  /* ---- scene lifecycle ---- */
  useEffect(() => {
    const host = stage.current;
    if (!sceneRequested || !grid || !host) return;
    setBackend(null);
    let cancelled = false;
    const cs = getComputedStyle(host);
    const v = (n: string, f: string) => cs.getPropertyValue(n).trim() || f;
    import('./explorerScene').then(async (m) => {
      if (cancelled) return;
      try {
        const e = await m.createExplorer(host, { grid, nx, nz: NZ, reduce, ink: v('--sx-ink', '#CFC6F5'), accent: v('--lemon', '#FFE14D'), highlight: v('--pink', '#FF3D8B'),
          onLost: () => { if (!cancelled) fallBack(); } });
        if (cancelled) { e.dispose(); return; }
        ex.current = e; setBackend(e.backend);
        const p3 = m.pose3d(e.aspect);
        e.go(mode === '2d' ? m.pose2d(e.aspect) : p3, 0);
        e.onFrame(() => placeOverlay());
        e.invalidate();
        if (stepRef.current != null) goStep(stepRef.current, playingRef.current);
      } catch { if (!cancelled) fallBack(); }
    }).catch(() => { if (!cancelled) fallBack(); });
    return () => { cancelled = true; cancelTour(); ex.current?.dispose(); ex.current = null; };
  }, [grid, sceneRequested]);
  function fallBack() {
    cancelTour();
    ex.current?.dispose();
    ex.current = null;
    setSceneRequested(false);
    setBackend(null);
    setFlatOnly(true);
    setMode('2d');
    setStep(null);
    setPlaying(false);
    // Mounting the 3D scene on the shared stage clears the 2D map: repaint it now, and again once the layout settles.
    repaintMap.current?.();
    requestAnimationFrame(() => repaintMap.current?.());
  }

  /* ---- playhead: extrapolate between engine position reports for smooth 60 fps motion ---- */
  useEffect(() => {
    if (!duration) return;
    let raf = 0;
    const tick = () => {
      const tr = transport.current;
      const sec = tr.playing ? tr.sec + (performance.now() - tr.at) / 1000 : tr.sec;
      ex.current?.setPlayhead(sec > 0 ? Math.min(1, sec / duration) : null);
      paintMapMarkers(sec);
      if (stage.current) stage.current.dataset.playhead = formatFixed(sec, 2, 'en');
      if (tr.playing) raf = requestAnimationFrame(tick);
    };
    const off = onPosition((sec, isPlaying) => {
      transport.current = { sec, playing: isPlaying, at: performance.now() };
      cancelAnimationFrame(raf);
      tick();
    });
    return () => { off(); cancelAnimationFrame(raf); };
  }, [duration, backend, axis, mode]);

  /* ---- tour ---- */
  const timer = useRef(0);
  /** The rise step's delayed camera drift (review #11): tracked so a pause, takeover, step change, scene replacement
   *  or unmount cancels it, and checked against `tourGen` so a stale callback never moves the camera. */
  const driftTimer = useRef(0);
  const tourGen = useRef(0);
  function cancelTour() { clearTimeout(timer.current); clearTimeout(driftTimer.current); tourGen.current++; }
  function goStep(i: number | null, auto: boolean) {
    cancelTour();
    const gen = tourGen.current;
    setStep(i); setPlaying(auto && i != null);
    const e = ex.current;
    if (!e) return;
    e.setDrift(null);
    if (i == null) { e.setHighlight(null); return; }
    const st = stepsRef.current[i];
    if (!st) return;
    import('./explorerScene').then((m) => {
      if (gen !== tourGen.current || ex.current !== e) return; // superseded while the module loaded
      const target = st.pose === 'p2' ? m.pose2d(e.aspect) : st.pose === 'p3' ? m.pose3d(e.aspect) : (e.aspect < 0.9 ? { ...st.pose, tx: 0, tz: 0, dist: (st.pose.dist ?? 3.3) * m.narrowScale(e.aspect) } : st.pose);
      e.go(target, st.id === 'rise' ? 2600 : 1700);
      setMode((target.morph ?? 1) > 0.5 ? '3d' : '2d');
      e.setHighlight(st.region && grid ? { ...st.region, h: regionPeak(grid, nx, NZ, st.region) } : null);
      if (st.id === 'rise' && !reduce) driftTimer.current = window.setTimeout(() => { if (gen === tourGen.current && ex.current === e) e.setDrift(0.05); }, 2700);
    });
    if (auto && i < stepsRef.current.length - 1) timer.current = window.setTimeout(() => goStep(i + 1, true), st.id === 'flat' ? 3800 : STEP_MS);
  }
  const userTookOver = () => {
    // Pause or manual control: no further step and no delayed drift. The camera move already under way is allowed
    // to finish (stopping it would freeze the view half-way between the flat map and the landscape).
    cancelTour();
    if (playing) setPlaying(false);
    ex.current?.setDrift(null);
  };
  useEffect(() => () => cancelTour(), []);

  /* ---- overlay placement (runs once per rendered frame, direct DOM writes) ---- */
  const stepRef = useRef(step); stepRef.current = step;
  function placeOverlay() {
    const e = ex.current, box = labels.current, host = stage.current;
    if (!e || !box || !host) return;
    const morph = e.pose.morph;
    for (const el of Array.from(box.children) as HTMLElement[]) {
      const s = +el.dataset.s!, u = +el.dataset.u!, lv = +(el.dataset.l ?? 0);
      const pt = e.project(s, u, lv);
      const fade = el.dataset.kind === 'level' ? Math.max(0, Math.min(1, (morph - 0.3) / 0.5)) : 1;
      el.style.transform = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px)`;
      el.style.opacity = pt.ok ? String(fade) : '0';
    }
    // tour callout leader line from the card to the measured feature
    const st = stepRef.current != null ? stepsRef.current[stepRef.current] : null;
    const line = leader.current, pin = pinEl.current, c = card.current;
    if (line && pin && c) {
      if (st?.pin && grid) {
        const ix = Math.round(st.pin.s * (nx - 1)), iz = Math.round(st.pin.u * (NZ - 1));
        const pt = e.project(st.pin.s, st.pin.u, grid[iz * nx + ix] ?? 0);
        const hr = host.getBoundingClientRect(), cr = c.getBoundingClientRect();
        const cx = Math.max(cr.left, Math.min(cr.right, hr.left + pt.x)) - hr.left, cy = pt.y < cr.top - hr.top ? cr.top - hr.top : cr.bottom - hr.top;
        line.setAttribute('x1', String(cx)); line.setAttribute('y1', String(cy));
        line.setAttribute('x2', String(pt.x)); line.setAttribute('y2', String(pt.y));
        pin.setAttribute('cx', String(pt.x)); pin.setAttribute('cy', String(pt.y));
        line.style.opacity = pin.style.opacity = pt.ok ? '1' : '0';
      } else { line.style.opacity = '0'; pin.style.opacity = '0'; }
    }
  }
  useEffect(() => { placeOverlay(); ex.current?.invalidate(); }, [step, mode, spec, p.locale]);

  /* ---- reading a point: exact STFT bin under the pointer ---- */
  function describe(s: number, u: number): string {
    if (!spec) return '';
    const hz = hzAt(u, axis);
    const f = Math.max(0, Math.min(spec.frames - 1, Math.round(s * (spec.frames - 1))));
    const b = Math.max(1, Math.min(spec.bins - 1, Math.round((hz / nyq) * (spec.bins - 1))));
    const db = spec.db[f * spec.bins + b];
    const binHz = (b / (spec.bins - 1)) * nyq;
    return t('sx.read', { time: formatFixed(s * duration, 2, p.locale), freq: formatNumber(Math.round(binHz), p.locale), note: noteLabel(binHz, p.locale) || '—', level: db <= -199 ? '−∞' : formatFixed(db, 1, p.locale) });
  }
  function showProbe(hit: Hit | null, clientX?: number, clientY?: number) {
    const e = ex.current, el = tip.current, host = stage.current;
    e?.setProbe(hit);
    probe.current = hit ? { s: hit.s, u: hit.u } : probe.current;
    if (!el || !host) return;
    if (!hit) { el.hidden = true; return; }
    const text = describe(hit.s, hit.u);
    el.textContent = text; el.hidden = false;
    setReadout(text);
    paintMapMarkers(transport.current.sec);
    const hr = host.getBoundingClientRect();
    let x: number, y: number;
    if (clientX != null && clientY != null) { x = clientX - hr.left; y = clientY - hr.top; }
    else if (mode === '3d' && e) { const pt = e.project(hit.s, hit.u, hit.level); x = pt.x; y = pt.y; }
    else { el.hidden = true; return; }
    const w = el.offsetWidth, flip = x + 16 + w > hr.width;
    el.style.transform = `translate(${Math.max(4, flip ? x - w - 14 : x + 14).toFixed(0)}px, ${Math.max(4, y - 44).toFixed(0)}px)`;
  }

  /* ---- pointer: drag orbits (3D) or scrubs (2D); click seeks; wheel/pinch zooms ---- */
  const drag = useRef<{ x: number; y: number; moved: boolean; id: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const engaged = useRef(false);
  const seekAt = (clientX: number, clientY: number) => {
    const hit = pick(clientX, clientY);
    if (hit && duration) requestSeek(hit.s * duration);
  };
  const fromOverlay = (ev: Event) => Boolean((ev.target as Element | null)?.closest?.('.sx__card, .sx__status'));
  const onDown = (ev: PointerEvent) => {
    if (fromOverlay(ev) || !spec) return;
    const el = ev.currentTarget as HTMLElement;
    el.setPointerCapture?.(ev.pointerId);
    pointers.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    drag.current = { x: ev.clientX, y: ev.clientY, moved: false, id: ev.pointerId };
    engaged.current = true;
    userTookOver();
  };
  const onMove = (ev: PointerEvent) => {
    const e = ex.current; if (!e && mode === '3d') return;
    if (!drag.current && fromOverlay(ev)) { showProbe(null); return; }
    const prev = pointers.current.get(ev.pointerId);
    if (prev && pointers.current.size === 2) { // pinch
      const other = [...pointers.current.entries()].find(([id]) => id !== ev.pointerId)![1];
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(ev.clientX - other.x, ev.clientY - other.y);
      if (d0 > 0 && d1 > 0) e?.zoom(d0 / d1);
      pointers.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (drag.current) drag.current.moved = true;
      return;
    }
    const d = drag.current;
    if (d && d.id === ev.pointerId) {
      const dx = ev.clientX - d.x, dy = ev.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      d.moved = true;
      if (mode === '3d') e?.orbit(-dx * 0.006, -dy * 0.005);
      else seekAt(ev.clientX, ev.clientY);
      d.x = ev.clientX; d.y = ev.clientY;
      pointers.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      showProbe(null);
      return;
    }
    if (ev.pointerType === 'mouse') showProbe(pick(ev.clientX, ev.clientY), ev.clientX, ev.clientY);
  };
  const onUp = (ev: PointerEvent) => {
    const d = drag.current;
    pointers.current.delete(ev.pointerId);
    if (d && d.id === ev.pointerId) {
      if (!d.moved) {
        const hit = pick(ev.clientX, ev.clientY);
        showProbe(hit, ev.clientX, ev.clientY);
        if (hit && duration) { requestSeek(hit.s * duration); p.onExplore?.(describe(hit.s, hit.u)); }
      }
      drag.current = null;
    }
  };
  useEffect(() => {
    const el = stage.current; if (!el) return;
    const wheel = (ev: WheelEvent) => {
      // Trackpad pinch arrives as ctrl+wheel. A plain wheel only zooms once the scene has been used,
      // so scrolling the page past it is never hijacked.
      if (!ex.current || (!ev.ctrlKey && !engaged.current)) return;
      ev.preventDefault(); userTookOver();
      ex.current.zoom(Math.exp(ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0015)));
    };
    const leave = () => { engaged.current = false; if (tip.current) tip.current.hidden = true; ex.current?.setProbe(null); };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('pointerleave', leave);
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('pointerleave', leave); };
  }, [backend]);

  /* ---- keyboard ---- */
  const onKey = (ev: KeyboardEvent) => {
    const e = ex.current; if (!spec || fromOverlay(ev)) return;
    const k = ev.key;
    if (e && mode === '3d' && ev.shiftKey && k.startsWith('Arrow')) {
      ev.preventDefault(); userTookOver();
      if (k === 'ArrowLeft') e.orbit(0.12, 0); if (k === 'ArrowRight') e.orbit(-0.12, 0);
      if (k === 'ArrowUp') e.orbit(0, -0.08); if (k === 'ArrowDown') e.orbit(0, 0.08);
      return;
    }
    const cur = probe.current ?? { s: 0.35, u: uAt(440, axis) };
    let next: { s: number; u: number } | null = null;
    const semis = 1 / (12 * Math.log2(axis.nyq / Math.max(1, axis.fMin)));
    if (k === 'ArrowRight') next = { s: Math.min(1, cur.s + 0.01), u: cur.u };
    if (k === 'ArrowLeft') next = { s: Math.max(0, cur.s - 0.01), u: cur.u };
    if (k === 'ArrowUp') next = { s: cur.s, u: Math.min(1, cur.u + (axis.log ? semis : 0.01)) };
    if (k === 'ArrowDown') next = { s: cur.s, u: Math.max(0, cur.u - (axis.log ? semis : 0.01)) };
    if (k === '+' || k === '=') { ev.preventDefault(); e?.zoom(0.88); return; }
    if (k === '-' || k === '_') { ev.preventDefault(); e?.zoom(1.14); return; }
    if (k === '2' || k === '3') { ev.preventDefault(); switchMode(k === '2' ? '2d' : '3d'); return; }
    if (k === 'Enter' && probe.current && duration) { ev.preventDefault(); requestSeek(probe.current.s * duration); p.onExplore?.(describe(probe.current.s, probe.current.u)); return; }
    if (next && grid) {
      ev.preventDefault(); userTookOver();
      const ix = Math.round(next.s * (nx - 1)), iz = Math.round(next.u * (NZ - 1));
      showProbe({ ...next, level: grid[iz * nx + ix] });
    }
  };

  function switchMode(m: '2d' | '3d') {
    if (m === '3d' && flatOnly) return;
    setMode(m);
    userTookOver();
    if (stepRef.current != null) goStep(null, false);
    if (m === '2d') {
      setSceneRequested(false);
      setBackend(null);
      return;
    }
    setSceneRequested(true);
    const e = ex.current;
    if (e) void import('./explorerScene').then((mod) => {
      if (ex.current === e && stepRef.current == null) e.go(mod.pose3d(e.aspect), 1600);
    });
  }
  function reset() { userTookOver(); switchMode(mode); }

  /* ---- axis labels (positions in data space; placed each frame) ---- */
  const ticks = useMemo(() => {
    if (!spec) return [];
    const out: { key: string; s: number; u: number; l?: number; text: string; kind: string }[] = [];
    for (const v of niceTicks(0, duration, 6)) if (v <= duration) out.push({ key: `t${v}`, s: v / duration, u: -0.07, text: formatNumber(v, p.locale), kind: 'time' });
    const fticks = axis.log ? [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000] : niceTicks(0, nyq, 5);
    for (const f of fticks) if (f >= axis.fMin && f <= nyq) out.push({ key: `f${f}`, s: -0.035, u: uAt(f, axis), text: formatHz(f), kind: 'freq' });
    out.push({ key: 'l1', s: -0.035, u: -0.02, l: 1, text: `${p.dbMax}`, kind: 'level' });
    out.push({ key: 'l5', s: -0.035, u: -0.02, l: 0.5, text: `${(p.dbMax + dbLo) / 2}`, kind: 'level' });
    out.push({ key: 'at', s: 0.5, u: -0.17, text: t('spectro.axisTime'), kind: 'title time' });
    out.push({ key: 'af', s: -0.1, u: 0.55, text: t('spectro.axisFreq'), kind: 'title freq' });
    out.push({ key: 'al', s: -0.03, u: -0.02, l: 1.18, text: t('spectro.axisLevel'), kind: 'title level' });
    return out;
  }, [spec, duration, axis, nyq, dbLo, p.dbMax, p.locale]);

  const st = step != null ? steps[step] : null;
  const stepText = st ? t(`sx.tour.${st.id}${st.params?.piano ? 'Piano' : ''}`, st.params ?? {}) : '';
  const lastStep = steps.length - 1;

  return (
    <figure class="sx room-key-scope" data-mode={mode} data-ready={backend ? '' : undefined} data-step={st?.id}>
      <div class="sx__stage room-key-target" data-cpu={mode === '2d' && !st ? '' : undefined} ref={stage} tabIndex={0} role="group" aria-roledescription={t('sx.roledesc')}
        aria-label={t('sx.label')} aria-describedby="sx-hint sx-keys"
        onPointerDown={onDown as any} onPointerMove={onMove as any} onPointerUp={onUp as any}
        onPointerCancel={() => { pointers.current.clear(); drag.current = null; }} onKeyDown={onKey as any}>
        {!spec && !failed && <p class="sx__status" role="status">{t('spectro.computing')}</p>}
        {failed && <p class="sx__status" role="status">{t(`errors.${failed}`)}</p>}
        {mode === '3d' && !backend && spec && <p class="sx__status" role="status">{t('common.loading')}</p>}
        <canvas class="sx__map" ref={map} aria-hidden="true" />
        <span class="sx__map-line" ref={mapHead} hidden aria-hidden="true" />
        <span class="sx__map-probe" ref={mapProbe} hidden aria-hidden="true" />
        <div class="sx__labels" ref={labels} aria-hidden="true">
          {ticks.map((k) => <span key={k.key} class={`sx__tick sx__tick--${k.kind.split(' ').join(' sx__tick--')}`} data-kind={k.kind.split(' ').pop()} data-s={k.s} data-u={k.u} data-l={k.l ?? 0}>{k.text}</span>)}
        </div>
        <svg class="sx__leader" aria-hidden="true"><line ref={leader} /><circle ref={pinEl} r="7" /></svg>
        {st && (
          <div class="sx__card" ref={card} data-step={st.id}>
            <p class="sx__cardtext" aria-live="polite">{stepText}</p>
            <div class="sx__cardnav">
              <button type="button" class="sx__nav" aria-label={t('sx.prev')} disabled={step === 0} onClick={() => goStep(Math.max(0, step! - 1), false)}>‹</button>
              <ol class="sx__dots" aria-label={t('sx.progress', { n: step! + 1, total: steps.length })}>
                {steps.map((s2, i) => <li key={s2.id} data-on={i === step ? '' : undefined} data-done={i < step! ? '' : undefined}>
                  <button type="button" aria-label={t(`sx.stepName.${s2.id}`)} aria-current={i === step ? 'step' : undefined} onClick={() => goStep(i, false)} />
                </li>)}
              </ol>
              {step! < lastStep
                ? <button type="button" class="sx__nav" aria-label={t('sx.next')} onClick={() => goStep(step! + 1, false)}>›</button>
                : <button type="button" class="sx__nav sx__nav--done" onClick={() => goStep(null, false)}>{t('sx.done')}</button>}
            </div>
            {playing && <span class="sx__progress" key={`${step}`} aria-hidden="true" />}
          </div>
        )}
        <div class="sx__tip" ref={tip} hidden aria-hidden="true" />
      </div>
      <div class="sx__bar">
        <div class="seg" role="group" aria-label={t('sx.viewGroup')}>
          <button type="button" aria-pressed={mode === '2d'} onClick={() => switchMode('2d')} disabled={!spec}>{t('sx.flat')}</button>
          <button type="button" aria-pressed={mode === '3d'} onClick={() => switchMode('3d')} disabled={!spec || flatOnly}>{t('sx.landscape')}</button>
        </div>
        {backend && (mode === '3d' || st) && <div class="sx__tourctl">
          <button type="button" class="btn btn--small" disabled={!backend || !steps.length}
            onClick={() => (playing ? userTookOver() : goStep(step == null || step >= lastStep ? 0 : step, true))}>
            {playing ? t('sx.pauseTour') : step == null || step >= lastStep ? t('sx.startTour') : t('sx.resumeTour')}
          </button>
          <button type="button" class="btn btn--small" onClick={reset} disabled={!backend}>{t('spectro.resetView')}</button>
        </div>}
      </div>
      <figcaption class="sx__caption">
        {flatOnly && <span role="status">{t('engRoomsA.uFlat')}</span>}
        <span class="sx__readout" aria-live="polite">{readout}</span>
        <span id="sx-hint">{t(mode === '3d' ? 'sx.hint3d' : 'engRoomsA.uHint')}</span>
        <span id="sx-keys" class="room-key-hint">{t(mode === '3d' ? 'engRoomsA.uKeys3d' : 'engRoomsA.uKeys')}</span>
        <span>{t('spectro.legend', { min: dbLo, max: p.dbMax })} <span data-depth-min="understand">{t('sx.method')}</span></span>
        {backend && <span class="small">{t('spectro.gpuNote', { backend })}</span>}
      </figcaption>
    </figure>
  );
}
