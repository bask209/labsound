/**
 * Beyond CD: can you tell the 24-bit / 48 kHz master from a real CD-specification version of the same audio?
 * CD version = master × (−1 dB) → 44.1 kHz (high-quality Kaiser SRC) → 16-bit with TPDF dither → back to 48 kHz,
 * so both play through the identical path at the same level. The difference level is measured and shown.
 * Casual game with instant feedback; expect results near chance (the change is ≤ about −90 dB plus content above ~20 kHz).
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, formatFixed } from '../../lib/i18n';
import { forBeyondCd, loadManifest, loadVariant, type Clip } from '../../lib/state/library';
import { getEngine, claim } from '../../lib/state/session';
import { resample } from '../../lib/dsp/resample';
import { quantize } from '../../lib/dsp/quantize';

import { recordPractice } from '../../lib/engagement/practice';
import PracticeResult, { type PracticeResultData } from './PracticeResult';

const ROUNDS = 5, PRE = Math.pow(10, -1 / 20);
const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

/** Returns [master scaled by −1 dB, CD-spec version at the same rate and length], per channel. */
export function makeCdVersion(ch: Float32Array, rate: number, seed: number): { ref: Float32Array; cd: Float32Array } {
  const ref = Float32Array.from(ch, (v) => v * PRE);
  const at441 = resample(ref, rate, 44100, { quality: 'high' });
  const q = quantize(Float64Array.from(at441), 16, { dither: 'tpdf', seed });
  const back = resample(Float32Array.from(q.y), 44100, rate, { quality: 'high' });
  const cd = new Float32Array(ref.length); cd.set(back.subarray(0, ref.length));
  return { ref, cd };
}

export default function BeyondCd({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [clips, setClips] = useState<Clip[]>([]);
  const [state, setState] = useState<'idle' | 'preparing' | 'round' | 'feedback' | 'done'>('idle');
  const [round, setRound] = useState(0);
  const [cdIs, setCdIs] = useState<1 | 2>(1);
  const [picked, setPicked] = useState<1 | 2 | null>(null);
  const [score, setScore] = useState(0);
  const [diffDb, setDiffDb] = useState<number | null>(null);
  const [clipId, setClipId] = useState('');
  const [playing, setPlaying] = useState(false);
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const unsub = useRef<(() => void) | null>(null);

  useEffect(() => { loadManifest().then((m) => setClips(m.clips.filter(forBeyondCd))).catch(() => setErr('E_INTERNAL')); return () => unsub.current?.(); }, []);

  async function prepare() {
    setState('preparing'); setPicked(null); setErr(null);
    try {
      const clip = clips[rnd(clips.length)];
      const a = await loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!);
      await new Promise((r) => setTimeout(r, 30)); // let the "preparing" state paint before the CPU work
      const seed = rnd(2 ** 31);
      const outs = a.float.map((ch, i) => makeCdVersion(ch, a.sampleRate, seed + i));
      let se = 0, ss = 0;
      for (const o of outs) for (let i = 0; i < o.ref.length; i++) { const d = o.cd[i] - o.ref[i]; se += d * d; ss += o.ref[i] * o.ref[i]; }
      setDiffDb(10 * Math.log10(Math.max(se, 1e-30) / Math.max(ss, 1e-30)));
      const mk = (ch: Float32Array[]): DecodedAudio => ({ sourceId: 'beyond-cd', sampleRate: a.sampleRate, channels: ch.length, frames: ch[0].length, float: ch, bitsPerSample: null });
      const c: 1 | 2 = rnd(2) === 0 ? 1 : 2;
      const engine = await getEngine(); claim('beyond-cd'); engine.stop(); engine.setLoop(null);
      await engine.load(c === 1 ? 'S1' : 'S2', mk(outs.map((o) => o.cd)), -2);
      await engine.load(c === 1 ? 'S2' : 'S1', mk(outs.map((o) => o.ref)), -2);
      engine.switchTo('S1');
      unsub.current?.(); unsub.current = engine.onState((s) => setPlaying(s.status === 'playing'));
      setCdIs(c); setClipId(clip.id); setState('round');
    } catch (e: any) { setErr(e?.code ?? 'E_DECODE_FAILED'); setState('idle'); }
  }
  const start = () => { setRound(0); setScore(0); prepare(); };
  const play = async (v: 1 | 2) => { const e = await getEngine(); e.switchTo(v === 1 ? 'S1' : 'S2'); if (!playing) await e.play(); };
  const pick = (v: 1 | 2) => { if (state !== 'round') return; void getEngine().then((e) => e.pause()); setPicked(v); if (v === cdIs) setScore((s) => s + 1); setState('feedback'); };
  const next = () => {
    if (round + 1 < ROUNDS) { setRound(round + 1); void prepare(); }
    else {
      setResult(recordPractice({ game: 'beyondcd', score: score, total: ROUNDS }));
      setState('done');
    }
  };

  return (
    <section class="abx spot bcd" aria-live="polite">
      <p class="small note">{t('bcd.note')}</p>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
      {state === 'idle' && <button type="button" class="btn btn--solid" disabled={!clips.length} onClick={start}>{t('bcd.start')}</button>}
      {state === 'preparing' && <p role="status">{t('bcd.preparing')}</p>}
      {(state === 'round' || state === 'feedback') && (
        <>
          <p class="spot__level"><strong>{t('spot.round', { n: round + 1, total: ROUNDS })}</strong> · {t(`samples.${clipId}`)}</p>
          <p>{t('bcd.question')}</p>
          <div class="spot__pair">
            {([1, 2] as const).map((v) => (
              <div class={`spot__side${state === 'feedback' && v === cdIs ? ' is-master' : ''}`}>
                <button type="button" class="abx__pad spot__pad" onClick={() => play(v)}><b>{v}</b><span>{t(v === 1 ? 'spot.playA' : 'spot.playB')}</span></button>
                <button type="button" class="btn btn--solid" disabled={state === 'feedback'} onClick={() => pick(v)}>{t('bcd.pick', { n: v })}</button>
              </div>
            ))}
          </div>
          {state === 'feedback' && (
            <div class="spot__fb">
              <p class="ld__big">{picked === cdIs ? t('bcd.right', { n: cdIs }) : t('bcd.wrong', { n: cdIs })}</p>
              {diffDb !== null && <p>{t('bcd.diff', { db: formatFixed(diffDb, 1, locale) })}</p>}
              <button type="button" class="btn btn--solid" onClick={next}>{t(round + 1 === ROUNDS ? 'engGames.finish' : 'engGames.next')}</button>
            </div>
          )}
        </>
      )}
      {state === 'done' && result && <PracticeResult locale={locale} score={score} total={ROUNDS} result={result}
        next="exhibit.microscope" invitation={t('bcd.toRoom')} onAgain={() => setState('idle')}>
        <p>{t('bcd.explain')}</p>
        <p>{t('bcd.caveat')}</p>
      </PracticeResult>}
    </section>
  );
}
