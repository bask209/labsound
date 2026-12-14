/** @jsxImportSource preact */
/**
 * Formal ABX (spec 08). States: configure -> prepare -> setup (safety/conditions)
 * -> trial* -> completed | invalid. During trials the UI renders ONLY neutral
 * controls and progress: no waveforms, file names, sizes, codec names or any
 * value derived from the hidden assignment (including aria labels).
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import type { DecodedAudio, ExperimentResult, Locale, PlaybackState } from '../../contracts';
import { translate, formatFixed, formatNumber, pathFor } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip, asReference } from '../../lib/state/library';
import { compare, type Comparison } from '../../lib/compare/pipeline';
import { createAbx, type AbxSession } from '../../lib/experiments/abx';
import {
  acquireAbxRun, cancelUnstartedAbxRun, deleteAbxKey, discardAbxResume, noteAbxAnswer, pointToAbxRun, readAbxResume,
  sealAbxRun, startAbxRun, type AbxAnswer, type AbxResume, type ResumeMeta,
} from '../../lib/experiments/abx-resume';
import { getEngine, claim, currentOwner } from '../../lib/state/session';
import { onRouteChange } from '../../lib/state/route';
import { PlaybackEngine } from '../../lib/playback/engine';
import { getAudioContext, peekAudioContext } from '../../lib/state/audio';
import { downloadText } from '../../lib/state/depth';
import { updateAbxRun, getActiveProfile, onResultsVersionChange, ResultsDatabaseError } from '../../lib/state/results';
import type { FileAudio } from '../../lib/audio/decode';

const VARIANTS = ['mp3-128', 'mp3-v2', 'mp3-320', 'aac-128', 'opus-64', 'opus-128', 'vorbis-q3', 'flac'];
const LABEL: Record<string, string> = { 'mp3-128': 'MP3 128 kbps CBR', 'mp3-v2': 'MP3 VBR V2', 'mp3-320': 'MP3 320 kbps CBR', 'aac-128': 'AAC-LC 128 kbps', 'opus-64': 'Opus 64 kbps', 'opus-128': 'Opus 128 kbps', 'vorbis-q3': 'Vorbis q3' };
type Phase = 'configure' | 'preparing' | 'setup' | 'trial' | 'completed' | 'invalid' | 'resume' | 'busy';
interface UserFile { name: string; audio: FileAudio }
interface RunOwner { id: string; release: () => void; writing: boolean; pendingReason?: string }
type TerminalResult = ExperimentResult & { status: 'completed' | 'invalid' };

/** `files`: optional pair handed over in-memory (e.g. from the Audio Lab); never persisted. */
import { setPreset } from '../../lib/state/journey';

const X_MIN_S = 0.5; // seconds of X that must actually be rendered before an answer is accepted

export default function AbxTest({ locale, files, preparePair }: {
  locale: Locale;
  files?: [UserFile, UserFile];
  preparePair?: (reference: FileAudio, candidate: FileAudio) => Promise<Comparison>;
}) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [source, setSource] = useState<'library' | 'files'>(files ? 'files' : 'library');
  const [userFiles, setUserFiles] = useState<[UserFile | null, UserFile | null]>(files ?? [null, null]);
  const [fileBusy, setFileBusy] = useState<[boolean, boolean]>([false, false]);
  const [clips, setClips] = useState<Clip[]>([]);
  const [clipId, setClipId] = useState('castanets-transients');
  const [variantId, setVariantId] = useState('mp3-128');
  const [n, setN] = useState(16);
  const [phase, setPhase] = useState<Phase>(files ? 'configure' : 'preparing');
  const [checks, setChecks] = useState([false, false, false]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<'continuedElsewhere' | 'endedElsewhere' | null>(null);
  const [beginning, setBeginning] = useState(false);
  const [trialIndex, setTrialIndex] = useState(0);
  const [trialPending, setTrialPending] = useState(false);
  const [slowSave, setSlowSave] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [result, setResult] = useState<ExperimentResult | null>(null);
  const [invalidReason, setInvalidReason] = useState<string | null>(null);
  // Confirmed listening: answers unlock only after the worklet has RENDERED at least X_MIN_S of X in this trial
  // (measured from its position reports, not from button presses). Nothing here reveals which slot X is.
  const [xHeard, setXHeard] = useState(false);
  // frames of X credited only between two CONSECUTIVE reports with X active and no user action in between
  const xTrack = useRef<{ session: AbxSession | null; trial: number; frames: number; last: number | null }>({ session: null, trial: -1, frames: 0, last: null });
  const resetGate = () => { xTrack.current = { session: null, trial: -1, frames: 0, last: null }; answering.current = false; setXHeard(false); };
  const answering = useRef(false);
  const cmp = useRef<Comparison | null>(null);
  const session = useRef<AbxSession | null>(null);
  const conditions = useRef<ResumeMeta | null>(null);
  const unsub = useRef<(() => void) | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [resume, setResume] = useState<Extract<AbxResume, { status: 'ready' }> | null>(null);

  const owner = useRef<RunOwner | null>(null);
  const page = useRef({ visible: true, generation: 0 });

  async function ownRun(id: string, generation: number): Promise<RunOwner | null> {
    const release = await acquireAbxRun(id);
    if (!release) return null;
    if (!alive.current || !page.current.visible || generation !== page.current.generation || owner.current) {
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
    }
    if (r.status === 'ready') { setResume(r); setPhase('resume'); }
    else showResult(r.result);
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
    loadManifest().then((m) => setClips(m.clips.filter(asReference))).catch(() => setErr('E_INTERNAL'));
    const unsubscribeVersion = onResultsVersionChange(() => storageError(new ResultsDatabaseError('E_DB_RELOAD')));
    if (!files) void restorePage();
    try {
      const raw = sessionStorage.getItem('labsound.state.abx.preset');
      if (raw) { const p = JSON.parse(raw); if (p.clip) setClipId(p.clip); if (p.variant) setVariantId(p.variant); sessionStorage.removeItem('labsound.state.abx.preset'); }
    } catch { /* ignore */ }
    return () => {
      alive.current = false; unsub.current?.(); unsubscribeVersion();
      // Clear removes this inline instance's slots and unfinished snapshot.
      releaseSlots();
      if (files && owner.current) discardAbxResume(owner.current.id);
      releaseRun();
    };
  }, []);
  useEffect(() => { heading.current?.focus(); }, [phase]);

  const clip = clips.find((c) => c.id === clipId);

  async function pickFile(i: 0 | 1, f: File | undefined) {
    if (!f) return;
    setErr(null); setFileBusy((b) => (i === 0 ? [true, b[1]] : [b[0], true]) as [boolean, boolean]);
    try {
      const { decodeLocalFile } = await import('../../lib/audio/decode');
      const audio = await decodeLocalFile(f);
      setUserFiles((u) => { const n = [...u] as [UserFile | null, UserFile | null]; n[i] = { name: f.name, audio }; return n; });
    } catch (e: any) { setErr(e?.code ?? 'E_DECODE_FAILED'); }
    finally { setFileBusy((b) => (i === 0 ? [false, b[1]] : [b[0], false]) as [boolean, boolean]); }
  }

  async function prepare() {
    if (source === 'library' && !clip) return;
    if (source === 'files' && !(userFiles[0] && userFiles[1])) return;
    setPhase('preparing'); setErr(null);
    try {
      let a: FileAudio, b: FileAudio;
      if (source === 'files') { a = userFiles[0]!.audio; b = userFiles[1]!.audio; if (a.channels !== b.channels) throw { code: 'E_UNSUPPORTED_LAYOUT' }; }
      else {
        const master = clip!.variants.find((v) => v.id === 'flac')!, cand = clip!.variants.find((v) => v.id === variantId)!;
        [a, b] = await Promise.all([loadVariant(clip!, master), loadVariant(clip!, cand)]);
      }
      const c = source === 'files' && preparePair && a === files?.[0].audio && b === files[1].audio
        ? await preparePair(a, b) : compare(a, b);
      // A formal test needs aligned, same-polarity material whose levels verifiably match after gain (Astra 6.3 audit H4, H5).
      const refusal = !c.eligible ? 'E_ALIGNMENT_UNCERTAIN'
        : c.alignment.polarityInverted ? 'E_POLARITY_INVERTED'
        : c.gain.status !== 'refused' ? null
        : c.gain.reasonCodes.includes('loudness.reason.residualMismatch') ? 'E_LEVEL_MISMATCH' : 'E_LOUDNESS_UNDEFINED';
      if (refusal) { setErr(refusal); setPhase('configure'); return; }
      cmp.current = c;
      if (resume) { await continueResume(); return; }
      // Disclose a known mono fold-down before consent, not only after an optional preview.
      monoShown.current = await readOutput();
      setPhase('setup');
    } catch (e: any) { setErr(e?.code ?? 'E_DECODE_FAILED'); setPhase('configure'); }
  }

  /** Output channels the browser reports (0 = unknown). Recorded with results; a known mono route is disclosed in setup. */
  const outChannels = useRef(0);
  const [monoRoute, setMonoRoute] = useState(false);
  /** Set once the mono fold-down warning has been on screen for this comparison: Begin never skips past it. */
  const monoShown = useRef(false);
  const alive = useRef(true);
  const slotScopes = useRef<(() => boolean)[]>([]);
  function releaseSlots() { for (const r of slotScopes.current.splice(0)) r(); }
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
  async function loadEngine() {
    const c = cmp.current!;
    const engine = await getEngine();
    await readOutput();
    if (!alive.current) throw { code: 'E_CANCELLED' };
    claim('abx');
    engine.stop();
    releaseSlots();
    // Each slot is bound to this mount: unmounting releases it and cancels a load still in the queue.
    const mk = (ch: Float32Array[]): DecodedAudio => {
      const scoped = PlaybackEngine.scopeSource({ sourceId: 'abx', sampleRate: c.sampleRate, channels: ch.length, frames: ch[0].length, float: ch, bitsPerSample: null }, () => {});
      slotScopes.current.push(scoped.release);
      return scoped.audio;
    };
    const gA = c.gain.gainsDb.ref ?? 0, gB = c.gain.gainsDb.cand ?? 0;
    // Identical preparation for every slot: same length, same rate path, constant gain.
    await engine.load('A', mk(c.ref), gA);
    await engine.load('B', mk(c.cand), gB);
    await engine.load('XA', mk(c.ref), gA);
    await engine.load('XB', mk(c.cand), gB);
    if (!alive.current) { releaseSlots(); throw { code: 'E_CANCELLED' }; }
    engine.switchTo('A');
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
      if (currentOwner() !== 'abx') { setPlaying(false); xTrack.current.last = null; return; } // another player's transport
      setPlaying(s.status === 'playing');
      if (!running || answering.current || owner.current?.writing) return;
      if (ev?.type === 'error' || s.status === 'error') { invalidate('reasonPlayback'); return; }
      const x = xTrack.current, trial = sess.current();
      if (x.session !== sess || x.trial !== trial) { xTrack.current = { session: sess, trial, frames: 0, last: null }; setXHeard(false); return; }
      if (s.status === 'playing' && s.activeSlot === 'X') {
        const d = x.last === null ? 0 : s.positionFrames - x.last;
        if (d > 0 && d < s.contextRate) x.frames += d; // ignore seeks and loop wraps
        x.last = s.positionFrames;
        if (x.frames >= X_MIN_S * s.contextRate) setXHeard(true);
      } else x.last = null;
    });
    return engine;
  }

  async function volumeTest() {
    try {
      const engine = await loadEngine();
      if (playing) engine.pause(); else { engine.seek(0); await engine.play(); }
    } catch (e: any) { setErr(e?.code ?? 'E_NO_AUDIO_CONTEXT'); }
  }

  async function continueResume() {
    const r = resume!;
    const { meta } = r;
    if (meta.source === 'files') {
      const h = [userFiles[0]?.audio.descriptor.sha256, userFiles[1]?.audio.descriptor.sha256];
      if (!meta.fileHashes || h[0] !== meta.fileHashes[0] || h[1] !== meta.fileHashes[1]) { setErr('resumeMismatch'); setPhase('resume'); return; }
    }
    const generation = page.current.generation;
    const run = await ownRun(r.session.exportState().config.id, generation);
    if (!run) {
      if (alive.current && generation === page.current.generation) setPhase('busy');
      return;
    }
    let routeChanged = false;
    const offRoute = onRouteChange(() => { routeChanged = true; });
    try {
      const current = await readAbxResume(run.id);
      if (owner.current !== run) return;
      if (current?.status !== 'ready') { discardAbxResume(run.id); restoreView(current); return; }
      const engine = await loadEngine();
      const channels = await liveChannels();
      if (owner.current !== run) return;
      resetGate(); session.current = current.session; conditions.current = current.meta; setResume(null);
      // A gain or output-layout change since consent ends the run as invalid.
      if (meta.volumeDb === undefined || engine.volumeDb !== meta.volumeDb) { invalidate('reasonVolume'); return; }
      if (routeChanged || channels !== meta.outChannels) { invalidate('reasonDevice'); return; }
      if (current.session.current() !== r.session.current()) setNotice('continuedElsewhere');
      setTrialIndex(current.session.current()); setPhase('trial');
    } catch (error) {
      if (owner.current === run) storageError(error);
    } finally {
      offRoute();
      if (!session.current) releaseRun(run);
    }
  }

  async function begin() {
    setBeginning(true); setErr(null); setNotice(null);
    const generation = page.current.generation;
    let run: RunOwner | null = null;
    let routeChanged = false;
    const offRoute = onRouteChange(() => { routeChanged = true; });
    let volumeChanged = false;
    const onVolume = () => { volumeChanged = true; };
    window.addEventListener('labsound:volume', onVolume);
    try {
      const c = cmp.current!;
      const engine = await loadEngine();
      engine.pause(); engine.seek(0);
      if (routeChanged) { setErr('E_CONDITIONS_CHANGED'); return; }
      if (outChannels.current === 1 && c.ref.length > 1 && !monoShown.current) {
        // The output became mono after setup was shown: show the warning and require a second, informed Begin.
        monoShown.current = true; return;
      }
      const next = createAbx({
        id: crypto.randomUUID(), kind: 'abx', protocolVersion: 'labsound.abx@1', trials: n,
        sourceA: source === 'files' ? 'user-file-A' : `${clipId}/flac`, sourceB: source === 'files' ? 'user-file-B' : `${clipId}/${variantId}`,
        range: { start: 0, end: c.overlap.frames, sampleRate: c.sampleRate }, gainDecision: c.gain, alpha: 0.05,
        createdAt: new Date().toISOString(),
      });
      const id = next.exportState().config.id;
      run = await ownRun(id, generation);
      if (!run) {
        if (alive.current && generation === page.current.generation) setPhase('busy');
        return;
      }
      const a = userFiles[0]?.audio.descriptor.sha256, b = userFiles[1]?.audio.descriptor.sha256;
      const meta: ResumeMeta = { source, clipId, variantId, n, checks, fileHashes: source === 'files' && a && b ? [a, b] : undefined,
        volumeDb: engine.volumeDb, outChannels: outChannels.current };
      const sealed = await sealAbxRun(next, meta);
      const channels = await liveChannels();
      if (owner.current !== run) return;
      const changed = (output: number) => routeChanged || volumeChanged || engine.volumeDb !== meta.volumeDb || output !== meta.outChannels;
      if (changed(channels)) {
        monoShown.current = showOutput(); setErr('E_CONDITIONS_CHANGED'); return;
      }
      await startAbxRun(sealed);
      outChannels.current = peekAudioContext()?.destination.maxChannelCount ?? 0;
      if (owner.current !== run || changed(outChannels.current)) {
        await cancelUnstartedAbxRun(id);
        if (owner.current === run) { monoShown.current = showOutput(); setErr('E_CONDITIONS_CHANGED'); }
        return;
      }
      pointToAbxRun(id);
      session.current = next; conditions.current = meta;
      resetGate(); setTrialIndex(0); setPhase('trial');
    } catch (e: any) { setErr(routeChanged || volumeChanged ? 'E_CONDITIONS_CHANGED' : e?.code ?? 'E_ABX_STORAGE'); }
    finally {
      offRoute();
      window.removeEventListener('labsound:volume', onVolume);
      if (!session.current) releaseRun(run);
      setBeginning(false);
    }
  }

  async function play(slot: 'A' | 'B' | 'X') {
    const sess = session.current, run = owner.current;
    if (!run || run.writing || answering.current || !sess || sess.state === 'completed' || sess.state === 'invalid') return;
    // If another player took the engine mid-trial, re-prepare the identical trial slots before playing anything.
    const engine = currentOwner() === 'abx' ? await getEngine() : await loadEngine();
    if (owner.current !== run) return;
    xTrack.current.last = null;
    engine.switchTo(sess.route(slot));
    if (!playing) await engine.play();
  }
  async function pause() { xTrack.current.last = null; (await getEngine()).pause(); }

  async function answer(a: 'A' | 'B') {
    const sess = session.current, run = owner.current;
    if (!run || !sess || run.writing || !xHeard || answering.current) return;
    answering.current = true; setTrialPending(true); setXHeard(false);
    try {
      const engine = await getEngine();
      const channels = await liveChannels();
      if (owner.current !== run || run.writing) return;
      const meta = conditions.current;
      if (engine.volumeDb !== meta?.volumeDb) { invalidate('reasonVolume'); return; }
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
    if (currentOwner() === 'abx') void getEngine().then((engine) => { engine.pause(); engine.seek(0); engine.switchTo('A'); });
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

  function showResult(r: ExperimentResult) {
    setResult(r); setInvalidReason(r.invalidReason ?? null);
    setPhase(r.status === 'completed' ? 'completed' : 'invalid');
  }
  function resultRecord<R extends ExperimentResult>(r: R, meta?: ResumeMeta) {
    const context = meta ?? { source, clipId, variantId, checks };
    // One record for both the saved result and the JSON download (A7 P2: the export used to omit `output`).
    return { ...r,
      declaredConditions: { sameDevice: context.checks[0], fixedVolume: context.checks[1], effectsOff: context.checks[2] },
      output: { maxChannels: outChannels.current || null, foldedToMono: outChannels.current === 1 && (cmp.current?.ref.length ?? 0) > 1 },
      material: context.source === 'files' ? { clip: 'user-files', a: 'A', b: 'B' } : { clip: context.clipId, a: 'flac', b: context.variantId },
    };
  }
  function invalidate(key: string) {
    const sess = session.current, run = owner.current;
    if (!run || !sess) return;
    if (run.writing) { run.pendingReason ??= key; return; }
    pauseTrial();
    void writeTrial(run, sess, { reason: key });
  }
  function abort() {
    if (!confirm(t('abx.abortConfirm'))) return;
    pauseTrial();
    releaseRun();
    restart();
  }
  function resetSetup() {
    resetGate(); setTrialPending(false); setErr(null); setNotice(null); setResume(null); session.current = null; conditions.current = null;
    setResult(null); setInvalidReason(null); setChecks([false, false, false]); setPhase('configure');
  }
  function restart() { discardAbxResume(); resetSetup(); }

  // A change of LabSound's own digital volume breaks the fixed-volume condition: the run ends as invalid (A7).
  // Stop-all and the safety controls stay usable; they pause, they don't change the gain.
  useEffect(() => {
    const onVolume = () => invalidate('reasonVolume');
    window.addEventListener('labsound:volume', onVolume);
    return () => window.removeEventListener('labsound:volume', onVolume);
  }, []);

  useEffect(() => {
    if (phase !== 'trial') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === 'a') play('A'); else if (k === 'b') play('B'); else if (k === 'x') play('X');
      else if (k === '1') answer('A'); else if (k === '2') answer('B');
      else if (k === ' ') { e.preventDefault(); pause(); } else return;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, playing, xHeard]);

  /* ---------------- render ---------------- */
  if (phase === 'busy') return (
    <section class="abx abx--resume" aria-labelledby="abx-h">
      <h2 id="abx-h" ref={heading} tabIndex={-1}>{t('abx.resumeBusy')}</h2>
      <div class="cluster">
        <a class="btn" href={pathFor('challenges', locale)}>{t('abx.resumeBack')}</a>
        <button type="button" class="btn btn--solid" onClick={restart}>{t('abx.discard')}</button>
      </div>
    </section>
  );

  if (phase === 'resume' && resume) {
    const { meta } = resume;
    return (
    <section class="abx abx--resume" aria-labelledby="abx-h">
      <h2 id="abx-h" ref={heading} tabIndex={-1}>{t('abx.resumeTitle')}</h2>
      <p>{t('abx.resumeBody', { n: resume.session.current() + 1, total: resume.session.publicView().n })}</p>
      {meta.source === 'files' && (
        <>
          <p class="small note">{t('abx.resumeFiles')}</p>
          <div class="abx__grid">
            {([0, 1] as const).map((i) => (
              <div class="field abx__file">
                <span class="label">{t(i === 0 ? 'abx.fileA' : 'abx.fileB')}</span>
                <label class="btn">{fileBusy[i] ? t('common.loading') : t('abx.chooseFile')}
                  <input type="file" class="visually-hidden" accept="audio/*,.flac,.wav,.aif,.aiff,.mp3,.m4a,.opus,.ogg" aria-label={t(i === 0 ? 'abx.fileA' : 'abx.fileB')} onChange={(e) => pickFile(i, (e.target as HTMLInputElement).files?.[0])} />
                </label>
                {userFiles[i] && <span class="small abx__fname">{userFiles[i]!.name}</span>}
              </div>
            ))}
          </div>
        </>
      )}
      {err && <p class="error" role="alert">{err === 'resumeMismatch' ? t('abx.resumeMismatch') : t(`errors.${err}`)}</p>}
      <div class="cluster">
        <button type="button" class="btn btn--solid" onClick={prepare} disabled={meta.source === 'files' && !(userFiles[0] && userFiles[1])}>{t('abx.resumeBtn')}</button>
        <button type="button" class="btn" onClick={restart}>{t('abx.discard')}</button>
      </div>
    </section>
    );
  }

  if (phase === 'configure' || phase === 'preparing' || phase === 'resume') return (
    <section class="abx abx--config" aria-labelledby="abx-h">
      <h2 id="abx-h" ref={heading} tabIndex={-1}>{t('abx.step1')}</h2>
      {notice && <p class="note" role="status">{t(`abx.${notice}`)}</p>}
      <div class="field">
        <span class="label" id="abx-src">{t('abx.source')}</span>
        <div class="seg" role="group" aria-labelledby="abx-src">
          <button type="button" aria-pressed={source === 'library'} onClick={() => setSource('library')}>{t('abx.sourceLibrary')}</button>
          <button type="button" aria-pressed={source === 'files'} onClick={() => setSource('files')}>{t('abx.sourceFiles')}</button>
        </div>
      </div>
      {source === 'files' ? (
        <div class="abx__grid">
          {([0, 1] as const).map((i) => (
            <div class="field abx__file">
              <span class="label">{t(i === 0 ? 'abx.fileA' : 'abx.fileB')}</span>
              <label class="btn">
                {fileBusy[i] ? t('common.loading') : t('abx.chooseFile')}
                <input type="file" class="visually-hidden" accept="audio/*,.flac,.wav,.aif,.aiff,.mp3,.m4a,.opus,.ogg" aria-label={t(i === 0 ? 'abx.fileA' : 'abx.fileB')} onChange={(e) => pickFile(i, (e.target as HTMLInputElement).files?.[0])} />
              </label>
              {userFiles[i] && <span class="small abx__fname">{userFiles[i]!.name} · {formatNumber(userFiles[i]!.audio.sampleRate / 1000, locale)} kHz</span>}
            </div>
          ))}
          <div class="field"><label for="abx-n">{t('abx.trials')}</label>
            <select id="abx-n" value={n} onChange={(e) => setN(+(e.target as HTMLSelectElement).value)}>{[10, 16, 20, 25].map((x) => <option value={x}>{x}</option>)}</select></div>
        </div>
      ) : (
      <div class="abx__grid">
        <div class="field"><label for="abx-clip">{t('abx.material')}</label>
          <select id="abx-clip" value={clipId} onChange={(e) => setClipId((e.target as HTMLSelectElement).value)}><ClipOptions clips={clips} locale={locale} /></select></div>
        <div class="field"><span class="label">{t('abx.versionA')}</span><p class="abx__fixed">{t('abx.fixedA')}</p></div>
        <div class="field"><label for="abx-var">{t('abx.versionB')}</label>
          <select id="abx-var" value={variantId} onChange={(e) => setVariantId((e.target as HTMLSelectElement).value)}>{VARIANTS.map((v) => <option value={v}>{v === 'flac' ? t('abx.nullOption') : LABEL[v]}</option>)}</select></div>
        <div class="field"><label for="abx-n">{t('abx.trials')}</label>
          <select id="abx-n" value={n} onChange={(e) => setN(+(e.target as HTMLSelectElement).value)}>{[10, 16, 20, 25].map((x) => <option value={x}>{x}</option>)}</select></div>
      </div>
      )}
      {source === 'library' && <ClipCredit clip={clip} locale={locale} />}
      {source === 'files' && <p class="small note">{t('abx.filesHint')}</p>}
      {source === 'library' && variantId === 'flac' && <p class="small note">{t('abx.nullNote')}</p>}
      <p class="small">{t('abx.trialsNote')}</p>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
      <button type="button" class="btn btn--solid" onClick={prepare} disabled={phase === 'preparing' || (source === 'library' ? !clip : !(userFiles[0] && userFiles[1]))}>{phase === 'preparing' ? t('abx.preparing') : t('abx.prepare')}</button>
    </section>
  );

  if (phase === 'setup') return (
    <section class="abx abx--setup" aria-labelledby="abx-h">
      <h2 id="abx-h" ref={heading} tabIndex={-1}>{t('abx.step2')}</h2>
      <p role="status">{t('abx.prepared')}</p>
      <fieldset class="abx__checks" disabled={beginning}>
        <legend>{t('abx.checklistTitle')}</legend>
        {(['check1', 'check2', 'check3'] as const).map((k, i) => (
          <label><input type="checkbox" checked={checks[i]} onChange={(e) => { const c = [...checks]; c[i] = (e.target as HTMLInputElement).checked; setChecks(c); }} /> {t(`abx.${k}`)}</label>
        ))}
      </fieldset>
      {monoRoute && <p class="note note--safety small" role="note">{t('abx.monoRoute')}</p>}
      <p class="small note">{t('abx.checkNote')}</p>
      <p class="small">{getActiveProfile() ? t('results.abxSetup', { name: getActiveProfile()!.name }) : <>{t('results.abxNoSetup')} <a href={pathFor('results', locale)}>{t('nav.results')}</a></>}</p>
      <p class="note note--safety small">{t('safety.short')}</p>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
      <div class="cluster">
        <button type="button" class="btn" onClick={volumeTest} aria-pressed={playing} disabled={beginning}>{playing ? t('common.pause') : t('abx.volumeTest')}</button>
        <button type="button" class="btn btn--solid" onClick={begin} disabled={beginning || !checks.every(Boolean)}>{t('abx.begin')}</button>
      </div>
    </section>
  );

  if (phase === 'trial') return (
    <section class="abx abx--trial" aria-labelledby="abx-h">
      <h2 id="abx-h" ref={heading} tabIndex={-1}>{t('abx.trialOf', { n: trialIndex + 1, total: n })}</h2>
      {notice && <p class="note" role="status">{t(`abx.${notice}`)}</p>}
      <div class="abx__progress" role="progressbar" aria-valuemin={0} aria-valuemax={n} aria-valuenow={trialIndex} aria-label={t('abx.trialOf', { n: trialIndex + 1, total: n })}>
        {Array.from({ length: n }, (_, i) => <i class={i < trialIndex ? 'is-done' : i === trialIndex ? 'is-now' : ''} />)}
      </div>
      <div class="abx__pads">
        <button type="button" class="abx__pad" disabled={trialPending} onClick={() => play('A')}><b>A</b><span>{t('abx.playA')}</span></button>
        <button type="button" class="abx__pad" disabled={trialPending} onClick={() => play('B')}><b>B</b><span>{t('abx.playB')}</span></button>
        <button type="button" class="abx__pad abx__pad--x" disabled={trialPending} onClick={() => play('X')}><b>X</b><span>{t('abx.playX')}</span></button>
      </div>
      <div class="cluster abx__transport">
        <button type="button" class="btn" onClick={pause} disabled={!playing}>{t('common.pause')}</button>
      </div>
      <p class="abx__prompt">{t('abx.answerPrompt')}</p>
      <div class="abx__answers">
        <button type="button" class="btn btn--solid abx__answer" disabled={trialPending || !xHeard} aria-describedby="abx-gate" onClick={() => answer('A')}>{t('abx.answerA')}</button>
        <button type="button" class="btn btn--solid abx__answer" disabled={trialPending || !xHeard} aria-describedby="abx-gate" onClick={() => answer('B')}>{t('abx.answerB')}</button>
      </div>
      {trialPending && slowSave && <p class="note" role="status" data-abx-saving>{t('abx.saving')}</p>}
      <p id="abx-gate" class="small" aria-live="polite">{xHeard ? t('abx.gateOpen') : t('abx.gateListen', { s: formatFixed(X_MIN_S, 1, locale) })}</p>
      <p class="small">{t('abx.keys')}</p>
      <p class="small">{t('abx.noFeedback')}</p>
      <button type="button" class="btn btn--small abx__abort" onClick={abort}>{t('abx.abort')}</button>
    </section>
  );

  // completed or invalid
  const r = result;
  const exportIt = () => { if (r) downloadText(`labsound-abx-${r.config.id}.json`, JSON.stringify({ ...r, protocol: 'labsound.abx@1' }, null, 2)); };
  return (
    <section class="abx abx--result" aria-labelledby="abx-h">
      <h2 id="abx-h" ref={heading} tabIndex={-1}>{phase === 'completed' ? t('abx.done') : t('abx.step4')}</h2>
      {phase === 'invalid' ? (
        <p class="error" role="alert">{t('abx.invalidated', { reason: t(`abx.${invalidReason}`) })}</p>
      ) : r && (
        <>
          <p class="abx__score">{t('abx.scored', { k: r.correct, n: r.n })}</p>
          <dl class="readouts">
            <div><dt>p</dt><dd>{formatNumber(r.pValue!, locale, { maximumSignificantDigits: 4 })}</dd><dd class="small">{t('abx.pValue', { p: formatNumber(r.pValue!, locale, { maximumSignificantDigits: 4 }) })}</dd></div>
            <div><dt>95 % CI</dt><dd>{formatFixed(r.ci95![0] * 100, 1, locale)}–{formatFixed(r.ci95![1] * 100, 1, locale)} %</dd><dd class="small">{t('abx.ci', { lo: `${formatFixed(r.ci95![0] * 100, 1, locale)} %`, hi: `${formatFixed(r.ci95![1] * 100, 1, locale)} %` })}</dd></div>
          </dl>
          <p>{t('abx.pExplain', { k: r.correct, n: r.n })}</p>
          <p class="abx__verdict">{r.pValue! < 0.05 ? t('abx.verdictSig') : t('abx.verdictNot')}</p>
          <h3>{t('abx.reveal')}</h3>
          <p>{source === 'files' ? `${t('abx.revealFiles')} (${userFiles[0]?.name} / ${userFiles[1]?.name})` : `A = FLAC · B = ${variantId === 'flac' ? t('abx.nullOption') : LABEL[variantId]} · ${t(`samples.${clipId}`)}`}</p>
          <details>
            <summary>{t('abx.trialTable')}</summary>
            <table class="data">
              <thead><tr><th scope="col">{t('abx.colTrial')}</th><th scope="col">{t('abx.colX')}</th><th scope="col">{t('abx.colAnswer')}</th><th scope="col">{t('abx.colCorrect')}</th><th scope="col">{t('abx.colPlays')}</th></tr></thead>
              <tbody>{r.trials.map((tr) => <tr><td>{tr.index + 1}</td><td>{tr.xIs}</td><td>{tr.answer}</td><td>{tr.answer === tr.xIs ? '✓' : '✗'}<span class="visually-hidden">{tr.answer === tr.xIs ? t('common.yes') : t('common.no')}</span></td><td>{tr.playsA}/{tr.playsB}/{tr.playsX}</td></tr>)}</tbody>
            </table>
          </details>
        </>
      )}
      <p class="small note">{t('abx.allRuns')}</p>
      <p class="small">{t('abx.protocol')}</p>
      <div class="cluster">
        <button type="button" class="btn btn--solid" onClick={restart}>{t('abx.again')}</button>
        {result && <button type="button" class="btn" onClick={exportIt}>{t('abx.export')}</button>}
      </div>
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
