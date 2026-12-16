/**
 * Volume illusion (loudness bias). Each round plays the SAME decoded master twice; one copy is exactly
 * +1 dB louder (random side, crypto RNG). The listener picks which sounds better, or "the same".
 * Distinguish preference from detecting the louder copy, then count both separately. Casual demonstration, not a formal test; levels are digital.
 * The louder copy's gain is capped from the measured sample peak so it can never clip.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, formatFixed } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip, forListening } from '../../lib/state/library';
import { getEngine, claim } from '../../lib/state/session';

import { recordPractice } from '../../lib/engagement/practice';
import PracticeResult, { type PracticeResultData } from './PracticeResult';

const ROUNDS = 5, DELTA = 1.0;
const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
type Answer = 1 | 2 | 0;

export default function VolumeIllusion({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [clips, setClips] = useState<Clip[]>([]);
  const [state, setState] = useState<'idle' | 'preparing' | 'round' | 'identify' | 'feedback' | 'done'>('idle');
  const [round, setRound] = useState(0);
  const [louder, setLouder] = useState<1 | 2>(1);
  const [preferences, setPreferences] = useState<Answer[]>([]);
  const [picked, setPicked] = useState<1 | 2 | null>(null);
  const [score, setScore] = useState(0);
  const [loudWins, setLoudWins] = useState(0);
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const [clipId, setClipId] = useState('');
  const [playing, setPlaying] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const unsub = useRef<(() => void) | null>(null);

  useEffect(() => { loadManifest().then((m) => setClips(m.clips.filter((clip) => forListening(clip) && clip.source.channels === 2))).catch(() => setErr('E_INTERNAL')); return () => unsub.current?.(); }, []);

  async function prepare() {
    setState('preparing'); setErr(null); setPicked(null);
    try {
      const clip = clips[rnd(clips.length)];
      const a = await loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!);
      let peak = 0; for (const ch of a.float) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
      const peakDb = 20 * Math.log10(Math.max(peak, 1e-9));
      const loudGain = Math.min(0, -1 - peakDb); // loud copy peaks at ≤ −1 dBFS
      const quietGain = loudGain - DELTA;
      const mk = (): DecodedAudio => ({ sourceId: 'volume', sampleRate: a.sampleRate, channels: a.float.length, frames: a.float[0].length, float: a.float, bitsPerSample: null });
      const L: 1 | 2 = rnd(2) === 0 ? 1 : 2;
      const engine = await getEngine(); claim('volume'); engine.stop(); engine.setLoop(null);
      await engine.load('S1', mk(), L === 1 ? loudGain : quietGain);
      await engine.load('S2', mk(), L === 2 ? loudGain : quietGain);
      engine.switchTo('S1');
      unsub.current?.(); unsub.current = engine.onState((s) => setPlaying(s.status === 'playing'));
      setLouder(L); setClipId(clip.id); setState('round');
    } catch (e: any) { setErr(e?.code ?? 'E_DECODE_FAILED'); setState('idle'); }
  }
  const start = () => { setRound(0); setScore(0); setPreferences([]); setLoudWins(0); void prepare(); };
  const play = async (v: 1 | 2) => { const e = await getEngine(); e.switchTo(v === 1 ? 'S1' : 'S2'); if (!playing) await e.play(); };
  function prefer(answer: Answer) {
    if (state !== 'round') return;
    setPreferences([...preferences, answer]);
    setLoudWins(loudWins + Number(answer === louder));
    setState('identify');
  }
  function identify(answer: 1 | 2) {
    if (state !== 'identify') return;
    void getEngine().then((e) => e.stop());
    setPicked(answer);
    setScore(score + Number(answer === louder));
    setState('feedback');
  }
  function next() {
    void getEngine().then((e) => e.stop());
    if (round + 1 < ROUNDS) { setRound(round + 1); void prepare(); }
    else {
      setResult(recordPractice({ game: 'volume', score, total: ROUNDS }));
      setState('done');
    }
  }
  const chosen = preferences.filter((a) => a !== 0).length;

  return (
    <section class="game spot vi">
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
      {state === 'idle' && <button type="button" class="btn btn--solid" disabled={!clips.length} onClick={start}>{t('volume.start')}</button>}
      {state === 'preparing' && <p role="status">{t('spot.preparing')}</p>}
      {(state === 'round' || state === 'identify' || state === 'feedback') && <>
        <p class="game__round">{t('engGames.round', { n: round + 1, total: ROUNDS })} · {t(`samples.${clipId}`)}</p>
        {state !== 'feedback' && <p>{t(state === 'round' ? 'engGames.volumePrefer' : 'engGames.volumeIdentify')}</p>}
        <div class="spot__pair">
          {([1, 2] as const).map((v) => <div key={v} class="spot__side">
            <button type="button" class="abx__pad spot__pad" onClick={() => play(v)}><b aria-hidden="true">{v}</b><span>{t('engGames.spotPlay', { n: v })}</span></button>
            {state !== 'feedback' && <button type="button" class="btn" onClick={() => state === 'round' ? prefer(v) : identify(v)}>
              {t(state === 'round' ? 'volume.better' : 'engGames.volumePick', { n: v })}
            </button>}
          </div>)}
        </div>
        {state === 'round' && <button type="button" class="btn" onClick={() => prefer(0)}>{t('volume.same')}</button>}
        {state === 'feedback' && <div class="spot__fb">
          <p role="status"><strong>{t(picked === louder ? 'engGames.volumeRight' : 'engGames.volumeMiss', { n: louder })}</strong></p>
          <p class="small">{t('volume.reveal')}</p>
          <button type="button" class="btn btn--solid" onClick={next}>{t(round + 1 === ROUNDS ? 'engGames.finish' : 'engGames.next')}</button>
        </div>}
      </>}
      {state === 'done' && result && <PracticeResult locale={locale} score={score} total={ROUNDS} result={result}
        next="exhibit.loudness" invitation={t('volume.toRoom')} onAgain={() => setState('idle')}>
        <p>{chosen ? t('volume.result', { k: loudWins, n: chosen }) : t('engGames.volumeAllSame')}</p>
        <p>{t('volume.explain', { db: formatFixed(DELTA, 1, locale) })}</p>
      </PracticeResult>}
    </section>
  );
}
