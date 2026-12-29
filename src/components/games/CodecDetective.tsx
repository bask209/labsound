/**
 * Codec detective (visual evidence). Each case shows the averaged spectrum of a mystery version, with its measured
 * upper band edge, next to the same recording's lossless master, and three suspects with the edge each usually leaves.
 * Only cases that the shown evidence can settle are dealt (see evidence.ts): one suspect fits, or several do and
 * "insufficient evidence" is right. The edge points to a suspect; it never proves a codec, and the clues say so.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { loadVariant, forListening } from '../../lib/state/library';
import { averageSpectrum, bandEdge } from '../../lib/dsp/avgspec';
import { setupPlot, drawSeries, formatHz } from '../../lib/viz/plot2d';
import { recordPractice } from '../../lib/engagement/practice';
import { CUTS, dealKinds, dealSuspects, fits, FULL_RANGE, NEARLY_FULL, SUSPECTS, TWINS } from './evidence';
import { CONNECTION, failureCode } from './failure';
import PracticeResult, { type PracticeResultData } from './PracticeResult';
import { drawClip, rnd, shuffle } from './random';
import { markOf, Pips, RoundError, useClips, useStep, Verdict, type Mark } from './round';

const LABEL: Record<string, string> = { 'mp3-128': 'MP3 128 kbps', 'mp3-320': 'MP3 320 kbps', 'aac-128': 'AAC 128 kbps', 'opus-64': 'Opus 64 kbps', 'vorbis-q3': 'Vorbis q3' };
const ROUNDS = 5;
const INCONCLUSIVE = 'inconclusive';
type Spec = { freqs: Float64Array; db: Float64Array; edge: number };
type Case = { clip: string; codec: string; answer: string; suspects: string[]; mystery: Spec; master: Spec };

function spec(ch: Float32Array[], sr: number): Spec | null {
  const mid = new Float32Array(ch[0].length);
  for (const c of ch) for (let i = 0; i < mid.length; i++) mid[i] += c[i] / ch.length;
  const s = averageSpectrum(mid, sr); if (!s) return null;
  return { freqs: s.freqs, db: s.db, edge: bandEdge(s.freqs, s.db, 60) / 1000 };
}

export default function CodecDetective({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const { clips, failed, load } = useClips(forListening);
  const [state, setState] = useState<'idle' | 'preparing' | 'failed' | 'case' | 'feedback' | 'done'>('idle');
  const [round, setRound] = useState(0);
  const [current, setCurrent] = useState<Case | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const [err, setErr] = useState('');
  const kinds = useRef<boolean[]>([]);
  const lineup = useRef<string[]>([]);
  const cv = useRef<HTMLCanvasElement>(null);
  const stage = useStep(`${state} ${round}`);

  async function prepare(index: number) {
    setState('preparing'); setPicked(null);
    const clear = kinds.current[index];
    let problem = 'E_DECODE_FAILED';
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        const clip = drawClip(clips.filter(({ id }) => FULL_RANGE.includes(id) || clear && id === NEARLY_FULL), current?.clip ?? '');
        const codec = clear ? lineup.current[(index + attempt) % SUSPECTS.length] : TWINS[rnd(TWINS.length)];
        const variant = clip.variants.find((x) => x.id === codec); if (!variant) continue;
        const [m, x] = await Promise.all([loadVariant(clip, clip.variants.find((y) => y.id === 'flac')!), loadVariant(clip, variant)]);
        const master = spec(m.float, m.sampleRate), mystery = spec(x.float, x.sampleRate);
        const suspects = master && mystery && dealSuspects(codec, mystery.edge, master.edge, clear);
        if (!suspects) continue;
        setCurrent({ clip: clip.id, codec, answer: clear ? codec : INCONCLUSIVE, suspects, mystery, master });
        setState('case');
        return;
      } catch (e) {
        problem = failureCode(e);
        if (problem === CONNECTION) break;
        /* e.g. AAC not decodable in this browser: try another case */
      }
    }
    setErr(problem); setState('failed');
  }
  const start = () => { kinds.current = dealKinds(); lineup.current = shuffle(SUSPECTS); setRound(0); setScore(0); setMarks([]); void prepare(0); };
  const pick = (o: string) => { if (state !== 'case') return; setPicked(o); setMarks([...marks, markOf(o === current?.answer)]); if (o === current?.answer) setScore((s) => s + 1); setState('feedback'); };
  const next = () => {
    if (round + 1 < ROUNDS) { setRound(round + 1); void prepare(round + 1); }
    else {
      setResult(recordPractice({ game: 'detective', score: score, total: ROUNDS }));
      setState('done');
    }
  };

  useEffect(() => {
    const c = cv.current; if (!c || !current) return;
    const { mystery, master } = current;
    // Linear axis: the edges to compare sit between 15 and 24 kHz, which a log axis squeezes into a few pixels.
    const f = setupPlot(c, { min: 0, max: 24000, label: t('spectro.axisFreq'), format: formatHz, ticks: [0, 4000, 8000, 12000, 16000, 20000, 24000] }, { min: -150, max: 0, label: 'dBFS' }, { padding: { l: 52, r: 12 } });
    drawSeries(f, mystery.freqs, mystery.db, f.colors.a, 5);
    drawSeries(f, master.freqs, master.db, f.colors.ink, 1.75, [7, 5]);
    const x = f.xToPx(mystery.edge * 1000);
    f.ctx.strokeStyle = f.colors.b; f.ctx.lineWidth = 2; f.ctx.setLineDash([2, 3]);
    f.ctx.beginPath(); f.ctx.moveTo(x, f.plot.y); f.ctx.lineTo(x, f.plot.y + f.plot.h); f.ctx.stroke(); f.ctx.setLineDash([]);
  }, [current, state]);

  const kHz = (v: number) => formatFixed(v, 1, locale);
  const label = (id: string) => id === INCONCLUSIVE ? t('engGames.detectiveInconclusive') : id === 'flac' ? t('engGames.flac') : LABEL[id];
  const hint = (id: string) => id === INCONCLUSIVE ? t('cdet.hintUnsure') : id === 'flac' ? t('cdet.hintFlac')
    : t('cdet.hintCut', { a: formatNumber(CUTS[id][0], locale), b: formatNumber(CUTS[id][1], locale) });
  const why = ({ codec, answer, suspects, mystery, master }: Case) => {
    const values = { e: kHz(mystery.edge), m: kHz(master.edge), c: label(codec) };
    if (answer !== INCONCLUSIVE) return t(codec === 'flac' ? 'cdet.whyFlac' : 'cdet.whyCut', values);
    const [a, b] = suspects.filter((id) => fits(id, mystery.edge, master.edge));
    return t('cdet.whyTwins', { ...values, a: label(a), b: label(b) });
  };

  return (
    <section class="abx spot cdet" ref={stage}>
      {failed && <RoundError locale={locale} code={failed} start onRetry={load} />}
      {state === 'idle' && !failed && <button type="button" class="btn btn--solid" data-step disabled={!clips.length} onClick={start}>{t('cdet.start')}</button>}
      {state === 'idle' && <p class="small note">{t('cdet.note')}</p>}
      {state === 'preparing' && <p role="status" data-step tabIndex={-1}>{t('cdet.preparing')}</p>}
      {state === 'failed' && <RoundError locale={locale} code={err} onRetry={() => prepare(round)} />}
      {(state === 'case' || state === 'feedback') && current && (
        <>
          <h2 class="game__round" data-step={state === 'case' ? 'round' : undefined} tabIndex={-1}>{t('cdet.case', { n: round + 1, total: ROUNDS })} · {t(`samples.${current.clip}`)}</h2>
          <Pips locale={locale} marks={marks} total={ROUNDS} />
          <figure class="cdet__fig">
            <canvas ref={cv} class="ff__plot" role="img" aria-label={t('cdet.chartLabel', { e: kHz(current.mystery.edge), m: kHz(current.master.edge) })} />
            <figcaption class="small">
              <span class="cdet__key cdet__key--mystery">{t('cdet.mystery')}</span> <span class="cdet__key cdet__key--master">{t('cdet.master')}</span> <span class="cdet__key cdet__key--edge">{t('cdet.edgeReadout', { e: kHz(current.mystery.edge), m: kHz(current.master.edge) })}</span>
            </figcaption>
          </figure>
          <p class="game__prompt" id="cdet-question">{t('cdet.question')}</p>
          <div class="game__options cdet__options" role="group" aria-labelledby="cdet-question">
            {[...current.suspects, INCONCLUSIVE].map((o) => {
              const mark = state !== 'feedback' ? '' : o === current.answer ? 'is-right' : o === picked ? 'is-wrong' : '';
              return <button key={o} type="button" class={`btn ${mark}`} disabled={state === 'feedback'} onClick={() => pick(o)}>
                <span>{mark && <span aria-hidden="true">{mark === 'is-right' ? '✓ ' : '✗ '}</span>}{label(o)}</span> <small>{hint(o)}</small>
              </button>;
            })}
          </div>
          {state === 'feedback' && (
            <div class="spot__fb" data-step-view="">
              <Verdict ok={picked === current.answer} data-step>{t(picked === current.answer ? 'cdet.right' : 'cdet.wrong', { c: label(current.answer) })}</Verdict>
              <p>{why(current)}</p>
              <button type="button" class="btn btn--solid" onClick={next}>{t(round + 1 === ROUNDS ? 'engGames.finish' : 'engGames.next')}</button>
            </div>
          )}
          {state === 'case' && <p class="small note">{t('cdet.ranges')}</p>}
        </>
      )}
      {state === 'done' && result && <PracticeResult locale={locale} game="detective" score={score} total={ROUNDS} result={result} marks={marks}
        meaning={t('engGames.meaningDetective')} room={{ id: 'exhibit.lossy', label: t('cdet.toRoom') }} onAgain={start}>
        <p>{t('cdet.explain')}</p>
      </PracticeResult>}
    </section>
  );
}
