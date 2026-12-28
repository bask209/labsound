/** @jsxImportSource preact */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import Predict from '../engage/Predict';
import { useStep } from '../games/round';
import { stampRoom } from '../../lib/engagement/progress';
import { stopAllGeneration } from '../../lib/state/audio';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import SampleCaveat from '../SampleCaveat';
import type { DecodedAudio, Locale, LoudnessReport } from '../../contracts';
import { translate, formatDb, formatNumber } from '../../lib/i18n';
import { type Clip } from '../../lib/state/library';
import { loopExcerpt } from '../../lib/playback/loop';
import ClipLoadStatus from '../ClipLoadStatus';
import { useClipLoad } from '../useClipLoad';
import { truePeakOversamplingFactor } from '../../lib/loudness/bs1770';
import { AnalysisClient } from '../../lib/worker-client';
import { binomialTail } from '../../lib/experiments/stats';
import { getEngine, claim, currentOwner } from '../../lib/state/session';
import { useDepth, atLeast } from '../../lib/state/depth';
import { setupPlot, drawSeries } from '../../lib/viz/plot2d';
import { useManifest } from '../useManifest';
import ManifestError from '../ManifestError';

const PAIRS = 6;
const MIN_PROBABILITY_PAIRS = 5;
const LOUD_DB = -0.5, QUIET_DB = -1.5, MATCH_DB = -1.0;
const OWNER = 'loudness';
const SLOTS = ['loudness-loud', 'loudness-quiet', 'loudness-match1', 'loudness-match2'] as const;
type Phase = 'intro' | 'r1' | 'r2' | 'reveal';
type Choice = 1 | 2 | 'skipped';
interface Pair { loudIs: 1 | 2; choice: Choice | null }

const coin = (): 1 | 2 => (crypto.getRandomValues(new Uint8Array(1))[0] & 1 ? 1 : 2);

/** BS.1770 K-weighting at 48 kHz (coefficients as published in ITU-R BS.1770, Annex 1). */
const K1 = { b: [1.53512485958697, -2.69169618940638, 1.19839281085285], a: [1, -1.69065929318241, 0.73248077421585] };
const K2 = { b: [1.0, -2.0, 1.0], a: [1, -1.99004745483398, 0.99007225036621] };
function biquadDb(c: { b: number[]; a: number[] }, f: number, fs: number) {
  const w = (2 * Math.PI * f) / fs;
  const re = (k: number[]) => k[0] + k[1] * Math.cos(-w) + k[2] * Math.cos(-2 * w);
  const im = (k: number[]) => k[1] * Math.sin(-w) + k[2] * Math.sin(-2 * w);
  return 10 * Math.log10((re(c.b) ** 2 + im(c.b) ** 2) / (re(c.a) ** 2 + im(c.a) ** 2));
}

export default function LoudnessRoom({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [depth] = useDepth();
  const manifest = useManifest(); const clips = manifest.clips;
  const [clipId, setClipId] = useState('piano-nocturne');
  /** The first seconds, looped, when both rounds began before the whole recording was here: they keep what they began with. */
  const [excerpt, setExcerpt] = useState<DecodedAudio | null>(null);
  const [report, setReport] = useState<LoudnessReport | null>(null);
  const [phase, setPhase] = useState<Phase>('intro');
  const [r1, setR1] = useState<Pair[]>([]);
  const [r2, setR2] = useState<Pair[]>([]);
  const [idx, setIdx] = useState(0);
  const [heardBoth, setHeardBoth] = useState(false);
  const [starting, setStarting] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const [guessReveal, setGuessReveal] = useState(false);
  const step = `${phase}:${idx}`;
  const stage = useStep(step);
  const answeredStep = useRef('');
  /** The answered pair is still fading out: its last frames must not count as hearing the next pair. */
  const fading = useRef<object | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const kCanvas = useRef<HTMLCanvasElement>(null);
  const unsub = useRef<(() => void) | null>(null);
  const player = useRef<Awaited<ReturnType<typeof getEngine>> | null>(null);
  const heard = useRef(new Set<string>());
  const source = useRef<AbortController | null>(null);

  useEffect(() => () => unsub.current?.(), []);
  const clip = clips.find((c) => c.id === clipId);
  const load = useClipLoad(clip, 2);
  const audio = load.full ?? load.prefix;
  const startLoading = starting || (!audio && !manifest.error && !load.error);
  useLayoutEffect(() => {
    if (!clip) return;
    const request = new AbortController();
    source.current = request;
    if (currentOwner() === OWNER) player.current?.stop();
    setErr(null);
    return () => request.abort();
  }, [clip]);
  // Only the whole recording is measured.
  const { full } = load;
  useEffect(() => {
    setReport(null);
    if (!full) return;
    const request = new AbortController();
    const analysis = new AnalysisClient();
    analysis.loudness(full.float, full.sampleRate, { signal: request.signal }).then((measured) => {
      if (!request.signal.aborted) setReport(measured);
    }).catch((e) => {
      if (!request.signal.aborted) setErr(e?.code ?? 'E_INTERNAL');
    }).finally(() => analysis.dispose());
    return () => { request.abort(); analysis.dispose(); };
  }, [full]);

  useEffect(() => {
    if (!kCanvas.current) return;
    const draw = () => {
      const f = setupPlot(kCanvas.current!, { min: 20, max: 20000, scale: 'log', label: t('loudness.axisF') }, { min: -24, max: 6, label: t('loudness.axisDb') });
      const xs: number[] = [], ys: number[] = [];
      for (let i = 0; i <= 400; i++) { const fr = 20 * Math.pow(1000, i / 400); xs.push(fr); ys.push(biquadDb(K1, fr, 48000) + biquadDb(K2, fr, 48000)); }
      drawSeries(f, xs, ys, f.colors.room, 2.5);
    };
    draw();
    const ro = new ResizeObserver(draw); ro.observe(kCanvas.current);
    return () => ro.disconnect();
  }, [depth, locale]);

  async function begin() {
    const signal = source.current?.signal;
    if (!audio || !signal || signal.aborted || starting) return;
    const { sampleRate, channels, frames, float } = audio;
    const heardAudio: DecodedAudio = { sourceId: OWNER, sampleRate, channels, frames, float, bitsPerSample: null };
    const short = audio === load.prefix ? heardAudio : null;
    const generation = stopAllGeneration();
    const cancelled = () => signal.aborted || stopAllGeneration() !== generation;
    setStarting(true);
    try {
      const engine = await getEngine();
      if (cancelled()) return;
      claim(OWNER);
      engine.stop();
      engine.setLoop(null);
      for (const [i, gain] of [LOUD_DB, QUIET_DB, MATCH_DB, MATCH_DB].entries()) {
        await engine.load(SLOTS[i], heardAudio, gain);
        if (cancelled() || currentOwner() !== OWNER) return;
      }
      if (short) loopExcerpt(engine, [short]);
      setExcerpt(short);
      player.current = engine;
      unsub.current?.();
      let previousSlot: string | null = null;
      let previousFrame = 0;
      unsub.current = engine.onState((s) => {
        const slot = currentOwner() === OWNER && s.status === 'playing'
          ? SLOTS.find((name) => name === s.activeSlot) ?? null : null;
        // The engine announces play immediately. An advancing worklet position
        // on the same slot confirms that this version actually rendered.
        if (!fading.current && slot && slot === previousSlot && s.positionFrames > previousFrame) {
          heard.current.add(slot);
          if (heard.current.size === 2) setHeardBoth(true);
        }
        if (!slot) setActive(null);
        previousSlot = slot;
        previousFrame = s.positionFrames;
      });
      setR1(Array.from({ length: PAIRS }, () => ({ loudIs: coin(), choice: null })));
      setR2(Array.from({ length: PAIRS }, () => ({ loudIs: coin(), choice: null })));
      answeredStep.current = '';
      setIdx(0); setPhase('r1');
    } catch (e: any) { if (!cancelled()) setErr(e?.code ?? 'E_NO_AUDIO_CONTEXT'); }
    finally { setStarting(false); }
  }
  async function play(v: 1 | 2) {
    const engine = player.current!;
    const pair = (phase === 'r1' ? r1 : r2)[idx];
    if (currentOwner() === OWNER && active === v) {
      engine.pause();
      return;
    }
    if (claim(OWNER)) { engine.stop(); engine.setLoop(null); if (excerpt) loopExcerpt(engine, [excerpt]); }
    setActive(v);
    engine.switchTo(SLOTS[phase === 'r1' ? (v === pair.loudIs ? 0 : 1) : v + 1]);
    await engine.play();
  }
  function choose(v: Choice) {
    if (answeredStep.current === step || stage.current?.hasAttribute('data-settling') || (v !== 'skipped' && !heardBoth)) return;
    answeredStep.current = step;
    if (currentOwner() === OWNER && player.current) {
      const fade = fading.current = {};
      void player.current.stopRamped().finally(() => { if (fading.current === fade) fading.current = null; });
    }
    heard.current.clear();
    setHeardBoth(false);
    const set = phase === 'r1' ? setR1 : setR2;
    const list = (phase === 'r1' ? r1 : r2).map((p, i) => (i === idx ? { ...p, choice: v } : p));
    set(list);
    if (idx + 1 < PAIRS) setIdx(idx + 1);
    else if (phase === 'r1') { setIdx(0); setPhase('r2'); }
    else {
      if ([...r1, ...list].some((pair) => pair.choice === 1 || pair.choice === 2)) stampRoom('exhibit.loudness');
      setGuessReveal(true);
      setPhase('reveal');
    }
  }

  const k1 = r1.filter((p) => p.choice === p.loudIs).length;
  const skipped1 = r1.filter((p) => p.choice === 'skipped').length;
  const skipped2 = r2.filter((p) => p.choice === 'skipped').length;
  const answered1 = PAIRS - skipped1;
  const answered2 = PAIRS - skipped2;
  const r2a = r2.filter((p) => p.choice === 1).length;
  const meters = useMemo(() => report && [
    ['loudness.integrated', formatDb(report.integratedLufs, 'LUFS', locale)], ['loudness.momentary', formatDb(report.momentaryMaxLufs, 'LUFS', locale)],
    ['loudness.shortTerm', formatDb(report.shortTermMaxLufs, 'LUFS', locale)], ['loudness.lra', formatDb(report.loudnessRangeLu, 'LU', locale, 1, false)],
    ['loudness.samplePeak', formatDb(report.samplePeakDbfs, 'dBFS', locale)], ['loudness.truePeak', formatDb(report.truePeakDbtp, 'dBTP', locale)],
    ['loudness.rms', formatDb(report.rmsDbfs, 'dBFS', locale)], ['loudness.crest', formatDb(report.crestFactorDb, 'dB', locale, 1, false)],
  ], [report, locale]);

  const pairMap = (completed: number, started: boolean) => (
    <div class="loudness-b-pairs" aria-hidden="true">
      {Array.from({ length: 2 }, (_, round) => (
        <div key={round}>{Array.from({ length: PAIRS }, (_, i) => {
          const step = round * PAIRS + i;
          return <span key={i} data-slot={i + 1} data-completed={step < completed} data-current={started && step === completed} />;
        })}</div>
      ))}
    </div>
  );

  return (
    <div class="ld">
      <section class="ld__exp panel" ref={stage}>
        <div hidden={phase === 'r1' || phase === 'r2'} class="loudness-b-framing">
          <div class="rooms-b-opener">
            <Predict locale={locale} question={t('engRoomsB.loudness.question')} options={[
              { id: 'louder', label: t('engRoomsB.loudness.louder') },
              { id: 'quieter', label: t('engRoomsB.loudness.quieter') },
              { id: 'neither', label: t('engRoomsB.loudness.neither') },
            ]} correct={answered1 > 0 ? (k1 * 2 > answered1 ? 'louder' : k1 * 2 < answered1 ? 'quieter' : 'neither') : undefined} revealed={guessReveal && answered1 > 0}>
              {t('engRoomsB.loudness.summary', { k: k1, n: answered1, db: formatNumber(LOUD_DB - QUIET_DB, locale) })}
            </Predict>
            {phase === 'intro' && <div class="rooms-b-console">
              <p class="rooms-b-cue">{t('engRoomsB.loudness.rounds')}</p>
              {pairMap(0, false)}
              <div class="rooms-b-transport">
                <button type="button" class="btn btn--solid" disabled={!audio || starting}
                  onClick={begin}>{startLoading ? t('common.loading') : t('loudness.start')}</button>
              </div>
              <ClipLoadStatus locale={locale} load={load} />
              <p class="small note note--safety">{t('safety.short')}</p>
            </div>}
          </div>
        </div>
        {phase === 'intro' && (
          <div class="ld__intro">
            <p class="ld__map rooms-b-explanation">{t('loudness.pageMap')}</p>
            <div class="field"><label for="ld-clip">{t('samples.choose')}</label>
              <select id="ld-clip" value={clipId} onChange={(e) => setClipId((e.target as HTMLSelectElement).value)}><ClipOptions clips={clips} locale={locale} /></select></div>
            <SampleCaveat clip={clip} locale={locale} />
            <ClipCredit clip={clip} locale={locale} />
          </div>
        )}
        {(phase === 'r1' || phase === 'r2') && (
          <div class="ld__trial" data-step-view="">
            <h3 tabIndex={-1} data-step="" aria-describedby="ld-pair-status">{phase === 'r1' ? t('loudness.round1') : t('loudness.round2')}</h3>
            <p class="small" id="ld-pair-status">{t('loudness.trialOf', { n: idx + 1, total: PAIRS })} · {t('loudness.noHint')}</p>
            {excerpt && <p class="small">{t('engRoomsB.loudness.excerpt', { s: formatNumber(2, locale) })}</p>}
            {pairMap((phase === 'r2' ? PAIRS : 0) + idx, true)}
            <p id="ld-preference-status" class="small">{t(heardBoth ? 'loudness.canPrefer' : 'loudness.listenBoth')}</p>
            <div class="ld__pair">
              {([1, 2] as const).map((v) => (
                <div class="ld__ver">
                  <button type="button" class="abx__pad" aria-describedby="ld-preference-status"
                    aria-pressed={active === v} onClick={() => play(v)}><b>{v}</b><span>{t(active === v ? 'loudness.warStop' : `loudness.play${v}`)}</span></button>
                  <button type="button" class="btn btn--solid" aria-describedby="ld-preference-status" disabled={!heardBoth} onClick={() => choose(v)}>{t(`loudness.prefer${v}`)}</button>
                </div>
              ))}
            </div>
            <button type="button" class="btn" onClick={() => choose('skipped')}>{t('loudness.skip')}</button>
          </div>
        )}
        {phase === 'reveal' && (
          <div class="ld__reveal">
            <h3 tabIndex={-1} data-step="">{t('loudness.revealTitle')}</h3>
            <p class="ld__big">{t('loudness.reveal1', { db: formatNumber(LOUD_DB - QUIET_DB, locale), k: k1, n: answered1, skipped: skipped1 })}</p>
            <p class="small">{answered1 >= MIN_PROBABILITY_PAIRS
              ? t('loudness.pValue', { k: k1, n: answered1, p: formatNumber(binomialTail(k1, answered1), locale, { maximumSignificantDigits: 3 }) })
              : t('loudness.minimumPairs', { n: MIN_PROBABILITY_PAIRS })}</p>
            <p>{t('loudness.reveal2', { a: r2a, b: answered2 - r2a, n: answered2, skipped: skipped2 })}</p>
            <p class="note">{t('loudness.revealExplain')}</p>
            <button type="button" class="btn" onClick={() => { setGuessReveal(false); setPhase('intro'); }}>{t('loudness.restart')}</button>
          </div>
        )}
        <ManifestError locale={locale} load={manifest} />
        {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
      </section>

      <section class="panel" data-depth-min="understand">
        <h3>{t('loudness.metersTitle')}</h3>
        {meters ? <dl class="readouts ld__meters">{meters.map(([k, v]) => <div key={k}><dt>{t(k)}</dt><dd>{v}</dd></div>)}</dl> : <p>{t(load.error ? `errors.${load.error}` : 'common.loading')}</p>}
        <p class="small">{clip && t(`samples.${clip.id}`)} · FLAC · <span class="evidence" data-e="measured">{t('common.measured')}</span></p>
      </section>

      <div class="explain">
        <p>{t('loudness.explore')}</p>
        {atLeast(depth, 'understand') && <p>{t('loudness.understand')}</p>}
        {atLeast(depth, 'investigate') && <p>{t('loudness.investigate')}{audio && ` ${t('loudness.peakOversampling', { factor: truePeakOversamplingFactor(audio.sampleRate) })}`}</p>}
      </div>
      {atLeast(depth, 'understand') && (
        <figure class="panel">
          <h3>{t('loudness.kTitle')}</h3>
          <canvas ref={kCanvas} class="ff__plot" role="img" aria-label={t('loudness.kCaption')} />
          <figcaption class="ff__caption">{t('loudness.kCaption')}</figcaption>
        </figure>
      )}
    </div>
  );
}
