/**
 * Volume illusion (loudness bias). Each round plays the SAME decoded master twice; one copy is exactly
 * +1 dB louder (random side, crypto RNG). The listener picks which sounds better, or "the same".
 * Distinguish preference from detecting the louder copy, then count both separately. Casual demonstration, not a formal test; levels are digital.
 * The louder copy's gain is capped from the measured sample peak so it can never clip.
 */
import { useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { loadVariant, type Clip, forListening } from '../../lib/state/library';
import { recordPractice } from '../../lib/engagement/practice';
import { failureCode } from './failure';
import PracticeResult, { type PracticeResultData } from './PracticeResult';
import { drawClip, rnd } from './random';
import Reveal from './Reveal';
import { markOf, Pips, RoundError, useClips, usePads, useStep, Verdict, type Mark } from './round';
import { levelsPicture, type RevealPicture } from '../../lib/games/reveal';

const ROUNDS = 5, DELTA = 1.0;
type Answer = 1 | 2 | 0;
const usable = (clip: Clip) => forListening(clip) && clip.source.channels === 2;

export default function VolumeIllusion({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const { clips, failed, load } = useClips(usable);
  const pads = usePads('volume');
  const [state, setState] = useState<'idle' | 'preparing' | 'failed' | 'round' | 'identify' | 'feedback' | 'done'>('idle');
  const [round, setRound] = useState(0);
  const [louder, setLouder] = useState<1 | 2>(1);
  const [preferences, setPreferences] = useState<Answer[]>([]);
  const [picked, setPicked] = useState<1 | 2 | null>(null);
  const [score, setScore] = useState(0);
  const [loudWins, setLoudWins] = useState(0);
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const [clipId, setClipId] = useState('');
  const [err, setErr] = useState('');
  const [marks, setMarks] = useState<Mark[]>([]);
  const [picture, setPicture] = useState<RevealPicture | null>(null);
  const stage = useStep(`${state} ${round}`);

  async function prepare() {
    setState('preparing'); setPicked(null);
    try {
      const clip = drawClip(clips, clipId);
      const a = await loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!);
      let peak = 0; for (const ch of a.float) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
      const peakDb = 20 * Math.log10(Math.max(peak, 1e-9));
      const loudGain = Math.min(0, -1 - peakDb); // loud copy peaks at ≤ −1 dBFS
      const quietGain = loudGain - DELTA;
      const mk = (): DecodedAudio => ({ sourceId: 'volume', sampleRate: a.sampleRate, channels: a.float.length, frames: a.float[0].length, float: a.float, bitsPerSample: null });
      const L: 1 | 2 = rnd(2) === 0 ? 1 : 2;
      await pads.load([
        { slot: 'S1', audio: mk(), gainDb: L === 1 ? loudGain : quietGain },
        { slot: 'S2', audio: mk(), gainDb: L === 2 ? loudGain : quietGain },
      ], 'S1');
      setPicture(levelsPicture(a.float, DELTA));
      setLouder(L); setClipId(clip.id); setState('round');
    } catch (e) { setErr(failureCode(e)); setState('failed'); }
  }
  const start = () => { setRound(0); setScore(0); setMarks([]); setPreferences([]); setLoudWins(0); void prepare(); };
  function prefer(answer: Answer) {
    if (state !== 'round' || !pads.canAnswer()) return;
    setPreferences([...preferences, answer]);
    setLoudWins(loudWins + Number(answer === louder));
    setState('identify');
  }
  function identify(answer: 1 | 2) {
    if (state !== 'identify' || !pads.canAnswer()) return;
    pads.stop();
    setPicked(answer);
    setMarks([...marks, markOf(answer === louder)]);
    setScore(score + Number(answer === louder));
    setState('feedback');
  }
  function next() {
    pads.stop();
    if (round + 1 < ROUNDS) { setRound(round + 1); void prepare(); }
    else {
      setResult(recordPractice({ game: 'volume', score, total: ROUNDS }));
      setState('done');
    }
  }
  const chosen = preferences.filter((a) => a !== 0).length;

  return (
    <section class="game spot vi" ref={stage}>
      {failed && <RoundError locale={locale} code={failed} start onRetry={load} />}
      {state === 'idle' && !failed && <button type="button" class="btn btn--solid" data-step disabled={!clips.length} onClick={start}>{t('volume.start')}</button>}
      {state === 'preparing' && <p role="status" data-step tabIndex={-1}>{t('spot.preparing')}</p>}
      {state === 'failed' && <RoundError locale={locale} code={err} onRetry={prepare} />}
      {(state === 'round' || state === 'identify' || state === 'feedback') && <>
        <h2 class="game__round" data-step={state === 'round' ? 'round' : undefined} tabIndex={-1}>{t('engGames.round', { n: round + 1, total: ROUNDS })} · {t(`samples.${clipId}`)}</h2>
        <Pips locale={locale} marks={marks} total={ROUNDS} />
        {state !== 'feedback' && <p class="game__prompt" data-step={state === 'identify' ? '' : undefined} tabIndex={-1}>{t(state === 'round' ? 'engGames.volumePrefer' : 'engGames.volumeIdentify')}</p>}
        {pads.muted && <p role="status">{t('common.mutedReplay')}</p>}
        <div class="spot__pair">
          {([1, 2] as const).map((v) => <div key={v} class="spot__side">
            <button type="button" class="abx__pad spot__pad" aria-pressed={pads.playing === `S${v}`} onClick={() => pads.play(`S${v}`)}><b aria-hidden="true">{v}</b><span>{t('engGames.spotPlay', { n: v })}</span></button>
            {state !== 'feedback' && <button type="button" class="btn" disabled={pads.muted} onClick={() => state === 'round' ? prefer(v) : identify(v)}>
              {t(state === 'round' ? 'volume.better' : 'engGames.volumePick', { n: v })}
            </button>}
          </div>)}
        </div>
        {state === 'round' && <button type="button" class="btn" disabled={pads.muted} onClick={() => prefer(0)}>{t('volume.same')}</button>}
        {state === 'feedback' && <div class="spot__fb" data-step-view="">
          <Verdict ok={picked === louder} role="status" data-step>{t(picked === louder ? 'engGames.volumeRight' : 'engGames.volumeMiss', { n: louder })}</Verdict>
          {picture ? <Reveal picture={picture} label={t('volume.mapLabel')}>{t('volume.reveal')} {t('volume.map')}</Reveal> : <p class="small">{t('volume.reveal')}</p>}
          <button type="button" class="btn btn--solid" onClick={next}>{t(round + 1 === ROUNDS ? 'engGames.finish' : 'engGames.next')}</button>
        </div>}
      </>}
      {state === 'done' && result && <PracticeResult locale={locale} game="volume" score={score} total={ROUNDS} result={result} marks={marks}
        meaning={t('engGames.meaningChance', { n: formatNumber(ROUNDS / 2, locale), total: ROUNDS })}
        room={{ id: 'exhibit.loudness', label: t('volume.toRoom') }} onAgain={start}>
        <p>{chosen ? t('volume.result', { k: loudWins, n: chosen }) : t('engGames.volumeAllSame')}</p>
        <p>{t('volume.explain', { db: formatFixed(DELTA, 1, locale) })}</p>
      </PracticeResult>}
    </section>
  );
}
