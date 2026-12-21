/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { formatNumber, translate } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip, forListening } from '../../lib/state/library';
import { getEngine, claim, currentOwner } from '../../lib/state/session';
import { AnalysisClient } from '../../lib/worker-client';
import type { Comparison } from '../../lib/compare/pipeline';
import { recordPractice } from '../../lib/engagement/practice';
import { listeningExcerpt } from '../games/listening-excerpt';
import PracticeResult, { type PracticeResultData } from '../games/PracticeResult';

const LADDER = ['opus-64', 'mp3-128', 'aac-128', 'opus-128', 'mp3-v2', 'mp3-320'];
const LABEL: Record<string, string> = { 'mp3-128': 'MP3 128 kbps', 'mp3-v2': 'MP3 VBR V2', 'mp3-320': 'MP3 320 kbps', 'aac-128': 'AAC 128 kbps', 'opus-64': 'Opus 64 kbps', 'opus-128': 'Opus 128 kbps' };
const SIDES = [1, 2] as const;
type Side = typeof SIDES[number];
type Pair = { comparison: Comparison; compressed: Side; codec: string; clipId: string; strongestAt: number | null };
type Mode = 'quick' | 'ladder';
const ROUNDS = 3;
const random = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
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
  const [clips, setClips] = useState<Clip[]>([]);
  const [mode, setMode] = useState<Mode>('quick');
  const [round, setRound] = useState(0);
  const [pair, setPair] = useState<Pair | null>(null);
  const [picked, setPicked] = useState<Side | null>(null);
  const [score, setScore] = useState(0);
  const [activePad, setActivePad] = useState<Side | null>(null);
  const [playing, setPlaying] = useState<Side | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const engine = useRef<Awaited<ReturnType<typeof getEngine>> | null>(null);
  const pending = useRef<Promise<Pair | null> | null>(null);
  /** Round 1, prepared while the start screen shows. Both modes open with the same codec, so either can use it. */
  const warm = useRef<{ pair: Promise<Pair | null>; controller: AbortController } | null>(null);
  const analysis = useRef<AnalysisClient | null>(null);
  const unsubscribe = useRef<(() => void) | null>(null);
  const controller = useRef<AbortController | null>(null);
  const total = mode === 'quick' ? ROUNDS : ROUNDS * LADDER.length;

  useEffect(() => {
    let mounted = true;
    loadManifest().then((m) => {
      if (mounted) setClips(m.clips.filter((clip) => forListening(clip) && clip.source.channels === 2));
    }).catch(() => { if (mounted) setErr('E_INTERNAL'); });
    return () => {
      mounted = false;
      controller.current?.abort();
      analysis.current?.dispose();
      unsubscribe.current?.();
      if (currentOwner() === 'spot') engine.current?.stop();
    };
  }, []);

  function warmUp() {
    const abort = new AbortController();
    controller.current = abort;
    warm.current = { pair: prepare(0, 'quick', abort.signal), controller: abort };
  }
  useEffect(() => { if (clips.length) warmUp(); }, [clips]);

  async function prepare(index: number, set: Mode, signal: AbortSignal, previous?: string): Promise<Pair | null> {
    const codec = codecAt(index, set);
    const candidates = clips.filter((clip) => clip.id !== previous)
      .map((clip) => ({ clip, order: random(2 ** 32) }))
      .sort((a, b) => a.order - b.order);
    for (const { clip } of candidates.slice(0, 6)) {
      const master = clip.variants.find((v) => v.id === 'flac');
      const lossy = clip.variants.find((v) => v.id === codec);
      if (!master || !lossy || signal.aborted) continue;
      try {
        const [ref, cand] = await Promise.all([loadVariant(clip, master), loadVariant(clip, lossy)]);
        signal.throwIfAborted();
        const comparison = await (analysis.current ??= new AnalysisClient()).compare(listeningExcerpt(ref), listeningExcerpt(cand), { signal });
        if (comparison.eligible && comparison.gain.status !== 'refused') {
          return { comparison, compressed: random(2) === 0 ? 1 : 2, codec, clipId: clip.id, strongestAt: strongestDifference(comparison) };
        }
      } catch {
        if (signal.aborted) return null;
      }
    }
    return null;
  }

  async function openRound(index: number, set: Mode, prepared?: Promise<Pair | null>) {
    setBusy(true);
    setErr(null);
    const signal = controller.current!.signal;
    try {
      // The next pair is decoded and analyzed independently of the two live playback slots.
      const [transport, next] = await Promise.all([getEngine(), prepared ?? prepare(index, set, signal)]);
      signal.throwIfAborted();
      if (!next) { setErr('E_ALIGNMENT_UNCERTAIN'); return; }
      const { comparison: c, compressed } = next;
      const audio = (float: Float32Array[]): DecodedAudio => ({
        sourceId: 'spot', sampleRate: c.sampleRate, channels: float.length,
        frames: float[0].length, float, bitsPerSample: null,
      });
      claim('spot');
      engine.current = transport;
      transport.stop();
      transport.setLoop(null);
      await transport.load(slot(compressed), audio(c.cand), c.gain.gainsDb.cand ?? 0);
      await transport.load(slot(compressed === 1 ? 2 : 1), audio(c.ref), c.gain.gainsDb.ref ?? 0);
      signal.throwIfAborted();
      unsubscribe.current?.();
      unsubscribe.current = transport.onState((s) => {
        setPlaying(s.status === 'playing' && currentOwner() === 'spot' ? (s.activeSlot === 'S2' ? 2 : 1) : null);
      });
      setPair(next);
      setRound(index);
      setPicked(null);
      const count = set === 'quick' ? ROUNDS : ROUNDS * LADDER.length;
      pending.current = index + 1 < count ? prepare(index + 1, set, signal, next.clipId) : null;
    } catch {
      if (!signal.aborted) setErr('E_DECODE_FAILED');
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
    const signal = controller.current!.signal;
    setMode(set);
    setScore(0);
    setResult(null);
    // A failed background preparation (offline for a moment, say) is retried once on the press.
    void openRound(0, set, ready?.pair.then((first) => first ?? prepare(0, set, signal)));
  }

  async function play(side: Side) {
    const transport = engine.current;
    if (!transport || busy || currentOwner() !== 'spot') return;
    setActivePad(side);
    transport.switchTo(slot(side));
    try { await transport.play(); } finally { setActivePad(null); }
  }

  /** After the answer: play the compressed version from just before the largest measured change. */
  async function hearMoment() {
    const transport = engine.current;
    if (!transport || !pair || pair.strongestAt === null || busy || currentOwner() !== 'spot') return;
    const rate = transport.diagnostics().contextRate.value ?? pair.comparison.sampleRate;
    transport.switchTo(slot(pair.compressed));
    transport.seek(Math.round(Math.max(0, pair.strongestAt - 0.6) * rate));
    await transport.play();
  }

  function pick(side: Side) {
    if (!pair || picked || busy) return;
    if (currentOwner() === 'spot') engine.current?.stop();
    setPicked(side);
    setScore(score + Number(side === pair.compressed));
  }

  function next() {
    if (busy) return;
    if (currentOwner() === 'spot') engine.current?.stop();
    if (round + 1 === total) {
      setResult(recordPractice({ game: 'spot', score, total, level: mode }));
      setPair(null);
    } else {
      const prepared = err ? undefined : pending.current ?? undefined;
      void openRound(round + 1, mode, prepared);
    }
  }

  return (
    <section class="game spot">
      {err && <p class="error" role="alert">{translate(locale, `errors.${err}`)}</p>}
      {!pair && !result && <div class="spot__start">
        <button type="button" class="btn btn--solid" disabled={!clips.length || busy} onClick={() => start('quick')}>{t('spotQuick')}</button>
        <button type="button" class="btn" disabled={!clips.length || busy} onClick={() => start('ladder')}>{t('spotLadder')}</button>
      </div>}
      {busy && <p role="status">{translate(locale, 'spot.preparing')}</p>}
      {pair && <>
        <p class="game__round" role="status">{t('round', { n: round + 1, total })}
          {mode === 'ladder' && <> · {translate(locale, 'spot.level', { n: Math.floor(round / ROUNDS) + 1, total: LADDER.length })}</>}
        </p>
        <div class="spot__pair">
          {SIDES.map((side) => <div key={side} class="spot__side">
            <button type="button" class="abx__pad spot__pad" aria-pressed={(activePad ?? playing) === side} disabled={busy} onClick={() => play(side)}>
              <b aria-hidden="true">{side}</b><span>{t('spotPlay', { n: side })}</span>
            </button>
            <button type="button" class={`btn ${picked === null ? '' : side === pair.compressed ? 'spot__answer--right' : ''}`}
              aria-disabled={picked !== null || busy} onClick={() => pick(side)}>{t('spotPick', { n: side })}</button>
          </div>)}
        </div>
        {picked && <div class="spot__fb">
          <div role="status" class="spot__reveal">
            <p><strong>{t(picked === pair.compressed ? 'spotRight' : 'spotWrong', { n: pair.compressed, codec: LABEL[pair.codec] })}</strong></p>
            {pair.comparison.residualRelDb !== null && <p class="small">{t('spotMeasured', { db: formatNumber(Math.round(pair.comparison.residualRelDb), locale) })}</p>}
            <p class="small">{pair.strongestAt === null
              ? t('spotSync')
              : t('spotSyncAt', { seconds: formatNumber(pair.strongestAt, locale, { maximumFractionDigits: 1 }) })}</p>
          </div>
          <div class="cluster">
            <button type="button" class="btn btn--solid" disabled={busy} onClick={next}>{t(round + 1 === total ? 'finish' : 'next')}</button>
            {pair.strongestAt !== null && <button type="button" class="btn" disabled={busy} onClick={hearMoment}>{t('spotMoment')}</button>}
          </div>
        </div>}
      </>}
      {result && <PracticeResult locale={locale} game="spot" score={score} total={total} result={result} onAgain={() => { setResult(null); warmUp(); }}
        next="challenge.detective" invitation={t('toDetective')} />}
    </section>
  );
}
