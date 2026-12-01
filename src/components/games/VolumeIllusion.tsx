/**
 * Volume illusion (loudness bias). Each round plays the SAME decoded master twice; one copy is exactly
 * +1 dB louder (random side, crypto RNG). The listener picks which sounds better, or "the same".
 * At the end: how often the louder copy won. Casual demonstration, not a formal test; levels are digital.
 * The louder copy's gain is capped from the measured sample peak so it can never clip.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, pathFor, formatFixed } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip } from '../../lib/state/library';
import { getEngine, claim } from '../../lib/state/session';

const ROUNDS = 5, DELTA = 1.0;
const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
type Answer = 1 | 2 | 0;

export default function VolumeIllusion({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [clips, setClips] = useState<Clip[]>([]);
  const [state, setState] = useState<'idle' | 'preparing' | 'round' | 'done'>('idle');
  const [round, setRound] = useState(0);
  const [louder, setLouder] = useState<1 | 2>(1);
  const [answers, setAnswers] = useState<{ louder: 1 | 2; a: Answer; clip: string }[]>([]);
  const [clipId, setClipId] = useState('');
  const [playing, setPlaying] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const unsub = useRef<(() => void) | null>(null);

  useEffect(() => { loadManifest().then((m) => setClips(m.clips.filter((c) => c.id !== 'sweep-tones'))).catch(() => setErr('E_INTERNAL')); return () => unsub.current?.(); }, []);

  async function prepare() {
    setState('preparing'); setErr(null);
    try {
      const clip = clips[rnd(clips.length)];
      const a = await loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!);
      let peak = 0; for (const ch of a.float) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
      const peakDb = 20 * Math.log10(Math.max(peak, 1e-9));
      const loudGain = Math.min(0, -1 - peakDb); // loud copy peaks at ≤ −1 dBFS
      const quietGain = loudGain - DELTA;
      const mk = (): DecodedAudio => ({ sourceId: 'volume', sampleRate: a.sampleRate, channels: a.float.length, frames: a.float[0].length, float: a.float, bitsPerSample: null });
      const L: 1 | 2 = rnd(2) === 0 ? 1 : 2;
      const engine = await getEngine(); claim('volume'); engine.stop();
      await engine.load('S1', mk(), L === 1 ? loudGain : quietGain);
      await engine.load('S2', mk(), L === 2 ? loudGain : quietGain);
      engine.switchTo('S1');
      unsub.current?.(); unsub.current = engine.onState((s) => setPlaying(s.status === 'playing'));
      setLouder(L); setClipId(clip.id); setState('round');
    } catch (e: any) { setErr(e?.code ?? 'E_DECODE_FAILED'); setState('idle'); }
  }
  const start = () => { setRound(0); setAnswers([]); prepare(); };
  const play = async (v: 1 | 2) => { const e = await getEngine(); e.switchTo(v === 1 ? 'S1' : 'S2'); if (!playing) await e.play(); };
  const answer = async (a: Answer) => {
    (await getEngine()).pause();
    setAnswers((xs) => [...xs, { louder, a, clip: clipId }]);
    if (round + 1 < ROUNDS) { setRound(round + 1); prepare(); } else setState('done');
  };
  const chosen = answers.filter((x) => x.a !== 0);
  const loudWins = chosen.filter((x) => x.a === x.louder).length;

  return (
    <section class="abx spot vi" aria-live="polite">
      <p class="small note">{t('volume.note')}</p>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
      {state === 'idle' && <button type="button" class="btn btn--solid" disabled={!clips.length} onClick={start}>{t('volume.start')}</button>}
      {state === 'preparing' && <p role="status">{t('spot.preparing')}</p>}
      {state === 'round' && (
        <>
          <p class="spot__level"><strong>{t('spot.round', { n: round + 1, total: ROUNDS })}</strong> · {t(`samples.${clipId}`)}</p>
          <p>{t('volume.question')}</p>
          <div class="ld__pair">
            {([1, 2] as const).map((v) => (
              <div class="ld__ver">
                <button type="button" class="abx__pad" onClick={() => play(v)}><b>{v}</b><span>{t(v === 1 ? 'spot.playA' : 'spot.playB')}</span></button>
                <button type="button" class="btn btn--solid" onClick={() => answer(v)}>{t('volume.better', { n: v })}</button>
              </div>
            ))}
          </div>
          <button type="button" class="btn" onClick={() => answer(0)}>{t('volume.same')}</button>
        </>
      )}
      {state === 'done' && (
        <div class="spot__fb">
          <p class="ld__big">{t('volume.reveal')}</p>
          <p class="abx__score">{chosen.length ? t('volume.result', { k: loudWins, n: chosen.length }) : t('volume.allSame', { n: ROUNDS })}</p>
          <p>{t('volume.explain', { db: formatFixed(DELTA, 1, locale) })}</p>
          <p class="small">{t('volume.caveat')}</p>
          <div class="cluster"><button type="button" class="btn btn--solid" onClick={start}>{t('spot.again')}</button>
            <a class="btn" href={pathFor('exhibit.loudness', locale)}>{t('volume.toRoom')}</a></div>
        </div>
      )}
    </section>
  );
}
