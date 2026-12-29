/** @jsxImportSource preact */
/** What every game round shares: step changes, clip loading, the two playback pads, verdicts and a failed round. */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate } from '../../lib/i18n';
import { loadManifest, type Clip } from '../../lib/state/library';
import { onVolumePreference, volumePreference } from '../../lib/state/audio';
import { claim, currentOwner, getEngine, playbackIntent } from '../../lib/state/session';
import { CONNECTION, failureCode } from './failure';

export const SETTLE_MS = 400;

function scrollTo(element: Element, block: ScrollLogicalPosition) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  element.scrollIntoView({ block, behavior: calm ? 'auto' : 'smooth' });
}

/** A new round starts at the top of the stage; anything else only moves the page if it is out of view. */
function bringIntoView(target: Element, stage: Element) {
  const head = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  if (target.getAttribute('data-step') === 'round') {
    const { top } = target.getBoundingClientRect();
    if (top < head || top > innerHeight * 0.4) scrollTo(stage, 'start');
    return;
  }
  const view = target.closest('[data-step-view]') ?? target;
  const { top, bottom, height } = view.getBoundingClientRect();
  if (top < head || bottom > innerHeight) scrollTo(view, height > innerHeight - head ? 'start' : 'nearest');
}

/**
 * Call with a key that changes at every step. Focus moves to the new step's [data-step] element, and pointer input is
 * ignored briefly (CSS on [data-settling]) so a double tap cannot answer a step nobody has seen. Keys still work.
 */
export function useStep(step: string) {
  const stage = useRef<HTMLElement>(null);
  const shown = useRef(step);
  useLayoutEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    const element = stage.current;
    if (!element) return;
    element.setAttribute('data-settling', '');
    const timer = setTimeout(() => element.removeAttribute('data-settling'), SETTLE_MS);
    const target = element.querySelector<HTMLElement>('[data-step]');
    if (target) {
      target.focus({ preventScroll: true });
      bringIntoView(target, element);
    }
    return () => clearTimeout(timer);
  }, [step]);
  return stage;
}

/** The clip list, with a way to ask again after a failure. */
export function useClips(wanted: (clip: Clip) => boolean) {
  const [clips, setClips] = useState<Clip[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const mounted = useRef(true);
  function load() {
    setFailed(null);
    loadManifest().then((manifest) => { if (mounted.current) setClips(manifest.clips.filter(wanted)); })
      .catch((error) => { if (mounted.current) setFailed(failureCode(error)); });
  }
  useEffect(() => { load(); return () => { mounted.current = false; }; }, []);
  return { clips, failed, load };
}

export type Mark = 'hit' | 'half' | 'miss';
export const markOf = (ok: boolean): Mark => ok ? 'hit' : 'miss';

/** The run so far, one spot per round. Colour is never the only sign: each played spot also carries a symbol. */
export function Pips({ locale, marks, total }: { locale: Locale; marks: Mark[]; total: number }) {
  return <div class="game__pips">
    {Array.from({ length: total }, (_, i) => <span key={i} data-mark={marks[i] ?? 'open'} aria-hidden="true">
      {marks[i] === 'hit' ? '✓' : marks[i] === 'half' ? '½' : marks[i] === 'miss' ? '✗' : ''}
    </span>)}
    {marks.length > 0 && <span class="visually-hidden">{translate(locale, 'engGames.soFar', { n: marks.filter((m) => m === 'hit').length, total: marks.length })}</span>}
  </div>;
}

/** Two or more versions on the shared engine, and which one is sounding now. */
export function usePads(owner: string) {
  const engine = useRef<Awaited<ReturnType<typeof getEngine>> | null>(null);
  const unsubscribe = useRef<(() => void) | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const mine = () => currentOwner() === owner;
  const alive = useRef(true);
  const active = useRef<string | null>(null);
  const blocked = useRef(new Set<string>());
  const requested = useRef<{ slot: string; frames: number } | null>(null);
  const rendered = useRef<Record<string, number>>({});
  const [muted, setMuted] = useState(false);
  const stop = () => mine() ? engine.current?.stopRamped() : undefined;
  const markMuted = () => {
    if (active.current) blocked.current.add(active.current);
    if (requested.current) blocked.current.add(requested.current.slot);
    requested.current = null;
    setMuted(blocked.current.size > 0);
  };
  useEffect(() => {
    const off = onVolumePreference(() => { if (mine() && volumePreference().muted) markMuted(); });
    return () => { off(); alive.current = false; unsubscribe.current?.(); void stop(); };
  }, []);

  async function load(versions: { slot: string; audio: DecodedAudio; gainDb: number }[], first: string) {
    const transport = engine.current = await getEngine();
    if (!alive.current) return;
    claim(owner);
    unsubscribe.current?.();
    active.current = null;
    requested.current = null;
    blocked.current.clear();
    setMuted(false);
    await transport.stopRamped();
    if (!alive.current || !mine()) return;
    transport.setLoop(null);
    for (const { slot, audio, gainDb } of versions) await transport.load(slot, audio, gainDb);
    transport.switchTo(first);
    unsubscribe.current = transport.onState((state) => {
      active.current = state.status === 'playing' && mine() ? state.activeSlot : null;
      setPlaying(active.current);
      rendered.current = state.renderedFrames ?? {};
      const replay = requested.current;
      if (volumePreference().muted && active.current) markMuted();
      else if (replay && active.current === replay.slot && (rendered.current[replay.slot] ?? 0) > replay.frames) {
        blocked.current.delete(replay.slot);
        requested.current = null;
        setMuted(blocked.current.size > 0);
      }
    });
  }
  /** `restart` plays from the beginning: used for sounds heard on their own, not switched between. */
  async function play(slot: string, restart = false) {
    const transport = engine.current;
    if (!transport || !mine()) return;
    setAsked(slot);
    const valid = playbackIntent(owner);
    const request = requested.current = { slot, frames: rendered.current[slot] ?? 0 };
    if (volumePreference().muted) markMuted();
    try {
      if (blocked.current.has(slot) && !volumePreference().muted) {
        // Start the replay after the tail of the muted presentation has stopped.
        await transport.stopRamped();
        if (!valid() || requested.current !== request) return;
        request.frames = rendered.current[slot] ?? 0;
      }
      transport.switchTo(slot);
      if (restart) transport.seek(0);
      await transport.play(valid);
    } finally {
      if (!valid() && requested.current === request) requested.current = null;
      setAsked(null);
    }
  }
  return { load, play, stop, playing: asked ?? playing, muted, canAnswer: () => blocked.current.size === 0 };
}

export function Verdict({ ok, label, children, ...rest }: { ok: boolean; label?: string; children: ComponentChildren; 'data-step'?: boolean; role?: 'status' }) {
  return <p class="game__verdict" data-ok={ok ? 'yes' : 'no'} tabIndex={-1} {...rest}>
    <span class="game__mark" aria-hidden="true">{ok ? '✓' : '✗'}</span>
    <span>{label && <span class="game__verdict-label">{label}</span>}<strong>{children}</strong></span>
  </p>;
}

/** The round could not be prepared. The score stays; the same round is offered again. */
export function RoundError({ locale, code, start = false, busy = false, onRetry }: { locale: Locale; code: string; start?: boolean; busy?: boolean; onRetry: () => void }) {
  const t = (key: string) => translate(locale, key);
  const message = code === CONNECTION ? t(start ? 'engGames.lostStart' : 'engGames.lost') : t(`errors.${code}`);
  return <div class="game__lost" data-step-view="">
    <p class="error" role="alert" data-step="" tabIndex={-1}>{busy ? t('common.loading') : message}</p>
    <button type="button" class="btn btn--solid" aria-disabled={busy} onClick={() => { if (!busy) onRetry(); }}>{t(start ? 'engGames.retryStart' : 'engGames.retryRound')}</button>
  </div>;
}
