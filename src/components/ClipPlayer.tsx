/** @jsxImportSource preact */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale, PlaybackState } from '../contracts';
import { translate, formatFixed } from '../lib/i18n';
import { getEngine, claim, currentOwner, onOwnerChange, playbackIntent } from '../lib/state/session';
import { registerSound, unregisterSound } from '../lib/state/audio';
import { publishPosition, onSeekRequest } from '../lib/state/transport';
import { PlaybackEngine } from '../lib/playback/engine';
import type { AnalysisClient } from '../lib/worker-client';

/** One recording as it plays: `offsetSec` is where `audio` starts inside its file. */
export interface PlayerVersion { audio: DecodedAudio; gainDb?: number; offsetSec?: number }

interface Props extends PlayerVersion {
  locale: Locale; label: string; /** Loop interval in source seconds. */ loopSec?: [number, number] | null;
  /**
   * With `admit`, a new `audio` takes over at the same place and keeps playing. `partner` is the other side of an aligned
   * pair: it stays loaded, so switching is immediate and sample-accurate. `admit` checks memory before each load.
   */
  partner?: PlayerVersion | null; admit?: (bytes: number) => void;
  onListeningChange?: (listening: boolean) => void;
  /** True from the press on Play until the sound pauses or ends: a caller must not replace `audio` meanwhile. */
  onEngaged?: (engaged: boolean) => void;
}

interface Loaded extends Required<PlayerVersion> { slot: string; release: () => void }

const matches = (a: Required<PlayerVersion> | null, b: Required<PlayerVersion> | null) =>
  !!a && !!b && a.audio === b.audio && a.gainDb === b.gainDb && a.offsetSec === b.offsetSec;
const complete = ({ audio, gainDb = 0, offsetSec = 0 }: PlayerVersion): Required<PlayerVersion> => ({ audio, gainDb, offsetSec });

type Check = () => void;
const checkIntent = (valid: () => boolean) => {
  if (!valid()) throw { code: 'E_CANCELLED' };
};

let seq = 0;

/** The player's place while its recording is on the way, so nothing below moves when it arrives. */
export function ClipPlayerWaiting({ locale, seconds }: { locale: Locale; seconds?: number }) {
  return (
    <div class="clip-player">
      <button type="button" class="btn btn--solid clip-player__play" disabled>{translate(locale, 'common.play')}</button>
      <input type="range" class="clip-player__seek" min={0} max={1000} value={0} disabled aria-label={translate(locale, 'abx.position')} />
      <span class="clip-player__time">{seconds ? `${formatFixed(0, 1, locale)} / ${formatFixed(seconds, 1, locale)} s` : '…'}</span>
      <span class="small clip-player__safety">{translate(locale, 'safety.short')}</span>
    </div>
  );
}

/** Single-source transport on the shared engine (pure mode: no processing besides user volume). */
export default function ClipPlayer({ locale, audio, label, gainDb = 0, offsetSec = 0, loopSec = null, partner = null, admit, onListeningChange, onEngaged }: Props) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const id = useRef(`clip-${++seq}`);
  const [st, setSt] = useState<PlaybackState | null>(null);
  const [seekPreview, setSeekPreview] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const pendingToggle = useRef<object | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const wanted = useRef({ version: complete({ audio, gainDb, offsetSec }), partner: partner && complete(partner), admit });
  wanted.current = { version: complete({ audio, gainDb, offsetSec }), partner: partner && complete(partner), admit };
  const listening = useRef(false);
  const listeningChange = useRef(onListeningChange);
  listeningChange.current = onListeningChange;
  const generation = useRef(0);
  const loaded = useRef<Loaded[]>([]);
  /** The version on air: the one asked for, or the previous one while the next is still loading. */
  const active = useRef<Loaded | null>(null);
  const latest = useRef<PlaybackState | null>(null);
  const loading = useRef<Promise<unknown>>(Promise.resolve());
  const alive = useRef(true);
  const renderer = useRef<Promise<AnalysisClient> | null>(null);
  const unsub = useRef<(() => void) | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [offscreen, setOffscreen] = useState(false);
  /** Set once the dock itself is used, so pausing there keeps the dock (and keyboard focus) until the player is back in view. */
  const [pinned, setPinned] = useState(false);

  function forget() {
    const entries = loaded.current;
    loaded.current = []; active.current = null; latest.current = null;
    for (const entry of entries) entry.release();
  }
  function stop() {
    generation.current++;
    pendingToggle.current = null;
    loading.current = Promise.resolve();
    setBusy(false);
    unregisterSound(id.current, stopListening);
    const heard = admit && active.current;
    unsub.current?.(); unsub.current = null;
    forget();
    setSt(null); setPinned(false);
    loopFrom.current = null;
    if (listening.current) {
      listening.current = false;
      listeningChange.current?.(false);
    }
    if (heard) publishPosition(0, false);
  }
  const stopListening = useRef(stop).current;
  const previousAudio = useRef(audio);
  useLayoutEffect(() => {
    const changed = previousAudio.current !== audio;
    previousAudio.current = audio;
    if (changed && admit && pendingToggle.current && !active.current && !partner) stopListening();
  }, [audio]);
  useLayoutEffect(() => () => {
    alive.current = false;
    stopListening();
    void renderer.current?.then((client) => client.dispose());
  }, []);
  // Another island (e.g. an ABX trial) took the shared engine: this player no longer reflects or commands what plays,
  // so drop its state and dock. Its own Play button reclaims the engine deliberately.
  useLayoutEffect(() => onOwnerChange((o) => {
    if (o === id.current) return;
    stopListening();
  }), []);
  // Publish position for linked views; accept seek requests from them (e.g. clicking a spectrogram).
  useEffect(() => {
    if (!st || !active.current || (!admit && active.current.audio !== audio)) return;
    publishPosition(st.positionFrames / (st.contextRate || audio.sampleRate) + active.current.offsetSec, st.status === 'playing');
  }, [st]);
  useEffect(() => onSeekRequest(async (sec) => {
    if (!Number.isFinite(sec)) return; // a view that cannot map the pointer to time must never reset playback
    const { run, valid } = ensure();
    try {
      const engine = await run;
      checkIntent(valid);
      const rate = engine.diagnostics().contextRate.value ?? audio.sampleRate;
      engine.seek(Math.max(0, Math.round((sec - wanted.current.version.offsetSec) * rate)));
    } catch { /* engine not available until a user gesture */ }
  }), [audio]);
  // Take over from the version on air. Without `admit` a new clip starts afresh on the next Play.
  useEffect(() => {
    if (!active.current || matches(active.current, wanted.current.version)) return;
    if (!admit) { forget(); return; }
    // Without a matched partner another file may be louder: it waits for its own Play.
    if (currentOwner() !== id.current || !wanted.current.partner) { stopListening(); return; }
    ensure().run.catch((e: any) => { if (e?.code !== 'E_CANCELLED') setErr(e?.code ?? 'E_INTERNAL'); });
  }, [audio, gainDb, offsetSec]);
  // Docked mini-player: while this clip plays and its controls are scrolled away (typical on phones, where the
  // spectrogram or readouts sit below), a compact bar keeps pause, position and a way back on screen.
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => { setOffscreen(!e.isIntersecting); if (e.isIntersecting) setPinned(false); }, { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  /** Resample in a worker when there is memory to spare; otherwise the engine does it while loading, as before. */
  async function atRate(source: DecodedAudio, rate: number, check: Check): Promise<DecodedAudio> {
    const admission = wanted.current.admit;
    if (!admission || source.sampleRate === rate) return source;
    const frames = Math.round(source.frames * rate / source.sampleRate);
    try {
      admission(source.channels * (source.frames + 2 * frames) * 4);
      const client = await (renderer.current ??= import('../lib/worker-client').then((m) => new m.AnalysisClient()));
      check();
      const { rendered } = await client.playbackRender(source.float, source.sampleRate, rate, null);
      check();
      return { ...source, sampleRate: rate, frames: rendered[0].length, float: rendered };
    } catch { check(); return source; }
  }

  async function load(engine: PlaybackEngine, version: Required<PlayerVersion>, source: DecodedAudio, check: Check): Promise<Loaded> {
    const first = `${id.current}-A`;
    const slot = loaded.current.some((entry) => entry.slot === first) ? `${id.current}-B` : first;
    const { admit: admission } = wanted.current;
    const scoped = PlaybackEngine.scopeSource(source, (bytes) => { check(); admission?.(bytes); });
    const entry: Loaded = { ...version, slot, release: scoped.release };
    loaded.current.push(entry);
    try {
      await engine.load(slot, scoped.audio, version.gainDb);
      check();
    } catch (error) {
      loaded.current = loaded.current.filter((item) => item !== entry);
      entry.release();
      throw error;
    }
    return entry;
  }

  /** Put the wanted version on air, keeping the place and the play state of the one it replaces. */
  async function bring(valid: () => boolean, { version, partner: other }: typeof wanted.current): Promise<PlaybackEngine> {
    const check = () => checkIntent(valid);
    check();
    const engine = await getEngine();
    check();
    if (!active.current) {
      forget();
      engine.stop();
      engine.setLoop(null);
      unsub.current?.(); unsub.current = null;
    }
    const previous = active.current;
    if (matches(previous, version)) return engine;
    let next = loaded.current.find((entry) => matches(entry, version));
    let position = 0, resume = false;
    if (!next) {
      const source = await atRate(version.audio, engine.diagnostics().contextRate.value ?? version.audio.sampleRate, check);
      check();
      const interrupt = () => {
        const state = latest.current;
        if (state && active.current) {
          const seconds = state.positionFrames / state.contextRate + (matches(active.current, other) ? 0 : active.current.offsetSec - version.offsetSec);
          position = Math.max(0, Math.round(seconds * state.contextRate));
          resume = state.status === 'playing';
        }
        forget();
        return admissionSettled();
      };
      if (loaded.current.some((entry) => !matches(entry, other))) { await interrupt(); check(); }
      try { next = await load(engine, version, source, check); }
      catch (error: any) {
        if (error?.code !== 'E_TOO_LARGE' || !loaded.current.length) throw error;
        await interrupt(); // both sides do not fit: keep only the one being heard
        check();
        next = await load(engine, version, source, check);
      }
    }
    check();
    engine.switchTo(next.slot);
    if (position) engine.seek(position);
    active.current = next;
    unsub.current ??= engine.onState((s) => { latest.current = { ...s }; setSt(latest.current); });
    setSt((state) => state && { ...state }); // a paused switch sends no state of its own
    if (resume) { await engine.play(valid); check(); }
    return engine;
  }

  /** Released samples count against the memory budget until the audio thread confirms it dropped them. */
  function admissionSettled(): Promise<void> {
    if (!wanted.current.admit) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => { off(); clearTimeout(timer); resolve(); };
      const off = PlaybackEngine.onSharedPcmRelease(done), timer = setTimeout(done, 300);
    });
  }

  /** One change at a time; each run takes the version requested when it was queued. */
  const ensure = () => {
    claim(id.current);
    const owns = playbackIntent(id.current);
    const started = generation.current;
    const valid = () => alive.current && owns() && generation.current === started;
    const selection = wanted.current;
    const run = loading.current.then(() => bring(valid, selection));
    loading.current = run.catch(() => {});
    return { run, valid };
  };

  const loopFrom = useRef<number | null>(null);
  // Apply/clear the loop when the selection changes (only once this player owns the engine).
  useEffect(() => {
    if (!active.current) return;
    const valid = playbackIntent(id.current);
    getEngine().then((engine) => {
      if (!alive.current || !valid() || !matches(active.current, wanted.current.version)) return;
      const rate = engine.diagnostics().contextRate.value ?? audio.sampleRate;
      const frames = ({ audio: a }: PlayerVersion) => Math.round((a.frames * rate) / a.sampleRate);
      const total = Math.min(frames({ audio }), partner ? frames(partner) : Infinity);
      if (!loopSec) { loopFrom.current = null; engine.setLoop(null); return; }
      const start = Math.max(0, Math.floor((loopSec[0] - offsetSec) * rate)), end = Math.min(total, Math.ceil((loopSec[1] - offsetSec) * rate));
      if (end - start > Math.round(rate * 0.05)) {
        engine.setLoop({ start, end, sampleRate: rate }, 'click-reduced');
        // The same passage in the other version keeps playing; a new passage starts from its beginning.
        if (loopFrom.current === null || Math.abs(loopFrom.current - start) > 2) engine.seek(start);
        loopFrom.current = start;
      } else { loopFrom.current = null; engine.setLoop(null); }
    }).catch(() => { /* engine not started yet */ });
  }, [loopSec?.[0], loopSec?.[1], active.current?.audio, st?.status === 'ready' || st?.status === 'playing' || st?.status === 'paused']);

  const toggle = async () => {
    if (pendingToggle.current) return;
    const request = pendingToggle.current = {};
    const startsListening = onListeningChange && !listening.current;
    setBusy(true); setErr(null);
    try {
      const { run, valid } = ensure();
      if (startsListening) {
        listening.current = true;
        onListeningChange(true);
        registerSound(id.current, stopListening, { pending: true });
      }
      let engine = await run;
      checkIntent(valid);
      while (!matches(active.current, wanted.current.version)) { // another version was chosen while this one loaded
        engine = await ensure().run;
        checkIntent(valid);
      }
      const isPlaying = () => latest.current?.status === 'playing';
      if (isPlaying()) engine.pause();
      else {
        await engine.play(valid);
        checkIntent(valid);
        if (startsListening && !isPlaying()) stopListening();
      }
    } catch (e: any) {
      if (pendingToggle.current === request && e?.code !== 'E_CANCELLED') {
        if (startsListening) stopListening();
        setErr(e?.code ?? 'E_NO_AUDIO_CONTEXT');
      }
    } finally {
      if (pendingToggle.current === request) { pendingToggle.current = null; setBusy(false); }
    }
  };

  const stopSoftly = async () => {
    if (latest.current?.status === 'playing' && currentOwner() === id.current) {
      const valid = playbackIntent(id.current);
      await (await getEngine()).stopRamped();
      if (!valid()) return;
    }
    stopListening();
  };

  const ctxRate = st?.contextRate ?? audio.sampleRate;
  const total = Math.round((audio.frames * ctxRate) / audio.sampleRate);
  const onAir = active.current !== null && (!!admit || active.current.audio === audio);
  const pos = st && onAir ? st.positionFrames : 0;
  const playing = st?.status === 'playing' && onAir;

  const engaged = busy || playing;
  useLayoutEffect(() => {
    if (!engaged || !onEngaged) return;
    onEngaged(true);
    return () => onEngaged(false);
  }, [engaged]);

  const seek = async (frac: number) => {
    const { run, valid } = ensure();
    try {
      const engine = await run;
      if (valid()) engine.seek(Math.round(frac * total));
    } catch (e: any) { if (e?.code !== 'E_CANCELLED') setErr(e?.code ?? 'E_INTERNAL'); }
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
      <button type="button" class="btn btn--solid clip-player__play" onClick={toggle} aria-disabled={busy} aria-pressed={playing}>
        {playing ? t('common.pause') : t('common.play')}
      </button>
      {onListeningChange && <button type="button" class="btn btn--small" onClick={() => void stopSoftly()}>{t('common.stop')}</button>}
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
      <span class={busy && !docked ? 'small' : 'visually-hidden'} role="status">{busy && !docked ? t('common.clipLoading') : ''}</span>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
    </div>
    {docked && (
      <div class="clip-dock" role="group" aria-label={t('player.docked', { label })} onFocusIn={() => setPinned(true)}>
        <button type="button" class="clip-dock__pause" onClick={() => { setPinned(true); toggle(); }} aria-disabled={busy} aria-pressed={playing}>{playing ? t('common.pause') : t('common.play')}</button>
        <button type="button" class="clip-dock__back" onClick={back}>
          <span class="clip-dock__label">{label}</span>
          <span class="clip-dock__time">{formatFixed(pos / ctxRate, 1, locale)} / {formatFixed(total / ctxRate, 1, locale)} s</span>
          <span class="visually-hidden">{t('player.showControls')}</span>
        </button>
        <span class="visually-hidden" role="status">{busy ? t('common.clipLoading') : ''}</span>
        <svg class="clip-dock__bar" width="100%" height="4" aria-hidden="true">
          <rect width={`${total ? Math.min(100, 100 * pos / total) : 0}%`} height="4" fill="var(--pink)" />
        </svg>
      </div>
    )}
    </>
  );
}
