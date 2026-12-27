/** @jsxImportSource preact */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale, PlaybackState } from '../contracts';
import { translate, formatFixed } from '../lib/i18n';
import { getEngine, claim, onOwnerChange } from '../lib/state/session';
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
}

interface Loaded extends Required<PlayerVersion> { slot: 'A' | 'B'; release: () => void }

const matches = (a: Required<PlayerVersion> | null, b: Required<PlayerVersion> | null) =>
  !!a && !!b && a.audio === b.audio && a.gainDb === b.gainDb && a.offsetSec === b.offsetSec;
const complete = ({ audio, gainDb = 0, offsetSec = 0 }: PlayerVersion): Required<PlayerVersion> => ({ audio, gainDb, offsetSec });

let seq = 0;

/** Single-source transport on the shared engine (pure mode: no processing besides user volume). */
export default function ClipPlayer({ locale, audio, label, gainDb = 0, offsetSec = 0, loopSec = null, partner = null, admit }: Props) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const id = useRef(`clip-${++seq}`);
  const [st, setSt] = useState<PlaybackState | null>(null);
  const [seekPreview, setSeekPreview] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const wanted = useRef({ version: complete({ audio, gainDb, offsetSec }), partner: partner && complete(partner), admit });
  wanted.current = { version: complete({ audio, gainDb, offsetSec }), partner: partner && complete(partner), admit };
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
  useLayoutEffect(() => () => {
    alive.current = false;
    unsub.current?.();
    const heard = admit && active.current;
    forget();
    if (heard) publishPosition(0, false);
    void renderer.current?.then((client) => client.dispose());
  }, []);
  // Another island (e.g. an ABX trial) took the shared engine: this player no longer reflects or commands what plays,
  // so drop its state and dock. Its own Play button reclaims the engine deliberately.
  useEffect(() => onOwnerChange((o) => {
    if (o === id.current) return;
    unsub.current?.(); unsub.current = null; forget(); setSt(null); setPinned(false);
  }), []);
  // Publish position for linked views; accept seek requests from them (e.g. clicking a spectrogram).
  useEffect(() => {
    if (!st || !active.current || (!admit && active.current.audio !== audio)) return;
    publishPosition(st.positionFrames / (st.contextRate || audio.sampleRate) + active.current.offsetSec, st.status === 'playing');
  }, [st]);
  useEffect(() => onSeekRequest(async (sec) => {
    if (!Number.isFinite(sec)) return; // a view that cannot map the pointer to time must never reset playback
    try {
      const engine = await ensure();
      const rate = engine.diagnostics().contextRate.value ?? audio.sampleRate;
      engine.seek(Math.max(0, Math.round((sec - wanted.current.version.offsetSec) * rate)));
    } catch { /* engine not available until a user gesture */ }
  }), [audio]);
  // Take over from the version on air. Without `admit` a new clip starts afresh on the next Play.
  useEffect(() => {
    if (!active.current || matches(active.current, wanted.current.version)) return;
    if (!admit) { forget(); return; }
    ensure().catch((e: any) => { if (e?.code !== 'E_CANCELLED') setErr(e?.code ?? 'E_INTERNAL'); });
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
  async function atRate(source: DecodedAudio, rate: number): Promise<DecodedAudio> {
    const admission = wanted.current.admit;
    if (!admission || source.sampleRate === rate) return source;
    const frames = Math.round(source.frames * rate / source.sampleRate);
    try {
      admission(source.channels * (source.frames + 2 * frames) * 4);
      const client = await (renderer.current ??= import('../lib/worker-client').then((m) => new m.AnalysisClient()));
      const { rendered } = await client.playbackRender(source.float, source.sampleRate, rate, null);
      return { ...source, sampleRate: rate, frames: rendered[0].length, float: rendered };
    } catch { return source; }
  }

  async function load(engine: PlaybackEngine, version: Required<PlayerVersion>, source: DecodedAudio): Promise<Loaded> {
    const slot = loaded.current.some((entry) => entry.slot === 'A') ? 'B' : 'A';
    const { admit: admission } = wanted.current;
    const scoped = admission ? PlaybackEngine.scopeSource(source, admission) : null;
    await engine.load(slot, scoped?.audio ?? source, version.gainDb);
    const entry: Loaded = { ...version, slot, release: () => { scoped?.release(); } };
    if (!alive.current) { entry.release(); throw { code: 'E_CANCELLED' }; }
    loaded.current.push(entry);
    return entry;
  }

  /** Put the wanted version on air, keeping the place and the play state of the one it replaces. */
  async function bring(): Promise<PlaybackEngine> {
    const engine = await getEngine();
    if (claim(id.current) || !active.current) {
      forget();
      engine.stop();
      engine.setLoop(null);
      unsub.current?.(); unsub.current = null;
    }
    const { version, partner: other } = wanted.current;
    const previous = active.current;
    if (matches(previous, version)) return engine;
    let next = loaded.current.find((entry) => matches(entry, version));
    let position = 0, resume = false;
    if (!next) {
      const source = await atRate(version.audio, engine.diagnostics().contextRate.value ?? version.audio.sampleRate);
      if (!alive.current) throw { code: 'E_CANCELLED' };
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
      if (loaded.current.some((entry) => !matches(entry, other))) await interrupt();
      try { next = await load(engine, version, source); }
      catch (error: any) {
        if (error?.code !== 'E_TOO_LARGE' || !loaded.current.length) throw error;
        await interrupt(); // both sides do not fit: keep only the one being heard
        next = await load(engine, version, source);
      }
    }
    engine.switchTo(next.slot);
    if (position) engine.seek(position);
    active.current = next;
    unsub.current ??= engine.onState((s) => { latest.current = { ...s }; setSt(latest.current); });
    setSt((state) => state && { ...state }); // a paused switch sends no state of its own
    if (resume) await engine.play();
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

  /** One change at a time; each run reads the latest wanted version. */
  const ensure = (): Promise<PlaybackEngine> => {
    const run = loading.current.then(bring);
    loading.current = run.catch(() => {});
    return run;
  };

  const loopFrom = useRef<number | null>(null);
  // Apply/clear the loop when the selection changes (only once this player owns the engine).
  useEffect(() => {
    if (!active.current) return;
    getEngine().then((engine) => {
      if (!matches(active.current, wanted.current.version)) return;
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
    setBusy(true); setErr(null);
    try {
      const engine = await ensure();
      if (latest.current?.status === 'playing') engine.pause(); else await engine.play();
    } catch (e: any) { setErr(e?.code ?? 'E_NO_AUDIO_CONTEXT'); } finally { setBusy(false); }
  };

  const ctxRate = st?.contextRate ?? audio.sampleRate;
  const total = Math.round((audio.frames * ctxRate) / audio.sampleRate);
  const onAir = active.current !== null && (!!admit || active.current.audio === audio);
  const pos = st && onAir ? st.positionFrames : 0;
  const playing = st?.status === 'playing' && onAir;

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
