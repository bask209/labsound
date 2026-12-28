/** @jsxImportSource preact */
/**
 * Level lab: grab a real recording and turn it up. The waveform moves with your finger, and a meter shows
 * peak and loudness side by side with the gap between them. Below the ceiling both move together and the gap
 * stays; above it, clipping or a limiter holds the peaks while loudness keeps climbing, so the gap closes.
 * Numbers come from src/components/loudness/levelModel.ts (BS.1770 integrated loudness, measured live).
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, formatDb, formatFixed } from '../../lib/i18n';
import { loadVariant, type Clip, forListening } from '../../lib/state/library';
import { getEngine, claim, currentOwner, onOwnerChange } from '../../lib/state/session';
import { stopAllGeneration } from '../../lib/state/audio';
import { themeColors } from '../../lib/viz/plot2d';
import { CEILING_DB, GAIN_MAX, GAIN_MIN, envelope, measureFast, measureSetting, render, type FastReport, type LevelPoint, type OverMode } from './levelModel';
import { useManifest } from '../useManifest';
import ManifestError from '../ManifestError';

const OWNER = 'loudness-lab';
const EXCERPT_S = 8;
const COLS = 900;
/** Meter scale (dBFS / LUFS). */
const M_LO = -42, M_HI = 3;
const pos = (v: number) => Math.max(0, Math.min(100, ((v - M_LO) / (M_HI - M_LO)) * 100));

interface Source { ch: Float32Array[]; rate: number; base: FastReport; env: Float32Array }

export default function LevelLab({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const manifest = useManifest(forListening); const clips = manifest.clips;
  const [clipId, setClipId] = useState('jazz-trio');
  const [src, setSrc] = useState<Source | null>(null);
  const [gain, setGain] = useState(0);
  const [mode, setMode] = useState<OverMode>('limit');
  const [playing, setPlaying] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const wave = useRef<HTMLCanvasElement>(null);
  const meter = useRef<HTMLDivElement>(null);
  const cache = useRef(new Map<string, { p: LevelPoint; env: Float32Array | null }>());
  const drag = useRef<{ y: number; g: number } | null>(null);
  const unsub = useRef<(() => void) | null>(null);
  const slot = useRef(0);
  const job = useRef(0);
  /** Playback request generation: bumped by every load, stop, source change and unmount, so a start still awaiting
   *  the engine or its slot load can tell that it has been superseded and must not sound (review #9). */
  const req = useRef(0);
  const alive = useRef(true);
  const srcRef = useRef<Source | null>(null);
  srcRef.current = src;

  useEffect(() => {
    alive.current = true;
    const offOwner = onOwnerChange((o) => { if (o !== OWNER) setPlaying(false); });
    return () => {
      alive.current = false; req.current++; offOwner(); unsub.current?.(); unsub.current = null;
      if (currentOwner() === OWNER) getEngine().then((e) => e.stop()).catch(() => {});
    };
  }, []);

  // Load an excerpt of the chosen recording (the 8 s that follow the first second, or less if shorter).
  useEffect(() => {
    const clip = clips.find((c) => c.id === clipId); if (!clip) return;
    const id = ++job.current;
    setSrc(null); cache.current.clear(); stop();
    loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!).then((a) => {
      if (id !== job.current) return;
      const rate = a.sampleRate, len = a.float[0].length;
      const from = Math.min(rate, Math.max(0, len - EXCERPT_S * rate)), to = Math.min(len, from + EXCERPT_S * rate);
      const ch = a.float.slice(0, 2).map((c) => c.slice(from, to));
      setSrc({ ch, rate, base: measureFast(ch, rate), env: envelope(ch, COLS) });
    }).catch((e) => setErr(e?.code ?? 'E_DECODE_FAILED'));
  }, [clips, clipId]);

  /** Measured point (and, when processed, the processed envelope) for a whole-dB setting; cached. */
  const at = (g: number, m: OverMode) => {
    if (!src) return null;
    const key = `${m}:${g}`;
    let hit = cache.current.get(key);
    if (!hit) {
      const p = measureSetting(src.ch, src.rate, src.base, g, m);
      hit = { p, env: p.processed ? envelope(render(src.ch, src.rate, g, m).ch, COLS) : null };
      cache.current.set(key, hit);
    }
    return hit;
  };
  const now = useMemo(() => at(gain, mode), [src, gain, mode]);
  const ref0 = useMemo(() => at(0, mode), [src, mode]);

  // Draw: the waveform at its playback level between the full-scale lines; what the ceiling removes is a ghost above it.
  useEffect(() => {
    const c = wave.current; if (!c) return;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      const ctx = c.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      const col = themeColors(c), cs = getComputedStyle(c);
      const over = cs.getPropertyValue('--lab-over').trim() || '#D1144A';
      const cy = h / 2, A = (h / 2) * 0.72; // full scale sits at 72 % of the half height: room above for the ghost
      const ceil = 10 ** (CEILING_DB[mode] / 20);
      ctx.fillStyle = col.grid; ctx.fillRect(0, cy - A - 1, w, 2); ctx.fillRect(0, cy + A - 1, w, 2);
      if (!src || !now) return;
      const k = 10 ** (gain / 20);
      for (let x = 0; x < w; x++) {
        const i = Math.min(COLS - 1, Math.floor((x / w) * COLS));
        const raw = src.env[i] * k;
        const out = now.env ? now.env[i] : Math.min(raw, ceil);
        if (raw > out + 1e-4) { // what clipping or limiting took away
          const top = Math.min(raw, (h / 2 - 2) / A);
          ctx.fillStyle = over; ctx.globalAlpha = 0.28;
          ctx.fillRect(x, cy - top * A, 1, (top - out) * A); ctx.fillRect(x, cy + out * A, 1, (top - out) * A);
          ctx.globalAlpha = 1;
        }
        const a = Math.max(0.5, out * A);
        ctx.fillStyle = col.room; ctx.fillRect(x, cy - a, 1, 2 * a);
      }
      ctx.fillStyle = over; ctx.fillRect(0, cy - ceil * A - 1, w, 2); ctx.fillRect(0, cy + ceil * A - 1, w, 2);
    };
    draw();
    const ro = new ResizeObserver(draw); ro.observe(c);
    return () => ro.disconnect();
  }, [src, now, gain, mode]);

  // Playback follows the setting: each change is rendered and swapped in seamlessly while it plays.
  async function load(play: boolean) {
    if (!src) return;
    const source = src, my = ++req.current, gen = stopAllGeneration();
    // Superseded by a newer request, Stop All, a different recording or unmount: never start or claim afterwards.
    const stale = () => !alive.current || my !== req.current || gen !== stopAllGeneration() || srcRef.current !== source;
    const r = render(source.ch, source.rate, gain, mode);
    const audio: DecodedAudio = { sourceId: 'loudness-lab', sampleRate: source.rate, channels: r.ch.length, frames: r.ch[0].length, float: r.ch, bitsPerSample: null };
    try {
      const e = await getEngine();
      if (stale()) return;
      const name = `LL${(slot.current = 1 - slot.current)}`;
      await e.load(name, audio, 0);
      if (stale()) return;
      if (!play && currentOwner() !== OWNER) return;
      if (claim(OWNER)) { e.stop(); e.setLoop(null); }
      e.switchTo(name);
      if (play) {
        // The Listen/Stop button mirrors the engine: playing only while it plays and this lab owns it.
        unsub.current?.();
        unsub.current = e.onState((s) => setPlaying(s.status === 'playing' && currentOwner() === OWNER));
        await e.play();
        if (stale() && currentOwner() === OWNER) e.pause();
      }
    } catch (x: any) { if (!stale()) setErr(x?.code ?? 'E_NO_AUDIO_CONTEXT'); }
  }
  useEffect(() => { if (!playing) return; const id = setTimeout(() => load(false), 120); return () => clearTimeout(id); }, [gain, mode]);
  async function stop() { req.current++; setPlaying(false); if (currentOwner() === OWNER) (await getEngine()).pause(); }

  const clamp = (g: number) => Math.max(GAIN_MIN, Math.min(GAIN_MAX, Math.round(g)));
  const onDown = (e: PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, g: gain };
  };
  const onMove = (e: PointerEvent) => {
    if (!drag.current) return;
    const h = (e.currentTarget as HTMLElement).clientHeight;
    setGain(clamp(drag.current.g + ((drag.current.y - e.clientY) / h) * 40)); // full height ≈ 40 dB
  };
  const onUp = () => { drag.current = null; };
  const onKey = (e: KeyboardEvent) => {
    const step: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 6, PageDown: -6 };
    if (e.key in step) { e.preventDefault(); setGain(clamp(gain + step[e.key])); }
    else if (e.key === 'Home') { e.preventDefault(); setGain(GAIN_MIN); }
    else if (e.key === 'End') { e.preventDefault(); setGain(GAIN_MAX); }
  };

  const p = now?.p, p0 = ref0?.p;
  // Marker positions are custom properties set after hydration (no inline style in server HTML, per the CSP).
  useEffect(() => {
    const m = meter.current; if (!m) return;
    m.style.setProperty('--ceil', `${pos(CEILING_DB[mode])}%`);
    m.style.setProperty('--peak', `${pos(p?.samplePeakDbfs ?? M_LO)}%`);
    m.style.setProperty('--loud', `${pos(p?.integratedLufs ?? M_LO)}%`);
  });
  const gainText = `${gain > 0 ? '+' : gain < 0 ? '−' : ''}${formatFixed(Math.abs(gain), 0, locale)} dB`;
  const gapLost = p && p0 && p.plrDb !== null && p0.plrDb !== null ? p0.plrDb - p.plrDb : 0;
  const verdict = !p ? t('loudness.labLoading')
    : !p.processed ? t('loudness.labClean', { gap: formatFixed(p.plrDb ?? 0, 1, locale) })
    : mode === 'clip' ? t('loudness.labClipped', { pct: formatFixed(100 * p.touched, p.touched < 0.01 ? 2 : 1, locale), lost: formatFixed(gapLost, 1, locale) })
    : t('loudness.labLimited', { lost: formatFixed(gapLost, 1, locale) });

  return (
    <section class="panel ll" aria-labelledby="ll-title">
      <h3 id="ll-title">{t('loudness.labTitle')}</h3>
      <dl class="ll__terms">
        <div><dt><span class="ll__sw ll__sw--peak" />{t('loudness.labPeakTerm')}</dt><dd>{t('loudness.labPeakDef')}</dd></div>
        <div><dt><span class="ll__sw ll__sw--loud" />{t('loudness.labLoudTerm')}</dt><dd>{t('loudness.labLoudDef')}</dd></div>
        <div><dt><span class="ll__sw ll__sw--gap" />{t('loudness.labGapTerm')}</dt><dd>{t('loudness.labGapDef')}</dd></div>
      </dl>
      <div class="ll__stage">
        <canvas ref={wave} class="ll__wave" tabIndex={0} role="slider" aria-label={t('loudness.labGain')} aria-valuemin={GAIN_MIN} aria-valuemax={GAIN_MAX} aria-valuenow={gain} aria-valuetext={gainText}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey} />
        <span class="ll__handle" aria-hidden="true">{gainText}</span>
        <span class="ll__hint" aria-hidden="true">{t('loudness.labDragHint')}</span>
      </div>
      <div class="ll__controls">
        <div class="field ll__gain"><label for="ll-gain">{t('loudness.labGain')}</label>
          <div class="room-range"><input id="ll-gain" type="range" min={GAIN_MIN} max={GAIN_MAX} step="1" value={gain} aria-valuetext={gainText} onInput={(e) => setGain(+(e.target as HTMLInputElement).value)} /><output aria-live="off" for="ll-gain">{gainText}</output></div></div>
        <div class="field"><span class="label" id="ll-mode">{t('loudness.labModeLabel')}</span>
          <div class="seg" role="group" aria-labelledby="ll-mode">
            {(['limit', 'clip'] as const).map((m) => <button type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{t(m === 'limit' ? 'loudness.labModeLimit' : 'loudness.labModeClip')}</button>)}
          </div></div>
        <button type="button" class={`btn ${playing ? 'btn--stop' : 'btn--solid'}`} aria-pressed={playing} disabled={!src} onClick={() => (playing ? stop() : load(true))}>{playing ? t('loudness.warStop') : t('loudness.labListen')}</button>
      </div>
      <div class="ll__meter" role="img" aria-label={p ? t('loudness.labMeterLabel', { peak: formatDb(p.samplePeakDbfs, 'dBFS', locale), lufs: formatDb(p.integratedLufs, 'LUFS', locale), gap: formatFixed(p.plrDb ?? 0, 1, locale) }) : t('loudness.labLoading')}>
        <div class="ll__scale" ref={meter}>
          <span class="ll__ceil" />
          {p && p.integratedLufs !== null && <span class="ll__gapbar"><span>{t('loudness.labGapShort', { gap: formatFixed(p.plrDb ?? 0, 1, locale) })}</span></span>}
          {p && p.integratedLufs !== null && <span class="ll__mk ll__mk--loud"><span>LUFS</span></span>}
          {p && <span class="ll__mk ll__mk--peak"><span>{t('loudness.labPeakShort')}</span></span>}
        </div>
        <div class="ll__ticks" aria-hidden="true">{[-40, -30, -20, -10, 0].map((v) => <span>{formatFixed(v, 0, locale)}</span>)}</div>
      </div>
      <dl class="readouts ll__nums" data-depth-min="understand">
        <div><dt>{t('loudness.labLoudTerm')}</dt><dd>{p ? formatDb(p.integratedLufs, 'LUFS', locale) : '…'}</dd></div>
        <div><dt>{t('loudness.samplePeak')}</dt><dd>{p ? formatDb(p.samplePeakDbfs, 'dBFS', locale) : '…'}</dd></div>
        <div><dt>{t('loudness.labGapTerm')}</dt><dd>{p && p.plrDb !== null ? formatDb(p.plrDb, 'dB', locale, 1, false) : '…'}</dd></div>
        <div><dt>{t('loudness.crest')}</dt><dd>{p ? formatDb(p.crestFactorDb, 'dB', locale, 1, false) : '…'}</dd></div>
      </dl>
      <p class="ll__verdict" role="status" aria-live="polite">{verdict}</p>
      <div class="ll__src">
        <div class="field"><label for="ll-clip">{t('samples.choose')}</label>
          <select id="ll-clip" value={clipId} onChange={(e) => setClipId((e.target as HTMLSelectElement).value)}><ClipOptions clips={clips} locale={locale} /></select></div>
        <ClipCredit clip={clips.find((c) => c.id === clipId)} locale={locale} />
      </div>
      <p class="small note note--safety">{t('loudness.labSafety')}</p>
      <p class="small" data-depth-min="understand"><span class="evidence" data-e="measured">{t('common.measured')}</span> {t('loudness.labMethod')}</p>
      <ManifestError locale={locale} load={manifest} />
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
    </section>
  );
}
