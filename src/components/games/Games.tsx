/** @jsxImportSource preact */
/**
 * Casual listening games (spec 08): instant feedback, playful, never formal evidence.
 * All randomness from crypto.getRandomValues; all audio at fixed, low digital levels.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, formatNumber } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip, forListening } from '../../lib/state/library';
import { compare } from '../../lib/compare/pipeline';
import { getEngine, claim } from '../../lib/state/session';
import { toneSamples } from '../../lib/dsp/stimuli';
import { playOnce, ramp } from '../../lib/state/synth';
import { registerSound, stopAll, stopAllGeneration, unregisterSound } from '../../lib/state/audio';

const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const FS = 48000;
const T = (locale: Locale) => (k: string, p?: Record<string, string | number>) => translate(locale, k, p);

/* ---------------- Guess the codec ---------------- */
const CODECS = ['mp3-128', 'mp3-320', 'aac-128', 'opus-64', 'opus-128', 'vorbis-q3'];
const CODEC_LABEL: Record<string, string> = { 'mp3-128': 'MP3 128 kbps', 'mp3-320': 'MP3 320 kbps', 'aac-128': 'AAC 128 kbps', 'opus-64': 'Opus 64 kbps', 'opus-128': 'Opus 128 kbps', 'vorbis-q3': 'Vorbis q3' };

export function GuessCodec({ locale }: { locale: Locale }) {
  const t = T(locale);
  const [clips, setClips] = useState<Clip[]>([]);
  const [round, setRound] = useState<{ clip: Clip; answer: string; options: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState({ k: 0, n: 0 });
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { loadManifest().then((m) => setClips(m.clips.filter(forListening))); }, []);

  async function next() {
    setBusy(true); setPicked(null); setErr(null);
    try {
      const answer = CODECS[rnd(CODECS.length)];
      const others = CODECS.filter((c) => c !== answer).sort(() => (rnd(2) ? 1 : -1)).slice(0, 2);
      const options = [answer, ...others].sort(() => (rnd(2) ? 1 : -1));
      let c: ReturnType<typeof compare> | null = null, clip: Clip | null = null;
      for (const cand of [...clips].sort(() => (rnd(2) ? 1 : -1)).slice(0, 6)) {
        const [a, b] = await Promise.all([loadVariant(cand, cand.variants.find((v) => v.id === 'flac')!), loadVariant(cand, cand.variants.find((v) => v.id === answer)!)]);
        const cc = compare(a, b);
        if (cc.eligible && cc.gain.status !== 'refused') { c = cc; clip = cand; break; }
      }
      if (!c || !clip) throw { code: 'E_ALIGNMENT_UNCERTAIN' };
      const mk = (ch: Float32Array[]): DecodedAudio => ({ sourceId: 'g', sampleRate: c.sampleRate, channels: ch.length, frames: ch[0].length, float: ch, bitsPerSample: null });
      const engine = await getEngine(); claim('guess-codec'); engine.stop(); engine.setLoop(null);
      await engine.load('M', mk(c.ref), c.gain.gainsDb.ref ?? 0);
      await engine.load('Q', mk(c.cand), c.gain.gainsDb.cand ?? 0);
      engine.switchTo('M');
      setRound({ clip, answer, options });
    } catch (e: any) { setErr(e?.code ?? 'E_DECODE_FAILED'); } finally { setBusy(false); }
  }
  const play = async (slot: 'M' | 'Q') => { const e = await getEngine(); e.switchTo(slot); await e.play(); };
  const choose = (o: string) => { if (picked || !round) return; setPicked(o); setScore((s) => ({ k: s.k + (o === round.answer ? 1 : 0), n: s.n + 1 })); getEngine().then((e) => e.pause()); };

  return (
    <section class="game" data-game="codec">
      <p class="small note">{t('games.casual')} {t('games.safety')}</p>
      {score.n > 0 && <p class="game__score">{t('games.score', { k: score.k, n: score.n })}</p>}
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
      {!round ? <button type="button" class="btn btn--solid" disabled={!clips.length || busy} onClick={next}>{busy ? t('common.loading') : t('games.start')}</button> : (
        <>
          <p class="game__clip">{t(`samples.${round.clip.id}`)}</p>
          <div class="game__pads">
            <button type="button" class="abx__pad" onClick={() => play('M')}><b>M</b><span>{t('games.codecPlayMaster')}</span></button>
            <button type="button" class="abx__pad abx__pad--x" onClick={() => play('Q')}><b>?</b><span>{t('games.codecPlayMystery')}</span></button>
          </div>
          <p class="abx__prompt">{t('games.codecQuestion')}</p>
          <div class="game__options" role="group" aria-label={t('games.codecQuestion')}>
            {round.options.map((o) => <button type="button" class={`btn ${picked ? (o === round.answer ? 'is-right' : o === picked ? 'is-wrong' : '') : ''}`} disabled={!!picked} onClick={() => choose(o)}>{CODEC_LABEL[o]}</button>)}
          </div>
          {picked && (
            <div class="game__fb" role="status">
              <p class="ld__big">{picked === round.answer ? t('games.codecRight', { codec: CODEC_LABEL[round.answer] }) : t('games.codecWrong', { codec: CODEC_LABEL[round.answer], choice: CODEC_LABEL[picked] })}</p>
              <p class="small">{t('games.codecTip')}</p>
              <button type="button" class="btn btn--solid" onClick={next} disabled={busy}>{busy ? t('common.loading') : t('games.next')}</button>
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

export function PitchHunter({ locale }: { locale: Locale }) {
  const t = T(locale);
  const [target, setTarget] = useState<number | null>(null);
  const [mine, setMine] = useState(1000);
  const [done, setDone] = useState(false);
  const [history, setHistory] = useState<number[]>([]);
  const tone = (f: number) => ramp(toneSamples(f, FS, 800), FS, 30);
  const start = () => { const f = Math.round(PITCH_MIN * Math.pow(2, (rnd(3600) / 3600) * Math.log2(PITCH_RATIO))); setTarget(f); setMine(1000); setDone(false); };
  const cents = target ? 1200 * Math.log2(mine / target) : 0;
  const lock = () => { setDone(true); setHistory((h) => [...h, Math.abs(cents)]); };
  // slider in log-frequency so equal moves are equal musical steps
  const toPos = (f: number) => Math.log2(f / PITCH_MIN) / Math.log2(PITCH_RATIO);
  const fromPos = (p: number) => Math.round(PITCH_MIN * Math.pow(PITCH_RATIO, p) * 10) / 10;
  const hz = (f: number) => `${formatNumber(f, locale)} Hz`;
  const roundedCents = Math.round(cents);
  const signedCents = `${roundedCents > 0 ? '+' : ''}${formatNumber(roundedCents, locale)}`;
  const previousRounds = done ? history.slice(0, -1) : history;
  const scale = <div id="pitch-range" class="pitch__scale"><span>{hz(PITCH_MIN)}</span><span>{hz(PITCH_MAX)}</span></div>;
  return (
    <section class="game" data-game="pitch">
      <p class="small note">{t('games.casual')} {t('games.safety')}</p>
      <p class="visually-hidden" role="status">{done && target ? t('games.pitchResult', { target: formatNumber(target, locale), mine: formatNumber(mine, locale), cents: signedCents }) : ''}</p>
      {!target ? <button type="button" class="btn btn--solid" onClick={start}>{t('games.start')}</button> : (
        <>
          <div class="cluster">
            <button type="button" class="btn btn--solid" onClick={() => { stopAll(); playOnce('pitch-target', tone(target), FS, -30); }}>{t('games.pitchHidden')}</button>
            <button type="button" class="btn" onClick={() => { stopAll(); playOnce('pitch-mine', tone(mine), FS, -30); }}>{t('games.pitchMine')}</button>
          </div>
          {!done ? (
            <>
              <div class="field game__slider">
                <label for="pitch-guess">{t('games.pitchGuess')}</label>
                <span class="pitch__frequency" aria-hidden="true">{hz(mine)}</span>
                <input id="pitch-guess" type="range" min={0} max={1} step={0.0005} value={toPos(mine)} aria-valuetext={hz(mine)} aria-describedby="pitch-range"
                  onInput={(e) => setMine(fromPos(+(e.target as HTMLInputElement).value))} onChange={() => { stopAll(); playOnce('pitch-mine', tone(mine), FS, -30); }} />
                {scale}
              </div>
              <button type="button" class="btn btn--lemon" onClick={lock}>{t('games.pitchLock')}</button>
            </>
          ) : (
            <div class="game__fb pitch__result">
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
              <p class="small pitch__explanation">{t('games.pitchCents')}</p>
              <button type="button" class="btn btn--solid" onClick={start}>{t('games.next')}</button>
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
export function AudioMemory({ locale }: { locale: Locale }) {
  const t = T(locale);
  const [seq, setSeq] = useState<number[]>([]);
  const [pos, setPos] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'listen' | 'input' | 'over'>('idle');
  const [lit, setLit] = useState<number | null>(null);
  const [best, setBest] = useState(0);
  const cancelled = useRef(false);
  /** Length of the longest sequence the player reproduced in full. */
  const remembered = useRef(0);
  /** Bumped by Stop All and unmount: a sequence that was playing must not continue (Astra 6.3 audit N4). */
  const run = useRef(0);
  useEffect(() => () => { cancelled.current = true; run.current++; }, []);
  const note = (i: number) => playOnce(`memory-${i}`, ramp(toneSamples(NOTES[i], FS, 350), FS, 20), FS, -28);
  async function playSeq(s: number[]) {
    const mine = ++run.current;
    setPhase('listen');
    // The silent gaps between notes belong to the sequence too, so Stop All ends the whole round.
    const stopSequence = () => { if (run.current === mine) { run.current++; setLit(null); setPhase('idle'); } };
    registerSound('memory-sequence', stopSequence);
    try {
      for (const i of s) {
        if (cancelled.current || run.current !== mine) return;
        setLit(i);
        const outcome = await note(i);
        setLit(null);
        if (outcome !== 'completed' || run.current !== mine) return;
        await new Promise((r) => setTimeout(r, 120));
      }
      if (run.current !== mine) return;
      setPos(0); setPhase('input');
    } finally { unregisterSound('memory-sequence', stopSequence); }
  }
  const start = () => { remembered.current = 0; const s = [rnd(6), rnd(6), rnd(6)]; setSeq(s); playSeq(s); };
  const tap = async (i: number) => {
    if (phase !== 'input') return;
    setLit(i); note(i).then(() => setLit(null));
    if (i !== seq[pos]) { setBest((b) => Math.max(b, remembered.current)); setPhase('over'); return; }
    if (pos + 1 === seq.length) {
      remembered.current = seq.length;
      setPhase('listen'); // no extra taps while the next round is about to play
      const s = [...seq, rnd(6)]; setSeq(s);
      const generation = stopAllGeneration();
      setTimeout(() => { if (stopAllGeneration() === generation && !cancelled.current) playSeq(s); else setPhase('idle'); }, 700);
    } else setPos(pos + 1);
  };
  return (
    <section class="game" data-game="memory">
      <p class="small note">{t('games.casual')} {t('games.safety')}</p>
      {phase === 'idle' && <button type="button" class="btn btn--solid" onClick={start}>{t('games.start')}</button>}
      {phase !== 'idle' && <p class="game__score" aria-live="polite">{phase === 'over' ? t('games.memoryOver', { n: remembered.current }) : phase === 'input' ? t('games.memoryYourTurn') : t('games.memoryRound', { n: seq.length - 2 })}</p>}
      <div class="memory__pads">
        {NOTES.map((_, i) => <button type="button" class={`memory__pad${lit === i ? ' is-lit' : ''}`} data-c={i} aria-label={t('games.note', { n: i + 1 })} disabled={phase !== 'input'} onClick={() => tap(i)}><span aria-hidden="true">{i + 1}</span></button>)}
      </div>
      {phase === 'over' && <button type="button" class="btn btn--solid" onClick={start}>{t('games.again')}</button>}
      {best > 0 && <p class="small">{t('games.memoryOver', { n: best })}</p>}
    </section>
  );
}
export { NOTE_COLORS };
