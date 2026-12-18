/** @jsxImportSource preact */
/**
 * Casual listening games (spec 08): instant feedback, playful, never formal evidence.
 * All randomness from crypto.getRandomValues; all audio at fixed, low digital levels.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, formatNumber } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip, forListening } from '../../lib/state/library';
import type { Comparison } from '../../lib/compare/pipeline';
import { AnalysisClient } from '../../lib/worker-client';
import { recordPractice } from '../../lib/engagement/practice';
import { listeningExcerpt } from './listening-excerpt';
import PracticeResult, { type PracticeResultData } from './PracticeResult';
import { getEngine, claim, currentOwner } from '../../lib/state/session';
import { toneSamples } from '../../lib/dsp/stimuli';
import { playOnce, ramp } from '../../lib/state/synth';
import { getAudioContext, stopAll, stopAllGeneration } from '../../lib/state/audio';

const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const FS = 48000;
const ROUNDS = 5;
const T = (locale: Locale) => (k: string, p?: Record<string, string | number>) => translate(locale, k, p);

/* ---------------- Guess the codec ---------------- */
const CODECS = ['mp3-128', 'mp3-320', 'aac-128', 'opus-64', 'opus-128', 'vorbis-q3'];
const CODEC_LABEL: Record<string, string> = { 'mp3-128': 'MP3 128 kbps', 'mp3-320': 'MP3 320 kbps', 'aac-128': 'AAC 128 kbps', 'opus-64': 'Opus 64 kbps', 'opus-128': 'Opus 128 kbps', 'vorbis-q3': 'Vorbis q3' };

export function GuessCodec({ locale }: { locale: Locale }) {
  const t = T(locale);
  const [clips, setClips] = useState<Clip[]>([]);
  const [round, setRound] = useState<{ clip: Clip; answer: string; options: string[]; difference: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState({ k: 0, n: 0 });
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const client = useRef<AnalysisClient | null>(null);
  const session = useRef<Awaited<ReturnType<typeof getEngine>> | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    loadManifest().then((m) => {
      if (!controller.signal.aborted) setClips(m.clips.filter((clip) => forListening(clip) && clip.source.channels === 2));
    }).catch(() => { if (!controller.signal.aborted) setErr('E_INTERNAL'); });
    return () => {
      controller.abort();
      client.current?.dispose();
      if (currentOwner() === 'guess-codec') session.current?.stop();
    };
  }, []);

  async function next() {
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      const answer = CODECS[rnd(CODECS.length)];
      const others = CODECS.filter((c) => c !== answer).sort(() => (rnd(2) ? 1 : -1)).slice(0, 2);
      const options = [answer, ...others].sort(() => (rnd(2) ? 1 : -1));
      let c: Comparison | null = null, clip: Clip | null = null;
      const pool = clips.map((clip) => ({ clip, order: rnd(2 ** 32) })).sort((a, b) => a.order - b.order);
      const [engine, analysis] = await Promise.all([getEngine(), client.current ??= new AnalysisClient()]);
      for (const { clip: candidate } of pool.slice(0, 6)) {
        const master = candidate.variants.find((v) => v.id === 'flac');
        const mystery = candidate.variants.find((v) => v.id === answer);
        if (!master || !mystery) continue;
        try {
          const [a, b] = await Promise.all([loadVariant(candidate, master), loadVariant(candidate, mystery)]);
          const cc = await analysis.compare(listeningExcerpt(a), listeningExcerpt(b));
          if (cc.eligible && cc.gain.status !== 'refused') { c = cc; clip = candidate; break; }
        } catch { /* Try the next recording if this format fails to decode. */ }
      }
      if (!c || !clip) throw { code: 'E_ALIGNMENT_UNCERTAIN' };
      const mk = (ch: Float32Array[]): DecodedAudio => ({ sourceId: 'g', sampleRate: c.sampleRate, channels: ch.length, frames: ch[0].length, float: ch, bitsPerSample: null });
      session.current = engine;
      claim('guess-codec'); engine.stop(); engine.setLoop(null);
      await engine.load('M', mk(c.ref), c.gain.gainsDb.ref ?? 0);
      await engine.load('Q', mk(c.cand), c.gain.gainsDb.cand ?? 0);
      engine.switchTo('M');
      setRound({ clip, answer, options, difference: c.residualRelDb });
      setPicked(null);
    } catch (e: any) { setErr(e?.code ?? 'E_DECODE_FAILED'); } finally { setBusy(false); }
  }
  const play = async (slot: 'M' | 'Q') => {
    if (!session.current || busy || currentOwner() !== 'guess-codec') return;
    session.current.switchTo(slot);
    await session.current.play();
  };

  function choose(option: string) {
    if (picked || !round || busy) return;
    setPicked(option);
    setScore({ k: score.k + Number(option === round.answer), n: score.n + 1 });
    if (currentOwner() === 'guess-codec') session.current?.stop();
  }

  function advance() {
    if (score.n < ROUNDS) void next();
    else {
      if (currentOwner() === 'guess-codec') session.current?.stop();
      setResult(recordPractice({ game: 'codec', score: score.k, total: ROUNDS }));
    }
  }

  return (
    <section class="game" data-game="codec">
      <p class="small note">{t('games.casual')} {t('games.safety')}</p>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
      {result ? <PracticeResult locale={locale} game="codec" score={score.k} total={ROUNDS} result={result}
        next="challenge.detective" invitation={t('engGames.toDetective')}
        onAgain={() => { setRound(null); setPicked(null); setResult(null); setScore({ k: 0, n: 0 }); void next(); }} />
        : !round ? <button type="button" class="btn btn--solid" disabled={!clips.length || busy} onClick={next}>{busy ? t('common.loading') : t('games.start')}</button> : (
        <>
          <p class="game__round">{t('engGames.round', { n: score.n + Number(!picked), total: ROUNDS })}</p>
          <p class="game__clip">{t(`samples.${round.clip.id}`)}</p>
          <div class="game__pads">
            <button type="button" class="abx__pad" disabled={busy} onClick={() => play('M')}><b>M</b><span>{t('games.codecPlayMaster')}</span></button>
            <button type="button" class="abx__pad abx__pad--x" disabled={busy} onClick={() => play('Q')}><b>?</b><span>{t('games.codecPlayMystery')}</span></button>
          </div>
          <p class="abx__prompt">{t('games.codecQuestion')}</p>
          <div class="game__options" role="group" aria-label={t('games.codecQuestion')}>
            {round.options.map((o) => <button type="button" class={`btn ${picked ? (o === round.answer ? 'is-right' : o === picked ? 'is-wrong' : '') : ''}`} disabled={!!picked || busy} onClick={() => choose(o)}>{CODEC_LABEL[o]}</button>)}
          </div>
          {picked && (
            <div class="game__fb" role="status">
              <p class="ld__big">{picked === round.answer ? t('games.codecRight', { codec: CODEC_LABEL[round.answer] }) : t('games.codecWrong', { codec: CODEC_LABEL[round.answer], choice: CODEC_LABEL[picked] })}</p>
              {round.difference !== null && <p class="small">{t('engGames.spotMeasured', { db: formatNumber(Math.round(round.difference), locale) })}</p>}
              <p class="small">{t(`engGames.codecCue.${round.answer}`)}</p>
              <button type="button" class="btn btn--solid" onClick={advance} disabled={busy}>
                {busy ? t('common.loading') : t(score.n === ROUNDS ? 'engGames.finish' : 'engGames.next')}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/* ---------------- Frequency hunter ---------------- */
const PITCH_MIN = 200;
const PITCH_MAX = 6000;
const PITCH_RATIO = PITCH_MAX / PITCH_MIN;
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
  function hear(id: string, samples: Float32Array) {
    stopAll();
    const request = ++playback.current;
    setPlaying(id);
    void playOnce('pitch', samples, FS, -30).catch(() => 'stopped').finally(() => {
      if (request === playback.current) setPlaying(null);
    });
  }
  const start = () => { const f = Math.round(PITCH_MIN * Math.pow(2, (rnd(3600) / 3600) * Math.log2(PITCH_RATIO))); setTarget(f); setMine(1000); setDone(false); };
  const cents = target ? 1200 * Math.log2(mine / target) : 0;
  const lock = () => { if (done) return; stopAll(); setDone(true); setHistory((h) => [...h, Math.abs(cents)]); };
  // slider in log-frequency so equal moves are equal musical steps
  const toPos = (f: number) => Math.log2(f / PITCH_MIN) / Math.log2(PITCH_RATIO);
  const fromPos = (p: number) => Math.round(PITCH_MIN * Math.pow(PITCH_RATIO, p) * 10) / 10;
  const hz = (f: number) => `${formatNumber(f, locale)} Hz`;
  const roundedCents = Math.round(cents);
  const signedCents = `${roundedCents > 0 ? '+' : ''}${formatNumber(roundedCents, locale)}`;
  const score = history.filter((error) => error <= tolerance).length;
  const median = [...history].sort((a, b) => a - b)[Math.floor(history.length / 2)];
  const previousRounds = done ? history.slice(0, -1) : history;
  function advance() {
    stopAll();
    if (history.length < ROUNDS) start();
    else setResult(recordPractice({ game: 'pitch', score, total: ROUNDS, level }));
  }
  const scale = <div id="pitch-range" class="pitch__scale"><span>{hz(PITCH_MIN)}</span><span>{hz(PITCH_MAX)}</span></div>;
  return (
    <section class="game" data-game="pitch">
      <p class="small note">{t('games.casual')} {t('games.safety')}</p>
      {result ? <PracticeResult locale={locale} game="pitch" score={score} total={ROUNDS} result={result}
        next="challenge.memory" invitation={t('engGames.toMemory')}
        onAgain={() => { setTarget(null); setResult(null); setHistory([]); }}>
        <p>{t('engGames.pitchMedian', { cents: formatNumber(Math.round(median), locale) })}</p>
      </PracticeResult> : !target ? <>
        <LevelPicker locale={locale} game="pitch" level={level} onChange={setLevel}
          explanation={t('engGames.pitchRule', { cents: tolerance })} />
        <button type="button" class="btn btn--solid" onClick={start}>{t('games.start')}</button>
      </> : (
        <>
          <p class="game__round">{t('engGames.round', { n: history.length + Number(!done), total: ROUNDS })}</p>
          <div class="cluster">
            <button type="button" class="btn btn--solid" aria-pressed={playing === 'target'} onClick={() => hear('target', tone(target))}>{t('games.pitchHidden')}</button>
            <button type="button" class="btn" aria-pressed={playing === 'mine'} onClick={() => hear('mine', tone(mine))}>{t('games.pitchMine')}</button>
          </div>
          {!done ? (
            <>
              <div class="field game__slider">
                <label for="pitch-guess">{t('games.pitchGuess')}</label>
                <span class="pitch__frequency" aria-hidden="true">{hz(mine)}</span>
                <input id="pitch-guess" type="range" min={0} max={1} step={0.0005} value={toPos(mine)} aria-valuetext={hz(mine)} aria-describedby="pitch-range"
                  onInput={(e) => setMine(fromPos(+e.currentTarget.value))} onChange={(e) => hear('mine', tone(fromPos(+e.currentTarget.value)))} />
                {scale}
              </div>
              <button type="button" class="btn btn--lemon" onClick={lock}>{t('games.pitchLock')}</button>
            </>
          ) : (
            <div class="game__fb pitch__result">
              <p role="status">{t('games.pitchResult', { target: formatNumber(target, locale), mine: formatNumber(mine, locale), cents: signedCents })}</p>
              <div class="pitch__comparison" aria-hidden="true">
                <p class="pitch__gap"><strong>{t('games.pitchGap', { cents: signedCents })}</strong><span>{t('games.pitchDifference')}</span></p>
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
              <p class="small pitch__explanation">{t(Math.abs(cents) <= tolerance ? 'engGames.pitchMatch' : 'engGames.pitchMiss', { cents: tolerance })}</p>
              <div class="cluster">
                <button type="button" class="btn" aria-pressed={playing === 'compare'} onClick={() => hear('compare', phrase([tone(target), tone(mine)], 180))}>{t('engGames.pitchReplay')}</button>
                <button type="button" class="btn btn--solid" onClick={advance}>{t(history.length === ROUNDS ? 'engGames.finish' : 'engGames.next')}</button>
              </div>
            </div>
          )}
          {previousRounds.length > 0 && <p class="small pitch__history">{t('games.pitchHistory')} {previousRounds.map((c) => `${formatNumber(Math.round(c), locale)} ¢`).join(' · ')}</p>}
        </>
      )}
    </section>
  );
}

/* ---------------- Audio memory ---------------- */
const NOTES = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25]; // C4 D4 E4 G4 A4 C5 (pentatonic-friendly)
const NOTE_COLORS = ['#FFE14D', '#FF3D8B', '#14E0B0', '#FF7A1A', '#38A8FF', '#C9B6FF'];
const NOTE_MS = 270;
const GAP_MS = 100;
const MEMORY_ROUNDS = 5;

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
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, []);

  const firstMiss = taps.findIndex((note, i) => seq[i] !== note);
  const newSequence = (n: number) => Array.from({ length: length(n) }, () => rnd(NOTES.length));

  async function playSequence(notes: number[], which: 'target' | 'mine', cue = false) {
    stopAll();
    const generation = stopAllGeneration();
    const id = ++request.current;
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
      heard = (await playOnce('memory-passage', phrase(sounds, GAP_MS), FS, -28)) === 'completed';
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
    if (entered.length === seq.length) {
      setScore(score + Number(entered.every((note, index) => seq[index] === note)));
      setPhase('feedback');
    }
  }

  function advance() {
    stopAll();
    if (round === MEMORY_ROUNDS) {
      setResult(recordPractice({ game: 'memory', score, total: MEMORY_ROUNDS, level }));
    } else {
      setRound(round + 1);
      setSeq(newSequence(round + 1));
      setPhase('ready');
    }
  }

  function reset() {
    setScore(0);
    setRound(1);
    setResult(null);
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
    <section class="game" data-game="memory">
      {result ? <PracticeResult locale={locale} game="memory" score={score} total={MEMORY_ROUNDS} result={result}
        next="challenge.pitch" invitation={t('engGames.toPitch')} onAgain={reset} /> : <>
        <p class="game__round">{t('engGames.round', { n: round, total: MEMORY_ROUNDS })}</p>
        {phase === 'idle' && <>
          <LevelPicker locale={locale} game="memory" level={level} onChange={setLevel}
            explanation={t('engGames.memoryRule', { min: length(1), max: length(MEMORY_ROUNDS) })} />
          <button type="button" class="btn btn--solid" onClick={start}>{t('games.start')}</button>
        </>}
        {phase === 'ready' && <button type="button" class="btn btn--solid" onClick={() => playSequence(seq, 'target', true)}>{t('games.memoryListen')}</button>}
        {phase === 'listen' && <p role="status">{t('engGames.memoryListening')}</p>}
        {phase === 'input' && <p role="status">{t('games.memoryYourTurn')} <span class="note">{t('engGames.memoryTaps', { n: taps.length, total: seq.length })}</span></p>}
        {phase !== 'feedback' && <div class="memory__pads">
          {NOTES.map((_, i) => <button key={i} type="button" class={`memory__pad${lit === i ? ' is-lit' : ''}`} data-c={i}
            aria-label={t('games.note', { n: i + 1 })} disabled={phase !== 'input'} onClick={() => tap(i)}><span aria-hidden="true">{i + 1}</span></button>)}
        </div>}
        {phase === 'feedback' && <div class="game__fb">
          <p role="status"><strong>{firstMiss < 0 ? t('engGames.memoryMatch') : t('engGames.memoryMiss', { n: firstMiss + 1, target: seq[firstMiss] + 1, guess: taps[firstMiss] + 1 })}</strong></p>
          {row(seq, 'target')}
          {row(taps, 'mine')}
          <div class="cluster">
            <button type="button" class="btn" aria-pressed={replay === 'target'} onClick={() => playSequence(seq, 'target')}>{t('engGames.memoryReplay')}</button>
            <button type="button" class="btn" aria-pressed={replay === 'mine'} onClick={() => playSequence(taps, 'mine')}>{t('engGames.memoryReplayMine')}</button>
            <button type="button" class="btn btn--solid" onClick={advance}>{t(round === MEMORY_ROUNDS ? 'engGames.finish' : 'engGames.next')}</button>
          </div>
        </div>}
      </>}
    </section>
  );
}
export { NOTE_COLORS };
