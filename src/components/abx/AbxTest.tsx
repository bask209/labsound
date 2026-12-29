/** @jsxImportSource preact */
/**
 * Formal ABX (spec 08). States: configure -> prepare -> setup (safety/conditions)
 * -> trial* -> completed | invalid. During trials the UI renders ONLY neutral
 * controls and progress: no waveforms, file names, sizes, codec names or any
 * value derived from the hidden assignment (including aria labels).
 */
import { CONNECTION, failureCode } from '../games/failure';
import AnalysisReload from '../lab/AnalysisReload';
import { retryableLoad } from '../../lib/worker-client/retry';
import { canRetryDecodeExcerpt } from '../../lib/audio/pcm';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import { LabSoundError, type DecodedAudio, type ExperimentResult, type Locale, type PlaybackState } from '../../contracts';
import { translate, formatFixed, formatNumber, pathFor } from '../../lib/i18n';
import { loadVariant, type Clip, asReference } from '../../lib/state/library';
import type { Comparison } from '../../lib/compare/pipeline';
import { requireBudget } from '../../lib/memory/budget';
import type { AnalysisClient } from '../../lib/worker-client';
import { createAbx, type AbxSession } from '../../lib/experiments/abx';
import {
  acquireAbxRun, cancelUnstartedAbxRun, deleteAbxKey, discardAbxResume, discardAbxRun, noteAbxAnswer, pointToAbxRun, readAbxResume,
  sealAbxRun, startAbxRun, type AbxAnswer, type AbxResume, type ResumeMeta,
} from '../../lib/experiments/abx-resume';
import { getEngine, claim, currentOwner, onOwnerChange, playbackIntent, MUTED_PLAYBACK_DB } from '../../lib/state/session';
import { onRouteChange } from '../../lib/state/route';
import { PlaybackEngine } from '../../lib/playback/engine';
import { getAudioContext, MUTED_VOLUME_DB, peekAudioContext } from '../../lib/state/audio';
import { downloadText } from '../../lib/state/depth';
import { updateAbxRun, getActiveProfile, onProfileChange, onResultsVersionChange, ResultsDatabaseError } from '../../lib/state/results';
import type { FileAudio } from '../../lib/audio/decode';
import { useDepth, atLeast } from '../../lib/state/depth';
import { Stepper, Key, Timeline, GuessChart, RefusalHelp, isRefusal, type PosSample } from './AbxParts';
import { trialShortcut, verdictFor, criticalScore } from './abx-ui';
import { freezeMaterial, renderedIdentity, isNullRun, matchesRun, preparationFingerprint, renderPlaybackPair, stereoChannelsSwapped, type PlaybackPair, type PreparedMaterial } from './abx-material';
import { admitAbxPlayback, admitBlindTest, admitRereadExcerpt, decodeStandaloneFile, prepareStandaloneComparison, retainedAbxPcmBytes, type PreparedPair, type PrepareOptions } from './abx-files';
import { excerptWindows, EXCERPT_MARGIN_SECONDS, EXCERPT_SECONDS, type Excerpt } from '../../lib/compare/excerpt';
import ExcerptOffer, { excerptLabel } from '../lab/ExcerptOffer';
import './abx.css';

const VARIANTS = ['mp3-128', 'mp3-v2', 'mp3-320', 'aac-128', 'opus-64', 'opus-128', 'vorbis-q3', 'flac'];
const LABEL: Record<string, string> = { 'mp3-128': 'MP3 128 kbps CBR', 'mp3-v2': 'MP3 VBR V2', 'mp3-320': 'MP3 320 kbps CBR', 'aac-128': 'AAC-LC 128 kbps', 'opus-64': 'Opus 64 kbps', 'opus-128': 'Opus 128 kbps', 'vorbis-q3': 'Vorbis q3' };
type Phase = 'configure' | 'preparing' | 'setup' | 'trial' | 'completed' | 'invalid' | 'resume' | 'busy';
interface UserFile { name: string; audio: FileAudio }
/** `audio` is null while a file is too long to decode whole; `file` lets an excerpt be read from it. */
interface PickedFile { name: string; audio: FileAudio | null; file?: File; overLimit?: boolean }
type PrepareStep = 'prepLoad' | 'prepAlign' | 'prepLevels' | 'prepRender';
interface RunOwner { id: string; release: () => void; writing: boolean; pendingReason?: string }
type TerminalResult = ExperimentResult & { status: 'completed' | 'invalid' };

/** `files`: optional pair handed over in-memory (e.g. from the Audio Lab); never persisted. */
import { setPreset } from '../../lib/state/journey';
import { useManifest } from '../useManifest';
import ManifestError from '../ManifestError';

const X_MIN_S = 0.5; // seconds of X that must actually be rendered before an answer is accepted

const KEYS_OFF = 'labsound.abxKeysOff';

export default function AbxTest({ locale, files, initialExcerpt = null, preparePair, parentWorkspaceBytes }: {
  locale: Locale;
  files?: [UserFile, UserFile];
  initialExcerpt?: Excerpt | null;
  parentWorkspaceBytes?: (extra: ArrayBufferView[]) => number;
  preparePair?: (reference: FileAudio, candidate: FileAudio, options: PrepareOptions) => Promise<PreparedPair>;
}) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [source, setSource] = useState<'library' | 'files'>(files ? 'files' : 'library');
  const [userFiles, setUserFiles] = useState<[PickedFile | null, PickedFile | null]>(files ? [{ audio: files[0].audio, name: '' }, { audio: files[1].audio, name: '' }] : [null, null]);
  const pickedFiles = useRef(userFiles);
  const fileName = (i: 0 | 1) => files?.find(file => file.audio === userFiles[i]?.audio)?.name ?? userFiles[i]?.name;
  const fileA = useRef<HTMLInputElement>(null);
  const fileB = useRef<HTMLInputElement>(null);
  const earlyFiles = useRef<HTMLDetailsElement>(null);
  const [filePickersReady, setFilePickersReady] = useState(!!files);
  const filesReady = !!userFiles[0]?.audio && !!userFiles[1]?.audio;
  /** Part of the visitor's files under test, when the whole files do not fit in memory. */
  const [excerpt, setExcerptState] = useState<Excerpt | null>(initialExcerpt);
  const excerptNow = useRef(excerpt);
  const rereadExcerpt = useRef(false);
  const setExcerpt = (next: Excerpt | null) => { excerptNow.current = next; setExcerptState(next); };
  /** Set when the visitor chose a 30-second part: load and check as soon as both parts are read. */
  const [autoPrepare, setAutoPrepare] = useState(false);
  const [progress, setProgress] = useState<{ step: PrepareStep; fraction: number } | null>(null);
  const [fileBusy, setFileBusy] = useState<[boolean, boolean]>([false, false]);
  const reading = useRef<[boolean, boolean]>([false, false]);
  const pickTurn = useRef<[number, number]>([0, 0]);
  const pickQueue = useRef<Promise<void>>(Promise.resolve());
  const manifest = useManifest(asReference); const clips = manifest.clips;
  const [clipId, setClipId] = useState('castanets-transients');
  const [variantId, setVariantId] = useState('mp3-128');
  const [n, setN] = useState(16);
  const [phase, setPhase] = useState<Phase>(files ? 'configure' : 'preparing');
  const [checks, setChecks] = useState([false, false, false]);
  const [excerptFits, setExcerptFits] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<'continuedElsewhere' | 'endedElsewhere' | 'discarded' | 'paused' | null>(null);
  const [activeSetup, setActiveSetup] = useState<ReturnType<typeof getActiveProfile>>(null);
  useEffect(() => {
    const refresh = () => setActiveSetup(getActiveProfile());
    refresh();
    return onProfileChange(refresh);
  }, []);
  const [beginning, setBeginning] = useState(false);
  const [muted, setMuted] = useState(false);
  const [trialIndex, setTrialIndex] = useState(0);
  const [trialPending, setTrialPending] = useState(false);
  const [slowSave, setSlowSave] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [result, setResult] = useState<ExperimentResult | null>(null);
  const [invalidReason, setInvalidReason] = useState<string | null>(null);
  // Confirmed listening: answers unlock only after the worklet has RENDERED at least X_MIN_S of X in this trial
  // (measured from its position reports, not from button presses). Nothing here reveals which slot X is.
  const [xHeard, setXHeard] = useState(false);
  // X credit = growth of the worklet's monotonic rendered-frame counter for X (Astra UX review #2). Seeks and loop
  // wraps move the position, never that counter. `last` is the counter at the previous report (null = re-baseline).
  const xTrack = useRef<{ session: AbxSession | null; trial: number; frames: number; last: number | null }>({ session: null, trial: -1, frames: 0, last: null });
  const resetGate = () => { xTrack.current = { session: null, trial: -1, frames: 0, last: null }; answering.current = false; setXHeard(false); };
  const answering = useRef(false);
  const cmp = useRef<PlaybackPair | null>(null);
  const session = useRef<AbxSession | null>(null);
  const conditions = useRef<ResumeMeta | null>(null);
  const unsub = useRef<(() => void) | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [resume, setResume] = useState<Extract<AbxResume, { status: 'ready' }> | null>(null);
  // Presentation-only transport state: which pad the listener last pressed, the playhead and the optional loop.
  const [activePad, setActivePad] = useState<'A' | 'B' | 'X' | null>(null);
  const [timeline, setTimeline] = useState<{ rate: number; total: number } | null>(null);
  const [loopOn, setLoopOn] = useState(false);
  const [loopRegion, setLoopRegion] = useState<[number, number]>([0, 0]);
  const pos = useRef<PosSample>({ frames: 0, at: 0, playing: false, rate: 48000 });
  const root = useRef<HTMLElement>(null);
  const [depth] = useDepth();
  const [dragOver, setDragOver] = useState<0 | 1 | null>(null);
  /** The frozen material of the current preparation (audit H6) and the id of the preparation job in flight. */
  const prepared = useRef<PreparedMaterial | null>(null);
  const [analysisReload, setAnalysisReload] = useState(false);
  /** Single-letter shortcuts can collide with speech input, so they can be turned off. */
  const [keysOn, setKeysOn] = useState(() => { try { return !localStorage.getItem(KEYS_OFF); } catch { return true; } });
  const clientP = useRef<Promise<AnalysisClient> | null>(null);
  const loadClient = useMemo(() => {
    let failures = 0;
    const suggestReload = () => setAnalysisReload(true);
    return retryableLoad(() => {
      const pending = import('../../lib/worker-client').then(({ AnalysisClient }) =>
        new AnalysisClient({ onRepeatedStartupFailure: suggestReload }));
      clientP.current = pending;
      return pending;
    }, () => {
      clientP.current = null;
      if (++failures === 2) suggestReload();
    });
  }, []);

  const preparation = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => preparation.current?.abort(), []);
  const restoredMeta = useRef<ResumeMeta | null>(null);
  const timelineRef = useRef<{ rate: number; total: number } | null>(null);
  const loopRef = useRef<{ on: boolean; region: [number, number] }>({ on: false, region: [0, 0] });
  /** The same loop applies to every slot; it is a listening aid and is not part of the stored record. */
  /**
   * Forget the playhead, timeline and loop of any earlier preparation (Astra UX review #5). Called whenever a new
   * preparation starts or the current one is abandoned; a mid-trial slot reload of the same run keeps them.
   */
  function resetTransport() {
    timelineRef.current = null; setTimeline(null);
    loopRef.current = { on: false, region: [0, 0] }; setLoopRegion([0, 0]); setLoopOn(false);
    setActivePad(null);
    pos.current = { ...pos.current, frames: 0, at: performance.now(), playing: false };
  }
  function applyLoopTo(engine: PlaybackEngine, region: [number, number], rate: number) {
    try { engine.setLoop(loopRef.current.on ? { start: region[0], end: region[1], sampleRate: rate } : null); } catch { /* another player's shorter slot: leave unlooped */ }
  }

  const owner = useRef<RunOwner | null>(null);
  const page = useRef({ visible: true, generation: 0 });

  async function ownRun(id: string, generation: number, signal?: AbortSignal): Promise<RunOwner | null> {
    const release = await acquireAbxRun(id);
    if (!release) return null;
    if (signal?.aborted || !alive.current || !page.current.visible || generation !== page.current.generation || owner.current) {
      release();
      return null;
    }
    return owner.current = { id, release, writing: false };
  }

  function releaseRun(run = owner.current) {
    if (!run || owner.current !== run) return;
    owner.current = null;
    run.release();
  }

  function restoreView(r: AbxResume | null) {
    if (!r || r.status === 'ended') { resetSetup(); return; }
    if (r.meta) {
      const { source, clipId, variantId, n, checks } = r.meta;
      setSource(source); setClipId(clipId); setVariantId(variantId); setN(n); setChecks(checks);
      setExcerpt(r.meta.excerpt ?? null);
    }
    restoredMeta.current = r.meta ?? null;
    if (r.status === 'ready') { setResume(r); setPhase('resume'); }
    else showResult({ ...r.result, profile: null });
  }

  async function restorePage() {
    const generation = page.current.generation;
    try {
      const initial = await readAbxResume();
      if (alive.current && generation === page.current.generation) restoreView(initial);
    } catch (error) {
      if (alive.current && generation === page.current.generation) storageError(error);
    }
  }

  useEffect(() => {
    const hide = () => {
      page.current = { visible: false, generation: page.current.generation + 1 };
      if (owner.current) {
        session.current = null;
        conditions.current = null;
        setPhase('preparing');
      }
      releaseRun();
    };
    const show = (e: PageTransitionEvent) => {
      page.current.visible = true;
      if (e.persisted && !session.current) void restorePage();
    };
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    return () => {
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
    };
  }, []);

  useEffect(() => {
    const unsubscribeVersion = onResultsVersionChange(() => storageError(new ResultsDatabaseError('E_DB_RELOAD')));
    if (!files) {
      // Preact hydrates the existing pickers. Read them before replacing the early disclosure.
      const a = fileA.current?.files?.[0], b = fileB.current?.files?.[0];
      if (a || b || earlyFiles.current?.open) setSource('files');
      setFilePickersReady(true);
      const generation = page.current.generation;
      void restorePage().then(() => {
        if (!alive.current || generation !== page.current.generation) return;
        pickFile(0, a);
        pickFile(1, b);
      });
    }
    try {
      const raw = sessionStorage.getItem('labsound.state.abx.preset');
      if (raw) { const p = JSON.parse(raw); if (p.clip) setClipId(p.clip); if (p.variant) setVariantId(p.variant); sessionStorage.removeItem('labsound.state.abx.preset'); }
    } catch { /* ignore */ }
    return () => {
      unsub.current?.(); unsubscribeVersion();
      void clientP.current?.then(client => client.dispose(), () => {});
    };
  }, []);
  useEffect(() => {
    if (!autoPrepare || fileBusy.some(Boolean) || phase !== 'configure') return;
    setAutoPrepare(false);
    if (filesReady && !err) void prepare();
  }, [autoPrepare, fileBusy, filesReady, err, phase]);
  // While a trial runs the page header steps aside so A, B, X and both answers fit the first screen.
  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute('data-abx-trial', phase === 'trial');
    if (phase === 'trial') window.scrollTo(0, 0);
    return () => root.removeAttribute('data-abx-trial');
  }, [phase]);
  // Each trial is a new heading element, so focusing it announces the new number even if the old one had focus.
  // Not on arrival: that would move a short screen past the title before anyone has touched the page.
  const arrived = useRef(false);
  useEffect(() => { if (arrived.current) heading.current?.focus(); arrived.current = true; }, [phase, trialIndex]);

  const clip = clips.find((c) => c.id === clipId);

  const inputPcm = (inputs: FileAudio[]) => inputs.flatMap(audio => [...audio.float, ...(audio.int ?? [])]);
  const selectedPcm = () => inputPcm(pickedFiles.current.flatMap(file => file?.audio ? [file.audio] : []));
  const retainedBytes = (extra: ArrayBufferView[] = []) => {
    const views = [...selectedPcm(), ...extra];
    return parentWorkspaceBytes?.(views) ?? PlaybackEngine.sharedPcmBytes() + retainedAbxPcmBytes(views);
  };

  function setPicked(i: 0 | 1, picked: PickedFile | null) {
    const next: [PickedFile | null, PickedFile | null] = [...pickedFiles.current];
    next[i] = picked;
    pickedFiles.current = next;
    setUserFiles(next);
  }

  function pickFile(i: 0 | 1, f: File | undefined) {
    if (!f) return;
    const turn = ++pickTurn.current[i];
    const replaced = () => turn !== pickTurn.current[i]; // a newer file was chosen for this side
    reading.current[i] = true;
    setPicked(i, null);
    setErr(null); setExcerptFits(false); setFileBusy([...reading.current]);
    pickQueue.current = pickQueue.current.then(async () => {
      try {
        if (!alive.current || replaced()) return;
        const audio = await decodeStandaloneFile(await loadClient(), f, () => retainedBytes(), excerptNow.current);
        if (!alive.current || replaced()) return;
        requireBudget(retainedBytes(inputPcm([audio])));
        setPicked(i, { name: f.name, audio, file: f });
      } catch (e: any) {
        if (!alive.current || replaced()) return;
        // Keep a file that is only too long, so part of it can still be used.
        const recoverable = !excerptNow.current && canRetryDecodeExcerpt(e, retainedBytes());
        if (recoverable) setPicked(i, { name: f.name, audio: null, file: f, overLimit: true });
        setExcerptFits(recoverable);
        setErr(failureCode(e));
      } finally {
        if (!replaced()) reading.current[i] = false;
        if (alive.current && !replaced()) { setFileBusy([...reading.current]); alignExcerptStarts(); }
      }
    });
  }

  /** When one file ends before the chosen part, move the start earlier for both. */
  function alignExcerptStarts() {
    const part = excerptNow.current, starts = pickedFiles.current.map((file) => file?.file && file.audio ? file.audio.excerpt?.startSeconds ?? 0 : null);
    if (!part || starts[0] === null || starts[1] === null || Math.abs(starts[0] - starts[1]) < 0.01) return;
    const startSeconds = Math.min(part.startSeconds, Math.min(starts[0], starts[1]) + EXCERPT_MARGIN_SECONDS);
    if (startSeconds < part.startSeconds) changeExcerpt({ ...part, startSeconds });
  }

  /** Switch the visitor's files between whole and a 30-second part. Standalone files are read again, so the rest is released. */
  function changeExcerpt(next: Excerpt | null) {
    setExcerpt(next); setErr(null);
    const picked = pickedFiles.current;
    if (!rereadExcerpt.current && picked.every(file => file?.audio && !file.audio.excerpt)) return;
    rereadExcerpt.current = false;
    for (const i of [0, 1] as const) if (!reading.current[i]) pickFile(i, picked[i]?.file);
  }

  function cancelPreparation() {
    preparation.current?.abort();
    setProgress(null);
    setPhase(resume ? 'resume' : 'configure');
  }

  async function prepare() {
    // One selection snapshot per job (audit H6): the form is disabled while preparing, and a superseded job is dropped.
    if (source === 'files' && reading.current.some(Boolean)) return;
    const sel = { source, clipId, variantId, n, clip, files: pickedFiles.current, excerpt: source === 'files' ? excerptNow.current : null };
    if (sel.source === 'library' && !sel.clip) return;
    if (sel.source === 'files' && !(sel.files[0]?.audio && sel.files[1]?.audio)) return;
    preparation.current?.abort();
    const request = new AbortController();
    preparation.current = request;
    const stale = () => request.signal.aborted || !alive.current;
    prepared.current = null; cmp.current = null;
    releaseSlots(); resetTransport();
    setPhase('preparing'); setErr(null); setExcerptFits(false);
    rereadExcerpt.current = false;
    const report = (step: PrepareStep, fraction: number) => { if (!stale()) setProgress({ step, fraction }); };
    report(sel.source === 'library' ? 'prepLoad' : 'prepAlign', 0);
    try {
      const playbackRate = (await getAudioContext().catch(() => { throw { code: 'E_NO_AUDIO_CONTEXT' }; })).sampleRate;
      let a: FileAudio, b: FileAudio, hashes: [string, string];
      if (sel.source === 'files') {
        a = sel.files[0]!.audio!; b = sel.files[1]!.audio!; if (a.channels !== b.channels) throw { code: 'E_UNSUPPORTED_LAYOUT' };
        const ha = a.descriptor.sha256, hb = b.descriptor.sha256;
        if (!ha || !hb) throw { code: 'E_DECODE_FAILED' };
        hashes = [ha, hb];
      } else {
        const master = sel.clip!.variants.find((v) => v.id === 'flac')!, cand = sel.clip!.variants.find((v) => v.id === sel.variantId)!;
        [a, b] = await Promise.all([loadVariant(sel.clip!, master), loadVariant(sel.clip!, cand)]);
        report('prepAlign', 0);
        // The bytes actually fetched must be the assets the manifest describes (Astra UX review #6).
        const ha = a.descriptor.sha256, hb = b.descriptor.sha256;
        if (ha !== master.sha256 || hb !== cand.sha256) throw { code: 'E_CHECKSUM_MISMATCH' };
        hashes = [ha, hb];
      }
      if (stale()) return;
      if ([a, b].some(audio => audio.channels > 2 ||
        (audio.channelMask && audio.channelMask !== (audio.channels === 1 ? 0x4 : 0x3)))) {
        throw { code: 'E_UNSUPPORTED_LAYOUT' };
      }
      // Know that the whole test fits before the long work starts.
      try {
        admitBlindTest(a, b, playbackRate, retainedBytes(inputPcm([a, b])), sel.excerpt);
      } catch (error) {
        if (sel.source === 'files' && !sel.excerpt) {
          const part = { startSeconds: 0, seconds: EXCERPT_SECONDS };
          try {
            admitBlindTest(a, b, playbackRate, retainedBytes(inputPcm([a, b])), part);
            setExcerptFits(true);
          } catch {
            if (sel.files.every(file => file?.file)) {
              try {
                admitRereadExcerpt([a, b], playbackRate, parentWorkspaceBytes?.([]) ?? PlaybackEngine.sharedPcmBytes());
                rereadExcerpt.current = true;
                setExcerptFits(true);
              } catch { /* The excerpt also exceeds the budget. */ }
            }
          }
        }
        throw error;
      }
      const options: PrepareOptions = { signal: request.signal, excerpt: sel.excerpt, onProgress: (fraction) =>
        fraction < 0.4 ? report('prepAlign', fraction / 2) : report('prepLevels', fraction / 2) };
      const inputs = sel.excerpt ? excerptWindows(a, b, sel.excerpt) : [a, b] as const;
      const { comparison: c, excerpt: used } = sel.source === 'files' && preparePair && a === files?.[0].audio && b === files[1].audio
        ? await preparePair(a, b, options)
        : await prepareStandaloneComparison(await loadClient(), ...inputs, retainedBytes(inputPcm([a, b])), options);
      if (stale()) return;
      // A formal test needs aligned, same-polarity material whose levels verifiably match after gain (Astra 6.3 audit H4, H5).
      const refusal = !c.eligible ? 'E_ALIGNMENT_UNCERTAIN'
        : c.alignment.polarityInverted ? 'E_POLARITY_INVERTED'
        : stereoChannelsSwapped(c.ref, c.cand) ? 'E_ABX_CHANNEL_SWAP'
        : c.gain.status !== 'refused' ? null
        : c.gain.reasonCodes.includes('loudness.reason.residualMismatch') ? 'E_LEVEL_MISMATCH' : 'E_LOUDNESS_UNDEFINED';
      if (refusal) { setErr(resume ? 'resumeMismatch' : refusal); setPhase(resume ? 'resume' : 'configure'); return; }
      admitAbxPlayback(c.overlap.frames, c.channels, c.sampleRate, playbackRate,
        retainedBytes([...inputPcm([a, b]), ...c.ref, ...c.cand]));
      const pair = await renderPlaybackPair(await loadClient(), c, playbackRate, {
        signal: request.signal, onProgress: (fraction) => report('prepRender', 0.5 + fraction / 2),
      });
      const fingerprint = await preparationFingerprint(c, [a, b], playbackRate);
      if (stale()) return;
      cmp.current = pair;
      prepared.current = freezeMaterial({
        source: sel.source, clipId: sel.clipId, variantId: sel.variantId, n: sel.n,
        hashes, fingerprint, playbackRate, excerpt: used,
        range: { start: 0, end: c.overlap.frames, sampleRate: c.sampleRate },
        ...renderedIdentity(pair),
      });
      if (resume) { await continueResume(request.signal); return; }
      // Disclose a known mono fold-down before consent, not only after an optional preview.
      monoShown.current = await readOutput();
      if (!stale()) setPhase('setup');
    } catch (e: any) {
      if (!stale()) { const code = failureCode(e); setErr(resume && code !== 'E_TOO_LARGE' && code !== CONNECTION ? 'resumeMismatch' : code); setPhase(resume ? 'resume' : 'configure'); }
    } finally {
      if (preparation.current === request) { preparation.current = null; setProgress(null); }
    }
  }

  /** Output channels the browser reports (0 = unknown). Recorded with results; a known mono route is disclosed in setup. */
  const outChannels = useRef(0);
  const [monoRoute, setMonoRoute] = useState(false);
  /** Set once the mono fold-down warning has been on screen for this comparison: Begin never skips past it. */
  const monoShown = useRef(false);
  const alive = useRef(true);
  const playbackOwner = `abx-${useId()}`;
  const slotsReady = useRef(false);
  const slotGeneration = useRef(0);
  const slotScopes = useRef<(() => boolean)[]>([]);
  function releaseSlots() {
    slotGeneration.current++;
    slotsReady.current = false;
    for (const release of slotScopes.current.splice(0)) release();
  }
  useLayoutEffect(() => {
    const off = onOwnerChange((id) => {
      if (id === playbackOwner) return;
      releaseSlots();
      pos.current.playing = false;
      setPlaying(false);
      xTrack.current.last = null;
    });
    return () => {
      alive.current = false; off();
      // Clear removes this inline instance's slots and unfinished snapshot. Here, not in a passive
      // effect: Preact runs those cleanups after paint, when the panel is already gone.
      releaseSlots();
      if (files && owner.current) discardAbxResume(owner.current.id);
      releaseRun();
    };
  }, []);
  async function liveChannels(): Promise<number> {
    try { outChannels.current = (await getAudioContext()).destination.maxChannelCount; } catch { outChannels.current = 0; }
    return outChannels.current;
  }
  function showOutput(): boolean {
    const mono = outChannels.current === 1 && (cmp.current?.ref.length ?? 0) > 1;
    setMonoRoute(mono);
    return mono;
  }
  async function readOutput(): Promise<boolean> {
    await liveChannels();
    return showOutput();
  }
  async function loadEngine(signal?: AbortSignal) {
    const c = cmp.current!;
    claim(playbackOwner);
    const owns = playbackIntent(playbackOwner);
    const generation = ++slotGeneration.current;
    const check = () => {
      if (signal?.aborted || !alive.current || !owns() || generation !== slotGeneration.current || c !== cmp.current) throw { code: 'E_CANCELLED' };
    };
    const engine = await getEngine();
    check();
    await readOutput();
    check();
    const rate = engine.diagnostics().contextRate.value;
    if (!rate || rate !== prepared.current?.playbackRate) throw { code: 'E_CONDITIONS_CHANGED' };
    const workspaceBytes = () => retainedBytes([...c.ref, ...c.cand]);
    admitAbxPlayback(c.ref[0].length, c.ref.length, c.sampleRate, rate, workspaceBytes());
    await engine.stopRamped();
    check();
    engine.setLoop(null);
    for (const release of slotScopes.current.splice(0)) release();
    slotsReady.current = false;
    const gA = c.gain.gainsDb.ref ?? 0, gB = c.gain.gainsDb.cand ?? 0;
    const scopes: (() => boolean)[] = [];
    try {
      for (const [slot, ch, gain] of [['A', c.ref, gA], ['B', c.cand, gB], ['XA', c.ref, gA], ['XB', c.cand, gB]] as const) {
        const scoped = PlaybackEngine.scopeSource({ sourceId: 'abx', sampleRate: c.sampleRate, channels: ch.length, frames: ch[0].length, float: ch, bitsPerSample: null }, (bytes) => { check(); requireBudget(workspaceBytes() + bytes); });
        scopes.push(scoped.release);
        slotScopes.current.push(scoped.release);
        await engine.load(slot, scoped.audio, gain);
        check();
      }
    } catch (error) {
      for (const release of scopes) release();
      slotScopes.current = slotScopes.current.filter((release) => !scopes.includes(release));
      throw error;
    }
    slotsReady.current = true;
    engine.switchTo('A');
    const total = Math.round(c.ref[0].length * rate / c.sampleRate);
    const tl = timelineRef.current;
    if (!tl || tl.total !== total || tl.rate !== rate) {
      timelineRef.current = { rate, total }; setTimeline({ rate, total });
      loopRef.current = { on: false, region: [0, total] }; setLoopRegion([0, total]); setLoopOn(false);
    }
    pos.current = { frames: 0, at: performance.now(), playing: false, rate };
    if (loopRef.current.on) applyLoopTo(engine, loopRef.current.region, rate);
    unsub.current?.();
    unsub.current = engine.onState((s: PlaybackState, ev) => {
      const sess = session.current;
      const running = !!sess && sess.state !== 'completed' && sess.state !== 'invalid';
      // Output-device changes and system interruptions affect the listening conditions whoever owns the transport.
      if (running && ev?.type === 'route-change') {
        outChannels.current = peekAudioContext()?.destination.maxChannelCount ?? 0;
        invalidate('reasonDevice');
        return;
      }
      if (running && ev?.type === 'interrupted') { invalidate('reasonInterrupted'); return; }
      if (currentOwner() !== playbackOwner) { setPlaying(false); xTrack.current.last = null; return; } // another player's transport
      pos.current = { frames: s.positionFrames, at: performance.now(), playing: s.status === 'playing', rate: s.contextRate };
      setPlaying(s.status === 'playing');
      if (!running || answering.current || owner.current?.writing) return;
      if (s.volumeDb === MUTED_PLAYBACK_DB) { xTrack.current.last = null; setXHeard(false); return; }
      if (ev?.type === 'error' || ev?.type === 'late' || ev?.type === 'underrun' || s.status === 'error') { invalidate('reasonPlayback'); return; }
      const x = xTrack.current, trial = sess.current();
      if (x.session !== sess || x.trial !== trial) { xTrack.current = { session: sess, trial, frames: 0, last: s.renderedFrames?.X ?? 0 }; setXHeard(false); return; }
      const heard = s.renderedFrames?.X ?? 0;
      // A smaller counter means a new output node: re-baseline without credit.
      if (x.last !== null && heard > x.last) x.frames += heard - x.last;
      x.last = heard;
      if (x.frames >= X_MIN_S * s.contextRate) setXHeard(true);
    });
    return engine;
  }

  async function volumeTest() {
    if (playing) { void pause(); return; }
    try {
      const pending = loadEngine(), valid = playbackIntent(playbackOwner);
      const engine = await pending;
      if (!valid()) return;
      engine.seek(0);
      await engine.play(valid);
    } catch (e: any) { if (e?.code !== 'E_CANCELLED') setErr(e?.code ?? 'E_NO_AUDIO_CONTEXT'); }
  }

  async function continueResume(signal: AbortSignal) {
    const r = resume!;
    const { meta } = r;
    // Resume only onto exactly the original preparation, for library and personal files alike (audit H6).
    if (!prepared.current || !matchesRun(prepared.current, r.session.exportState().config, meta)) { setErr('resumeMismatch'); setPhase('resume'); return; }
    const generation = page.current.generation;
    const run = await ownRun(r.session.exportState().config.id, generation, signal);
    if (!run) {
      if (!signal.aborted && alive.current && generation === page.current.generation) setPhase('busy');
      return;
    }
    const cancel = () => {
      if (owner.current !== run) return;
      releaseSlots();
      unsub.current?.();
      unsub.current = null;
      releaseRun(run);
    };
    signal.addEventListener('abort', cancel, { once: true });
    let routeChanged = false;
    const offRoute = onRouteChange(() => { routeChanged = true; });
    try {
      if (signal.aborted) return;
      const current = await readAbxResume(run.id);
      if (signal.aborted || owner.current !== run) return;
      if (current?.status !== 'ready') { discardAbxResume(run.id); restoreView(current); return; }
      if (!prepared.current || !matchesRun(prepared.current, current.session.exportState().config, current.meta)) {
        setErr('resumeMismatch'); setPhase('resume'); return;
      }
      const pending = loadEngine(signal), valid = playbackIntent(playbackOwner);
      const engine = await pending;
      if (signal.aborted) return;
      if (!valid()) { if (owner.current === run) setPhase('resume'); return; }
      const channels = await liveChannels();
      if (signal.aborted || owner.current !== run) return;
      if (!valid() || engine.volumeDb === MUTED_PLAYBACK_DB) { setPhase('resume'); return; }
      resetGate(); session.current = current.session; conditions.current = current.meta; setResume(null);
      // A gain or output-layout change since consent ends the run as invalid.
      if (meta.volumeDb === undefined || engine.volumeDb !== meta.volumeDb) { invalidate('reasonVolume'); return; }
      if (routeChanged || channels !== meta.outChannels) { invalidate('reasonDevice'); return; }
      if (current.session.current() !== r.session.current()) setNotice('continuedElsewhere');
      setTrialIndex(current.session.current()); setPhase('trial');
    } catch (error) {
      if (owner.current === run) {
        if ((error as { code?: string })?.code === 'E_CANCELLED') setPhase('resume');
        else if (error instanceof LabSoundError && error.code === 'E_TOO_LARGE') {
          setErr(error.code);
          setPhase('resume');
        } else storageError(error);
      }
    } finally {
      signal.removeEventListener('abort', cancel);
      offRoute();
      if (!session.current) releaseRun(run);
    }
  }

  async function begin() {
    if (muted) return;
    const activeProfile = getActiveProfile();
    const profile = activeProfile ? { ...activeProfile } : null;
    setBeginning(true); setErr(null); setNotice(null);
    const generation = page.current.generation;
    let run: RunOwner | null = null;
    let routeChanged = false;
    const offRoute = onRouteChange(() => { routeChanged = true; });
    let volumeChanged = false;
    const onVolume = () => { volumeChanged = true; };
    window.addEventListener('labsound:volume', onVolume);
    try {
      const c = cmp.current!, mat = prepared.current;
      if (!mat) throw { code: 'E_ABX_STORAGE' };
      const pending = loadEngine(), valid = playbackIntent(playbackOwner);
      const engine = await pending;
      if (!valid()) return;
      engine.pause(); engine.seek(0);
      if (engine.volumeDb === MUTED_PLAYBACK_DB) { setMuted(true); return; }
      if (routeChanged) { setErr('E_CONDITIONS_CHANGED'); return; }
      if (outChannels.current === 1 && c.ref.length > 1 && !monoShown.current) {
        // The output became mono after setup was shown: show the warning and require a second, informed Begin.
        monoShown.current = true; return;
      }
      const next = createAbx({
        id: crypto.randomUUID(), kind: 'abx', protocolVersion: 'labsound.abx@1', trials: mat.n,
        sourceA: mat.sourceA, sourceB: mat.sourceB,
        range: { ...mat.range }, gainDecision: c.gain, alpha: 0.05,
        createdAt: new Date().toISOString(),
      });
      const id = next.exportState().config.id;
      run = await ownRun(id, generation);
      if (!run) {
        if (alive.current && generation === page.current.generation) setPhase('busy');
        return;
      }
      if (!valid()) return;
      const meta: ResumeMeta = { source: mat.source, clipId: mat.clipId, variantId: mat.variantId, n: mat.n, checks, profile,
        fileHashes: mat.source === 'files' ? [mat.hashes[0], mat.hashes[1]] : undefined,
        libraryHashes: mat.source === 'library' ? [mat.hashes[0], mat.hashes[1]] : undefined,
        nullTest: mat.nullTest, preparationFingerprint: mat.fingerprint,
        volumeDb: engine.volumeDb, outChannels: outChannels.current,
        ...(mat.excerpt && { excerpt: { startSeconds: mat.excerpt.startSeconds, seconds: mat.excerpt.seconds } }) };
      const sealed = await sealAbxRun(next, meta);
      if (!valid()) return;
      const channels = await liveChannels();
      if (!valid() || owner.current !== run) return;
      const changed = (output: number) => routeChanged || volumeChanged || engine.volumeDb !== meta.volumeDb || output !== meta.outChannels;
      if (changed(channels)) {
        monoShown.current = showOutput(); setErr('E_CONDITIONS_CHANGED'); return;
      }
      await startAbxRun(sealed);
      outChannels.current = peekAudioContext()?.destination.maxChannelCount ?? 0;
      if (!valid() || owner.current !== run || changed(outChannels.current)) {
        await cancelUnstartedAbxRun(id);
        if (owner.current === run) { monoShown.current = showOutput(); setErr('E_CONDITIONS_CHANGED'); }
        return;
      }
      pointToAbxRun(id);
      session.current = next; conditions.current = meta;
      resetGate(); setTrialIndex(0); setPhase('trial');
    } catch (e: any) { if (e?.code !== 'E_CANCELLED') setErr(routeChanged || volumeChanged ? 'E_CONDITIONS_CHANGED' : e?.code ?? 'E_ABX_STORAGE'); }
    finally {
      offRoute();
      window.removeEventListener('labsound:volume', onVolume);
      if (!session.current) releaseRun(run);
      setBeginning(false);
    }
  }

  // Read the current transport state after async slot loading.
  const transportNow = useRef({ playing, activePad });
  transportNow.current = { playing, activePad };
  async function play(slot: 'A' | 'B' | 'X') {
    if (!alive.current) return;
    const sess = session.current, run = owner.current;
    if (!run || run.writing || answering.current || !sess || sess.state === 'completed' || sess.state === 'invalid') return;
    // If another player took the engine mid-trial, re-prepare the identical trial slots before playing anything.
    const pending = currentOwner() === playbackOwner && slotsReady.current ? getEngine() : loadEngine();
    const owns = playbackIntent(playbackOwner);
    const valid = () => alive.current && owns() && owner.current === run;
    let engine;
    try { engine = await pending; }
    catch (error) { if (valid() && (error as { code?: string })?.code !== 'E_CANCELLED') invalidate('reasonPlayback'); return; }
    if (!valid() || engine.volumeDb === MUTED_PLAYBACK_DB) return;
    engine.switchTo(sess.route(slot));
    setActivePad(slot);
    if (!transportNow.current.playing) await engine.play(valid);
  }
  async function pause() {
    const valid = playbackIntent(playbackOwner);
    const engine = await getEngine();
    if (alive.current && valid()) engine.pause();
  }

  async function answer(a: 'A' | 'B') {
    const sess = session.current, run = owner.current;
    if (!run || !sess || run.writing || !xHeard || answering.current) return;
    answering.current = true; setTrialPending(true); setXHeard(false);
    try {
      const engine = await getEngine();
      const channels = await liveChannels();
      if (owner.current !== run || run.writing) return;
      const meta = conditions.current;
      if (engine.volumeDb === MUTED_PLAYBACK_DB || engine.volumeDb !== meta?.volumeDb) { invalidate('reasonVolume'); return; }
      if (channels !== meta.outChannels) { invalidate('reasonDevice'); return; }
      await writeTrial(run, sess, { choice: a, check: () => {
        if (engine.volumeDb !== meta.volumeDb) return 'reasonVolume';
        outChannels.current = peekAudioContext()?.destination.maxChannelCount ?? 0;
        if (outChannels.current !== meta.outChannels) return 'reasonDevice';
      } });
    } catch (error) {
      if (owner.current === run) storageError(error);
    } finally {
      answering.current = false;
      if (owner.current === run && !run.writing) setTrialPending(false);
    }
  }

  function pauseTrial() {
    setActivePad(null);
    if (currentOwner() === playbackOwner && slotsReady.current) {
      const valid = playbackIntent(playbackOwner);
      void getEngine().then((engine) => { if (alive.current && valid()) { engine.pause(); engine.seek(0); engine.switchTo('A'); } });
    }
  }

  async function writeTrial(run: RunOwner, sess: AbxSession, action: { choice: 'A' | 'B'; check: () => string | undefined } | { reason: string }) {
    run.writing = true;
    setTrialPending(true);
    setXHeard(false);
    // A save can wait behind a database upgrade held by another tab; say so instead of looking frozen.
    const slow = setTimeout(() => { if (owner.current === run) setSlowSave(true); }, 800);
    const index = sess.current();
    const terminal = 'reason' in action || index + 1 === sess.publicView().n;
    let saved: ReturnType<typeof resultRecord<TerminalResult>> | undefined;
    try {
      const outcome = await updateAbxRun(run.id, index, terminal, () => {
        if (owner.current !== run) return null;
        let answer: AbxAnswer | undefined;
        if ('choice' in action) {
          run.pendingReason ??= action.check();
          if (run.pendingReason) return null;
          sess.answer(action.choice);
          const { playsA, playsB, playsX, durationMs } = sess.exportState().trials[index];
          answer = { index, answer: action.choice, playsA, playsB, playsX, durationMs };
        } else {
          sess.invalidate(action.reason);
        }
        if (terminal) {
          const r = sess.result();
          if (r.status === 'incomplete') throw new Error('ABX terminal update has an incomplete result');
          saved = resultRecord({ ...r, status: r.status }, conditions.current ?? undefined);
        }
        return { answer, result: saved };
      });
      if (outcome === 'committed') {
        if (saved) {
          discardAbxResume(run.id);
          void deleteAbxKey(run.id);
        } else {
          noteAbxAnswer(run.id);
        }
      }
      if (owner.current !== run || outcome === 'cancelled') return;
      pauseTrial();
      resetGate();
      if (outcome === 'committed') {
        if (saved) { releaseRun(run); showResult(saved); }
        else setTrialIndex(sess.current());
        return;
      }
      const current = await readAbxResume(run.id);
      if (owner.current !== run) return;
      run.pendingReason = undefined; // a stale tab must not end a run that has advanced
      if (current?.status === 'ready') {
        session.current = current.session;
        conditions.current = current.meta;
        setTrialIndex(current.session.current()); setPhase('trial');
        setNotice('continuedElsewhere');
      } else {
        releaseRun(run);
        discardAbxResume(run.id);
        restoreView(current);
        if (current?.status === 'ended') setNotice('endedElsewhere');
      }
    } catch (error) {
      if (owner.current === run) storageError(error);
    } finally {
      clearTimeout(slow);
      setSlowSave(false);
      run.writing = false;
      const reason = run.pendingReason;
      run.pendingReason = undefined;
      if (reason && owner.current === run) invalidate(reason);
      else setTrialPending(false);
    }
  }

  function storageError(error: unknown) {
    pauseTrial();
    releaseRun();
    resetSetup();
    setErr(error instanceof ResultsDatabaseError ? error.code : 'E_ABX_STORAGE');
  }

  function showResult<R extends ExperimentResult>(r: R) {
    setResult(r); setInvalidReason(r.invalidReason ?? null);
    setPhase(r.status === 'completed' ? 'completed' : 'invalid');
  }
  function resultRecord<R extends ExperimentResult>(r: R, meta?: ResumeMeta) {
    const p = prepared.current;
    const context = meta ?? (p ? { source: p.source, clipId: p.clipId, variantId: p.variantId, checks, excerpt: p.excerpt ?? undefined } : { source, clipId, variantId, checks, excerpt: undefined });
    const nullTest = meta?.nullTest ?? p?.nullTest;
    // One record for both the saved result and the JSON download (A7 P2: the export used to omit `output`).
    return { ...r,
      profile: meta?.profile ?? null,
      declaredConditions: { sameDevice: context.checks[0], fixedVolume: context.checks[1], effectsOff: context.checks[2] },
      output: { maxChannels: outChannels.current || null, foldedToMono: outChannels.current === 1 && (cmp.current?.ref.length ?? 0) > 1 },
      material: context.source === 'files' ? { clip: 'user-files', a: 'A', b: 'B', ...(context.excerpt && { excerpt: context.excerpt }) } : { clip: context.clipId, a: 'flac', b: context.variantId },
      ...(nullTest !== undefined && { nullTest }),
    };
  }
  function invalidate(key: string) {
    const sess = session.current, run = owner.current;
    if (!run || !sess) return;
    if (run.writing) { run.pendingReason ??= key; return; }
    pauseTrial();
    void writeTrial(run, sess, { reason: key });
  }
  /** Pause: leave the run on this device, resumable from the continue screen (wording: abortConfirm). */
  function abort() {
    if (!confirm(t('abx.abortConfirm'))) return;
    pauseTrial();
    releaseRun();
    session.current = null; conditions.current = null; resetGate();
    setNotice('paused');
    void restorePage();
  }
  /** Discard: delete the unfinished run, its key and this tab's pointer now (audit M1). */
  async function discardRun() {
    const run = owner.current;
    if (!run || run.writing || !confirm(t('abx.discardConfirm'))) return;
    pauseTrial();
    releaseRun(run);
    try { await discardAbxRun(run.id); } catch (error) { storageError(error); return; }
    resetSetup();
    setNotice('discarded');
  }
  function resetSetup() {
    preparation.current?.abort(); prepared.current = null; cmp.current = null; restoredMeta.current = null;
    releaseSlots();
    resetTransport();
    resetGate(); setTrialPending(false); setErr(null); setNotice(null); setResume(null); session.current = null; conditions.current = null;
    setResult(null); setInvalidReason(null); setChecks([false, false, false]); setPhase('configure');
  }
  function restart() {
    if (resume && !filesReady) setExcerpt(null); // it belonged to the test being replaced
    discardAbxResume(); resetSetup();
  }

  // A change of LabSound's own digital volume breaks the fixed-volume condition: the run ends as invalid (A7).
  // Stop-all and the safety controls stay usable; they pause, they don't change the gain.
  useEffect(() => {
    try { setMuted(localStorage.getItem('labsound.volumeDb') === String(MUTED_VOLUME_DB)); } catch { /* ignore */ }
    const onVolume = (event: Event) => {
      setMuted((event as CustomEvent<number>).detail === MUTED_VOLUME_DB);
      invalidate('reasonVolume');
    };
    window.addEventListener('labsound:volume', onVolume);
    return () => window.removeEventListener('labsound:volume', onVolume);
  }, []);

  /* ---------- transport for the trial screen (presentation only; play/answer stay the protocol entry points) ---------- */
  function tapPad(slot: 'A' | 'B' | 'X') {
    const now = transportNow.current;
    if (now.playing && now.activePad === slot) void pause(); else void play(slot);
  }
  function togglePlay() {
    const now = transportNow.current;
    if (now.playing) void pause(); else void play(now.activePad ?? 'A');
  }
  async function transport(): Promise<PlaybackEngine | null> {
    const run = owner.current, sess = session.current;
    if (!run || run.writing || answering.current || !sess || currentOwner() !== playbackOwner) return null;
    return getEngine();
  }
  async function seekTo(frame: number) {
    const valid = playbackIntent(playbackOwner);
    const engine = await transport();
    if (!alive.current || !valid() || !engine) return;
    engine.seek(Math.max(0, Math.round(frame)));
    pos.current = { ...pos.current, frames: frame, at: performance.now() };
  }
  async function changeLoop(region: [number, number], on = true) {
    loopRef.current = { on, region }; setLoopRegion(region); setLoopOn(on);
    const valid = playbackIntent(playbackOwner);
    const engine = await transport();
    if (!alive.current || !valid() || !engine || !timelineRef.current) return;
    applyLoopTo(engine, region, timelineRef.current.rate);
  }

  // Shortcuts apply only to the trial and never to other controls, dialogs or consumed events (audit M10).
  useLayoutEffect(() => {
    if (phase !== 'trial' || !keysOn) return;
    const onKey = (e: KeyboardEvent) => {
      const action = trialShortcut(e, root.current);
      if (!action) return;
      e.preventDefault();
      if (action.kind === 'play') tapPad(action.slot);
      else if (action.kind === 'answer') void answer(action.choice);
      else togglePlay();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, playing, xHeard, activePad, keysOn]);
  function switchKeys(on: boolean) {
    setKeysOn(on);
    try { localStorage.setItem(KEYS_OFF, on ? '' : '1'); } catch { /* storage unavailable */ }
  }

  /* ---------------- render ---------------- */
  const ACCEPT = 'audio/*,.flac,.wav,.aif,.aiff,.mp3,.m4a,.opus,.ogg';
  const busy = phase === 'preparing';
  const filePicker = (i: 0 | 1, rate: boolean) => (
    <div class={`field abx__file abx-drop${dragOver === i ? ' is-over' : ''}${userFiles[i] ? ' is-filled' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDragOver(i); }} onDragLeave={() => setDragOver(null)}
      onDrop={(e) => { e.preventDefault(); setDragOver(null); if (!busy) void pickFile(i, e.dataTransfer?.files?.[0]); }}>
      <span class="abx-drop__slot" aria-hidden="true">{i === 0 ? 'A' : 'B'}</span>
      <span class="label">{t(i === 0 ? 'abx.fileA' : 'abx.fileB')}</span>
      <label class="btn" aria-disabled={busy && filePickersReady}>{fileBusy[i] ? t('abx.reading') : userFiles[i] ? t('abx.changeFile') : t('abx.chooseFile')}
        <input ref={i === 0 ? fileA : fileB} type="file" class="visually-hidden" accept={ACCEPT} disabled={busy && filePickersReady} aria-label={t(i === 0 ? 'abx.fileA' : 'abx.fileB')} onChange={(e) => { const picker = e.currentTarget; const file = picker.files?.[0]; picker.value = ''; pickFile(i, file); }} />
      </label>
      {userFiles[i]
        ? <span class="small abx__fname">{fileName(i)}{rate && userFiles[i]!.audio && ` · ${formatNumber(userFiles[i]!.audio!.sampleRate / 1000, locale)} kHz`}</span>
        : <span class="small abx-drop__hint">{t('abx.dropHint')}</span>}
    </div>
  );
  const errorText = (code: string) => code === 'E_TOO_LARGE' ? t('abx.memoryLimit')
    : code === 'resumeMismatch' ? t('abx.resumeMismatch') : t(`errors.${code}`);
  const refusedFile = source === 'files' && userFiles.some((file) => file?.overLimit);
  const setupError = err ?? (refusedFile ? 'E_TOO_LARGE' : null);
  const reread = files || userFiles.some((file) => file?.file);
  const wholeAvailable = reread && userFiles.every(file => !file?.audio?.excerpt || file.file);
  const durations = userFiles.flatMap((file) => file?.audio ? [file.audio.descriptor.durationSeconds] : []);
  /** Over the memory budget but a 30-second part is possible: a neutral offer, not an error. */
  const offerExcerpt = source === 'files' && !excerpt && ((!err && refusedFile) || (err === 'E_TOO_LARGE' && excerptFits)) && phase === 'configure' && reread
    && !(durations.length === 2 && Math.min(...durations) <= EXCERPT_SECONDS);
  const errorBlock = (onLibrary?: () => void) => setupError && !(offerExcerpt && setupError === 'E_TOO_LARGE') && (isRefusal(setupError)
    ? <RefusalHelp t={t} code={setupError} onLibrary={onLibrary} />
    : <p class="error" role="alert">{errorText(setupError)}</p>);
  const excerptBlock = source === 'files' && (excerpt
    ? <div class="abx-excerpt"><p class="small" role="status">{t('abx.excerptInUse', { excerpt: excerptLabel(locale, excerpt) })}</p>
        {phase !== 'resume' && wholeAvailable && <button type="button" class="btn btn--small" disabled={busy || fileBusy.some(Boolean)} onClick={() => changeExcerpt(null)}>{t('abx.excerptOff')}</button>}</div>
    : offerExcerpt && <div class="abx-excerpt">
        <p role="status">{t('abx.excerptOffer')}</p>
        <ExcerptOffer locale={locale} totalSeconds={durations.length === 2 ? Math.min(...durations) : undefined} useKey="abx.excerptLoad"
          onUse={(startSeconds) => { setAutoPrepare(true); changeExcerpt({ startSeconds, seconds: EXCERPT_SECONDS }); }} /></div>);

  if (phase === 'busy') return (
    <section class="abx abx--formal abx--resume" aria-labelledby="abx-h">
      {analysisReload && <AnalysisReload locale={locale} />}
      <Stepper t={t} current={2} />
      <h2 id="abx-h" ref={heading} tabIndex={-1}>{t('abx.resumeBusy')}</h2>
      <div class="cluster">
        <a class="btn" href={pathFor('challenges', locale)}>{t('abx.resumeBack')}</a>
        <button type="button" class="btn btn--solid" onClick={restart}>{t('abx.discard')}</button>
      </div>
    </section>
  );

  if (phase === 'resume' && resume) {
    const { meta } = resume;
    const done = resume.session.current(), total = resume.session.publicView().n;
    return (
    <section class="abx abx--formal abx--resume" aria-labelledby="abx-h">
      {analysisReload && <AnalysisReload locale={locale} />}
      <Stepper t={t} current={2} />
      <h2 id="abx-h" ref={heading} tabIndex={-1}>{t('abx.resumeTitle')}</h2>
      {notice && <p class="note" role="status">{t(`abx.${notice}`)}</p>}
      <p>{t('abx.resumeBody', { n: done + 1, total })}</p>
      <div class="abx__progress abx-prog" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => <i class={i < done ? 'is-done' : i === done ? 'is-now' : ''} />)}
      </div>
      {meta.source === 'files' && (
        <>
          <p class="small note">{t('abx.resumeFiles')}</p>
          <div class="abx-files">{filePicker(0, false)}{filePicker(1, false)}</div>
        </>
      )}
      {errorBlock()}
      {muted && <p class="note" role="status">{t('abx.unmuteToTest')}</p>}
      <div class="cluster">
        <button type="button" class="btn btn--solid" onClick={prepare} disabled={muted || (meta.source === 'files' && (fileBusy.some(Boolean) || !filesReady))}>{t('abx.resumeBtn')}</button>
        <button type="button" class="btn" onClick={restart}>{t('abx.discard')}</button>
      </div>
    </section>
    );
  }

  const trialsField = (
    <div class="field abx-trials"><label for="abx-n">{t('abx.trials')}</label>
      <select id="abx-n" value={n} disabled={busy} onChange={(e) => setN(+(e.target as HTMLSelectElement).value)}>{[10, 16, 20, 25].map((x) => <option value={x}>{x}</option>)}</select>
      <span class="small abx-trials__hint">{t(source === 'library' && variantId === 'flac' ? 'abx.nullTrialsHint' : 'abx.trialsHint', { c: criticalScore(n), n })}</span>
    </div>
  );

  if (phase === 'configure' || phase === 'preparing' || phase === 'resume') return (
    <section class="abx abx--formal abx--config" aria-labelledby="abx-h">
      {analysisReload && <AnalysisReload locale={locale} />}
      <Stepper t={t} current={0} />
      <h2 id="abx-h" ref={heading} tabIndex={-1}>{t('abx.step1')}</h2>
      {notice && <p class="note" role="status">{t(`abx.${notice}`)}</p>}
      {busy && progress && <div class="abx-prep">
        <progress max={1} value={progress.fraction} aria-label={t('abx.prepProgress')} />
        <span class="small">{t(`abx.${progress.step}`, { pct: Math.round(progress.fraction * 100) })}</span>
        <button type="button" class="btn btn--small" onClick={cancelPreparation}>{t('abx.prepCancel')}</button>
      </div>}
      <div class="abx-how" role="group" aria-label={t('abx.howTitle')}>
        <div class="abx-how__tile abx-how__tile--a"><b aria-hidden="true">A</b><span>{t('abx.howA')}</span></div>
        <div class="abx-how__tile abx-how__tile--b"><b aria-hidden="true">B</b><span>{t('abx.howB')}</span></div>
        <div class="abx-how__tile abx-how__tile--x"><b aria-hidden="true">X</b><span>{t('abx.howX')}</span></div>
        <p class="abx-how__goal">{t('abx.howGoal')}</p>
      </div>
      {source === 'library' && !files && <div class="abx-quick">
        <button type="button" class="btn btn--solid" onClick={prepare} disabled={busy || !clip}>{t('abx.quickStart')}</button>
        <span class="small">{t('abx.quickNow', { clip: t(`samples.${clipId}`), version: variantId === 'flac' ? t('abx.nullOption') : LABEL[variantId], n })}</span>
      </div>}
      {source === 'library' && <ManifestError locale={locale} load={manifest} />}
      {source === 'library' && errorBlock()}
      <div class="field">
        <span class="label" id="abx-src">{t('abx.source')}</span>
        <div class="abx-src" role="group" aria-labelledby="abx-src">
          <button type="button" aria-pressed={source === 'library'} aria-describedby="abx-src-lib" disabled={busy} onClick={() => { setSource('library'); setErr(null); }}>
            {t('abx.sourceLibrary')}<span id="abx-src-lib" class="abx-src__desc" aria-hidden="true">{t('abx.sourceLibraryDesc')}</span>
          </button>
          <details ref={earlyFiles} class="abx-src__early" hidden={filePickersReady}>
            <summary aria-controls="abx-file-source">{t('abx.sourceFiles')}<span class="abx-src__desc">{t('abx.sourceFilesDesc')}</span></summary>
          </details>
          <button type="button" hidden={!filePickersReady} aria-pressed={source === 'files'} aria-describedby="abx-src-files" disabled={busy} onClick={() => { setSource('files'); setErr(null); }}>
            {t('abx.sourceFiles')}<span id="abx-src-files" class="abx-src__desc" aria-hidden="true">{t('abx.sourceFilesDesc')}</span>
          </button>
        </div>
      </div>
      <div id="abx-file-source" class="abx-file-source" data-selected={source === 'files' ? '' : undefined}>
        <div class="abx-files">{filePicker(0, true)}{filePicker(1, true)}</div>
        <p class="small note">{t('abx.filesHint')}</p>
      </div>
      {source === 'library' && (
        <>
          <div class="field"><label for="abx-clip">{t('abx.material')}</label>
            <select id="abx-clip" value={clipId} disabled={busy} onChange={(e) => setClipId((e.target as HTMLSelectElement).value)}><ClipOptions clips={clips} locale={locale} /></select></div>
          <div class="abx-pair">
            <div class="field abx-pair__side abx-pair__side--a"><span class="label">{t('abx.versionA')}</span><p class="abx__fixed">{t('abx.fixedA')}</p></div>
            <span class="abx-pair__vs" aria-hidden="true">{t('abx.versus')}</span>
            <div class="field abx-pair__side abx-pair__side--b"><label for="abx-var">{t('abx.versionB')}</label>
              <select id="abx-var" value={variantId} disabled={busy} onChange={(e) => setVariantId((e.target as HTMLSelectElement).value)}>{VARIANTS.map((v) => <option value={v}>{v === 'flac' ? t('abx.nullOption') : LABEL[v]}</option>)}</select></div>
          </div>
          <ClipCredit clip={clip} locale={locale} />
          {variantId === 'flac' && <p class="small note">{t('abx.nullNote')}</p>}
        </>
      )}
      {trialsField}
      <p class="small">{t('abx.trialsNote')}</p>
      {source === 'files' && errorBlock(() => { setSource('library'); setErr(null); })}
      {excerptBlock}
      <div class="abx-go">
        <button type="button" class="btn btn--solid" onClick={prepare} disabled={phase === 'preparing' || (source === 'library' ? !clip : fileBusy.some(Boolean) || !filesReady)}>{phase === 'preparing' ? t('abx.preparing') : t('abx.prepare')}</button>
        <span class="small">{t('abx.prepareHint')}</span>
      </div>
    </section>
  );

  if (phase === 'setup') {
    const ready = checks.every(Boolean);
    return (
    <section class="abx abx--formal abx--setup" aria-labelledby="abx-h">
      <Stepper t={t} current={1} />
      <h2 id="abx-h" ref={heading} tabIndex={-1}>{t('abx.stepCheck')}</h2>
      <p role="status" class="abx-ready">{t('abx.prepared')}</p>
      {prepared.current?.nullTest && <p class="note" role="note" data-null-test>{t('abx.nullPlayback')}</p>}
      {prepared.current?.excerpt && <p class="small">{t('abx.excerptInUse', { excerpt: excerptLabel(locale, prepared.current.excerpt) })}</p>}
      <fieldset class="abx__checks" disabled={beginning}>
        <legend>{t('abx.checklistTitle')}</legend>
        {(['check1', 'check2', 'check3'] as const).map((k, i) => (
          <label class={checks[i] ? 'is-on' : ''}><input type="checkbox" checked={checks[i]} onChange={(e) => { const c = [...checks]; c[i] = (e.target as HTMLInputElement).checked; setChecks(c); }} /> <span>{t(`abx.${k}`)}</span></label>
        ))}
      </fieldset>
      {monoRoute && <p class="note note--safety small" role="note">{t('abx.monoRoute')}</p>}
      <p class="small note">{t('abx.checkNote')} <a href={pathFor('soundCheck', locale)}>{t('common.testSetup')}</a></p>
      {err && <p class="error" role="alert">{errorText(err)}</p>}
      <div class="cluster abx-setup__go">
        <button type="button" class="btn" onClick={volumeTest} aria-pressed={playing} disabled={beginning}>{playing ? t('common.pause') : t('abx.volumeTest')}</button>
        <button type="button" class="btn btn--solid" onClick={begin} disabled={beginning || muted || !ready} aria-describedby={muted ? 'abx-muted' : ready ? undefined : 'abx-begin-why'}>{t('abx.begin')}</button>
      </div>
      {muted && <p id="abx-muted" class="note" role="status">{t('abx.unmuteToTest')}</p>}
      {!ready && <p id="abx-begin-why" class="small abx-begin-why">{t('abx.checksHint', { k: checks.filter(Boolean).length })}</p>}
      <p class="small">{activeSetup ? t('results.abxSetup', { name: activeSetup.name }) : <>{t('results.abxNoSetup')} <a href={pathFor('results', locale)}>{t('nav.results')}</a></>}</p>
      <p class="note note--safety small">{t('safety.short')}</p>
    </section>
    );
  }

  if (phase === 'trial') return (
    <section class={`abx abx--formal abx--trial${keysOn ? '' : ' abx--nokeys'}`} aria-labelledby="abx-h" ref={root}>
      <Stepper t={t} current={2} />
      <div class="abx-trial__head">
        <h2 key={trialIndex} id="abx-h" ref={heading} tabIndex={-1}>{t('abx.trialOf', { n: trialIndex + 1, total: n })}</h2>
        <span class="small abx-trial__count">{t('abx.answeredCount', { k: trialIndex, left: n - trialIndex })}</span>
      </div>
      <div class="abx__progress abx-prog" role="progressbar" aria-valuemin={0} aria-valuemax={n} aria-valuenow={trialIndex} aria-label={t('abx.trialOf', { n: trialIndex + 1, total: n })}>
        {Array.from({ length: n }, (_, i) => <i class={i < trialIndex ? 'is-done' : i === trialIndex ? 'is-now' : ''} />)}
      </div>
      <p class="small abx-why">{t('abx.whyNoHints')}</p>
      {notice && <p class="note" role="status">{t(`abx.${notice}`)}</p>}
      <div class="abx__pads abx-pads">
        {(['A', 'B', 'X'] as const).map((slot) => {
          const live = playing && activePad === slot;
          return (
            <button type="button" class={`abx__pad abx-pad abx-pad--${slot.toLowerCase()}${slot === 'X' ? ' abx__pad--x' : ''}${live ? ' is-live' : ''}`}
              aria-pressed={live} aria-keyshortcuts={keysOn ? slot : undefined} disabled={trialPending} onClick={() => tapPad(slot)}>
              <Key>{slot}</Key>
              <b>{slot}</b><span>{t(`abx.play${slot}`)}</span>
              <span class="abx-pad__eq" aria-hidden="true"><i /><i /><i /><i /></span>
            </button>
          );
        })}
      </div>
      <div class="abx-transport">
        <button type="button" class="btn abx-transport__play" aria-keyshortcuts={keysOn ? 'Space' : undefined} onClick={togglePlay} disabled={trialPending}>
          {playing ? t('common.pause') : t('common.play')}<Key>{t('abx.keySpace')}</Key>
        </button>
        {timeline && (
          <Timeline t={t} locale={locale} total={timeline.total} rate={timeline.rate} pos={pos} loop={loopRegion} loopOn={loopOn}
            disabled={trialPending} onSeek={seekTo} onLoop={(r) => void changeLoop(r, true)} onLoopToggle={() => void changeLoop(loopRegion, !loopOn)} />
        )}
      </div>
      <div class={`abx-ask${xHeard ? ' is-open' : ''}`}>
        <p class="abx__prompt">{t('abx.answerPrompt')}</p>
        <div class="abx__answers">
          <button type="button" class="btn btn--solid abx__answer" aria-keyshortcuts={keysOn ? '1' : undefined} disabled={trialPending || !xHeard} aria-describedby="abx-gate" onClick={() => answer('A')}>{t('abx.answerA')}<Key>1</Key></button>
          <button type="button" class="btn btn--solid abx__answer" aria-keyshortcuts={keysOn ? '2' : undefined} disabled={trialPending || !xHeard} aria-describedby="abx-gate" onClick={() => answer('B')}>{t('abx.answerB')}<Key>2</Key></button>
        </div>
        <p class="visually-hidden" aria-live="polite">{xHeard ? t('abx.gateOpen') : ''}</p>
        <p id="abx-gate" class="small abx-gate">{xHeard ? t('abx.gateOpen') : t('abx.gateListen', { s: formatFixed(X_MIN_S, 1, locale) })}</p>
      </div>
      {trialPending && slowSave && <p class="note" role="status" data-abx-saving>{t('abx.saving')}</p>}
      <div class="abx-trial__foot">
        <div class="small abx-keys"><label class="fu__check"><input type="checkbox" checked={keysOn} onChange={(e) => switchKeys(e.currentTarget.checked)} /> {t('abx.keysOn')}</label>{keysOn && <p>{t('abx.keys')}</p>}</div>
        <div class="cluster abx-leave">
          <button type="button" class="btn btn--small abx__abort" onClick={abort} disabled={trialPending}>{t('abx.abort')}</button>
          <button type="button" class="btn btn--small abx__discard" onClick={() => void discardRun()} disabled={trialPending}>{t('abx.discardRun')}</button>
        </div>
      </div>
    </section>
  );

  // completed or invalid
  const r = result;
  const exportIt = () => { if (r) downloadText(`labsound-abx-${r.config.id}.json`, JSON.stringify({ ...r, protocol: 'labsound.abx@1' }, null, 2)); };
  // A null run (identical versions) never claims audible discrimination, whatever the score (audit N5).
  const nullRun = !!r && isNullRun(r as ExperimentResult & { nullTest?: boolean }, conditions.current ?? restoredMeta.current);
  const material = (r as (ExperimentResult & { material?: { clip: string; b: string; excerpt?: Excerpt } }) | null)?.material;
  const resultExcerpt = material?.excerpt;
  const revealLibrary = material && material.clip !== 'user-files' ? material : source === 'library' ? { clip: clipId, b: variantId } : null;
  const tier = r?.pValue != null ? verdictFor(r.pValue) : 'none';
  const headline = nullRun ? (tier === 'none' ? 'abx.headNullOk' : 'abx.headNullFlag')
    : tier === 'strong' ? 'abx.headStrong' : tier === 'evidence' ? 'abx.headEvidence' : 'abx.headNone';
  const pText = r?.pValue != null ? formatNumber(r.pValue, locale, { maximumSignificantDigits: 4 }) : '';
  return (
    <section class="abx abx--formal abx--result" aria-labelledby="abx-h">
      <Stepper t={t} current={3} />
      <h2 id="abx-h" ref={heading} tabIndex={-1}>{phase === 'completed' ? t('abx.done') : t('abx.step4')}</h2>
      {phase === 'invalid' ? (
        <div class="abx-invalid">
          <p class="error" role="alert">{t('abx.invalidated', { reason: t(`abx.${invalidReason}`) })}</p>
          <p>{t('abx.invalidNext')}</p>
        </div>
      ) : r && (
        <>
          <div class={`abx-verdict is-${nullRun ? 'null' : tier}`}>
            <p class="abx__score"><span class="abx-score__big" aria-hidden="true">{r.correct}<small>/{r.n}</small></span><span class="abx-score__line">{t('abx.scored', { k: r.correct, n: r.n })}</span></p>
            <p class="abx-verdict__head">{t(headline)}</p>
          </div>
          <GuessChart t={t} locale={locale} n={r.n} k={r.correct} />
          <p class="small abx-crit">{criticalScore(r.n) <= r.n ? t('abx.criticalNote', { n: r.n, c: criticalScore(r.n) }) : t('abx.criticalNone', { n: r.n })}</p>
          <p class="abx-pline">{t('abx.pValue', { p: pText })}</p>
          {nullRun
            ? <p class={`abx__verdict${r.pValue! < 0.05 ? ' note note--safety' : ''}`} role={r.pValue! < 0.05 ? 'note' : undefined}>{r.pValue! < 0.05 ? t('abx.nullFlagBody') : t('abx.nullOkBody')}</p>
            : <p class="abx__verdict">{r.pValue! < 0.05 ? t('abx.verdictSig') : t('abx.verdictNot')}</p>}
          <details class="abx-stats" open={atLeast(depth, 'understand')}>
            <summary>{t('abx.statsTitle')}</summary>
            <dl class="readouts">
              <div><dt>p</dt><dd>{pText}</dd><dd class="small">{t('abx.pValue', { p: pText })}</dd></div>
              <div><dt>95 % CI</dt><dd>{formatFixed(r.ci95![0] * 100, 1, locale)}–{formatFixed(r.ci95![1] * 100, 1, locale)} %</dd><dd class="small">{t('abx.ci', { lo: `${formatFixed(r.ci95![0] * 100, 1, locale)} %`, hi: `${formatFixed(r.ci95![1] * 100, 1, locale)} %` })}</dd></div>
            </dl>
            <p>{t('abx.pExplain', { k: r.correct, n: r.n })}</p>
          </details>
          <h3>{t('abx.reveal')}</h3>
          <p>{!revealLibrary ? `${t('abx.revealFiles')} (${fileName(0)} / ${fileName(1)})` : `A = FLAC · B = ${revealLibrary.b === 'flac' ? t('abx.nullOption') : LABEL[revealLibrary.b]} · ${t(`samples.${revealLibrary.clip}`)}`}</p>
          {resultExcerpt && <p>{t('abx.excerptInUse', { excerpt: excerptLabel(locale, resultExcerpt) })}</p>}
          <details open={atLeast(depth, 'investigate')}>
            <summary>{t('abx.trialTable')}</summary>
            <table class="data">
              <thead><tr><th scope="col">{t('abx.colTrial')}</th><th scope="col">{t('abx.colX')}</th><th scope="col">{t('abx.colAnswer')}</th><th scope="col">{t('abx.colCorrect')}</th><th scope="col">{t('abx.colPlays')}</th></tr></thead>
              <tbody>{r.trials.map((tr) => <tr><td>{tr.index + 1}</td><td>{tr.xIs}</td><td>{tr.answer}</td><td>{tr.answer === tr.xIs ? '✓' : '✗'}<span class="visually-hidden">{tr.answer === tr.xIs ? t('common.yes') : t('common.no')}</span></td><td>{tr.playsA}/{tr.playsB}/{tr.playsX}</td></tr>)}</tbody>
            </table>
          </details>
        </>
      )}
      <div class="cluster">
        <button type="button" class="btn btn--solid" onClick={restart}>{t('abx.again')}</button>
        {result && <button type="button" class="btn" onClick={exportIt}>{t('abx.export')}</button>}
      </div>
      <p class="small note">{t('abx.allRuns')}</p>
      <p class="small">{t('abx.protocol')}</p>
      {source === 'library' && variantId !== 'flac' && (
        <nav class="abx__next" aria-label={t('abx.nextTitle')}>
          <h3>{t('abx.nextTitle')}</h3>
          <ul>
            <li><a href={pathFor('exhibit.lossy', locale)} onClick={() => setPreset('lossy', { clip: clipId, b: variantId })}>{t('abx.nextLossy')}</a></li>
            <li><a href={pathFor('lab', locale)} onClick={() => setPreset('lab', { clip: clipId, a: 'flac', b: variantId })}>{t('abx.nextLab')}</a></li>
          </ul>
        </nav>
      )}
    </section>
  );
}
