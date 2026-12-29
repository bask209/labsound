/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { formatNumber, translate } from '../../lib/i18n';
import { loadVariant, type Clip, forListening } from '../../lib/state/library';
import { onVolumePreference, volumePreference } from '../../lib/state/audio';
import { getEngine, claim, currentOwner, playbackIntent } from '../../lib/state/session';
import { AnalysisClient } from '../../lib/worker-client';
import type { Comparison } from '../../lib/compare/pipeline';
import { recordPractice } from '../../lib/engagement/practice';
import { listeningExcerpt } from '../games/listening-excerpt';
import { CONNECTION, failureCode } from '../games/failure';
import PracticeResult, { type PracticeResultData } from '../games/PracticeResult';
import { freshClips, rnd as random, shuffle } from '../games/random';
import Reveal from '../games/Reveal';
import { markOf, Pips, RoundError, useClips, useStep, Verdict, type Mark } from '../games/round';
import { differencePicture, type RevealPicture } from '../../lib/games/reveal';

const LADDER = ['opus-64', 'mp3-128', 'aac-128', 'opus-128', 'mp3-v2', 'mp3-320'];
const LABEL: Record<string, string> = { 'mp3-128': 'MP3 128 kbps', 'mp3-v2': 'MP3 VBR V2', 'mp3-320': 'MP3 320 kbps', 'aac-128': 'AAC 128 kbps', 'opus-64': 'Opus 64 kbps', 'opus-128': 'Opus 128 kbps' };
const SIDES = [1, 2] as const;
type Side = typeof SIDES[number];
type Pair = { comparison: Comparison; compressed: Side; codec: string; clipId: string; strongestAt: number | null; picture: RevealPicture | null };
/** A prepared pair, or the error code that says why there is none. */
type Prepared = Pair | string;
type Mode = 'quick' | 'ladder';
const ROUNDS = 3;
const usable = (clip: Clip) => forListening(clip) && clip.source.channels === 2;
const slot = (side: Side) => `S${side}`;
const codecAt = (index: number, mode: Mode) => LADDER[mode === 'quick' ? index : Math.floor(index / ROUNDS)];

/** Locate the loudest quarter-second of the measured difference signal. */
function strongestDifference(comparison: Comparison): number | null {
  if (!comparison.residual) return null;
  const window = Math.round(comparison.sampleRate / 4);
  let strongest = 0;
  let strongestStart = 0;
  for (let start = 0; start + window <= comparison.overlap.frames; start += window) {
    let energy = 0;
    for (const channel of comparison.residual) {
      for (let i = start; i < start + window; i++) energy += channel[i] * channel[i];
    }
    if (energy > strongest) {
      strongest = energy;
      strongestStart = start;
    }
  }
  return strongest > 0 ? (strongestStart + window / 2) / comparison.sampleRate : null;
}

export default function SpotGame({ locale }: { locale: Locale }) {
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, `engGames.${key}`, values);
  const { clips, failed, load } = useClips(usable);
  const [mode, setMode] = useState<Mode>('quick');
  const [round, setRound] = useState(0);
  const [pair, setPair] = useState<Pair | null>(null);
  const [picked, setPicked] = useState<Side | null>(null);
  const [score, setScore] = useState(0);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [difference, setDifference] = useState(false);
  const [activePad, setActivePad] = useState<Side | null>(null);
  const [playing, setPlaying] = useState<Side | null>(null);
  /** Versions that last played while the sound was muted: they must be heard before an answer counts. */
  const [unheard, setUnheard] = useState<Side[]>([]);
  const sounding = useRef<Side | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const engine = useRef<Awaited<ReturnType<typeof getEngine>> | null>(null);
  const pending = useRef<Promise<Prepared> | null>(null);
  /** Round 1, prepared while the start screen shows. Both modes open with the same codec, so either can use it. */
  const warm = useRef<{ pair: Promise<Prepared>; controller: AbortController } | null>(null);
  const analysis = useRef<AnalysisClient | null>(null);
  const unsubscribe = useRef<(() => void) | null>(null);
  const controller = useRef<AbortController | null>(null);
  const lastClip = useRef('');
  const total = mode === 'quick' ? ROUNDS : ROUNDS * LADDER.length;
  const stage = useStep(result ? 'done' : err ? 'failed' : pair ? `${round} ${picked ? 'feedback' : 'round'}` : 'start');

  useEffect(() => {
    return () => {
      controller.current?.abort();
      analysis.current?.dispose();
      unsubscribe.current?.();
      if (currentOwner() === 'spot') void engine.current?.stopRamped();
    };
  }, []);

  const markUnheard = (side: Side) => setUnheard((sides) => sides.includes(side) ? sides : [...sides, side]);
  useEffect(() => onVolumePreference(() => { if (sounding.current && volumePreference().muted) markUnheard(sounding.current); }), []);

  function warmUp() {
    const abort = new AbortController();
    controller.current = abort;
    warm.current = { pair: prepare(0, 'quick', abort.signal, lastClip.current), controller: abort };
  }
  useEffect(() => { if (clips.length) warmUp(); }, [clips]);

  async function prepare(index: number, set: Mode, signal: AbortSignal, previous = ''): Promise<Prepared> {
    // Some browsers cannot decode every format (AAC, for one). Then the nearest step of the ladder takes its place, and the reveal names it.
    const at = LADDER.indexOf(codecAt(index, set));
    for (const codec of [LADDER[at], LADDER[at + 1], LADDER[at - 1]].filter(Boolean)) {
      let undecodable = 0;
      for (const clip of shuffle(freshClips(clips, previous)).slice(0, 6)) {
        const master = clip.variants.find((v) => v.id === 'flac');
        const lossy = clip.variants.find((v) => v.id === codec);
        if (!master || !lossy || signal.aborted) continue;
        try {
          const [ref, cand] = await Promise.all([loadVariant(clip, master), loadVariant(clip, lossy)]);
          signal.throwIfAborted();
          const comparison = await (analysis.current ??= new AnalysisClient()).compare(listeningExcerpt(ref), listeningExcerpt(cand), { signal });
          if (comparison.eligible && comparison.gain.status !== 'refused') {
            return { comparison, compressed: random(2) === 0 ? 1 : 2, codec, clipId: clip.id, strongestAt: strongestDifference(comparison),
              picture: comparison.residual && differencePicture(comparison.ref, comparison.residual, comparison.sampleRate) };
          }
        } catch (error) {
          if (signal.aborted) return 'E_CANCELLED';
          if (failureCode(error) === CONNECTION) return CONNECTION;
          if (++undecodable === 2) break;
        }
      }
    }
    return 'E_ALIGNMENT_UNCERTAIN';
  }

  async function openRound(index: number, set: Mode, prepared?: Promise<Prepared>) {
    setBusy(true);
    const signal = controller.current!.signal;
    try {
      // The next pair is decoded and analyzed independently of the two live playback slots.
      const ready = prepared ?? prepare(index, set, signal, lastClip.current);
      const [transport, first] = await Promise.all([getEngine(), ready]);
      signal.throwIfAborted();
      // A failed background preparation (offline for a moment, say) is retried once on the press.
      const next = typeof first === 'string' && prepared ? await prepare(index, set, signal, lastClip.current) : first;
      signal.throwIfAborted();
      if (typeof next === 'string') { setErr(next); return; }
      const { comparison: c, compressed } = next;
      const audio = (float: Float32Array[]): DecodedAudio => ({
        sourceId: 'spot', sampleRate: c.sampleRate, channels: float.length,
        frames: float[0].length, float, bitsPerSample: null,
      });
      engine.current = transport;
      claim('spot');
      await transport.stopRamped();
      signal.throwIfAborted();
      if (currentOwner() !== 'spot') return;
      transport.setLoop(null);
      await transport.load(slot(compressed), audio(c.cand), c.gain.gainsDb.cand ?? 0);
      await transport.load(slot(compressed === 1 ? 2 : 1), audio(c.ref), c.gain.gainsDb.ref ?? 0);
      if (c.residual) await transport.load('D', audio(c.residual), 0);
      signal.throwIfAborted();
      unsubscribe.current?.();
      unsubscribe.current = transport.onState((s) => {
        const active = s.status === 'playing' && currentOwner() === 'spot' ? s.activeSlot : null;
        setPlaying(sounding.current = active === 'S2' ? 2 : active === 'S1' ? 1 : null);
        setDifference(active === 'D');
      });
      lastClip.current = next.clipId;
      setErr(null);
      setPair(next);
      setRound(index);
      setPicked(null);
      setUnheard([]);
      const count = set === 'quick' ? ROUNDS : ROUNDS * LADDER.length;
      pending.current = index + 1 < count ? prepare(index + 1, set, signal, next.clipId) : null;
    } catch (error) {
      if (!signal.aborted) setErr(failureCode(error));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  function start(set: Mode) {
    const ready = warm.current;
    warm.current = null;
    if (!ready || ready.controller.signal.aborted) {
      controller.current?.abort();
      controller.current = new AbortController();
    }
    setMode(set);
    setScore(0);
    setMarks([]);
    setResult(null);
    void openRound(0, set, ready?.pair);
  }

  async function play(side: Side) {
    const transport = engine.current;
    if (!transport || busy || currentOwner() !== 'spot') return;
    setActivePad(side);
    if (volumePreference().muted) markUnheard(side);
    else setUnheard((sides) => sides.filter((s) => s !== side));
    transport.switchTo(slot(side));
    try { await transport.play(playbackIntent('spot')); } finally { setActivePad(null); }
  }

  /** After the answer: play the compressed version from just before the largest measured change. */
  async function hearMoment() {
    const transport = engine.current;
    if (!transport || !pair || pair.strongestAt === null || busy || currentOwner() !== 'spot') return;
    const rate = transport.diagnostics().contextRate.value ?? pair.comparison.sampleRate;
    transport.switchTo(slot(pair.compressed));
    transport.seek(Math.round(Math.max(0, pair.strongestAt - 0.6) * rate));
    await transport.play(playbackIntent('spot'));
  }

  /** What is left when the original is taken away from the compressed version, at its true level. */
  async function hearDifference() {
    const transport = engine.current;
    if (!transport || busy || currentOwner() !== 'spot') return;
    transport.switchTo('D');
    transport.seek(0);
    await transport.play(playbackIntent('spot'));
  }

  function pick(side: Side) {
    if (!pair || picked || busy || unheard.length) return;
    if (currentOwner() === 'spot') void engine.current?.stopRamped();
    setPicked(side);
    setMarks([...marks, markOf(side === pair.compressed)]);
    setScore(score + Number(side === pair.compressed));
  }

  function next() {
    if (busy) return;
    if (currentOwner() === 'spot') void engine.current?.stopRamped();
    if (round + 1 === total) {
      setResult(recordPractice({ game: 'spot', score, total, level: mode }));
      setPair(null);
    } else {
      void openRound(round + 1, mode, pending.current ?? undefined);
    }
  }

  return (
    <section class="game spot" ref={stage}>
      {failed && <RoundError locale={locale} code={failed} start onRetry={load} />}
      {err && <RoundError locale={locale} code={err} busy={busy} onRetry={() => openRound(pair ? round + 1 : 0, mode)} />}
      {!pair && !result && !err && !failed && <div class="spot__start">
        <button type="button" class="btn btn--solid" data-step disabled={!clips.length} aria-disabled={busy} onClick={() => { if (!busy) start('quick'); }}>{t('spotQuick')}</button>
        <button type="button" class="btn" disabled={!clips.length} aria-disabled={busy} onClick={() => { if (!busy) start('ladder'); }}>{t('spotLadder')}</button>
      </div>}
      {busy && !err && <p role="status">{translate(locale, 'spot.preparing')}</p>}
      {pair && !err && <>
        <h2 class="game__round" data-step={picked ? undefined : 'round'} tabIndex={-1}>{t('round', { n: round + 1, total })}
          {mode === 'ladder' && <> · {translate(locale, 'spot.level', { n: Math.floor(round / ROUNDS) + 1, total: LADDER.length })}</>}
        </h2>
        <Pips locale={locale} marks={marks.slice(round - round % ROUNDS)} total={ROUNDS} />
        {!picked && unheard.length > 0 && <p role="status">{translate(locale, 'common.mutedReplay')}</p>}
        <div class="spot__pair">
          {SIDES.map((side) => <div key={side} class="spot__side">
            <button type="button" class="abx__pad spot__pad" aria-pressed={(activePad ?? playing) === side} disabled={busy} onClick={() => play(side)}>
              <b aria-hidden="true">{side}</b><span>{t('spotPlay', { n: side })}</span>
            </button>
            <button type="button" class={`btn ${picked === null ? '' : side === pair.compressed ? 'spot__answer--right' : side === picked ? 'spot__answer--wrong' : ''}`}
              aria-disabled={picked !== null || busy || unheard.length > 0} onClick={() => pick(side)}>
              {picked !== null && (side === pair.compressed || side === picked) && <span aria-hidden="true">{side === pair.compressed ? '✓' : '✗'}</span>}{t('spotPick', { n: side })}
            </button>
          </div>)}
        </div>
        {picked && <div class="spot__fb" data-step-view="">
          <div role="status" class="spot__reveal">
            <Verdict ok={picked === pair.compressed} data-step>{t(picked === pair.compressed ? 'spotRight' : 'spotWrong', { n: pair.compressed, codec: LABEL[pair.codec] })}</Verdict>
          </div>
          {pair.picture && pair.comparison.residualRelDb !== null && <Reveal picture={pair.picture}
            label={t('mapLabel', { db: formatNumber(Math.round(pair.comparison.residualRelDb), locale) })}>{t('map')} {t('mapNote')}</Reveal>}
          <div class="cluster">
            <button type="button" class="btn btn--solid" aria-disabled={busy} onClick={next}>{t(round + 1 === total ? 'finish' : 'next')}</button>
            {pair.strongestAt !== null && <button type="button" class="btn" disabled={busy} onClick={hearMoment}>{t('spotMoment')}</button>}
            {pair.comparison.residual && <button type="button" class="btn" aria-pressed={difference} disabled={busy} onClick={hearDifference}>{t('hearDifference')}</button>}
          </div>
          <div class="spot__reveal">
            {pair.comparison.residualRelDb !== null && <p class="small">{t('spotMeasured', { db: formatNumber(Math.round(pair.comparison.residualRelDb), locale) })}</p>}
            <p class="small">{pair.strongestAt === null
              ? t('spotSync')
              : t('spotSyncAt', { seconds: formatNumber(pair.strongestAt, locale, { maximumFractionDigits: 1 }) })}</p>
          </div>
        </div>}
      </>}
      {result && <PracticeResult locale={locale} game="spot" score={score} total={total} result={result} marks={marks} onAgain={() => { setResult(null); warmUp(); }}
        meaning={t('meaningChance', { n: formatNumber(total / 2, locale), total })} />}
    </section>
  );
}
