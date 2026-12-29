/** @jsxImportSource preact */
import { failureCode } from '../games/failure';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import Predict from '../engage/Predict';
import { stampRoom } from '../../lib/engagement/progress';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import ClipLoadStatus from '../ClipLoadStatus';
import type { DecodedAudio, Locale, PlaybackState } from '../../contracts';
import { translate, formatFixed, formatBytes, formatDb, formatNumber, formatRate, pathFor } from '../../lib/i18n';
import { loadVariant, type LoadOptions, type Clip, type Variant, asReference } from '../../lib/state/library';
import { AnalysisClient } from '../../lib/worker-client';
import { comparisonReport, type Comparison } from '../../lib/compare/pipeline';
import { PlaybackEngine } from '../../lib/playback/engine';
import { loopExcerpt } from '../../lib/playback/loop';
import { getEngine, claim, currentOwner, onOwnerChange } from '../../lib/state/session';
import { stopAllGeneration } from '../../lib/state/audio';
import { useDepth, atLeast, usePersisted, downloadText } from '../../lib/state/depth';
import SpectroView, { computeSpectro, DEFAULT_SPECTRO, type SpectroSettings } from '../spectro/SpectroView';
import { differenceSpectrogram } from '../spectro/difference';
import { setPreset, takePreset } from '../../lib/state/journey';
import CodecLens, { type Rung } from './CodecLens';
import { bandChange } from './bandChange';
import { useManifest } from '../useManifest';
import ManifestError from '../ManifestError';

const VARIANT_ORDER = ['mp3-128', 'mp3-v2', 'mp3-320', 'aac-128', 'opus-64', 'opus-128', 'vorbis-q3'];
const VARIANT_LABEL: Record<string, string> = {
  'mp3-128': 'MP3 128 kbps CBR', 'mp3-v2': 'MP3 VBR V2', 'mp3-320': 'MP3 320 kbps CBR', 'aac-128': 'AAC-LC 128 kbps',
  'opus-64': 'Opus 64 kbps', 'opus-128': 'Opus 128 kbps', 'vorbis-q3': 'Vorbis q3',
};
type Slot = 'A' | 'B' | 'R';
/** Length of the looping, level-matched excerpt that plays before the full comparison is ready. */
const PREVIEW_SECONDS = 1.6;
const PREPARED_LIMIT = 3;
const saveData = () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
interface Pair { clip: Clip; master: Variant; variant: Variant; comparison: Comparison; full: Comparison | null }
interface S { clip: string; variant: string; residualGainDb: number }

function mid(ch: Float32Array[], gainDb = 0): Float32Array {
  const [left, right = left] = ch;
  const out = new Float32Array(left.length);
  const gain = Math.pow(10, gainDb / 20);
  for (let i = 0; i < out.length; i++) out[i] = 0.5 * (left[i] + right[i]) * gain;
  return out;
}
const peak = (ch: Float32Array[]) => { let m = 0; for (const c of ch) for (let i = 0; i < c.length; i++) m = Math.max(m, Math.abs(c[i])); return m; };

export function comparisonSpectrograms(cmp: Pick<Comparison, 'ref' | 'cand' | 'residual' | 'sampleRate' | 'gain'>, settings: SpectroSettings) {
  const { ref, cand, residual, sampleRate, gain } = cmp;
  const specA = computeSpectro(mid(ref, gain.gainsDb.ref), sampleRate, settings);
  const specB = computeSpectro(mid(cand, gain.gainsDb.cand), sampleRate, settings);
  const specR = residual ? computeSpectro(mid(residual), sampleRate, settings) : null;
  return { specA, specB, specR };
}

export default function LossyCompare({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [depth] = useDepth();
  const [s, setS] = usePersisted<S>('lossy', { clip: 'jazz-trio', variant: 'mp3-128', residualGainDb: 12 });
  useEffect(() => { const p = takePreset('lossy'); if (p) setS({ ...s, clip: p.clip, variant: p.b }); }, []);
  const manifest = useManifest(asReference); const clips = manifest.clips;
  const [pair, setPair] = useState<Pair | null>(null);
  const cmp = pair?.comparison ?? null;
  const full = pair?.full ?? null;
  const audible = pair?.variant.id;
  const [switchError, setSwitchError] = useState<{ variant: string; code: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);
  const [starting, setStarting] = useState(false);
  /** Variant the visitor asked for while its comparison is still being prepared. */
  const [switching, setSwitching] = useState<string | null>(null);
  const [heardBoth, setHeardBoth] = useState(false);
  const [preparedCount, setPreparedCount] = useState(0);
  const heardSlots = useRef<{ clip: string; a: boolean; b: boolean }>({ clip: '', a: false, b: false });
  const heard = useRef<{ clip: string; variant: Variant } | null>(null);
  const [plotsNear, setPlotsNear] = useState(false);
  const plotsAnchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!plotsAnchor.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setPlotsNear(true); observer.disconnect(); }
    });
    observer.observe(plotsAnchor.current);
    return () => observer.disconnect();
  }, []);
  const [err, setErr] = useState<string | null>(null);
  /** The first comparison of a clip failed; a preview that is already here stays playable. */
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [played, setPlayed] = useState(false);
  const [wipe, setWipe] = useState(55); // % of width showing the master (left); encoded on the right
  const [layout, setLayout] = useState<'wipe' | 'side'>('wipe');
  const wipeBox = useRef<HTMLDivElement>(null);
  const dragWipe = useRef(false);
  // Keep the divider and tags on the plot itself (measured from the bottom layer's canvas).
  useEffect(() => {
    const box = wipeBox.current; if (!box) return;
    const place = () => {
      const c = box.querySelector('canvas'); if (!c) return;
      const br = box.getBoundingClientRect(), cr = c.getBoundingClientRect(); const top = cr.top - br.top, h = cr.height;
      box.querySelectorAll<HTMLElement>('.lc__wipe-line').forEach((el) => { el.style.top = `${top}px`; el.style.height = `${h}px`; el.style.bottom = 'auto'; });
      box.querySelectorAll<HTMLElement>('.lc__wipe-tag').forEach((el) => { el.style.top = `${top + 8}px`; });
    };
    place(); const ro = new ResizeObserver(place); ro.observe(box); return () => ro.disconnect();
  }, [layout, full, plotsNear]);
  const [slot, setSlot] = useState<Slot>('B');
  /** Read when a start that was already under way finishes loading. */
  const slotRef = useRef<Slot>('B');
  const [st, setSt] = useState<PlaybackState | null>(null);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const loaded = useRef<{ cmp: Comparison; rg: number } | null>(null);
  const unsub = useRef<(() => void) | null>(null);
  const player = useRef<PlaybackEngine | null>(null);
  const releases = useRef<(() => boolean)[]>([]);
  const loadId = useRef(0);
  const me = useRef('lossy-compare');
  const lensTime = useRef<number | null>(null);
  /** Set when a new clip or codec replaces the one playing: resume the replacement at the same place (review #10). */
  const resume = useRef<{ seconds: number; gen: number } | null>(null);
  const resumeRun = useRef<object | null>(null);
  const [resuming, setResuming] = useState(false);
  const stRef = useRef<PlaybackState | null>(null);
  const cmpRef = useRef(cmp); cmpRef.current = cmp;

  const currentKey = useRef('');
  currentKey.current = pair ? `${pair.clip.id}|${pair.variant.id}` : '';
  /** Prepared full comparisons for the current clip, keyed `clip|variant`. Filled in the background after the first one. */
  const prepared = useRef({
    clip: '', done: new Map<string, Comparison>(), busy: new Map<string, Promise<Comparison>>(),
    ac: new AbortController(), wanted: '', onProgress: (_key: string, _p: number) => {},
  });
  function prepare(c: Clip, m: Variant, v: Variant): Promise<Comparison> {
    const k = prepared.current, key = `${c.id}|${v.id}`;
    const hit = k.done.get(key); if (hit) return Promise.resolve(hit);
    const pending = k.busy.get(key); if (pending) return pending;
    const signal = k.ac.signal;
    const analysis = new AnalysisClient();
    // The master stays decoded while its clip is chosen; an encoded version is only needed for its comparison.
    const encoded = new AbortController();
    const cancel = () => encoded.abort();
    signal.addEventListener('abort', cancel);
    const onProgress: LoadOptions['onProgress'] = (received, total) => k.onProgress(key, 0.8 * received / total);
    const p = (async () => {
      try {
        const [a, b] = await Promise.all([loadVariant(c, m, signal, { onProgress }), loadVariant(c, v, encoded.signal)]);
        const r = await analysis.compare(a, b, { signal, onProgress: (x) => k.onProgress(key, 0.8 + 0.2 * x) });
        if (!signal.aborted) {
          k.done.set(key, r);
          if (k.done.size > PREPARED_LIMIT) {
            const evict = [...k.done.keys()].find((id) => id !== k.wanted && id !== currentKey.current && id !== key);
            if (evict) k.done.delete(evict);
          }
          setPreparedCount(k.done.size);
        }
        return r;
      } finally { analysis.dispose(); if (!signal.aborted) k.busy.delete(key); signal.removeEventListener('abort', cancel); encoded.abort(); }
    })();
    k.busy.set(key, p);
    return p;
  }
  function resetPrepared(clipId: string) {
    const k = prepared.current;
    if (k.clip === clipId) return;
    k.ac.abort(); k.ac = new AbortController(); k.done.clear(); k.busy.clear(); k.clip = clipId; setPreparedCount(0);
  }

  function releasePlayback() {
    loadId.current++;
    loaded.current = null;
    unsub.current?.();
    unsub.current = null;
    for (const release of releases.current.splice(0)) release();
    stRef.current = null;
    setSt(null);
  }

  useEffect(() => {
    const off = onOwnerChange((owner) => {
      if (owner !== me.current) { dropPlace(); releasePlayback(); }
    });
    return () => { off(); releasePlayback(); };
  }, []);
  const clip = clips.find((c) => c.id === s.clip);
  const master = clip?.variants.find((v) => v.id === 'flac');
  const variant = clip?.variants.find((v) => v.id === s.variant);

  /** Put a prepared comparison in place of the audible one; playback resumes at the same moment (review #10). */
  /** Continue the replacement where the old version was. Until it sounds, the deck still says Pause, and Pause means pause. */
  function holdPlace(seconds: number) {
    resume.current = { seconds, gen: stopAllGeneration() };
    setResuming(true);
  }
  function dropPlace() {
    resume.current = null;
    resumeRun.current = null;
    setResuming(false);
  }
  function swapTo(next: Pair) {
    const x = stRef.current;
    if (currentOwner() === me.current) {
      if (x?.status === 'playing' && loaded.current?.cmp === cmpRef.current) {
        holdPlace(x.positionFrames / x.contextRate);
      }
      player.current?.stop();
    }
    releasePlayback();
    cmpRef.current = next.comparison;
    setCursor(null); setErr(null); setLoadError(null); setStarting(false); setProgress(0); setSwitching(null); setLoading(false);
    setPair(next);
  }

  useLayoutEffect(() => {
    const request = new AbortController();
    if (!clip || !master || !variant) {
      releasePlayback(); cmpRef.current = null;
      setPair(null); setCursor(null); setErr(null); setStarting(false); setProgress(0); setSwitching(null);
      setLoading(clips.length === 0);
      return;
    }
    resetPrepared(clip.id);
    const key = `${clip.id}|${variant.id}`;
    prepared.current.wanted = key;
    prepared.current.onProgress = (k, p) => { if (k === prepared.current.wanted && !request.signal.aborted) setProgress(Math.floor(p * 25) / 25); };
    const sameClip = pair?.clip.id === clip.id;
    const again = sameClip && audible === variant.id;
    if (again && full) { setSwitching(null); setProgress(0); return; }
    const complete = (c: Comparison): Pair => ({ clip, master, variant, comparison: c, full: c });
    const ready = prepared.current.done.get(key);
    if (ready && !again) { swapTo(complete(ready)); return () => request.abort(); }
    if (sameClip && !again) {
      // A bitrate change: the audible pair keeps playing while the new one is prepared.
      setSwitching(variant.id); setProgress(0); setErr(null); setLoadError(null);
      prepare(clip, master, variant).then((c) => {
        if (!request.signal.aborted) swapTo(complete(c));
      }).catch((e: any) => {
        if (!request.signal.aborted) {
          setSwitchError({ variant: variant.id, code: e?.code ?? 'E_DECODE_FAILED' });
          setSwitching(null);
          setS((previous) => ({ ...previous, variant: pair.variant.id }));
        }
      });
      return () => request.abort();
    }
    const analysis = new AnalysisClient();
    if (!again) {
      // A different clip replaces the audible one: stop it, and resume at the same place if it was playing.
      const x = stRef.current;
      if (currentOwner() === me.current) {
        if (x?.status === 'playing' && loaded.current?.cmp === cmpRef.current) {
          holdPlace(x.positionFrames / x.contextRate);
        }
        player.current?.stop();
      }
      releasePlayback();
      cmpRef.current = null;
      heardSlots.current = { clip: '', a: false, b: false }; setHeardBoth(false);
      setPair(null); setCursor(null); setStarting(false);
    }
    setErr(null); setLoadError(null); setProgress(0); setSwitching(null); setLoading(true);
    if (!again) analysis.warm();
    const whole = prepare(clip, master, variant);
    /** The start of both versions, level-matched, as soon as enough of the master has arrived. */
    const preview = async () => {
      const [a, b] = await Promise.all([
        new Promise<Pick<DecodedAudio, 'sampleRate' | 'channels' | 'frames' | 'float'>>((resolve, reject) => {
          loadVariant(clip, master, request.signal, { prefixSeconds: PREVIEW_SECONDS, onPrefix: resolve }).then(resolve, reject);
        }),
        loadVariant(clip, variant, request.signal),
      ]);
      // What was playing continues at the same place if the full pair is about to be ready.
      if (resume.current) await Promise.race([whole, new Promise((resolve) => { setTimeout(resolve, 1500); })]);
      if (request.signal.aborted || prepared.current.done.has(key) || Math.min(a.frames / a.sampleRate, b.frames / b.sampleRate) < PREVIEW_SECONDS) return;
      const excerpt = ({ sampleRate, channels, float }: typeof a): DecodedAudio => {
        const frames = Math.round(sampleRate * PREVIEW_SECONDS);
        return { sourceId: 'preview', bitsPerSample: null, sampleRate, channels, frames, float: float.map((c) => c.subarray(0, frames)) };
      };
      const short = await analysis.compare(excerpt(a), excerpt(b), { signal: request.signal });
      if (!request.signal.aborted && !prepared.current.done.has(key) && short.eligible && short.gain.status !== 'refused') {
        cmpRef.current = short; setPair({ clip, master, variant, comparison: short, full: null });
      }
    };
    if (!again) preview().catch(() => { /* the full comparison reports what went wrong */ });
    whole.then((comparison) => {
      if (request.signal.aborted) return;
      setPair((previous) => previous?.clip.id === clip.id && previous.variant.id === variant.id
        ? { ...previous, full: comparison } : complete(comparison));
      setLoading(false);
    }).catch((e: any) => {
      if (!request.signal.aborted) {
        if (resume.current) dropPlace();
        setLoadError(failureCode(e)); setLoading(false);
      }
    });
    return () => { request.abort(); analysis.dispose(); };
  }, [clip?.id, variant?.id, attempt]);

  // Once the visitor has pressed Play and the first comparison is in, prepare the nearest other bitrates so switching is instant.
  useEffect(() => {
    if (!full || !played || !pair || saveData()) return;
    const { clip, master, variant } = pair;
    const ac = new AbortController();
    const peers = clip.variants.filter((v) => v.id !== variant.id && VARIANT_ORDER.includes(v.id));
    peers.sort((x, y) => Number(y.codec === variant.codec) - Number(x.codec === variant.codec)
      || Math.abs(x.effectiveFileBitrateBps - variant.effectiveFileBitrateBps) - Math.abs(y.effectiveFileBitrateBps - variant.effectiveFileBitrateBps));
    const timer = window.setTimeout(async () => {
      for (const v of peers) {
        if (ac.signal.aborted || saveData() || prepared.current.done.size >= PREPARED_LIMIT) return;
        try { await prepare(clip, master, v); } catch { /* the visitor can still switch the slow way */ }
      }
    }, 800);
    return () => { clearTimeout(timer); ac.abort(); };
  }, [full, played]);
  useEffect(() => () => { prepared.current.ac.abort(); }, []);

  // Upgrade after the currently audible excerpt ends. Never swap the source during a comparison.
  useLayoutEffect(() => {
    if (pair && full && full !== cmp && !starting && st?.status !== 'playing') {
      cmpRef.current = full;
      setPair({ ...pair, comparison: full });
    }
  }, [full, cmp, starting, st?.status]);

  // Residual playback gain capped so the amplified difference never exceeds −1 dBFS sample peak.
  const residualPeak = useMemo(() => (cmp?.residual ? peak(cmp.residual) : 0), [cmp]);
  const maxResidualGain = residualPeak > 0 ? Math.floor(-1 - 20 * Math.log10(residualPeak)) : 0;
  const rg = Math.min(s.residualGainDb, maxResidualGain);

  const ensure = async () => {
    if (!pair || !cmp || cmpRef.current !== cmp) throw { code: 'E_CANCELLED' };
    const { clip, variant } = pair;
    const generation = stopAllGeneration();
    const beforeLoad = loadId.current;
    const engine = await getEngine();
    if (beforeLoad !== loadId.current || cmpRef.current !== cmp || generation !== stopAllGeneration()) throw { code: 'E_CANCELLED' };
    player.current = engine;
    if (claim(me.current) || loaded.current?.cmp !== cmp || loaded.current?.rg !== rg) {
      engine.stop();
      releasePlayback();
      engine.setLoop(null);
      const id = loadId.current;
      const load = async (slot: Slot, ch: Float32Array[], gain: number) => {
        const audio: DecodedAudio = { sourceId: 'x', sampleRate: cmp.sampleRate, channels: ch.length, frames: ch[0].length, float: ch, bitsPerSample: null };
        const scoped = PlaybackEngine.scopeSource(audio, () => {});
        releases.current.push(scoped.release);
        await engine.load(slot, scoped.audio, gain);
        if (id !== loadId.current || cmpRef.current !== cmp || generation !== stopAllGeneration()) throw { code: 'E_CANCELLED' };
      };
      await load('A', cmp.ref, cmp.gain.gainsDb.ref ?? 0);
      await load('B', cmp.cand, cmp.gain.gainsDb.cand ?? 0);
      if (cmp.residual) await load('R', cmp.residual, rg);
      if (cmp !== full) loopExcerpt(engine, [{ frames: cmp.ref[0].length, sampleRate: cmp.sampleRate }]);
      engine.switchTo(slotRef.current === 'R' && !cmp.residual ? 'A' : slotRef.current);
      loaded.current = { cmp, rg };
      let previousSlot: string | null = null;
      let previousFrame = 0;
      unsub.current = engine.onState((x) => {
        stRef.current = x; setSt({ ...x });
        if (x.status === 'playing') setPlayed(true);
        const slot = x.status === 'playing' ? x.activeSlot : null;
        const advanced = slot === previousSlot && x.positionFrames > previousFrame;
        if (advanced && slot === 'B') {
          const first = heard.current;
          if (!first || first.clip !== clip.id) heard.current = { clip: clip.id, variant };
          else if (first.variant.effectiveFileBitrateBps !== variant.effectiveFileBitrateBps) {
            heard.current = { clip: clip.id, variant };
            stampRoom('exhibit.lossy');
          }
        }
        if (advanced && (slot === 'A' || slot === 'B')) {
          const h = heardSlots.current;
          if (h.clip !== clip.id) { h.clip = clip.id; h.a = false; h.b = false; setHeardBoth(false); }
          if (slot === 'A') h.a = true; else h.b = true;
          if (h.a && h.b) setHeardBoth(true);
        }
        previousSlot = slot;
        previousFrame = x.positionFrames;
      });
    }
    return engine;
  };

  useEffect(() => {
    const r = resume.current;
    if (!cmp || !r) return;
    if (r.gen !== stopAllGeneration() || currentOwner() !== me.current) { dropPlace(); return; }
    // A short preview cannot resume beyond its end. Keep the position for the full comparison.
    if (cmp !== full && r.seconds >= cmp.overlap.frames / cmp.sampleRate) return;
    resume.current = null;
    const run = resumeRun.current = {};
    void (async () => {
      try {
        const e = await ensure();
        if (resumeRun.current !== run || r.gen !== stopAllGeneration() || currentOwner() !== me.current || cmpRef.current !== cmp) return;
        const rate = e.diagnostics().contextRate.value!;
        const frame = Math.round(r.seconds * rate);
        const frames = cmp.overlap.frames * (rate / cmp.sampleRate);
        const end = cmp === full ? Math.round(frames) : Math.floor(frames);
        e.seek(Math.min(frame, end - 1));
        await e.play();
      } catch { /* the visitor can press Play */ } finally {
        if (resumeRun.current === run) { resumeRun.current = null; setResuming(false); }
      }
    })();
  }, [cmp]);
  const start = async () => {
    if (starting) return;
    setStarting(true);
    try {
      const e = await ensure();
      await e.play();
    } catch (x: any) {
      if (x?.code !== 'E_CANCELLED') setErr(x?.code ?? 'E_NO_AUDIO_CONTEXT');
    } finally {
      setStarting(false);
    }
  };
  const changeResidualGain = (value: number) => {
    if (value === rg) return;
    dropPlace();
    if (currentOwner() === me.current) player.current?.stop();
    releasePlayback();
    setS((previous) => ({ ...previous, residualGainDb: value }));
  };
  const playPause = () => {
    if (resuming) {
      dropPlace();
      if (currentOwner() === me.current && stRef.current?.status === 'playing') player.current?.pause();
      return;
    }
    if (!starting && stRef.current?.status === 'playing') player.current?.pause();
    else void start();
  };
  const choose = (x: Slot) => {
    slotRef.current = x;
    setSlot(x);
    if (currentOwner() === me.current && loaded.current?.cmp === cmp) player.current?.switchTo(x);
  };
  /** Tapping a version while stopped also plays it; the A and B keys only switch. */
  const tap = (x: 'A' | 'B') => {
    choose(x);
    if (cmp && stRef.current?.status !== 'playing') void start();
  };
  const requestVariant = (id: string) => {
    setSwitchError(null);
    setS((previous) => ({ ...previous, variant: id }));
  };
  const chooseBitrate = (id: string) => {
    choose('B');
    requestVariant(id);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,select,textarea')) return;
      if (e.key === 'a' || e.key === 'A') choose('A');
      if (e.key === 'b' || e.key === 'B') choose('B');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Spectrograms on identical settings and scale (spec 09: paired graphs share ranges)
  const settings = DEFAULT_SPECTRO;
  const sourceDuration = full ? full.overlap.frames / full.sampleRate : 0;
  const { specA, specB, specR } = useMemo(() => full && plotsNear
    ? comparisonSpectrograms(full, settings)
    : { specA: null, specB: null, specR: null }, [full, settings, plotsNear]);
  const specDiff = useMemo(() => specA && specB ? differenceSpectrogram(specA, specB, settings.dbMin) : null, [specA, specB, settings.dbMin]);

  const playing = (st?.status === 'playing' && loaded.current?.cmp === cmp) || (resuming && !!cmp);
  const rungs: Rung[] = useMemo(() => (clip?.variants ?? []).filter((v) => VARIANT_ORDER.includes(v.id))
    .map((v) => ({ id: v.id, label: VARIANT_LABEL[v.id], kbps: Math.round(v.effectiveFileBitrateBps / 1000) })).sort((a, b) => a.kbps - b.kbps), [clip]);
  const lensSignals = useMemo(() => full && full.eligible ? { a: mid(full.ref, full.gain.gainsDb.ref ?? 0), b: mid(full.cand, full.gain.gainsDb.cand ?? 0) } : null, [full]);
  // Until a pair exists nothing is measured or audible, so the selection itself is shown.
  const shownClip = pair ? pair.clip : clip;
  const audibleVariant = pair ? pair.variant : variant;
  const audibleMaster = pair ? pair.master : master;
  const handOff = { clip: shownClip?.id ?? s.clip, variant: audibleVariant?.id ?? s.variant };
  /** Step 0 to 4 of the preparation, on the control that asked for it; nothing else changes. */
  const busy = (id: string) => switching === id ? String(Math.min(4, Math.floor(progress * 5))) : undefined;
  const otherVariant = audibleVariant && shownClip?.variants.find((v) => v.id !== audibleVariant.id && v.codec === audibleVariant.codec
    && v.effectiveFileBitrateBps !== audibleVariant.effectiveFileBitrateBps && VARIANT_ORDER.includes(v.id));
  const rate = (v: Variant) => formatNumber(Math.round(v.effectiveFileBitrateBps / 1000), locale);
  const band = useMemo(() => full?.residual ? bandChange(mid(full.ref), mid(full.residual), full.sampleRate, full.gain.gainsDb.ref ?? 0) : null, [full]);
  const ratio = pair ? (pair.variant.byteLength / pair.master.byteLength) * 100 : 0;
  // Nearly every pair has a difference to hear: its place is kept while one loads, so Play does not move under a finger.
  const offersResidual = cmp ? !!cmp.residual : loading;
  const exportJson = () => pair?.full && downloadText(`labsound-comparison-${pair.clip.id}-${pair.variant.id}.json`, JSON.stringify(comparisonReport(pair.full, {
    clip: pair.clip.id, master: { sha256: pair.master.sha256, bytes: pair.master.byteLength },
    variant: { id: pair.variant.id, sha256: pair.variant.sha256, bytes: pair.variant.byteLength, encoder: pair.variant.encoderVersion, args: pair.variant.encoderArgs },
    limitations: ['Residual and spectra describe this master, encoder and setting only.', 'Alignment uses the integer part of the estimated lag; sub-sample remainder reported, not applied.'],
  }), null, 2));

  return (
    <div class="lc" data-audible={audible ?? undefined} data-prepared={preparedCount}>
      <div class="panel rooms-b-opener lossy-b-opener">
        <Predict locale={locale} question={t('engRoomsB.lossy.question')} options={[
          { id: 'low', label: t('engRoomsB.lossy.low') },
          { id: 'high', label: t('engRoomsB.lossy.high') },
        ]} correct={band?.most} revealed={!!band && heardBoth}>
          {band && audibleVariant && t('engRoomsB.lossy.reveal', {
            rate: rate(audibleVariant), lowDb: formatDb(band.lowDb, 'dB', locale, 0), highDb: formatDb(band.highDb, 'dB', locale, 0),
            most: t(band.most === 'high' ? 'engRoomsB.lossy.mostHigh' : 'engRoomsB.lossy.mostLow'),
          })}
        </Predict>
        <div class="rooms-b-console">
          <p class="rooms-b-cue">{t('engRoomsB.lossy.size')}</p>
          <div class="lossy-b-sizes">
            <span>A</span><meter min={0} max={Math.max(audibleMaster?.byteLength ?? 1, audibleVariant?.byteLength ?? 1)}
              value={audibleMaster?.byteLength ?? 0} aria-label={t('lossy.listenA')} />
            <span>B</span><meter min={0} max={Math.max(audibleMaster?.byteLength ?? 1, audibleVariant?.byteLength ?? 1)}
              value={audibleVariant?.byteLength ?? 0} aria-label={t('lossy.listenB')} />
          </div>
          <p class="small lossy-b-rate">{audibleVariant && t('engRoomsB.lossy.sizeRate', { rate: rate(audibleVariant) })}</p>
          <div class="lc__deck room-key-scope" role="group" aria-label={t('lossy.title')}>
            <button type="button" class="btn btn--solid lc__play" onClick={playPause} aria-pressed={playing} disabled={!cmp} aria-disabled={starting}>{playing ? t('lossy.pause') : t('lossy.play')}</button>
            <div class="seg lc__slots" role="radiogroup" aria-label={t('lossy.title')}>
              <button type="button" role="radio" class="room-key-target" aria-describedby="lc-slot-keys" aria-checked={slot === 'A'} onClick={() => tap('A')}>A · {t('lossy.listenA')}</button>
              <button type="button" role="radio" class="room-key-target" aria-describedby="lc-slot-keys" aria-checked={slot === 'B'} onClick={() => tap('B')}>B · {t('lossy.listenB')}</button>
              {offersResidual && <button type="button" role="radio" disabled={!cmp} aria-checked={slot === 'R'} aria-describedby="lc-residual-note" onClick={() => choose('R')}>{t('lossy.listenResidual')}</button>}
            </div>
            <p class="small room-key-hint lc__keys" id="lc-slot-keys">{t('lossy.switchKeys')}</p>
            {slot === 'R' && (
              <div class="lc__residual">
                <div class="field">
                  <label for="lc-rg">{t('lossy.residualGain')}</label>
                  <div class="room-range"><input id="lc-rg" type="range" min={0} max={Math.max(0, maxResidualGain)} step={1} value={rg} onInput={(e) => changeResidualGain(+(e.target as HTMLInputElement).value)} /><output aria-live="off" for="lc-rg">{formatDb(rg, 'dB', locale, 0)}</output></div>
                </div>
              </div>
            )}
          </div>
          {cmp?.residual && slot === 'R' && <p class="note note--safety small" id="lc-residual-note">{t('lossy.residualWarn')}</p>}
          <div class="lossy-b-other">{otherVariant && <button type="button" class="btn lossy-b-bitrate" aria-busy={busy(otherVariant.id) ? 'true' : undefined} data-busy={busy(otherVariant.id)} onClick={() => chooseBitrate(otherVariant.id)}>
            {t('engRoomsB.lossy.switch', { setting: VARIANT_LABEL[otherVariant.id] })}
          </button>}</div>
          <div class="lossy-b-feedback">
            {switching && <progress aria-label={t('lossy.loading')} max={1} value={progress} />}
            <p class="small rooms-b-status" role="status">
              {switching && audibleVariant ? t('engRoomsB.lossy.switching', { setting: VARIANT_LABEL[switching], old: VARIANT_LABEL[audibleVariant.id] }) : ''}
            </p>
            {!switching && <ClipLoadStatus locale={locale} seconds={PREVIEW_SECONDS} ready={!!cmp} waiting={playing && !!full && cmp !== full}
              load={{ prefix: cmp, progress, loading, error: loadError, retry: () => setAttempt(attempt + 1) }} />}
          </div>
        </div>
      </div>
      <div class="lc__controls">
        <div class="field">
          <label for="lc-clip">{t('samples.choose')}</label>
          <select id="lc-clip" value={s.clip} onChange={(e) => { setSwitchError(null); setS({ ...s, clip: (e.target as HTMLSelectElement).value }); }}>
            <ClipOptions clips={clips} locale={locale} />
          </select>
        </div>
        <div class="field">
          <label for="lc-var">{t('lossy.candidate')}</label>
          <select id="lc-var" value={s.variant} aria-busy={switching ? 'true' : undefined} data-busy={switching ? String(Math.min(4, Math.floor(progress * 5))) : undefined} onChange={(e) => requestVariant((e.target as HTMLSelectElement).value)}>
            {VARIANT_ORDER.filter((v) => clip?.variants.some((x) => x.id === v)).map((v) => <option value={v}>{VARIANT_LABEL[v]}</option>)}
          </select>
        </div>
      </div>
      <ClipCredit clip={shownClip} locale={locale} />
      <p class="lc__first">{t('lossy.listenFirst')} <a href={pathFor('challenge.abx', locale)} data-abx-preset={`${handOff.clip}|${handOff.variant}`}
        onClick={() => { try { sessionStorage.setItem('labsound.state.abx.preset', JSON.stringify(handOff)); } catch { /* ignore */ } }}>{t('lossy.blindCta')}</a>
        {' · '}<a href={pathFor('lab', locale)} onClick={() => setPreset('lab', { clip: handOff.clip, a: 'flac', b: handOff.variant })}>{t('lossy.labCta')}</a></p>

      <p class="small">{t('lossy.switchHint')}</p>
      {offersResidual && slot !== 'R' && <p class="note note--safety small" id="lc-residual-note">{t('lossy.residualWarn')}</p>}
      {switchError && <div>
        <p class="error" role="alert">{t(`errors.${switchError.code}`)}</p>
        <button type="button" class="btn btn--small" onClick={() => requestVariant(switchError.variant)}>{t('common.retry')}</button>
      </div>}
      <ManifestError locale={locale} load={manifest} />
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}

      <div ref={plotsAnchor} class="lossy-b-plots-anchor" />
      {pair && full && (
        <>
          <span class="visually-hidden" data-testid="lossy-full">{t('engRoomsB.lossy.complete')}</span>
          <dl class="readouts">
            <div><dt>{t('lossy.fileSize')}</dt><dd>{audibleVariant && formatBytes(audibleVariant.byteLength, locale)}</dd><dd class="small">{t('lossy.ratio', { value: formatFixed(ratio, 1, locale) })}</dd></div>
            <div><dt>{t('lossy.bitrate')}</dt><dd>{audibleVariant && `${formatNumber(Math.round(audibleVariant.effectiveFileBitrateBps / 1000), locale)} kbps`}</dd><dd class="small">FLAC: {audibleMaster && `${formatNumber(Math.round(audibleMaster.effectiveFileBitrateBps / 1000), locale)} kbps`}</dd></div>
            <div><dt>{t('lossy.residualLevel')}</dt><dd>{full.residualRmsDb !== null ? formatDb(full.residualRmsDb, 'dBFS', locale) : '—'}</dd><dd class="small">{full.residualRelDb !== null ? t('lossy.residualRel', { value: formatDb(full.residualRelDb, 'dB', locale) }) : t('lossy.noAlign')}</dd></div>
          </dl>

          {lensSignals && <CodecLens locale={locale} refSig={lensSignals.a} candSig={lensSignals.b} sampleRate={full.sampleRate}
            rungs={rungs} busy={switching ? { id: switching, step: Number(busy(switching)) } : null} current={pair.variant.id} onRung={requestVariant} time={lensTime.current ?? undefined} onTime={(v) => { lensTime.current = v; }} />}
          {full.residualRelDb !== null && full.residualRelDb > -12 && <p class="note lc__noise">{t('lossy.noiseNote')}</p>}
          {full.eligible && plotsNear ? (
            <div class="lc__spectra">
              <div class="seg lc__layout" role="group" aria-label={t('lossy.layout')}>
                <button type="button" aria-pressed={layout === 'wipe'} onClick={() => setLayout('wipe')}>{t('lossy.layoutWipe')}</button>
                <button type="button" aria-pressed={layout === 'side'} onClick={() => setLayout('side')}>{t('lossy.layoutSide')}</button>
              </div>
              {layout === 'wipe' ? (
                <figure class="lc__wipe">
                  <div class="lc__wipe-stage" ref={wipeBox}
                    onPointerMove={(e) => { if (!dragWipe.current || !wipeBox.current) return; const r = wipeBox.current.getBoundingClientRect(); setWipe(Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100))); }}
                    onPointerUp={() => { dragWipe.current = false; }} onPointerCancel={() => { dragWipe.current = false; }}>
                    <SpectroView locale={locale} signal={null} spectrogram={specA} sampleRate={full.sampleRate} sourceDuration={sourceDuration} settings={settings} title={`${t('lossy.spectroA')} ◀ ▶ ${t('lossy.spectroB')}`} cursor={cursor} onCursor={setCursor} allow3d={false} />
                    {/* Same component, settings and colour scale; clipped so only the right part shows the encoded version. CSSOM (CSP-safe). */}
                    <div class="lc__wipe-top" ref={(el) => { if (el) { el.inert = true; el.style.clipPath = `inset(0 0 0 ${wipe}%)`; } }}>
                      <SpectroView locale={locale} signal={null} spectrogram={specB} sampleRate={full.sampleRate} sourceDuration={sourceDuration} settings={settings} title={`${t('lossy.spectroA')} ◀ ▶ ${t('lossy.spectroB')}`} cursor={cursor} onCursor={setCursor} allow3d={false} />
                    </div>
                    <span class="lc__wipe-line" aria-hidden="true" ref={(el) => { if (el) el.style.left = `${wipe}%`; }}
                      onPointerDown={(e) => { dragWipe.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}>
                      <span class="lc__wipe-knob">⟷</span>
                    </span>
                    <span class="lc__wipe-tag lc__wipe-tag--a" aria-hidden="true">{t('lossy.spectroA')}</span>
                    <span class="lc__wipe-tag lc__wipe-tag--b" aria-hidden="true">{t('lossy.spectroB')}</span>
                  </div>
                  <label class="field lc__wipe-range"><span class="label">{t('lossy.wipeLabel')}</span>
                    <span class="room-range"><input type="range" min={0} max={100} step={1} value={wipe} onInput={(e) => setWipe(+(e.target as HTMLInputElement).value)}
                      aria-valuetext={t('lossy.wipeValue', { a: Math.round(wipe), b: 100 - Math.round(wipe) })} /><output aria-live="off">{formatNumber(wipe, locale)} %</output></span></label>
                  <figcaption class="small">{t('lossy.wipeNote')}</figcaption>
                </figure>
              ) : (
                <>
                  <SpectroView locale={locale} signal={null} spectrogram={specA} sampleRate={full.sampleRate} sourceDuration={sourceDuration} settings={settings} title={t('lossy.spectroA')} cursor={cursor} onCursor={setCursor} allow3d={false} />
                  <SpectroView locale={locale} signal={null} spectrogram={specB} sampleRate={full.sampleRate} sourceDuration={sourceDuration} settings={settings} title={t('lossy.spectroB')} cursor={cursor} onCursor={setCursor} allow3d={false} />
                </>
              )}
              <SpectroView locale={locale} signal={null} spectrogram={specDiff} sampleRate={full.sampleRate} sourceDuration={sourceDuration} settings={{ ...settings, dbMin: -24, dbMax: 24 }} title={t('lossy.spectroDiff')} cursor={cursor} onCursor={setCursor} allow3d={false} />
              {specR && <SpectroView locale={locale} signal={null} spectrogram={specR} sampleRate={full.sampleRate} sourceDuration={sourceDuration} settings={settings} title={t('lossy.spectroResidual')} cursor={cursor} onCursor={setCursor} />}
            </div>
          ) : !full.eligible && <p class="note">{t('lossy.noAlign')}</p>}

          <div class="explain">
            <p>{t('lossy.explore')}</p>
            {atLeast(depth, 'understand') && <p>{t('lossy.understand')}</p>}
            {atLeast(depth, 'investigate') && <p>{t('lossy.investigate')}</p>}
          </div>

          {atLeast(depth, 'understand') && (
            <div class="lc__details">
              <section class="panel">
                <h3>{t('lossy.alignment')}</h3>
                <p>{t('lossy.aligned', { lag: t('common.samples', { count: full.integerLag }), rate: formatRate(full.sampleRate, locale), corr: formatFixed(full.alignment.peakCorrelation, 5, locale) })}</p>
                <h3>{t('lossy.levels')}</h3>
                <p>{t('lossy.levelsBody', { a: formatDb(full.loudness.ref.integratedLufs, 'LUFS', locale, 2), b: formatDb(full.loudness.cand.integratedLufs, 'LUFS', locale, 2), gain: formatDb((full.gain.gainsDb.cand ?? 0) - (full.gain.gainsDb.ref ?? 0), 'dB', locale, 2) })}</p>
              </section>
              {atLeast(depth, 'investigate') && (
                <section class="panel">
                  <div class="section-row"><h3>{t('lossy.processing')}</h3><button type="button" class="btn btn--small" onClick={exportJson}>{t('common.exportJson')}</button></div>
                  <ol class="small mono-list">{full.processing.map((p) => <li><code>{p.kind}</code> {Object.entries(p.params).map(([k, v]) => `${k}=${typeof v === 'number' ? +v.toFixed(4) : v}`).join(', ')} <span class="evidence">{p.method}</span></li>)}</ol>
                  <h3>{t('lossy.codecDetails')}</h3>
                  <p class="small"><code>{audibleVariant?.encoderVersion.split(' Copyright')[0]}</code></p>
                  <p class="small"><code>ffmpeg {audibleVariant?.encoderArgs.join(' ')}</code></p>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
