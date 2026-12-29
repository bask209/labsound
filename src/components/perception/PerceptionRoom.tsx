/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import { stampRoom } from '../../lib/engagement/progress';
import type { Locale } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { createStaircase, lastStep, PERCEPTION_STAIRCASES, provisionalEstimate, staircaseProgress } from '../../lib/experiments/staircase';
import StaircaseTrack from './StaircaseTrack';
import { perceptionShortcut } from './perception-keys';
import { toneSamples, lowpassNoise, withGap, sequence } from '../../lib/dsp/stimuli';
import { playOnce, playLoop, ramp, type LoopHandle } from '../../lib/state/synth';
import { stopAll, stopAllGeneration } from '../../lib/state/audio';
import { saveResult, listResults } from '../../lib/state/results';
import { useDepth, atLeast } from '../../lib/state/depth';

const FS = 48000;
const TONE_DB = -30, NOISE_DB = -32;
const coin = (): 0 | 1 => (crypto.getRandomValues(new Uint8Array(1))[0] & 1) as 0 | 1;

type Kind = keyof typeof PERCEPTION_STAIRCASES;
/** Sound lengths (ms): first sound, silence between, second sound. Must match `stimulus` below. */
const TIMING: Record<Kind, [number, number, number]> = { pitch: [300, 400, 300], gap: [400, 400, 400] };
/** How long the right/wrong mark stays before the next pair plays by itself. */
const FEEDBACK_MS = 750;
/** Only one experiment listens to the keyboard: the one started last. */
let keyOwner: Kind | null = null;

type Stage = 'sound1' | 'gap' | 'sound2' | 'answer' | 'feedback' | 'paused';
/** `step`: what the answer actually did to the level (two-down-one-up), or null when the run just ended. */
type Step = 'harder' | 'easier' | 'oneMore' | 'floor' | 'ceiling';
interface Feedback { chosen: 0 | 1; target: 0 | 1; correct: boolean; step: Step | null }
const STEP_KEY: Record<Step, string> = {
  harder: 'perception.stepHarder', easier: 'perception.stepEasier', oneMore: 'perception.stepOneMore',
  floor: 'perception.stepFloor', ceiling: 'perception.stepCeiling',
};
interface Result { threshold: number | null; trials: number; reversals: number; usable: number; needed: number; previousBest: number | null }

/** The visitor's lowest completed estimate for this task, from results already stored in this browser. */
async function bestStored(kind: Kind): Promise<number | null> {
  try {
    const rows = await listResults();
    const ths = rows.filter((r) => !r.imported && r?.kind === `perception.${kind}` && r.status === 'completed' && Number.isFinite(r.threshold) && r.threshold > 0).map((r) => r.threshold as number);
    return ths.length ? Math.min(...ths) : null;
  } catch { return null; }
}

function Experiment({ kind, locale, equipment, onRunning }: {
  kind: Kind; locale: Locale; equipment: string; onRunning: (kind: Kind, running: boolean) => void;
}) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const cfg = PERCEPTION_STAIRCASES[kind];
  const unit = kind === 'pitch' ? 'Hz' : 'ms';
  const sc = useRef<ReturnType<typeof createStaircase> | null>(null);
  const [running, setRunning] = useState(false);
  const [, setVersion] = useState(0);
  const redraw = () => setVersion((v) => v + 1);
  const [stage, setStage] = useState<Stage>('sound1');
  const [muted, setMuted] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [streak, setStreak] = useState(0);
  const target = useRef<0 | 1>(0);
  /** One answer per pair, even if two clicks or keys land before the next render. */
  const answered = useRef(true);
  /** True once the current pair has played to the end at least once (audit N4). */
  const heard = useRef(false);
  const run = useRef(0);
  const timers = useRef<number[]>([]);
  const playing = useRef<Promise<void>>(Promise.resolve());
  const pads = useRef<HTMLDivElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  const [best, setBest] = useState<number | null>(null);
  /** The finished row, kept while saving failed so the visitor can retry. */
  type Row = Parameters<typeof saveResult>[0] & Record<string, unknown>;
  const [unsaved, setUnsaved] = useState<Row | null>(null);
  const persist = (row: Row) => {
    setUnsaved(null);
    saveResult(row).then(() => bestStored(kind).then(setBest)).catch(() => setUnsaved(row));
  };
  const [result, setResult] = useState<Result | null>(null);
  const seed = useRef(1);

  const clearTimers = () => { timers.current.forEach((id) => clearTimeout(id)); timers.current = []; };
  const later = (ms: number, fn: () => void) => { timers.current.push(window.setTimeout(fn, ms)); };
  useEffect(() => { bestStored(kind).then(setBest); return () => { run.current++; clearTimers(); if (keyOwner === kind) keyOwner = null; }; }, []);

  // Keep keyboard focus with the task: on the answer pads while running, on "One more round" afterwards.
  const begun = useRef(false);
  useEffect(() => {
    if (running) { begun.current = true; pads.current?.focus({ preventScroll: true }); }
    else if (begun.current) again.current?.focus({ preventScroll: true });
  }, [running]);

  const stimulus = (which: 0 | 1, value: number) => {
    if (kind === 'pitch') {
      const a = ramp(toneSamples(1000, FS, 300), FS, 20), b = ramp(toneSamples(1000 + value, FS, 300), FS, 20);
      return which === 0 ? sequence(FS, [b, a], 400) : sequence(FS, [a, b], 400); // `which` = index of the higher tone
    }
    const n1 = ramp(lowpassNoise(FS, 400, 8000, seed.current++), FS, 5), n2 = ramp(lowpassNoise(FS, 400, 8000, seed.current++), FS, 5);
    return which === 0 ? sequence(FS, [withGap(n1, FS, value), n2], 400) : sequence(FS, [n1, withGap(n2, FS, value)], 400);
  };

  /** Play the current pair. The pads light up with each sound; answering opens once the pair has played to the end. */
  const playPair = async () => {
    const s = sc.current; if (!s || s.state.done) return;
    const id = run.current;
    await playing.current; // never overlap the tail of the previous pair
    if (id !== run.current) return;
    clearTimers();
    const [d1, isi] = TIMING[kind];
    answered.current = false;
    setStage('sound1');
    later(d1, () => setStage((st) => (st === 'sound1' ? 'gap' : st)));
    later(d1 + isi, () => setStage((st) => (st === 'gap' ? 'sound2' : st)));
    // playOnce resolves 'completed' only when the pair played to its end (audit N4).
    const p = playOnce(`perception-${kind}`, stimulus(target.current, s.state.value), FS, kind === 'pitch' ? TONE_DB : NOISE_DB)
      .catch(() => 'stopped' as const);
    playing.current = p.then(() => undefined);
    const outcome = await p;
    if (id !== run.current) return;
    clearTimers();
    // Only a pair that played to the end counts as heard. Stopped (e.g. by the site-wide Stop button): pause, no auto-play.
    if (outcome === 'completed') heard.current = true;
    if (outcome === 'muted') heard.current = false;
    if (outcome !== 'stopped') setMuted(outcome === 'muted');
    setStage(outcome === 'completed' ? 'answer' : 'paused');
  };

  const start = () => {
    run.current++; clearTimers();
    sc.current = createStaircase(cfg);
    heard.current = false;
    setMuted(false);
    keyOwner = kind;
    setResult(null); setUnsaved(null); setFeedback(null); setStreak(0);
    target.current = coin();
    onRunning(kind, true);
    setRunning(true); redraw();
    playPair();
  };

  const finish = (s: NonNullable<typeof sc.current>) => {
    const th = s.threshold();
    const coarse = cfg.initialFactor !== undefined ? (cfg.initialReversals ?? 0) : 0;
    setResult({ threshold: th, trials: s.state.trials, reversals: s.state.reversals.length, usable: Math.min(cfg.finalReversals, Math.max(0, s.state.reversals.length - coarse)), needed: cfg.finalReversals, previousBest: best });
    persist({ config: { id: crypto.randomUUID() }, kind: `perception.${kind}`, status: th ? 'completed' : 'incomplete', n: s.state.trials, correct: s.state.history.filter((h) => h.correct).length, pValue: null, threshold: th, unit, method: 'labsound.staircase.2down1up@2', equipment: equipment.slice(0, 200) });
    if (th !== null) stampRoom('exhibit.perception');
    setRunning(false);
    onRunning(kind, false);
    if (keyOwner === kind) keyOwner = null;
  };

  /** Returns true only when the answer was taken (keyboard shortcuts prevent the default action only then). */
  const answer = (a: 0 | 1): boolean => {
    const s = sc.current;
    if (!s || s.state.done || answered.current || !heard.current || !(stage === 'answer' || stage === 'paused')) return false;
    answered.current = true;
    const correct = a === target.current;
    s.respond(correct);
    clearTimers();
    const moved = lastStep(s.state);
    const step: Step | null = s.state.done ? null
      : moved !== 'same' ? moved
      : correct ? (s.state.value <= cfg.min ? 'floor' : 'oneMore')
      : 'ceiling';
    setFeedback({ chosen: a, target: target.current, correct, step });
    setStreak((n) => (correct ? n + 1 : 0));
    setStage('feedback');
    redraw();
    const id = run.current, generation = stopAllGeneration();
    later(FEEDBACK_MS, () => {
      if (id !== run.current) return;
      if (s.state.done) { finish(s); return; }
      setFeedback(null);
      target.current = coin();
      heard.current = false;
      // Stop All during the feedback ends the auto-play chain: the next pair waits for Play again.
      if (stopAllGeneration() !== generation) { answered.current = false; setStage('paused'); return; }
      playPair();
    });
    return true;
  };
  const replay = (): boolean => {
    if (!(stage === 'answer' || stage === 'paused')) return false;
    playPair();
    return true;
  };

  // Keyboard: ← / 1 first, → / 2 second, Space or R replays, scoped like the ABX trial (Astra UX review #7):
  // never from dialogs, fields or controls outside this experiment, Space never steals a focused button's
  // activation, and the default action is prevented only when the shortcut actually acted.
  const scope = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (keyOwner !== kind) return;
      const action = perceptionShortcut(e, scope.current);
      if (!action) return;
      const acted = action.kind === 'answer' ? answer(action.choice) : replay();
      if (acted) e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const fmt = (v: number) => formatNumber(+v.toPrecision(v < 10 ? 2 : 3), locale);
  const withUnit = (v: number) => `${fmt(v)} ${unit}`;
  const cents = (hz: number) => 1200 * Math.log2((1000 + hz) / 1000);
  const s = sc.current;
  const level = (v: number) => Math.max(1, 1 + Math.round(2 * Math.log2(cfg.start / v)));
  const canAnswer = heard.current && (stage === 'answer' || stage === 'paused');
  const pad = (i: 0 | 1) => {
    const lit = (i === 0 && stage === 'sound1') || (i === 1 && stage === 'sound2');
    const fb = feedback && (feedback.chosen === i ? (feedback.correct ? ' is-right' : ' is-wrong') : (!feedback.correct && feedback.target === i ? ' is-missed' : ''));
    return (
      <button type="button" class={`pc__pad${lit ? ' is-lit' : ''}${fb || ''}`} aria-label={t(i === 0 ? 'perception.first' : 'perception.second')}
        aria-keyshortcuts={i === 0 ? 'ArrowLeft 1' : 'ArrowRight 2'} aria-disabled={!canAnswer} onClick={() => answer(i)}>
        <b aria-hidden="true">{i + 1}</b>
        <span aria-hidden="true">{t(i === 0 ? 'perception.first' : 'perception.second')} <kbd>{i === 0 ? '←' : '→'}</kbd></span>
      </button>
    );
  };

  if (running && s) {
    const est = provisionalEstimate(cfg, s.state);
    const pct = Math.round(100 * staircaseProgress(cfg, s.state));
    const shown = feedback ? s.state.history[s.state.history.length - 1].value : s.state.value;
    return (
      <div class="pc__exp pc__exp--run" ref={scope}>
        <div class="pc__hud">
          <span class="pc__level">{t('perception.level', { n: level(shown) })}</span>
          <span class="pc__diff">{kind === 'pitch' ? t('perception.diffPitch', { value: fmt(shown), cents: formatFixed(cents(shown), 0, locale) }) : t('perception.diffGap', { value: fmt(shown) })}</span>
          {streak >= 2 && <span class="pc__streak" key={streak}>{t('perception.streak', { n: streak })}</span>}
        </div>
        <div class="pc__progress" role="progressbar" aria-label={t('perception.progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <span class={`pc__bar pc__bar--${Math.min(20, Math.round(pct / 5))}`} />
        </div>
        <StaircaseTrack state={s.state} next={feedback ? (s.state.done ? null : s.state.value) : s.state.value} estimate={est} start={cfg.start} unit={unit} format={fmt}
          label={t('perception.trackLabel', { n: s.state.trials, r: s.state.reversals.length, value: withUnit(s.state.value) })} estimateLabel={t('perception.trackEstimate')} />
        <p class="pc__ask">{t(kind === 'pitch' ? 'perception.askPitch' : 'perception.askGap')}</p>
        <div class="pc__pads" ref={pads} tabIndex={-1} role="group" aria-label={t(kind === 'pitch' ? 'perception.askPitch' : 'perception.askGap')}>
          {pad(0)}
          <button type="button" class="pc__again" aria-keyshortcuts="Space" disabled={!(stage === 'answer' || stage === 'paused')} onClick={replay} aria-label={t('perception.replay')}>
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" /></svg>
            <span aria-hidden="true"><kbd>{t('perception.spaceKey')}</kbd></span>
          </button>
          {pad(1)}
        </div>
        <p class="pc__fb" role="status" aria-live="polite">{feedback
          ? `${feedback.correct ? t('perception.right') : t(feedback.target === 0 ? 'perception.wasFirst' : 'perception.wasSecond')}${feedback.step ? ` ${t(STEP_KEY[feedback.step])}` : ''}`
          : stage === 'paused' ? t(muted ? 'common.mutedReplay' : 'perception.paused') : ' '}</p>
        <p class="small pc__keys">{t('perception.keysHint')}</p>
      </div>
    );
  }

  const th = result?.threshold ?? null;
  const isBest = th !== null && result!.previousBest !== null && th < result!.previousBest;
  return (
    <div class="pc__exp">
      {result ? (
        <div class="pc__result" role="status">
          {th === null ? <p>{t('perception.tooFew', { needed: result.needed })}</p> : (
            <>
              <p class="ld__big">{kind === 'pitch'
                ? t('perception.pitchResult', { value: formatFixed(th, 1, locale), cents: formatFixed(cents(th), 1, locale) })
                : t('perception.gapResult', { value: formatFixed(th, 1, locale) })}</p>
              {isBest && <p class="pc__best is-new">{t('perception.newBest')}</p>}
              {kind === 'pitch' && <p>{cents(th) < 100
                ? t('perception.pitchMeaning', { cents: formatFixed(cents(th), 1, locale), frac: formatNumber(Math.max(1, Math.round(100 / cents(th))), locale) })
                : t('perception.pitchMeaningLarge', { cents: formatFixed(cents(th), 1, locale) })}</p>}
              <p class="small">{t(kind === 'pitch' ? 'perception.pitchNorm' : 'perception.gapNorm')}</p>
            </>
          )}
          {sc.current && <StaircaseTrack state={sc.current.state} next={null} estimate={null} final={th} start={cfg.start} unit={unit} format={fmt}
            label={t('perception.trackDone', { n: result.trials, r: result.reversals })} estimateLabel={t('perception.trackFinal')} />}
          <p class="small">{t('perception.resultCounts', { trials: result.trials, reversals: result.reversals, usable: result.usable, needed: result.needed })}</p>
          <p class="small note">{t('perception.resultNote')}</p>
          {unsaved && (
            <p class="note" role="alert">{t('perception.saveFailed')}{' '}
              <button type="button" class="btn" onClick={() => persist(unsaved)}>{t('perception.saveRetry')}</button></p>
          )}
        </div>
      ) : (
        <p class="small pc__length">{t('perception.sessionLength')}</p>
      )}
      {!result && best !== null && <p class="pc__best">{t('perception.best', { value: withUnit(best) })}</p>}
      <div class="pc__go">
        <button type="button" ref={again} class="btn btn--solid" onClick={start}>{result ? t('perception.oneMore') : t('perception.start')}</button>
        {result && best !== null && <span class="small">{t('perception.beat', { value: withUnit(best) })}</span>}
      </div>
      {!result && <p class="small pc__keys">{t('perception.keysHint')}</p>}
    </div>
  );
}

function PitchPractice({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [heard, setHeard] = useState(false);
  /** Which note (0 first, 1 second) is the higher one in the current pair. Random for every new pair. */
  const [higher, setHigher] = useState<0 | 1>(() => coin());
  const [choice, setChoice] = useState<0 | 1 | null>(null);
  const [err, setErr] = useState(false);
  const [muted, setMuted] = useState(false);
  const playing = useRef(false);
  const mounted = useRef(true);
  const timer = useRef(0);
  const order = useRef<0 | 1>(higher);
  const answered = choice !== null;
  useEffect(() => () => { mounted.current = false; clearTimeout(timer.current); }, []);

  async function play() {
    if (playing.current) { stopAll(); return; }
    stopAll();
    // A pair that was answered is finished: the next press draws a fresh random order. Replays keep the same pair.
    if (answered) { order.current = coin(); setHigher(order.current); setChoice(null); setHeard(false); }
    playing.current = true;
    setErr(false);
    setStep(1);
    const hz = order.current === 0 ? [1250, 1000] : [1000, 1250];
    const tones = hz.map((f) => ramp(toneSamples(f, FS, 260), FS, 20));
    timer.current = window.setTimeout(() => setStep(2), 460);
    try {
      const result = await playOnce('perception-practice', sequence(FS, tones, 200), FS, TONE_DB);
      if (mounted.current && result !== 'stopped') {
        setHeard(result === 'completed');
        setMuted(result === 'muted');
      }
    } catch {
      if (mounted.current) setErr(true);
    } finally {
      clearTimeout(timer.current);
      playing.current = false;
      if (mounted.current) setStep(0);
    }
  }

  const answer = (i: 0 | 1) => { if (heard && !answered && !playing.current) setChoice(i); };
  const verdict = answered ? (choice === higher ? 'right' : 'wrong') : undefined;
  const hzOf = (i: 0 | 1) => formatNumber(i === higher ? 1250 : 1000, locale);
  const opts: [0 | 1, string][] = [[0, 'engRoomsB.perception.first'], [1, 'engRoomsB.perception.second']];

  return (
    <div class="panel perception-b-practice rooms-b-opener">
      <div class="predict" data-verdict={verdict}>
        <p class="predict__q">{t('engRoomsB.perception.question')}</p>
        <div class="predict__opts" role="group" aria-label={t('engRoomsB.perception.question')}>
          {opts.map(([i, key]) => (
            <button type="button" class="predict__opt" aria-pressed={choice === i} aria-disabled={!heard || answered || step !== 0}
              data-correct={answered && higher === i ? '' : undefined} onClick={() => answer(i)}>{t(key)}</button>
          ))}
        </div>
        <p class="predict__hint small" aria-live="polite">
          {answered ? t(verdict === 'right' ? 'engCore.predict.right' : 'engCore.predict.wrong')
            : muted ? t('common.mutedReplay') : heard ? t('engRoomsB.perception.answerNow') : t('engRoomsB.perception.listenFirst')}
        </p>
        {answered && <div class="predict__reveal">{t('engRoomsB.perception.reveal', { first: hzOf(0), second: hzOf(1) })}</div>}
      </div>
      <div class="rooms-b-console">
        <p class="rooms-b-cue">{t('engRoomsB.perception.practice')}</p>
        <div class="perception-b-notes" aria-hidden="true" data-revealed={answered}>
          <span data-active={step === 1}>1</span><span data-active={step === 2}>2</span>
        </div>
        <div class="rooms-b-transport">
          <button type="button" class="btn btn--solid" aria-pressed={step !== 0} onClick={play}>
            {t(step ? 'common.stop' : answered ? 'engRoomsB.perception.another' : heard ? 'engRoomsB.perception.replay' : 'engRoomsB.perception.try')}
          </button>
        </div>
        {answered && !step && <a href="#pt">{t('engRoomsB.perception.measure')}</a>}
        {err && <p class="error" role="alert">{t('errors.E_NO_AUDIO_CONTEXT')}</p>}
      </div>
    </div>
  );
}

/** One second of noise around 1 kHz (a 1.25 kHz low-pass minus a 0.8 kHz one), peak 1. Slow to compute, so it is kept. */
let maskerBand: Float32Array | null = null;
function masker(): Float32Array {
  if (maskerBand) return maskerBand;
  const hi = lowpassNoise(FS, 1100, 1250, 11, 511, false), lo = lowpassNoise(FS, 1100, 800, 11, 511, false);
  const long = hi.map((v, i) => v - lo[i]), band = long.slice(0, FS), overlap = long.length - FS;
  // What follows the last sample fades out under the start, so the loop has no seam.
  for (let i = 0; i < overlap; i++) { const x = (i / overlap) * Math.PI / 2; band[i] = long[i] * Math.sin(x) + long[FS + i] * Math.cos(x); }
  let peak = 0;
  for (const v of band) peak = Math.max(peak, Math.abs(v));
  return maskerBand = Float32Array.from(band, (v) => v / (peak || 1));
}
/** A one-second loop: the tone 17.5 dB below the masker's peak, the masker, or both. */
function maskSignal(m: 'tone' | 'both' | 'noise'): Float32Array {
  const out = new Float32Array(FS);
  if (m !== 'noise') { const tone = toneSamples(1000, FS, 1000); for (let i = 0; i < FS; i++) out[i] = 0.06 * tone[i]; }
  if (m !== 'tone') { const band = masker(); for (let i = 0; i < FS; i++) out[i] += 0.45 * band[i]; }
  return out;
}

export default function PerceptionRoom({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [depth] = useDepth();
  const [running, setRunning] = useState({ pitch: false, gap: false });
  const updateRunning = (kind: Kind, active: boolean) => setRunning((state) => ({ ...state, [kind]: active }));
  const [equipment, setEquipment] = useState('');
  const [mask, setMask] = useState<'tone' | 'both' | 'noise' | null>(null);
  const loop = useRef<LoopHandle | null>(null);
  useEffect(() => () => loop.current?.stop(), []);

  const toggleMask = async (m: 'tone' | 'both' | 'noise') => {
    if (mask === m) { loop.current?.stop(); return; }
    if (loop.current) { loop.current.update(maskSignal(m)); setMask(m); return; }
    const h = await playLoop('perception-mask', maskSignal(m), FS, -12) as LoopHandle & { onstop?: () => void };
    h.onstop = () => { loop.current = null; setMask(null); };
    loop.current = h; setMask(m);
  };
  const hf = (f: number) => { stopAll(); playOnce('perception-hf', ramp(toneSamples(f, FS, 700), FS, 30), FS, -36); };

  return (
    <div class="pc">
      <div hidden={running.pitch || running.gap}><PitchPractice locale={locale} /></div>
      <p id="experiments" class="note note--safety pc__safety">{t('perception.safety')}</p>
      <label class="field pc__equip"><span class="label">{t('perception.equipment')}</span>
        <input type="text" maxLength={200} value={equipment} placeholder={t('perception.equipmentPlaceholder')} onInput={(e) => setEquipment((e.target as HTMLInputElement).value)} /></label>
      <div class="pc__grid">
        <section class="panel" aria-labelledby="pt"><h3 id="pt">{t('perception.pitchTitle')}</h3><p>{t('perception.pitchBody')}</p><Experiment kind="pitch" locale={locale} equipment={equipment} onRunning={updateRunning} /></section>
        <section class="panel" aria-labelledby="gt"><h3 id="gt">{t('perception.gapTitle')}</h3><p>{t('perception.gapBody')}</p><Experiment kind="gap" locale={locale} equipment={equipment} onRunning={updateRunning} /></section>
      </div>
      <section class="panel" aria-labelledby="mt">
        <h3 id="mt">{t('perception.maskTitle')}</h3><p>{t('perception.maskBody')}</p>
        <div class="cluster">
          {(['tone', 'both', 'noise'] as const).map((m) => <button type="button" class="btn" aria-pressed={mask === m} onClick={() => toggleMask(m)}>{mask === m ? t('common.stop') : t(m === 'tone' ? 'perception.maskTone' : m === 'both' ? 'perception.maskBoth' : 'perception.maskNoise')}</button>)}
        </div>
      </section>
      <section class="panel" aria-labelledby="ht">
        <h3 id="ht">{t('perception.hfTitle')}</h3><p>{t('perception.hfBody')}</p>
        <div class="cluster">{[1000, 4000, 8000, 12000, 14000, 16000].map((f) => <button type="button" class="btn btn--small" onClick={() => hf(f)}>{t('perception.hfPlay', { f: `${formatNumber(f / 1000, locale)} kHz` })}</button>)}</div>
        <p class="small">{t('perception.hfNote')}</p>
      </section>
      <div class="explain">
        <p>{t('perception.explore')}</p>
        {atLeast(depth, 'understand') && <p>{t('perception.understand')}</p>}
        {atLeast(depth, 'investigate') && <p>{t('perception.investigate')}</p>}
      </div>
    </div>
  );
}
