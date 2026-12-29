/**
 * Stereo detective: one of two versions of a real stereo recording has a stereo modification
 * (swap L/R, fold to mono, flip the polarity of R, or halve the width). Step 1: find the altered version.
 * Step 2: name the change. Instant feedback (casual game). Both versions are RMS-matched (mono fold and
 * width change alter level), so loudness is not a clue.
 */
import { useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { formatNumber, pathFor, translate } from '../../lib/i18n';
import { loadVariant, forStereoScoring } from '../../lib/state/library';
import { recordPractice } from '../../lib/engagement/practice';
import { failureCode } from './failure';
import PracticeResult, { type PracticeResultData } from './PracticeResult';
import { drawClip, rnd } from './random';
import Reveal from './Reveal';
import { Pips, RoundError, useClips, usePads, useStep, Verdict, type Mark } from './round';
import { scopePicture, type RevealPicture } from '../../lib/games/reveal';

const MODS = ['swap', 'mono', 'polarity', 'narrow'] as const;
type Mod = (typeof MODS)[number];
const ROUNDS = 4;

export function applyMod(L: Float32Array, R: Float32Array, m: Mod): [Float32Array, Float32Array] {
  const n = L.length, l = new Float32Array(n), r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = L[i], b = R[i];
    if (m === 'swap') { l[i] = b; r[i] = a; }
    else if (m === 'mono') { l[i] = r[i] = (a + b) / 2; }
    else if (m === 'polarity') { l[i] = a; r[i] = -b; }
    else { const mid = (a + b) / 2, side = (a - b) / 4; l[i] = mid + side; r[i] = mid - side; } // width 50 %
  }
  return [l, r];
}
const power = (ch: Float32Array[]) => { let s = 0, n = 0; for (const c of ch) { for (let i = 0; i < c.length; i++) s += c[i] * c[i]; n += c.length; } return s / Math.max(1, n); };

export default function StereoDetective({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const { clips, failed, load } = useClips(forStereoScoring);
  const pads = usePads('stereo-detective');
  const [state, setState] = useState<'idle' | 'preparing' | 'failed' | 'find' | 'name' | 'feedback' | 'done'>('idle');
  const [round, setRound] = useState(0);
  const [clipId, setClipId] = useState('');
  const [mod, setMod] = useState<Mod>('swap');
  const [altered, setAltered] = useState<1 | 2>(1);
  const [found, setFound] = useState<boolean | null>(null);
  const [named, setNamed] = useState<Mod | null>(null);
  const [score, setScore] = useState({ found: 0, named: 0 });
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const [err, setErr] = useState('');
  const [marks, setMarks] = useState<Mark[]>([]);
  const [picture, setPicture] = useState<RevealPicture | null>(null);
  const stage = useStep(`${state} ${round}`);

  async function prepare() {
    setState('preparing'); setFound(null); setNamed(null);
    try {
      const clip = drawClip(clips, clipId);
      const a = await loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!);
      if (a.float.length < 2) throw { code: 'E_INTERNAL' };
      const m = MODS[rnd(MODS.length)];
      const [l, r] = applyMod(a.float[0], a.float[1], m);
      // RMS-matched without boosting above −3 dB: if the modified version is quieter, lower the original instead
      const delta = 10 * Math.log10(power(a.float) / Math.max(1e-20, power([l, r])));
      const gOrig = -3 - Math.max(0, delta), gMod = gOrig + delta;
      const mk = (ch: Float32Array[]): DecodedAudio => ({ sourceId: 'stereo-detective', sampleRate: a.sampleRate, channels: 2, frames: ch[0].length, float: ch, bitsPerSample: null });
      const alt: 1 | 2 = rnd(2) === 0 ? 1 : 2;
      await pads.load([
        { slot: `S${alt}`, audio: mk([l, r]), gainDb: gMod },
        { slot: alt === 1 ? 'S2' : 'S1', audio: mk(a.float), gainDb: gOrig },
      ], 'S1');
      setPicture(alt === 1 ? scopePicture([[l, r], a.float], [gMod, gOrig]) : scopePicture([a.float, [l, r]], [gOrig, gMod]));
      setClipId(clip.id); setMod(m); setAltered(alt); setState('find');
    } catch (e) { setErr(failureCode(e)); setState('failed'); }
  }
  const start = () => { setRound(0); setMarks([]); setScore({ found: 0, named: 0 }); void prepare(); };
  const pick = (v: 1 | 2) => { if (state !== 'find' || !pads.canAnswer()) return; const ok = v === altered; setFound(ok); setScore((s) => ({ ...s, found: s.found + (ok ? 1 : 0) })); setState('name'); };
  const name = (m: Mod) => { if (state !== 'name' || !pads.canAnswer()) return; pads.stop(); setNamed(m); setMarks([...marks, found && m === mod ? 'hit' : found || m === mod ? 'half' : 'miss']); setScore((s) => ({ ...s, named: s.named + (m === mod ? 1 : 0) })); setState('feedback'); };
  const next = () => {
    pads.stop();
    if (round + 1 < ROUNDS) { setRound(round + 1); void prepare(); }
    else {
      setResult(recordPractice({ game: 'stereo', score: score.found + score.named, total: ROUNDS * 2 }));
      setState('done');
    }
  };

  return (
    <section class="abx spot sd" ref={stage}>
      {state === 'idle' && !failed && <p class="small">{t('sdet.chance')}</p>}
      {failed && <RoundError locale={locale} code={failed} start onRetry={load} />}
      {state === 'idle' && !failed && <button type="button" class="btn btn--solid" data-step disabled={!clips.length} onClick={start}>{t('sdet.start')}</button>}
      {state === 'preparing' && <p role="status" data-step tabIndex={-1}>{t('spot.preparing')}</p>}
      {state === 'failed' && <RoundError locale={locale} code={err} onRetry={prepare} />}
      {(state === 'find' || state === 'name' || state === 'feedback') && (
        <>
          <h2 class="game__round" data-step={state === 'find' ? 'round' : undefined} tabIndex={-1}>{t('spot.round', { n: round + 1, total: ROUNDS })}</h2>
          <Pips locale={locale} marks={marks} total={ROUNDS} />
          {state !== 'feedback' && <p class="game__prompt" data-step={state === 'name' ? '' : undefined} tabIndex={-1}>{t(state === 'find' ? 'sdet.find' : 'sdet.name')}</p>}
          {pads.muted && <p role="status">{t('common.mutedReplay')}</p>}
          <div class="spot__pair">
            {([1, 2] as const).map((v) => (
              <div key={v} class="spot__side">
                <button type="button" class="abx__pad spot__pad" aria-pressed={pads.playing === `S${v}`} onClick={() => pads.play(`S${v}`)}><b aria-hidden="true">{v}</b><span>{t(v === 1 ? 'spot.playA' : 'spot.playB')}</span></button>
                {state === 'find' && <button type="button" class="btn btn--solid" disabled={pads.muted} onClick={() => pick(v)}>{t('sdet.altered', { n: v })}</button>}
              </div>
            ))}
          </div>
          {state === 'name' && (
            <div class="cluster" role="group" aria-label={t('sdet.name')}>
              {MODS.map((m) => <button key={m} type="button" class="btn" disabled={pads.muted} onClick={() => name(m)}>{t(`sdet.mod_${m}`)}</button>)}
            </div>
          )}
          {state === 'feedback' && (
            <div class="spot__fb" data-step-view="">
              <div class="sd__verdicts" data-step tabIndex={-1}>
                <Verdict ok={!!found} label={t('sdet.whichVersion')}>{t(found ? 'sdet.foundYes' : 'sdet.foundNo', { n: altered })}</Verdict>
                <Verdict ok={named === mod} label={t('sdet.whichChange')}>{t(named === mod ? 'sdet.namedYes' : 'sdet.namedNo', { mod: t(`sdet.mod_${mod}`) })}</Verdict>
              </div>
              {picture && <Reveal picture={picture} marked={altered === 1 ? 0 : 1} label={t('sdet.mapLabel', { n: altered, see: t(`sdet.map_${mod}`) })}>
                <strong class="reveal__names"><span>{t('sdet.version', { n: 1 })}</span><span>{t('sdet.version', { n: 2 })}</span></strong>
                {t(`sdet.map_${mod}`)} {t('sdet.mapHow')}
              </Reveal>}
              <p>{t(`sdet.why_${mod}`)}</p>
              <button type="button" class="btn btn--solid" onClick={next}>{t(round + 1 === ROUNDS ? 'engGames.finish' : 'engGames.next')}</button>
            </div>
          )}
        </>
      )}
      {state === 'done' && result && <PracticeResult locale={locale} game="stereo" score={score.found + score.named} total={ROUNDS * 2} result={result} marks={marks}
        meaning={t('engGames.meaningChance', { n: formatNumber(ROUNDS / 2 + ROUNDS / MODS.length, locale), total: ROUNDS * 2 })}
        room={{ id: 'exhibit.stereo', label: t('sdet.toRoom') }} onAgain={start}>
        <p>{t('sdet.final', { f: score.found, n2: score.named, n: ROUNDS })}</p>
      </PracticeResult>}
      <p class="small note">{t('sdet.note')} <a href={pathFor('soundCheck', locale)}>{t('common.testSetup')}</a></p>
    </section>
  );
}
