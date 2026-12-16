/**
 * Codec detective (visual evidence). Each case shows the averaged spectrum of a mystery version, with its
 * measured upper band edge, next to the same recording's lossless master. Pick the codec from four suspects.
 * Teaching points (measured on our files, docs/review/evidence/band-edges.txt): lower edges usually mean lower
 * bitrate; but a lossless file can be band-limited (piano master ends near 6 kHz), and Opus can ADD energy above
 * the original's edge. Evidence, not proof.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip, forListening } from '../../lib/state/library';
import { averageSpectrum, bandEdge } from '../../lib/dsp/avgspec';
import { setupPlot, drawSeries, formatHz } from '../../lib/viz/plot2d';

import { recordPractice } from '../../lib/engagement/practice';
import PracticeResult, { type PracticeResultData } from './PracticeResult';

const SUSPECTS = ['flac', 'mp3-128', 'mp3-320', 'aac-128', 'opus-64', 'vorbis-q3'];
const LABEL: Record<string, string> = { 'mp3-128': 'MP3 128 kbps', 'mp3-320': 'MP3 320 kbps', 'aac-128': 'AAC 128 kbps', 'opus-64': 'Opus 64 kbps', 'vorbis-q3': 'Vorbis q3' };
const ROUNDS = 5;
const INCONCLUSIVE = 'inconclusive';
const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const shuffle = <T,>(a: T[]) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = rnd(i + 1); [x[i], x[j]] = [x[j], x[i]]; } return x; };
type Spec = { freqs: Float64Array; db: Float64Array; edge: number };

function spec(ch: Float32Array[], sr: number): Spec | null {
  const mid = new Float32Array(ch[0].length);
  for (const c of ch) for (let i = 0; i < mid.length; i++) mid[i] += c[i] / ch.length;
  const s = averageSpectrum(mid, sr); if (!s) return null;
  return { freqs: s.freqs, db: s.db, edge: bandEdge(s.freqs, s.db, 60) };
}

export default function CodecDetective({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [clips, setClips] = useState<Clip[]>([]);
  const [state, setState] = useState<'idle' | 'preparing' | 'case' | 'feedback' | 'done'>('idle');
  const [round, setRound] = useState(0);
  const [truth, setTruth] = useState('');
  const [options, setOptions] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [mystery, setMystery] = useState<Spec | null>(null);
  const [master, setMaster] = useState<Spec | null>(null);
  const [clipId, setClipId] = useState('');
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);

  useEffect(() => { loadManifest().then((m) => setClips(m.clips.filter(forListening))).catch(() => setErr('E_INTERNAL')); }, []);

  async function prepare(index: number) {
    setState('preparing'); setPicked(null); setErr(null);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const clip = clips[rnd(clips.length)], v = index === 0 ? 'flac' : SUSPECTS[rnd(SUSPECTS.length)];
        const variant = clip.variants.find((x) => x.id === v); if (!variant) continue;
        const [m, x] = await Promise.all([loadVariant(clip, clip.variants.find((y) => y.id === 'flac')!), loadVariant(clip, variant)]);
        const sm = spec(m.float, m.sampleRate), sx = spec(x.float, x.sampleRate);
        if (!sm || !sx) continue;
        setMaster(sm); setMystery(sx); setClipId(clip.id);
        setTruth(index === 0 ? INCONCLUSIVE : v);
        setOptions(index === 0
          ? ['flac', 'mp3-320', INCONCLUSIVE]
          : shuffle([v, ...shuffle(SUSPECTS.filter((s) => s !== v)).slice(0, 3)]));
        setState('case'); return;
      } catch { /* e.g. AAC not decodable in this browser: try another case */ }
    }
    setErr('E_DECODE_FAILED'); setState('idle');
  }
  const start = () => { setRound(0); setScore(0); void prepare(0); };
  const pick = (o: string) => { setPicked(o); if (o === truth) setScore((s) => s + 1); setState('feedback'); };
  const next = () => {
    if (round + 1 < ROUNDS) { setRound(round + 1); void prepare(round + 1); }
    else {
      setResult(recordPractice({ game: 'detective', score: score, total: ROUNDS }));
      setState('done');
    }
  };

  useEffect(() => {
    const c = cv.current; if (!c || !mystery || !master) return;
    const f = setupPlot(c, { min: 20, max: 24000, scale: 'log', label: t('spectro.axisFreq'), format: formatHz }, { min: -150, max: 0, label: 'dBFS' });
    const hz = (s: Spec) => Array.from(s.freqs);
    drawSeries(f, hz(master), master.db, f.colors.ink2, 1.2, [5, 4]);
    drawSeries(f, hz(mystery), mystery.db, f.colors.room, 2);
    const x = f.xToPx(Math.max(20, mystery.edge));
    f.ctx.strokeStyle = f.colors.b; f.ctx.lineWidth = 2; f.ctx.setLineDash([2, 3]);
    f.ctx.beginPath(); f.ctx.moveTo(x, f.plot.y); f.ctx.lineTo(x, f.plot.y + f.plot.h); f.ctx.stroke(); f.ctx.setLineDash([]);
  }, [mystery, master, state]);

  const kHz = (v: number) => formatFixed(v / 1000, 1, locale);
  const clue = () => {
    if (!mystery || !master) return '';
    if (truth === INCONCLUSIVE) return t('engGames.detectiveWhy');
    if (truth === 'flac' && master.edge < 15000) return t('cdet.clueBandLimitedLossless', { e: kHz(master.edge) });
    if (mystery.edge > master.edge + 1500) return t('cdet.clueAdded', { e: kHz(mystery.edge), m: kHz(master.edge) });
    if (master.edge - mystery.edge > 1500) return t('cdet.clueCut', { e: kHz(mystery.edge), m: kHz(master.edge) });
    return t('cdet.clueSame', { e: kHz(mystery.edge) });
  };

  const label = (id: string) => id === INCONCLUSIVE ? t('engGames.detectiveInconclusive') : id === 'flac' ? t('engGames.flac') : LABEL[id];
  const question = t(truth === INCONCLUSIVE ? 'engGames.detectiveQuestion' : 'cdet.question');

  return (
    <section class="abx spot cdet" aria-live="polite">
      <p class="small note">{t('cdet.note')}</p>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
      {state === 'idle' && <button type="button" class="btn btn--solid" disabled={!clips.length} onClick={start}>{t('cdet.start')}</button>}
      {state === 'preparing' && <p role="status">{t('cdet.preparing')}</p>}
      {(state === 'case' || state === 'feedback') && mystery && master && (
        <>
          <p class="spot__level"><strong>{t('cdet.case', { n: round + 1, total: ROUNDS })}</strong> · {t(`samples.${clipId}`)}</p>
          <figure class="panel cdet__fig">
            <canvas ref={cv} class="ff__plot" role="img" aria-label={t('cdet.chartLabel', { e: kHz(mystery.edge), m: kHz(master.edge) })} />
            <figcaption class="small"><span class="k k--muted">{t('cdet.master')}</span> · <span class="k k--s">{t('cdet.mystery')}</span> · {t('cdet.edgeReadout', { e: kHz(mystery.edge), m: kHz(master.edge) })}</figcaption>
          </figure>
          <p>{question}</p>
          <div class="cluster" role="group" aria-label={question}>
            {options.map((o) => <button type="button" class={`btn${state === 'feedback' && o === truth ? ' btn--solid' : ''}`} disabled={state === 'feedback'} onClick={() => pick(o)}>{label(o)}</button>)}
          </div>
          {state === 'feedback' && (
            <div class="spot__fb">
              <p class="ld__big">{truth === INCONCLUSIVE ? label(truth) : t(picked === truth ? 'cdet.right' : 'cdet.wrong', { c: label(truth) })}</p>
              <p>{clue()}</p>
              <button type="button" class="btn btn--solid" onClick={next}>{t(round + 1 === ROUNDS ? 'engGames.finish' : 'engGames.next')}</button>
            </div>
          )}
        </>
      )}
      {state === 'done' && result && <PracticeResult locale={locale} score={score} total={ROUNDS} result={result}
        next="exhibit.lossy" invitation={t('cdet.toRoom')} onAgain={() => setState('idle')}>
        <p>{t('cdet.explain')}</p>
      </PracticeResult>}
    </section>
  );
}
