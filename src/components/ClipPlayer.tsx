/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale, PlaybackState } from '../contracts';
import { translate, formatFixed } from '../lib/i18n';
import { getEngine, claim, onOwnerChange } from '../lib/state/session';
import { publishPosition, onSeekRequest } from '../lib/state/transport';

interface Props { locale: Locale; audio: DecodedAudio; label: string; gainDb?: number; /** Loop interval in source seconds. */ loopSec?: [number, number] | null }

let seq = 0;

/** Single-source transport on the shared engine (pure mode: no processing besides user volume). */
export default function ClipPlayer({ locale, audio, label, gainDb = 0, loopSec = null }: Props) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const id = useRef(`clip-${++seq}`);
  const [st, setSt] = useState<PlaybackState | null>(null);
  const [seekPreview, setSeekPreview] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const loadedFor = useRef<DecodedAudio | null>(null);
  const unsub = useRef<(() => void) | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [offscreen, setOffscreen] = useState(false);
  /** Set once the dock itself is used, so pausing there keeps the dock (and keyboard focus) until the player is back in view. */
  const [pinned, setPinned] = useState(false);

  useEffect(() => () => { unsub.current?.(); }, []);
  // Another island (e.g. an ABX trial) took the shared engine: this player no longer reflects or commands what plays,
  // so drop its state and dock. Its own Play button reclaims the engine deliberately.
  useEffect(() => onOwnerChange((o) => {
    if (o === id.current) return;
    unsub.current?.(); unsub.current = null; loadedFor.current = null; setSt(null); setPinned(false);
  }), []);
  // Publish position for linked views; accept seek requests from them (e.g. clicking a spectrogram).
  useEffect(() => {
    if (!st || loadedFor.current !== audio) return;
    publishPosition(st.positionFrames / (st.contextRate || audio.sampleRate), st.status === 'playing');
  }, [st]);
  useEffect(() => onSeekRequest(async (sec) => {
    if (!Number.isFinite(sec)) return; // a view that cannot map the pointer to time must never reset playback
    try {
      const engine = await ensure();
      const rate = engine.diagnostics().contextRate.value ?? audio.sampleRate;
      engine.seek(Math.max(0, Math.round(sec * rate)));
    } catch { /* engine not available until a user gesture */ }
  }), [audio]);
  useEffect(() => { loadedFor.current = null; }, [audio]);
  // Docked mini-player: while this clip plays and its controls are scrolled away (typical on phones, where the
  // spectrogram or readouts sit below), a compact bar keeps pause, position and a way back on screen.
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => { setOffscreen(!e.isIntersecting); if (e.isIntersecting) setPinned(false); }, { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const ensure = async () => {
    const engine = await getEngine();
    if (claim(id.current) || loadedFor.current !== audio) {
      engine.stop();
      engine.setLoop(null);
      await engine.load('A', audio, gainDb);
      engine.switchTo('A');
      loadedFor.current = audio;
      unsub.current?.();
      unsub.current = engine.onState((s) => setSt({ ...s }));
    }
    return engine;
  };

  // Apply/clear the loop when the selection changes (only once this player owns the engine).
  useEffect(() => {
    if (loadedFor.current !== audio) return;
    getEngine().then((engine) => {
      if (loadedFor.current !== audio) return;
      const rate = engine.diagnostics().contextRate.value ?? audio.sampleRate;
      const total = Math.round((audio.frames * rate) / audio.sampleRate);
      if (!loopSec) { engine.setLoop(null); return; }
      const start = Math.max(0, Math.floor(loopSec[0] * rate)), end = Math.min(total, Math.ceil(loopSec[1] * rate));
      if (end - start > Math.round(rate * 0.05)) { engine.setLoop({ start, end, sampleRate: rate }, 'click-reduced'); engine.seek(start); }
      else engine.setLoop(null);
    }).catch(() => { /* engine not started yet */ });
  }, [loopSec?.[0], loopSec?.[1], st?.status === 'ready' || st?.status === 'playing' || st?.status === 'paused']);

  const toggle = async () => {
    setBusy(true); setErr(null);
    try {
      const engine = await ensure();
      if (st?.status === 'playing') engine.pause(); else await engine.play();
    } catch (e: any) { setErr(e?.code ?? 'E_NO_AUDIO_CONTEXT'); } finally { setBusy(false); }
  };

  const ctxRate = st?.contextRate ?? audio.sampleRate;
  const total = Math.round((audio.frames * ctxRate) / audio.sampleRate);
  const pos = st && loadedFor.current === audio ? st.positionFrames : 0;
  const playing = st?.status === 'playing' && loadedFor.current === audio;

  const seek = async (frac: number) => {
    const engine = await ensure();
    engine.seek(Math.round(frac * total));
  };

  const docked = offscreen && (playing || pinned);
  useEffect(() => { document.documentElement.classList.toggle('has-clip-dock', docked); return () => document.documentElement.classList.remove('has-clip-dock'); }, [docked]);
  // Keyboard focus never lands hidden behind the dock (scroll-padding covers most browsers; this catches the rest).
  useEffect(() => {
    if (!docked) return;
    const onFocus = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null, dock = document.querySelector('.clip-dock');
      if (!el?.getBoundingClientRect || !dock || dock.contains(el)) return;
      const r = el.getBoundingClientRect(), top = dock.getBoundingClientRect().top;
      if (r.bottom > top - 8 && r.top < innerHeight) scrollBy({ top: r.bottom - top + 16, behavior: 'auto' });
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, [docked]);
  const back = () => { root.current?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); root.current?.querySelector<HTMLButtonElement>('.clip-player__play')?.focus({ preventScroll: true }); };

  return (
    <>
    <div class="clip-player" role="group" aria-label={label} ref={root}>
      <button type="button" class="btn btn--solid clip-player__play" onClick={toggle} disabled={busy} aria-pressed={playing}>
        {playing ? t('common.pause') : t('common.play')}
      </button>
      <input type="range" class="clip-player__seek" min={0} max={1000}
        value={seekPreview ?? (total ? Math.round((pos / total) * 1000) : 0)}
        aria-label={t('abx.position')} aria-valuetext={`${formatFixed((seekPreview === null ? pos : seekPreview * total / 1000) / ctxRate, 1, locale)} s`}
        onInput={(e) => setSeekPreview(e.currentTarget.valueAsNumber)}
        onPointerCancel={() => setSeekPreview(null)} onBlur={() => setSeekPreview(null)}
        onChange={(e) => {
          const fraction = e.currentTarget.valueAsNumber / 1000;
          setSeekPreview(null);
          void seek(fraction);
        }} />
      <span class="clip-player__time">{formatFixed(pos / ctxRate, 1, locale)} / {formatFixed(total / ctxRate, 1, locale)} s</span>
      <span class="small clip-player__safety">{t('safety.short')}</span>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
    </div>
    {docked && (
      <div class="clip-dock" role="group" aria-label={t('player.docked', { label })} onFocusIn={() => setPinned(true)}>
        <button type="button" class="clip-dock__pause" onClick={() => { setPinned(true); toggle(); }} disabled={busy} aria-pressed={playing}>{playing ? t('common.pause') : t('common.play')}</button>
        <button type="button" class="clip-dock__back" onClick={back}>
          <span class="clip-dock__label">{label}</span>
          <span class="clip-dock__time">{formatFixed(pos / ctxRate, 1, locale)} / {formatFixed(total / ctxRate, 1, locale)} s</span>
          <span class="visually-hidden">{t('player.showControls')}</span>
        </button>
        <span class="clip-dock__bar" aria-hidden="true"><i style={{ transform: `scaleX(${total ? Math.min(1, pos / total) : 0})` }} /></span>
      </div>
    )}
    </>
  );
}
