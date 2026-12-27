/** Stereo Space sends the same matrix-processed PCM to the shared transport and both visualizations. */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import type { Locale } from '../../contracts';
import { correlation } from '../../lib/dsp/stereo';
import { dict, translate, formatFixed, formatNumber } from '../../lib/i18n';
import { requireBudget } from '../../lib/memory/budget';
import { downloadText } from '../../lib/state/depth';
import { loadManifest, type Clip } from '../../lib/state/library';
import ClipLoadStatus from '../ClipLoadStatus';
import { useClipLoad, useHeld } from '../useClipLoad';
import { SpatialToggle, SpatialView, useSpatialView } from '../spatial/SpatialView';
import { useRoomLoop } from '../spatial/useRoomLoop';
import { processStereo, readSample, stereoCsv, TRAIL_SIZE, trailStart, wrapFrame, type StereoParams, type StereoSample } from './stereoTrail';

import { stampRoom } from '../../lib/engagement/progress';
import RoomOpening, { RoomPlayButton } from '../waves/RoomOpening';

export default function StereoStage({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const text = dict(locale).spatial;
  const [clips, setClips] = useState<Clip[]>([]);
  const [clipId, setClipId] = useState('jazz-trio');
  const clip = clips.find((entry) => entry.id === clipId);
  const load = useClipLoad(clip, 2);
  const [whole, setWhole] = useState<ReturnType<typeof processStereo> & { partial: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [p, setP] = useState<StereoParams>({ w: 1, b: 0, inv: false, mono: false });
  const spatial = useSpatialView(locale);
  const { mode, setMode } = spatial;
  const [heard, setHeard] = useState(false);
  const [moved, setMoved] = useState<number>();
  const [cancelled, setCancelled] = useState<number>();
  const balance = (b: number) => {
    if (b === p.b) return;
    setP((q) => ({ ...q, b }));
    if (b !== 0) setMoved(b);
  };
  const [sample, setSample] = useState<StereoSample>();
  const [offset, setOffset] = useState(0);
  const [corr, setCorr] = useState<number | null>(null);
  const scope = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const source = useCallback(() => whole!.audio, [whole]);
  const { playing, busy, error, toggle, stop, positions } = useRoomLoop('stereo-stage', whole ? source : null, -18, whole?.partial ? 'click-reduced' : 'exact');
  // The controls keep working on what is playing; the whole recording takes over at the next Play.
  const latest = load.full ?? load.prefix;
  const audio = useHeld(latest, playing || busy);
  // The stamp (and the reveal) need the change to be heard: the sound must be playing with the new balance or the cancelled mix.
  useEffect(() => {
    if (heard || !playing || (moved === undefined && cancelled === undefined)) return;
    setHeard(true);
    stampRoom('exhibit.stereo');
  }, [heard, playing, moved, cancelled]);

  useEffect(() => {
    let live = true;
    loadManifest().then((m) => { if (live) setClips(m.clips); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!audio) { setWhole(null); return; }
    try {
      requireBudget(audio.frames * Float32Array.BYTES_PER_ELEMENT * 4);
      const partial = 'partial' in audio;
      const next = processStereo(audio, p);
      // Whole-clip numbers are measured on the whole recording only.
      setWhole({ ...next, partial, ...(partial && { mono: null, corr: null }) });
      const dip = !partial && p.inv && p.mono && next.mono !== null && next.mono < -12 ? next.mono : undefined;
      setCancelled(dip);
      setSample(undefined);
    } catch { setFailed(true); }
  }, [audio, p]);

  const loadScene = useCallback(async (host: HTMLElement) => {
    const { makeStereoScene } = await import('./stereoScene');
    return makeStereoScene(host, whole!.audio, positions, text.time, setSample);
  }, [whole, positions, text.time]);

  useEffect(() => {
    if (!playing || !whole) { setCorr(null); return; }
    const left = new Float32Array(TRAIL_SIZE), right = new Float32Array(TRAIL_SIZE);
    let last = -Infinity;
    return positions.subscribe(() => {
      const now = performance.now();
      if (now - last < 160) return;
      last = now;
      const clip = positions.getAudio() ?? whole.audio;
      const start = trailStart(clip, positions.get());
      const count = Math.min(clip.frames, TRAIL_SIZE);
      for (let i = 0; i < count; i++) {
        const frame = wrapFrame(start + i, clip.frames);
        left[i] = clip.float[0][frame];
        right[i] = clip.float[1][frame];
      }
      setCorr(correlation(left, right, { start: 0, end: count }));
    });
  }, [playing, whole, positions]);

  useEffect(() => {
    const c = scope.current;
    if (!c || !whole || mode !== '2d') return;
    const ctx = c.getContext('2d')!;
    let raf = 0, visible = false;
    const accent = getComputedStyle(c).getPropertyValue('--room').trim();
    const draw = () => {
      raf = 0;
      const clip = positions.getAudio() ?? whole.audio, start = trailStart(clip, positions.get());
      const count = Math.min(clip.frames, TRAIL_SIZE);
      const dpr = Math.min(1.5, devicePixelRatio || 1), size = Math.round(c.clientWidth * dpr);
      if (c.width !== size || c.height !== size) { c.width = size; c.height = size; }
      const center = size / 2, radius = size * 0.455;
      ctx.fillStyle = '#120a2e'; ctx.fillRect(0, 0, size, size);
      ctx.strokeStyle = '#f4f1ff38'; ctx.lineWidth = dpr;
      ctx.beginPath(); ctx.arc(center, center, radius, 0, Math.PI * 2);
      ctx.moveTo(center, center - radius); ctx.lineTo(center, center + radius);
      ctx.moveTo(center - radius, center); ctx.lineTo(center + radius, center); ctx.stroke();
      ctx.fillStyle = accent;
      for (let i = 0; i < count; i++) {
        const frame = wrapFrame(start + i, clip.frames);
        const l = clip.float[0][frame], r = clip.float[1][frame];
        ctx.fillRect(center + (l - r) * radius, center - (l + r) * radius, 1.5 * dpr, 1.5 * dpr);
      }
      if (sample) {
        ctx.fillStyle = '#f4f1ff';
        ctx.beginPath();
        ctx.arc(center + (sample.left - sample.right) * radius, center - (sample.left + sample.right) * radius, 4 * dpr, 0, 2 * Math.PI);
        ctx.fill();
      }
    };
    const invalidate = () => { if (visible && !document.hidden && !raf) raf = requestAnimationFrame(draw); };
    const intersection = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; invalidate(); });
    const resize = new ResizeObserver(invalidate);
    intersection.observe(c);
    resize.observe(c);
    const unsubscribe = positions.subscribe(invalidate);
    document.addEventListener('visibilitychange', invalidate);
    return () => {
      intersection.disconnect();
      resize.disconnect();
      unsubscribe();
      document.removeEventListener('visibilitychange', invalidate);
      cancelAnimationFrame(raf);
    };
  }, [whole, mode, positions, sample]);

  const inspect = (index: number) => {
    const clip = positions.getAudio() ?? whole?.audio;
    if (!clip) return;
    setOffset(index);
    setSample(readSample(clip, wrapFrame(trailStart(clip, positions.get()) + index, clip.frames)));
  };
  const exportWindow = () => {
    const clip = positions.getAudio() ?? whole?.audio;
    if (clip) downloadText('labsound-stereo-phase-space.csv', stereoCsv(clip, trailStart(clip, positions.get())), 'text/csv');
  };
  const readout = sample ? t('spatial.stereoReadout', {
    frame: sample.frame, ms: formatFixed(sample.frame / sample.sampleRate * 1000, 3, locale),
    l: formatFixed(sample.left, 6, locale), r: formatFixed(sample.right, 6, locale),
    m: formatFixed(sample.mid, 6, locale), s: formatFixed(sample.side, 6, locale),
  }) : '';

  const onStage = (e: PointerEvent) => {
    if (!dragging.current && e.type === 'pointermove') return;
    const r = stage.current!.getBoundingClientRect();
    const b = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
    balance(Math.round(b * 20) / 20);
  };
  const c = (playing ? corr : null) ?? whole?.corr ?? null;
  const cPos = c === null ? 50 : ((c + 1) / 2) * 100;

  return (
    <div class="st">
      <RoomOpening locale={locale} question={t('engRoomsA.sQuestion')} nextAction={t('engRoomsA.sNext')}
        options={[{ id: 'yes', label: t('engRoomsA.sYes') }, { id: 'no', label: t('engRoomsA.sNo') }]}
        correct={heard && moved !== undefined ? 'yes' : undefined}
        reveal={!heard ? undefined : cancelled !== undefined && p.inv && p.mono
          ? cancelled === -Infinity ? t('engRoomsA.sCancelAll') : t('engRoomsA.sCancel', { db: formatFixed(-cancelled, 1, locale) })
          : moved === undefined ? undefined : t('engRoomsA.sReveal', {
            quieter: t(moved > 0 ? 'engRoomsA.sLeft' : 'engRoomsA.sRight'),
            louder: t(moved > 0 ? 'engRoomsA.sRight' : 'engRoomsA.sLeft'),
          })}
        action={<><RoomPlayButton play={t('stereo.play')} stop={t('waves.stop')} disabled={!whole || busy} playing={playing} onClick={toggle} />
          <ClipLoadStatus locale={locale} load={load} waiting={audio !== latest} /></>}>
        <div class="st__stage" ref={stage} onPointerDown={(e) => { dragging.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); onStage(e); }}
          onPointerMove={onStage} onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }} aria-hidden="true">
          <span class="st__spk st__spk--l">L</span><span class="st__spk st__spk--r">R</span>
          <span class="st__image" ref={(el) => { if (el) { const wPct = Math.max(4, Math.min(1.8, p.mono ? 0 : p.w) * 34); el.style.width = `${wPct}%`; el.style.left = `${50 + p.b * 34}%`; } }} />
          <span class="st__head">◡</span>
        </div>
        <label class="field"><span class="label">{t('stereo.balance')}</span>
          <span class="room-range"><input type="range" aria-label={t('stereo.balance')} min={-1} max={1} step={0.05} value={p.b} onInput={(e) => balance(e.currentTarget.valueAsNumber)} /><output aria-live="off">{p.b === 0 ? t('stereo.centre') : p.b < 0 ? `${t('stereo.left')} ${formatFixed(-p.b * 100, 0, locale)} %` : `${t('stereo.right')} ${formatFixed(p.b * 100, 0, locale)} %`}</output></span></label>
        <p class="small st__gesture">{t('engRoomsA.sDrag')}</p>
      </RoomOpening>
      <div class="st__left">
        <p class="small"><span class="evidence">{t('common.illustrative')}</span> {t('stereo.stageNote')}</p>
        <label class="field"><span class="label">{t('stereo.recording')}</span>
          <select value={clipId} onChange={(e) => { stop(); setWhole(null); setFailed(false); setSample(undefined); setClipId(e.currentTarget.value); }}>
            <ClipOptions clips={clips} locale={locale} />
          </select></label>
        {clip?.native?.channels === 1 && <p class="small note">{clip.concept[locale]}</p>}
        <ClipCredit clip={clip} locale={locale} />
        <label class="field"><span class="label">{t('stereo.width')}</span>
          <span class="room-range"><input type="range" aria-label={t('stereo.width')} min={0} max={1.8} step={0.05} value={p.w} onInput={(e) => setP({ ...p, w: +(e.target as HTMLInputElement).value })} /><output aria-live="off">{formatFixed(p.w * 100, 0, locale)} %</output></span></label>
        <label class="if__check"><input type="checkbox" checked={p.inv} onChange={(e) => setP({ ...p, inv: (e.target as HTMLInputElement).checked })} /> {t('stereo.invert')}</label>
        <label class="if__check"><input type="checkbox" checked={p.mono} onChange={(e) => setP({ ...p, mono: (e.target as HTMLInputElement).checked })} /> {t('stereo.monoTry')}</label>
        {p.mono && <p class="small note">{t('stereo.monoWarn')}</p>}
        {(failed || error) && <p role="status">{t('errors.E_DECODE_FAILED')}</p>}
        <p class="small note note--safety">{t('safety.short')}</p>
      </div>
      <div class="st__right">
        <div class="spatial__header">
          <h3>{text.stereoTitle}</h3>
          <SpatialToggle locale={locale} mode={mode} setMode={setMode} />
        </div>
        {mode === '3d' && <p class="small">{text.stereoIntro}</p>}
        {spatial.mountScene && whole && <SpatialView locale={locale} label={text.stereoTitle} load={loadScene}
          presets={[text.stereoTime, text.stereoMs, text.stereoFront]} readout={readout}
          hidden={mode === '2d'} onFallback={spatial.onFallback} onContextChange={spatial.onContextChange} />}
        {mode === '2d' ? <>
            {spatial.notice && <p role="status">{spatial.notice}</p>}
            <figure class="st__scope">
              <canvas ref={scope} role="img" aria-label={t('stereo.vectorscope')} />
              <figcaption class="small">{t('stereo.vectorscope')} · {playing ? t('stereo.liveOut') : t('stereo.staticOut')}</figcaption>
            </figure>
            {readout && <p role="status">{readout}</p>}
          </> : !whole && !load.error && <p role="status">{t(failed ? 'errors.E_DECODE_FAILED' : 'common.loading')}</p>}
        {(whole || !load.error) && <details class="spatial__data"><summary>{text.stereoValues}</summary>{whole && <>
          <label class="field">{text.stereoSample}
            <span class="room-range"><input type="range" min={0} max={Math.min(TRAIL_SIZE, whole.audio.frames) - 1}
              value={offset} onInput={(e) => inspect(e.currentTarget.valueAsNumber)} /><output aria-live="off">{formatNumber(offset, locale)}</output></span>
          </label>
          <button type="button" class="btn btn--small" onClick={() => inspect(offset)}>{text.stereoInspect}</button>
          <button type="button" class="btn btn--small" onClick={exportWindow}>{text.csv}</button>
        </>}</details>}
        <div class="st__meter" data-depth-min="understand" role="meter" aria-valuemin={-1} aria-valuemax={1} aria-valuenow={c ?? 0} aria-valuetext={c !== null ? formatFixed(c, 2, locale) : whole && !whole.partial ? t('stereo.correlationUndefined') : t('common.loading')} aria-label={t('stereo.correlation')}>
          <span class="st__needle" ref={(el) => { if (el) el.style.left = `${cPos}%`; }} />
          <span>−1</span><span>0</span><span>+1</span>
        </div>
        <dl class="readouts" data-depth-min="understand" aria-live="polite">
          <div><dt>{t('stereo.correlation')}</dt><dd>{c === null ? whole?.partial ? '…' : '—' : formatFixed(c, 2, locale)}</dd>{c === null && whole && !whole.partial && <dd>{t('stereo.correlationUndefined')}</dd>}</div>
          <div><dt>{t('stereo.mono')}</dt><dd>{whole?.partial ? '…' : whole?.mono == null ? '—' : whole.mono === -Infinity ? '−∞ dB' : `${formatFixed(whole.mono, 1, locale)} dB`}</dd><dd>{t('stereo.monoNote')}</dd></div>
        </dl>
        <p class="small" data-depth-min="understand">{t('stereo.vectorNote')}</p>
      </div>
    </div>
  );
}
