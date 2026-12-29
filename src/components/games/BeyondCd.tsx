/**
 * Beyond CD: can you tell the 24-bit / 48 kHz master from a real CD-specification version of the same audio?
 * CD version = master × (−1 dB) → 44.1 kHz (high-quality Kaiser SRC) → 16-bit with TPDF dither → back to 48 kHz,
 * so both play through the identical path at the same level. The difference level is measured and shown.
 * Casual game with instant feedback; expect results near chance (the change is ≤ about −90 dB plus content above ~20 kHz).
 */
import { useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, formatFixed } from '../../lib/i18n';
import { forBeyondCd, loadVariant } from '../../lib/state/library';
import { resample } from '../../lib/dsp/resample';
import { quantize } from '../../lib/dsp/quantize';
import { recordPractice } from '../../lib/engagement/practice';
import { failureCode } from './failure';
import PracticeResult, { type PracticeResultData } from './PracticeResult';
import { drawClip, rnd } from './random';
import Reveal from './Reveal';
import { markOf, Pips, RoundError, useClips, usePads, useStep, Verdict, type Mark } from './round';
import { amplify, raisedPicture, safeBoostDb, subtract, type RevealPicture } from '../../lib/games/reveal';

const ROUNDS = 5, PRE = Math.pow(10, -1 / 20);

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
  const { clips, failed, load } = useClips(forBeyondCd);
  const pads = usePads('beyond-cd');
  const [state, setState] = useState<'idle' | 'preparing' | 'failed' | 'round' | 'feedback' | 'done'>('idle');
  const [round, setRound] = useState(0);
  const [cdIs, setCdIs] = useState<1 | 2>(1);
  const [picked, setPicked] = useState<1 | 2 | null>(null);
  const [score, setScore] = useState(0);
  const [diffDb, setDiffDb] = useState<number | null>(null);
  const [clipId, setClipId] = useState('');
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const [err, setErr] = useState('');
  const [marks, setMarks] = useState<Mark[]>([]);
  const [reveal, setReveal] = useState<{ picture: RevealPicture; raisedDb: number; boost: number } | null>(null);
  const stage = useStep(`${state} ${round}`);

  async function prepare() {
    setState('preparing'); setPicked(null);
    try {
      const clip = drawClip(clips, clipId);
      const a = await loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!);
      await new Promise((r) => setTimeout(r, 30)); // let the "preparing" state paint before the CPU work
      const seed = rnd(2 ** 31);
      const outs = a.float.map((ch, i) => makeCdVersion(ch, a.sampleRate, seed + i));
      let se = 0, ss = 0;
      for (const o of outs) for (let i = 0; i < o.ref.length; i++) { const d = o.cd[i] - o.ref[i]; se += d * d; ss += o.ref[i] * o.ref[i]; }
      setDiffDb(10 * Math.log10(Math.max(se, 1e-30) / Math.max(ss, 1e-30)));
      const mk = (ch: Float32Array[]): DecodedAudio => ({ sourceId: 'beyond-cd', sampleRate: a.sampleRate, channels: ch.length, frames: ch[0].length, float: ch, bitsPerSample: null });
      const refs = outs.map((o) => o.ref), difference = subtract(outs.map((o) => o.cd), refs);
      const boost = safeBoostDb(refs, difference), raised = amplify(difference, boost);
      const c: 1 | 2 = rnd(2) === 0 ? 1 : 2;
      await pads.load([
        { slot: `S${c}`, audio: mk(outs.map((o) => o.cd)), gainDb: -2 },
        { slot: c === 1 ? 'S2' : 'S1', audio: mk(refs), gainDb: -2 },
        { slot: 'D', audio: mk(raised), gainDb: -2 },
      ], 'S1');
      setReveal({ boost, ...raisedPicture(refs, difference, a.sampleRate) });
      setCdIs(c); setClipId(clip.id); setState('round');
    } catch (e) { setErr(failureCode(e)); setState('failed'); }
  }
  const start = () => { setRound(0); setScore(0); setMarks([]); void prepare(); };
  const pick = (v: 1 | 2) => { if (state !== 'round') return; pads.stop(); setPicked(v); setMarks([...marks, markOf(v === cdIs)]); if (v === cdIs) setScore((s) => s + 1); setState('feedback'); };
  const next = () => {
    pads.stop();
    if (round + 1 < ROUNDS) { setRound(round + 1); void prepare(); }
    else {
      setResult(recordPractice({ game: 'beyondcd', score: score, total: ROUNDS }));
      setState('done');
    }
  };

  return (
    <section class="abx spot bcd" ref={stage}>
      {state === 'idle' && !failed && <p class="small">{t('bcd.chance')}</p>}
      {failed && <RoundError locale={locale} code={failed} start onRetry={load} />}
      {state === 'idle' && !failed && <button type="button" class="btn btn--solid" data-step disabled={!clips.length} onClick={start}>{t('bcd.start')}</button>}
      {state === 'preparing' && <p role="status" data-step tabIndex={-1}>{t('bcd.preparing')}</p>}
      {state === 'failed' && <RoundError locale={locale} code={err} onRetry={prepare} />}
      {(state === 'round' || state === 'feedback') && (
        <>
          <h2 class="game__round" data-step={state === 'round' ? 'round' : undefined} tabIndex={-1}>{t('spot.round', { n: round + 1, total: ROUNDS })} · {t(`samples.${clipId}`)}</h2>
          <Pips locale={locale} marks={marks} total={ROUNDS} />
          {state === 'round' && <p class="game__prompt">{t('bcd.question')}</p>}
          <div class="spot__pair">
            {([1, 2] as const).map((v) => (
              <div key={v} class="spot__side">
                <button type="button" class="abx__pad spot__pad" aria-pressed={pads.playing === `S${v}`} onClick={() => pads.play(`S${v}`)}><b aria-hidden="true">{v}</b><span>{t(v === 1 ? 'spot.playA' : 'spot.playB')}</span></button>
                {state === 'round' && <button type="button" class="btn btn--solid" onClick={() => pick(v)}>{t('bcd.pick', { n: v })}</button>}
              </div>
            ))}
          </div>
          {state === 'feedback' && (
            <div class="spot__fb" data-step-view="">
              <Verdict ok={picked === cdIs} data-step>{t(picked === cdIs ? 'bcd.right' : 'bcd.wrong', { n: cdIs })}</Verdict>
              {reveal && <Reveal picture={reveal.picture} label={t('bcd.mapLabel', { db: reveal.raisedDb })}>{t('bcd.map', { db: reveal.raisedDb })}</Reveal>}
              <div class="cluster">
                <button type="button" class="btn btn--solid" onClick={next}>{t(round + 1 === ROUNDS ? 'engGames.finish' : 'engGames.next')}</button>
                {reveal && <button type="button" class="btn" aria-pressed={pads.playing === 'D'} onClick={() => pads.play('D', true)}>{t('bcd.hear', { db: reveal.boost })}</button>}
              </div>
              {diffDb !== null && <p class="small">{t('bcd.diff', { db: formatFixed(diffDb, 1, locale) })}</p>}
            </div>
          )}
        </>
      )}
      {state === 'done' && result && <PracticeResult locale={locale} game="beyondcd" score={score} total={ROUNDS} result={result} marks={marks}
        room={{ id: 'exhibit.microscope', label: t('bcd.toRoom') }} onAgain={start}>
        <p>{t('bcd.explain')}</p>
        <p>{t('bcd.caveat')}</p>
      </PracticeResult>}
      <p class="small note">{t('bcd.note')}</p>
    </section>
  );
}
