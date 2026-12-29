/** @jsxImportSource preact */
/**
 * Casual listening games (spec 08): instant feedback, playful, never formal evidence.
 * All randomness from crypto.getRandomValues; all audio at fixed, low digital levels.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, formatNumber } from '../../lib/i18n';
import { loadVariant, type Clip, forListening } from '../../lib/state/library';
import type { Comparison } from '../../lib/compare/pipeline';
import { AnalysisClient } from '../../lib/worker-client';
import { recordPractice } from '../../lib/engagement/practice';
import { CONNECTION, failureCode } from './failure';
import { listeningExcerpt } from './listening-excerpt';
import PracticeResult, { type PracticeResultData } from './PracticeResult';
import { freshClips, rnd, shuffle } from './random';
import Reveal from './Reveal';
import { markOf, Pips, RoundError, useClips, usePads, useStep, Verdict, type Mark } from './round';
import { differencePicture, type RevealPicture } from '../../lib/games/reveal';
import { toneSamples } from '../../lib/dsp/stimuli';
import { playOnce, ramp } from '../../lib/state/synth';
import { getAudioContext, mutedPresentation, onVolumePreference, registerSound, stopAll, stopAllGeneration, unregisterSound, volumePreference } from '../../lib/state/audio';

const FS = 48000;
const ROUNDS = 5;
const T = (locale: Locale) => (k: string, p?: Record<string, string | number>) => translate(locale, k, p);

/* ---------------- Guess the codec ---------------- */
const CODECS = ['mp3-128', 'mp3-320', 'aac-128', 'opus-64', 'opus-128', 'vorbis-q3'];
const CODEC_LABEL: Record<string, string> = { 'mp3-128': 'MP3 128 kbps', 'mp3-320': 'MP3 320 kbps', 'aac-128': 'AAC 128 kbps', 'opus-64': 'Opus 64 kbps', 'opus-128': 'Opus 128 kbps', 'vorbis-q3': 'Vorbis q3' };

/** How close to the master each one usually sounds: wrong options come from the other two tiers, so none is a near twin of the answer. */
const TIER: Record<string, number> = { 'mp3-128': 0, 'opus-64': 0, 'aac-128': 1, 'vorbis-q3': 1, 'mp3-320': 2, 'opus-128': 2 };
export function codecOptions(answer: string): string[] {
  const others = [0, 1, 2].filter((tier) => tier !== TIER[answer]).map((tier) => {
    const tierMembers = CODECS.filter((codec) => TIER[codec] === tier);
    return tierMembers[rnd(tierMembers.length)];
  });
  return shuffle([answer, ...others]);
}

const usable = (clip: Clip) => forListening(clip) && clip.source.channels === 2;

export function GuessCodec({ locale }: { locale: Locale }) {
  const t = T(locale);
  const { clips, failed, load } = useClips(usable);
  const pads = usePads('guess-codec');
  const [round, setRound] = useState<{ clip: Clip; answer: string; options: string[]; difference: number | null; picture: RevealPicture | null } | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState({ k: 0, n: 0 });
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const client = useRef<AnalysisClient | null>(null);
  const previous = useRef('');
  const stage = useStep(result ? 'done' : err ? 'failed' : round ? `${score.n} ${picked ? 'feedback' : 'round'}` : 'start');
  useEffect(() => () => client.current?.dispose(), []);

  async function next() {
    if (busy) return;
    setBusy(true);
    try {
      let answer = '';
      let c: Comparison | null = null, clip: Clip | null = null;
      const analysis = client.current ??= new AnalysisClient();
      // A format this browser cannot decode is skipped, not offered again and again.
      for (answer of shuffle([...CODECS]).slice(0, 3)) {
        let undecodable = 0;
        for (const candidate of shuffle(freshClips(clips, previous.current)).slice(0, 6)) {
          const master = candidate.variants.find((v) => v.id === 'flac');
          const mystery = candidate.variants.find((v) => v.id === answer);
          if (!master || !mystery) continue;
          try {
            const [a, b] = await Promise.all([loadVariant(candidate, master), loadVariant(candidate, mystery)]);
            const cc = await analysis.compare(listeningExcerpt(a), listeningExcerpt(b));
            if (cc.eligible && cc.gain.status !== 'refused') { c = cc; clip = candidate; break; }
          } catch (error) {
            if (failureCode(error) === CONNECTION) throw error;
            if (++undecodable === 2) break;
          }
        }
        if (c) break;
      }
      if (!c || !clip) throw { code: 'E_ALIGNMENT_UNCERTAIN' };
      const options = codecOptions(answer);
      const { ref, cand, sampleRate, gain, residual, residualRelDb } = c;
      const mk = (ch: Float32Array[]): DecodedAudio => ({ sourceId: 'g', sampleRate, channels: ch.length, frames: ch[0].length, float: ch, bitsPerSample: null });
      await pads.load([
        { slot: 'M', audio: mk(ref), gainDb: gain.gainsDb.ref ?? 0 },
        { slot: 'Q', audio: mk(cand), gainDb: gain.gainsDb.cand ?? 0 },
        ...residual ? [{ slot: 'D', audio: mk(residual), gainDb: 0 }] : [],
      ], 'M');
      previous.current = clip.id;
      setRound({ clip, answer, options, difference: residualRelDb, picture: residual && differencePicture(ref, residual, sampleRate) });
      setPicked(null);
      setErr(null);
    } catch (e) { setErr(failureCode(e)); } finally { setBusy(false); }
  }

  function choose(option: string) {
    if (picked || !round || busy || !pads.canAnswer()) return;
    setPicked(option);
    setMarks([...marks, markOf(option === round.answer)]);
    setScore({ k: score.k + Number(option === round.answer), n: score.n + 1 });
    pads.stop();
  }

  function advance() {
    if (busy) return;
    pads.stop();
    if (score.n < ROUNDS) void next();
    else setResult(recordPractice({ game: 'codec', score: score.k, total: ROUNDS }));
  }

  const pad = (slot: 'M' | 'Q', letter: string, text: string) =>
    <button type="button" class={`abx__pad${slot === 'Q' ? ' abx__pad--x' : ''}`} aria-pressed={pads.playing === slot} disabled={busy} onClick={() => pads.play(slot)}><b aria-hidden="true">{letter}</b><span>{text}</span></button>;

  return (
    <section class="game" data-game="codec" ref={stage}>
      {failed && <RoundError locale={locale} code={failed} start onRetry={load} />}
      {!round && !result && !err && !failed && <p class="small">{t('games.codecChance')}</p>}
      {result ? <PracticeResult locale={locale} game="codec" score={score.k} total={ROUNDS} result={result} marks={marks}
        meaning={t('engGames.meaningChance', { n: formatNumber(ROUNDS / 3, locale, { maximumFractionDigits: 1 }), total: ROUNDS })}
        onAgain={() => { setRound(null); setPicked(null); setResult(null); setMarks([]); setScore({ k: 0, n: 0 }); void next(); }} />
        : err ? <RoundError locale={locale} code={err} busy={busy} onRetry={next} />
        : !round ? !failed && <button type="button" class="btn btn--solid" data-step disabled={!clips.length} aria-disabled={busy} onClick={next}>{busy ? t('common.loading') : t('games.start')}</button> : (
        <>
          <h2 class="game__round" data-step={picked ? undefined : 'round'} tabIndex={-1}>{t('engGames.round', { n: score.n + Number(!picked), total: ROUNDS })}</h2>
          <Pips locale={locale} marks={marks} total={ROUNDS} />
          <p class="game__clip">{t(`samples.${round.clip.id}`)}</p>
          <div class="game__pads">
            {pad('M', 'M', t('games.codecPlayMaster'))}
            {pad('Q', '?', t('games.codecPlayMystery'))}
          </div>
          {pads.muted && <p role="status">{t('common.mutedReplay')}</p>}
          <p class="abx__prompt">{t('games.codecQuestion')}</p>
          <div class="game__options" role="group" aria-label={t('games.codecQuestion')}>
            {round.options.map((o) => {
              const mark = !picked ? '' : o === round.answer ? 'is-right' : o === picked ? 'is-wrong' : '';
              return <button key={o} type="button" class={`btn ${mark}`} disabled={!!picked || busy || pads.muted} onClick={() => choose(o)}>{mark && <span aria-hidden="true">{mark === 'is-right' ? '✓' : '✗'}</span>}{CODEC_LABEL[o]}</button>;
            })}
          </div>
          {picked && (
            <div class="game__fb" data-step-view="">
              <Verdict ok={picked === round.answer} role="status" data-step>{picked === round.answer ? t('games.codecRight', { codec: CODEC_LABEL[round.answer] }) : t('games.codecWrong', { codec: CODEC_LABEL[round.answer], choice: CODEC_LABEL[picked] })}</Verdict>
              {round.picture && round.difference !== null && <Reveal picture={round.picture} label={t('engGames.mapLabel', { db: formatNumber(Math.round(round.difference), locale) })}>{t('engGames.map')} {t('engGames.mapNote')}</Reveal>}
              <div class="cluster">
                <button type="button" class="btn btn--solid" onClick={advance} aria-disabled={busy}>
                  {busy ? t('common.loading') : t(score.n === ROUNDS ? 'engGames.finish' : 'engGames.next')}
                </button>
                {round.picture && <button type="button" class="btn" aria-pressed={pads.playing === 'D'} disabled={busy} onClick={() => pads.play('D', true)}>{t('engGames.hearDifference')}</button>}
              </div>
              {round.difference !== null && <p class="small">{t('engGames.spotMeasured', { db: formatNumber(Math.round(round.difference), locale) })}</p>}
              <p class="small">{t(`engGames.codecCue.${round.answer}`)}</p>
            </div>
          )}
        </>
      )}
      <p class="small note">{t('games.casual')} {t('games.safety')}</p>
    </section>
  );
}

/* ---------------- Frequency hunter ---------------- */
const PITCH_MIN = 200;
const PITCH_MAX = 6000;
const PITCH_RATIO = PITCH_MAX / PITCH_MIN;
const COARSE_CENTS = 25, FINE_CENTS = 5;
const LEVELS = ['easy', 'normal', 'hard'] as const;
type Level = typeof LEVELS[number];
const PITCH_TOLERANCE: Record<Level, number> = { easy: 100, normal: 50, hard: 20 };
const MELODY_LENGTH: Record<Level, (round: number) => number> = {
  easy: (round) => 2 + Math.floor((round - 1) / 2),
  normal: (round) => 2 + round,
  hard: (round) => 3 + round,
};

function LevelPicker({ locale, game, level, explanation, onChange }: {
  locale: Locale;
  game: string;
  level: Level;
  explanation: string;
  onChange: (level: Level) => void;
}) {
  const t = T(locale);
  return <fieldset class="game__level-picker" aria-describedby={`${game}-level-rule`}>
    <legend>{t('engGames.difficulty')}</legend>
    <div class="game__levels">
      {LEVELS.map((option) => <label key={option}>
        <input class="visually-hidden" type="radio" name={`${game}-level`} checked={level === option} onChange={() => onChange(option)} />
        <span>{t(`engGames.${option}`)}</span>
      </label>)}
    </div>
    <p class="small note" id={`${game}-level-rule`}>{explanation}</p>
  </fieldset>;
}
const tone = (f: number, duration = 800) => ramp(toneSamples(f, FS, duration), FS, 25);

function phrase(notes: Float32Array[], gapMs: number): Float32Array {
  const gap = Math.round(FS * gapMs / 1000);
  const samples = new Float32Array(notes.reduce((length, note) => length + note.length, 0) + gap * (notes.length - 1));
  let offset = 0;
  for (const note of notes) {
    samples.set(note, offset);
    offset += note.length + gap;
  }
  return samples;
}

export function PitchHunter({ locale }: { locale: Locale }) {
  const t = T(locale);
  const [target, setTarget] = useState<number | null>(null);
  const [level, setLevel] = useState<Level>('normal');
  const tolerance = PITCH_TOLERANCE[level];
  const [mine, setMine] = useState(1000);
  const [done, setDone] = useState(false);
  const [history, setHistory] = useState<number[]>([]);
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const playback = useRef(0);
  const presenting = useRef<string | null>(null);
  const blocked = useRef(new Set<string>());
  const [muted, setMuted] = useState(false);
  useEffect(() => onVolumePreference(() => {
    if (volumePreference().muted && presenting.current) {
      blocked.current.add(presenting.current);
      setMuted(true);
    }
  }), []);
  function updateMute(id: string, mute: boolean) {
    if (mute) blocked.current.add(id);
    else blocked.current.delete(id);
    setMuted(blocked.current.size > 0);
  }
  const stage = useStep(result ? 'done' : target ? `${history.length} ${done ? 'feedback' : 'round'}` : 'start');
  function hear(id: string, samples: Float32Array) {
    stopAll();
    const request = ++playback.current;
    setPlaying(id);
    presenting.current = id;
    if (volumePreference().muted) updateMute(id, true);
    void playOnce('pitch', samples, FS, -30).catch(() => 'stopped' as const).then((outcome) => {
      if (request !== playback.current) return;
      presenting.current = null;
      setPlaying(null);
      if (outcome !== 'stopped') updateMute(id, outcome === 'muted');
    });
  }
  const start = () => { blocked.current.clear(); setMuted(false); const f = Math.round(PITCH_MIN * Math.pow(2, (rnd(3600) / 3600) * Math.log2(PITCH_RATIO))); setTarget(f); setMine(1000); setDone(false); };
  const cents = target ? 1200 * Math.log2(mine / target) : 0;
  const lock = () => { if (done || blocked.current.size) return; stopAll(); setDone(true); setHistory((h) => [...h, Math.abs(cents)]); };
  // slider in log-frequency so equal moves are equal musical steps
  const toPos = (f: number) => Math.log2(f / PITCH_MIN) / Math.log2(PITCH_RATIO);
  const fromPos = (p: number) => Math.round(PITCH_MIN * Math.pow(PITCH_RATIO, p) * 10) / 10;
  function nudge(cents: number) {
    const f = Math.min(PITCH_MAX, Math.max(PITCH_MIN, Math.round(mine * 2 ** (cents / 1200) * 10) / 10));
    setMine(f);
    hear('mine', tone(f));
  }
  function onKey(event: KeyboardEvent) {
    const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (!way || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    nudge(way * (event.shiftKey ? FINE_CENTS : COARSE_CENTS));
  }
  const hz = (f: number) => `${formatNumber(f, locale)} Hz`;
  const error = Math.abs(cents);
  const withinTolerance = error <= tolerance;
  const nearMiss = !withinTolerance && error - tolerance < 0.5;
  const atDisplayedLimit = nearMiss && Math.round(error * 100) === tolerance * 100;
  const signedCents = `${atDisplayedLimit ? (cents < 0 ? '<' : '>') : ''}${formatNumber(cents, locale, {
    signDisplay: 'exceptZero', maximumFractionDigits: nearMiss ? 2 : 0,
  })}`;
  const marks = history.map((error) => markOf(error <= tolerance));
  const score = marks.filter((mark) => mark === 'hit').length;
  const median = [...history].sort((a, b) => a - b)[Math.floor(history.length / 2)];
  const previousRounds = done ? history.slice(0, -1) : history;
  function advance() {
    stopAll();
    if (history.length < ROUNDS) start();
    else setResult(recordPractice({ game: 'pitch', score, total: ROUNDS, level }));
  }
  const scale = <div id="pitch-range" class="pitch__scale"><span>{hz(PITCH_MIN)}</span><span>{hz(PITCH_MAX)}</span></div>;
  return (
    <section class="game" data-game="pitch" ref={stage}>
      {result ? <PracticeResult locale={locale} game="pitch" score={score} total={ROUNDS} result={result} marks={marks}
        meaning={t('engGames.meaningPitch')}
        onAgain={() => { setTarget(null); setResult(null); setHistory([]); }}>
        <p>{t('engGames.pitchMedian', { cents: formatNumber(Math.round(median), locale) })}</p>
      </PracticeResult> : !target ? <>
        <LevelPicker locale={locale} game="pitch" level={level} onChange={setLevel}
          explanation={t('engGames.pitchRule', { cents: tolerance })} />
        <button type="button" class="btn btn--solid" data-step onClick={start}>{t('games.start')}</button>
      </> : (
        <>
          <h2 class="game__round" data-step={done ? undefined : 'round'} tabIndex={-1}>{t('engGames.round', { n: history.length + Number(!done), total: ROUNDS })}</h2>
          <Pips locale={locale} marks={marks} total={ROUNDS} />
          <div class="cluster">
            <button type="button" class="btn btn--solid" aria-pressed={playing === 'target'} onClick={() => hear('target', tone(target))}>{t('games.pitchHidden')}</button>
            <button type="button" class="btn" aria-pressed={playing === 'mine'} onClick={() => hear('mine', tone(mine))}>{t('games.pitchMine')}</button>
          </div>
          {muted && <p role="status">{t('common.mutedReplay')}</p>}
          {!done ? (
            <>
              <div class="field game__slider">
                <label for="pitch-guess">{t('games.pitchGuess')}</label>
                <span class="pitch__frequency" aria-hidden="true">{hz(mine)}</span>
                <div class="pitch__tune">
                  <button type="button" class="btn" aria-label={t('engGames.pitchLower', { cents: COARSE_CENTS })} onClick={() => nudge(-COARSE_CENTS)}><span aria-hidden="true">−</span></button>
                  <input id="pitch-guess" type="range" min={0} max={1} step={0.0005} value={toPos(mine)} aria-valuetext={hz(mine)} aria-describedby="pitch-range pitch-keys"
                    onKeyDown={onKey} onInput={(e) => setMine(fromPos(+e.currentTarget.value))} onChange={(e) => hear('mine', tone(fromPos(+e.currentTarget.value)))} />
                  <button type="button" class="btn" aria-label={t('engGames.pitchHigher', { cents: COARSE_CENTS })} onClick={() => nudge(COARSE_CENTS)}><span aria-hidden="true">+</span></button>
                </div>
                {scale}
                <p class="small note pitch__keys" id="pitch-keys">{t('engGames.pitchKeys', { cents: COARSE_CENTS, fine: FINE_CENTS })}</p>
              </div>
              <button type="button" class="btn btn--lemon" disabled={muted} onClick={lock}>{t('games.pitchLock')}</button>
            </>
          ) : (
            <div class="game__fb pitch__result" data-step-view="">
              <p role="status" data-step tabIndex={-1}>{t('games.pitchResult', { target: formatNumber(target, locale), mine: formatNumber(mine, locale), cents: signedCents })}</p>
              <div class="pitch__comparison" aria-hidden="true">
                <p class="pitch__gap"><strong>{t('games.pitchGap', { cents: signedCents })}</strong><span>{Math.abs(cents) <= 50 ? t('engGames.keysClose') : t(cents > 0 ? 'engGames.keysHigh' : 'engGames.keysLow', { count: Math.max(1, Math.round(Math.abs(cents) / 100)) })}</span></p>
                <div>
                  <div class="pitch__strip" ref={(el) => {
                    el?.style.setProperty('--pitch-target', `${100 * toPos(target)}%`);
                    el?.style.setProperty('--pitch-guess', `${100 * toPos(mine)}%`);
                  }}>
                    <span class="pitch__distance" />
                    <span class="pitch__marker pitch__marker--target" />
                    <span class="pitch__marker pitch__marker--guess" />
                  </div>
                  {scale}
                </div>
                <dl class="pitch__legend">
                  <div><dt class="pitch__target">{t('games.pitchTarget')}</dt><dd>{hz(target)}</dd></div>
                  <div><dt class="pitch__guess">{t('games.pitchGuess')}</dt><dd>{hz(mine)}</dd></div>
                </dl>
              </div>
              <div class="pitch__explanation"><Verdict ok={withinTolerance}>{t(withinTolerance ? 'engGames.pitchMatch' : 'engGames.pitchMiss', { cents: tolerance })}</Verdict></div>
              <div class="cluster">
                <button type="button" class="btn" aria-pressed={playing === 'compare'} onClick={() => hear('compare', phrase([tone(target), tone(mine)], 180))}>{t('engGames.pitchReplay')}</button>
                <button type="button" class="btn btn--solid" onClick={advance}>{t(history.length === ROUNDS ? 'engGames.finish' : 'engGames.next')}</button>
              </div>
            </div>
          )}
          {previousRounds.length > 0 && <p class="small pitch__history">{t('games.pitchHistory')} {previousRounds.map((c) => `${formatNumber(Math.round(c), locale)} ¢`).join(' · ')}</p>}
        </>
      )}
      <p class="small note">{t('games.casual')} {t('games.safety')}</p>
    </section>
  );
}

/* ---------------- Audio memory ---------------- */
const NOTES = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25]; // C4 D4 E4 G4 A4 C5 (pentatonic-friendly)
const NOTE_COLORS = ['#FFE14D', '#FF3D8B', '#14E0B0', '#FF7A1A', '#38A8FF', '#C9B6FF'];
const NOTE_MS = 270;
const GAP_MS = 100;
const MEMORY_ROUNDS = 5;
const AUTOPLAY_MS = 700;

export function AudioMemory({ locale }: { locale: Locale }) {
  const t = T(locale);
  const [level, setLevel] = useState<Level>('normal');
  const length = MELODY_LENGTH[level];
  const [seq, setSeq] = useState<number[]>([]);
  const [taps, setTaps] = useState<number[]>([]);
  const [phase, setPhase] = useState<'idle' | 'ready' | 'listen' | 'input' | 'feedback'>('idle');
  const [lit, setLit] = useState<number | null>(null);
  const [litStep, setLitStep] = useState<number | null>(null);
  const [replay, setReplay] = useState<'target' | 'mine' | null>(null);
  const [round, setRound] = useState(1);
  const [score, setScore] = useState(0);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const request = useRef(0);
  const pending = useRef<(() => void) | null>(null);
  const [muted, setMuted] = useState(false);
  useEffect(() => () => {
    request.current++;
    pending.current?.();
  }, []);
  // Listening flows into the player's turn, so focus and the pads stay where they are.
  const stage = useStep(result ? 'done' : `${round} ${phase === 'input' ? 'listen' : phase}`);

  const firstMiss = taps.findIndex((note, i) => seq[i] !== note);
  const newSequence = (n: number) => Array.from({ length: length(n) }, () => rnd(NOTES.length));

  async function playSequence(notes: number[], which: 'target' | 'mine', cue = false) {
    stopAll();
    const generation = stopAllGeneration();
    const id = ++request.current;
    const wasMuted = mutedPresentation();
    if (cue) { setPhase('listen'); setTaps([]); }
    else setReplay(which);
    const timers: ReturnType<typeof setTimeout>[] = [];
    let heard = false;
    try {
      await getAudioContext();
      if (request.current !== id || generation !== stopAllGeneration()) return;
      const sounds = notes.map((i) => tone(NOTES[i], NOTE_MS));
      const highlight = (index: number | null) => {
        if (cue) setLit(index === null ? null : notes[index]);
        else setLitStep(index);
      };
      highlight(0);
      for (let index = 0; index < notes.length; index++) {
        if (index > 0) timers.push(setTimeout(() => highlight(index), index * (NOTE_MS + GAP_MS)));
        timers.push(setTimeout(() => highlight(null), index * (NOTE_MS + GAP_MS) + NOTE_MS));
      }
      const outcome = await playOnce('memory-passage', phrase(sounds, GAP_MS), FS, -28);
      heard = outcome === 'completed' && !wasMuted();
      if (request.current === id && (wasMuted() || outcome !== 'stopped')) setMuted(wasMuted() || outcome === 'muted');
    } catch {
      heard = false;
    } finally {
      timers.forEach(clearTimeout);
      if (request.current === id) {
        setLit(null);
        setReplay(null);
        setLitStep(null);
        if (cue) setPhase(heard ? 'input' : 'ready');
      }
    }
  }

  function start() {
    const notes = newSequence(1);
    setSeq(notes);
    void playSequence(notes, 'target', true);
  }

  function tap(i: number) {
    if (phase !== 'input') return;
    const entered = [...taps, i];
    setTaps(entered);
    stopAll();
    const id = ++request.current;
    setLit(i);
    void playOnce('memory-note', tone(NOTES[i], 180), FS, -28).catch(() => 'stopped').finally(() => {
      if (request.current === id) setLit(null);
    });
    // A round ends at the first wrong note, or when the whole melody is back.
    const wrong = seq[entered.length - 1] !== i;
    if (wrong || entered.length === seq.length) {
      setScore(score + Number(!wrong && entered.length === seq.length));
      setMarks([...marks, markOf(!wrong)]);
      setPhase('feedback');
    }
  }

  function advance() {
    stopAll();
    if (round === MEMORY_ROUNDS) {
      setResult(recordPractice({ game: 'memory', score, total: MEMORY_ROUNDS, level }));
    } else {
      const notes = newSequence(round + 1);
      setRound(round + 1);
      setSeq(notes);
      setTaps([]);
      setPhase('listen');
      // Next was a press, so sound is allowed: the melody follows by itself, unless Stop all is pressed first.
      const id = ++request.current;
      const cancel = () => {
        clearTimeout(timer);
        unregisterSound('memory-pending', cancel);
        pending.current = null;
        if (request.current === id) { request.current++; setPhase('ready'); }
      };
      const timer = setTimeout(() => {
        unregisterSound('memory-pending', cancel);
        pending.current = null;
        if (request.current === id) void playSequence(notes, 'target', true);
      }, AUTOPLAY_MS);
      registerSound('memory-pending', pending.current = cancel, { pending: true });
    }
  }

  function reset() {
    setScore(0);
    setMarks([]);
    setRound(1);
    setResult(null);
    setMuted(false);
    setPhase('idle');
  }

  const row = (notes: number[], which: 'target' | 'mine') => <div class="memory__strip">
    <strong>{t(which === 'target' ? 'engGames.memoryTarget' : 'engGames.memoryMine')}</strong>
    <ol class="memory__steps">
      {notes.map((note, i) => <li key={i} class={i === firstMiss ? 'memory__step--miss' : ''}
        data-playing={replay === which && litStep === i ? '' : undefined}>{note + 1}</li>)}
    </ol>
  </div>;

  return (
    <section class="game" data-game="memory" ref={stage}>
      {result ? <PracticeResult locale={locale} game="memory" score={score} total={MEMORY_ROUNDS} result={result} marks={marks}
        meaning={t('engGames.meaningMemory')} onAgain={reset} /> : <>
        <h2 class="game__round" data-step={phase === 'idle' || phase === 'feedback' ? undefined : 'round'} tabIndex={-1}>{t('engGames.round', { n: round, total: MEMORY_ROUNDS })}</h2>
        {phase !== 'idle' && <Pips locale={locale} marks={marks} total={MEMORY_ROUNDS} />}
        {phase === 'idle' && <>
          <LevelPicker locale={locale} game="memory" level={level} onChange={setLevel}
            explanation={t('engGames.memoryRule', { min: length(1), max: length(MEMORY_ROUNDS) })} />
          <button type="button" class="btn btn--solid" data-step onClick={start}>{t('games.start')}</button>
        </>}
        {(phase === 'ready' || phase === 'listen' || phase === 'input') && <div class="memory__cue">
          {phase === 'ready' && <button type="button" class="btn btn--solid" onClick={() => playSequence(seq, 'target', true)}>{t('games.memoryListen')}</button>}
          {phase === 'listen' && <p role="status">{t('engGames.memoryListening')}</p>}
          {phase === 'input' && <p role="status">{t('games.memoryYourTurn')} <span class="small">{t('engGames.memoryTaps', { n: taps.length, total: seq.length })}</span></p>}
        </div>}
        {muted && <p role="status">{t('common.mutedReplay')}</p>}
        {phase !== 'feedback' && <div class="memory__pads">
          {NOTES.map((_, i) => <button key={i} type="button" class={`memory__pad${lit === i ? ' is-lit' : ''}`} data-c={i}
            aria-label={t('games.note', { n: i + 1 })} disabled={phase !== 'input'} onClick={() => tap(i)}><span aria-hidden="true">{i + 1}</span></button>)}
        </div>}
        {phase === 'feedback' && <div class="game__fb" data-step-view="">
          <Verdict ok={firstMiss < 0} role="status" data-step>{firstMiss < 0 ? t('engGames.memoryMatch') : t('engGames.memoryMiss', { n: firstMiss + 1, target: seq[firstMiss] + 1, guess: taps[firstMiss] + 1 })}</Verdict>
          {firstMiss >= 0 && <p>{firstMiss > 0 ? t('engGames.memoryRun', { count: firstMiss }) : t('engGames.memoryRunNone')}</p>}
          {row(seq, 'target')}
          {row(taps, 'mine')}
          <div class="cluster">
            <button type="button" class="btn" aria-pressed={replay === 'target'} onClick={() => playSequence(seq, 'target')}>{t('engGames.memoryReplay')}</button>
            <button type="button" class="btn" aria-pressed={replay === 'mine'} onClick={() => playSequence(taps, 'mine')}>{t('engGames.memoryReplayMine')}</button>
            <button type="button" class="btn btn--solid" onClick={advance}>{t(round === MEMORY_ROUNDS ? 'engGames.finish' : 'engGames.next')}</button>
          </div>
          {round < MEMORY_ROUNDS && <p class="small note">{t('engGames.memoryNextAuto')}</p>}
        </div>}
      </>}
    </section>
  );
}
export { NOTE_COLORS };
