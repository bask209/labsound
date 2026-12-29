/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { formatNumber, pathFor, translate } from '../../lib/i18n';
import { bestFor, listPractice, PRACTICE_EVENT, recordPractice } from '../../lib/engagement/practice';
import ShareCard from '../engage/ShareCard';
import { getAudioContext, mutedPresentation, stopAll, stopAllGeneration } from '../../lib/state/audio';
import { loadManifest, loadVariant } from '../../lib/state/library';
import { playOnce } from '../../lib/state/synth';
import { archiveDays, BANDS, type Band, clueSamples, DURATIONS, filteredExcerpt, fullExcerpt, localDate, puzzleFor, readTries, resultGrid, saveTries, utcDate } from './daily-puzzle';
import { dailyLine } from './daily-lines';
import { CONNECTION, failureCode } from './failure';
import { gameTitle } from './game-titles';
import { nextGame } from './next-game';
import { useStep } from './round';

/** A small spectrum sketch: one hump whose place, left to right, is the band's place from low to high. */
const bandShape = (i: number) => {
  const x = 9 + i * 10.5;
  return `M2 28H${x - 9}C${x - 4} 28 ${x - 5} 4 ${x} 4S${x + 4} 28 ${x + 9} 28H58`;
};

export default function DailyPuzzle({ locale }: { locale: Locale }) {
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, `engGames.${key}`, values);
  const [today, setToday] = useState('');
  const [selected, setSelected] = useState('');
  const [runs, setRuns] = useState(listPractice);
  const [choices, setChoices] = useState<Band[]>([]);
  const [lastHeard, setLastHeard] = useState(-1);
  const [score, setScore] = useState<number | null>(null);
  const [playing, setPlaying] = useState<'clue' | 'full' | null>(null);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState('');
  const [moves, setMoves] = useState(0);
  const [copied, setCopied] = useState<'yes' | 'manual' | null>(null);
  const playback = useRef(0);
  const stage = useStep(String(moves));
  const doneAt = useRef(new Date().toISOString());
  const clipCache = useRef<{ day: string; samples: Float32Array; full: Float32Array; sampleRate: number } | null>(null);
  const day = selected || today;
  const puzzle = puzzleFor(day);
  const saved = runs.find((run) => run.game === 'daily' && run.level === day && run.total === DURATIONS.length);
  const finalScore = score ?? saved?.score ?? null;
  const attempt = Math.min(choices.length, DURATIONS.length - 1);
  const reveal = finalScore !== null;
  const correctAt = DURATIONS.length - (finalScore ?? 0);
  const resultLine = finalScore === null ? '' : dailyLine(locale, finalScore);
  /** Result and public page address only: no parameters, nothing about the visitor. */
  const share = () => [`${t('dailyTitle')} · ${day}`, resultLine, resultGrid(finalScore ?? 0),
    document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? location.origin + pathFor('challenge.daily', locale)].join('\n');
  const earlier = bestFor('daily', undefined, runs.filter((run) => run.level !== day));
  const next = nextGame('daily', runs);
  const dates = today ? archiveDays(today, runs) : [];

  useEffect(() => {
    const updateDay = () => setToday(localDate());
    const updateRuns = () => setRuns(listPractice());
    updateDay();
    document.addEventListener('visibilitychange', updateDay);
    window.addEventListener('focus', updateDay);
    window.addEventListener(PRACTICE_EVENT, updateRuns);
    window.addEventListener('storage', updateRuns);
    return () => {
      playback.current++;
      document.removeEventListener('visibilitychange', updateDay);
      window.removeEventListener('focus', updateDay);
      window.removeEventListener(PRACTICE_EVENT, updateRuns);
      window.removeEventListener('storage', updateRuns);
    };
  }, []);

  // Resume today's puzzle where it was left.
  useEffect(() => { if (today && !selected) setChoices(readTries(today)); }, [today]);

  function openDay(value: string, byButton = false) {
    if (!value || value > today || value === day || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    if (!Number.isFinite(Date.parse(value)) || utcDate(new Date(value)) !== value) return;
    playback.current++;
    stopAll();
    setSelected(value);
    setChoices(value === today ? readTries(value) : []);
    setScore(null);
    setLastHeard(-1);
    setMuted(false);
    setPlaying(null);
    setError('');
    setCopied(null);
    if (byButton) setMoves(moves + 1);
  }

  async function play(kind: 'clue' | 'full' = 'clue') {
    if (!day || playing) return;
    // Keep the selected date stable if the visitor starts just before midnight.
    setSelected(day);
    stopAll();
    const generation = stopAllGeneration();
    const id = ++playback.current;
    const wasMuted = mutedPresentation();
    setPlaying(kind);
    setError('');
    try {
      await getAudioContext();
      if (playback.current !== id || stopAllGeneration() !== generation) return;
      let prepared = clipCache.current;
      if (prepared?.day !== day) {
        const manifest = await loadManifest();
        const clip = manifest.clips.find((item) => item.id === puzzle.clip);
        const master = clip?.variants.find((item) => item.id === 'flac');
        if (!clip || !master) throw new Error('Missing puzzle clip');
        const audio = await loadVariant(clip, master);
        if (playback.current !== id || stopAllGeneration() !== generation) return;
        prepared = { day, sampleRate: audio.sampleRate, samples: filteredExcerpt(audio.float, audio.sampleRate, puzzle.band.hz), full: fullExcerpt(audio.float, audio.sampleRate) };
        clipCache.current = prepared;
      }
      const samples = clueSamples(kind === 'full' ? prepared.full : prepared.samples, prepared.sampleRate, reveal ? DURATIONS.length - 1 : attempt);
      const heard = await playOnce('daily-puzzle', samples, prepared.sampleRate, -26);
      if (playback.current !== id) return;
      if (wasMuted() || heard === 'muted') {
        if (kind === 'clue') setLastHeard(-1);
        setMuted(true);
      } else if (heard === 'completed') {
        if (kind === 'clue') setLastHeard(attempt);
        setMuted(false);
      }
    } catch (cause) {
      if (playback.current === id) setError(failureCode(cause) === CONNECTION ? 'dailyLost' : 'dailyError');
    } finally {
      if (playback.current === id) setPlaying(null);
    }
  }

  function guess(band: Band) {
    if (reveal || !!playing || lastHeard !== attempt || choices.includes(band)) return;
    const answers = [...choices, band];
    setChoices(answers);
    setMoves(moves + 1);
    const over = band === puzzle.band.id || answers.length === DURATIONS.length;
    // Only today's puzzle is kept; archive days start fresh.
    if (day === today) saveTries(day, over ? [] : answers);
    if (over) {
      const points = band === puzzle.band.id ? DURATIONS.length - attempt : 0;
      setScore(points);
      recordPractice({ game: 'daily', level: day, score: points, total: DURATIONS.length });
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(share());
      setCopied('yes');
    } catch {
      setCopied('manual');
    }
  }

  const dayLabel = (value: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));
  const bandLabel = (band: Band) => t(`dailyBands.${band}`);
  const playDuration = reveal ? DURATIONS[3] : DURATIONS[attempt];

  return (
    <section class="game daily" ref={stage}>
      <p class="game__round">{day ? <time dateTime={day}>{dayLabel(day)}</time> : '\u00a0'}</p>
      {!reveal && <div class="daily__clues" aria-hidden="true">
        {DURATIONS.map((seconds, i) => <span key={seconds} data-clue={i < choices.length ? 'used' : i === attempt ? 'now' : 'next'}>{formatNumber(seconds, locale)} s</span>)}
      </div>}
      {!reveal && <p class="daily__attempt" role="status" data-step tabIndex={-1}>
        {choices.length > 0 && <><span class="game__mark" aria-hidden="true">✗</span> {t('dailyMiss', { band: bandLabel(choices[choices.length - 1]) })} </>}
        {t('dailyAttempt', { n: attempt + 1, total: DURATIONS.length })}
      </p>}
      <button type="button" class="btn btn--solid daily__play" disabled={!day} aria-disabled={!!playing} aria-pressed={playing === 'clue'} onClick={() => play()}>
        {playing === 'clue' ? t('dailyPlaying') : t(reveal ? 'dailyClueAgain' : 'dailyPlay', { seconds: formatNumber(playDuration, locale) })}
      </button>
      {error && <p role="alert">{t(error)}</p>}
      {muted && <p role="status">{translate(locale, 'common.mutedReplay')}</p>}
      {reveal ? <div class="game__finish daily__finish" data-step-view="">
        <h2 data-step="" tabIndex={-1}>{resultLine}</h2>
        <p>{t('dailyAnswer', { band: bandLabel(puzzle.band.id), hz: formatNumber(puzzle.band.hz, locale) })}</p>
        <p class="daily__full">
          <button type="button" class="btn" disabled={!day} aria-disabled={!!playing} aria-pressed={playing === 'full'} onClick={() => play('full')}>{t('dailyFull')}</button>
          <span class="small note">{t('dailyFullHint')}</span>
        </p>
        <div class="daily__grid" aria-hidden="true">
          {DURATIONS.map((seconds, i) => <span key={seconds}
            data-result={i < correctAt ? 'miss' : i === correctAt ? 'hit' : 'empty'}>
            {i < correctAt ? '×' : i === correctAt ? '✓' : '·'}
          </span>)}
        </div>
        <p class="game__meaning">{t('dailyMeaning')}</p>
        {earlier && <p class="small game__previous" data-previous-best>{t('previousBest', { score: earlier.score, total: earlier.total })}</p>}
        <div class="cluster">
          <a class="btn btn--solid" data-daily-next href={pathFor(next.id, locale)}>{t('nextGame', { game: gameTitle(locale, next.key) })}</a>
          <span class="daily__copy">
            <button type="button" class="btn" onClick={copy}>{t('dailyCopy')}</button>
            <span role="status">{copied === 'yes' && t('dailyCopied')}</span>
          </span>
          <a class="btn" href={pathFor('exhibit.frequency', locale)}>{t('dailyNext')}</a>
        </div>
        {copied === 'manual' && <label class="daily__manual">{t('dailyManual')}
          <textarea rows={3} readOnly value={share()} ref={(element) => { element?.focus(); element?.select(); }} />
        </label>}
        <p class="small note" data-daily-tomorrow>{t('dailyTomorrow')}</p>
        <ShareCard locale={locale} data={{ game: t('dailyTitle'), kind: 'practice', key: 'daily', score: finalScore ?? 0, total: DURATIONS.length, at: saved?.at ?? doneAt.current, line: resultLine }} />
      </div> : <div class="daily__bands" role="group" aria-label={t('dailyQuestion')}>
        {BANDS.map(({ id }, i) => <button type="button" key={id} class="btn daily__band" data-band={id} data-missed={choices.includes(id) ? '' : undefined}
          disabled={!!playing || lastHeard !== attempt || choices.includes(id)} onClick={() => guess(id)}>
          <svg viewBox="0 0 60 30" aria-hidden="true"><path d={bandShape(i)} /></svg>{bandLabel(id)}</button>)}
      </div>}
      <details class="daily__archive">
        <summary>{t('dailyArchive')}</summary>
        <p class="small note">{t('dailyArchiveNote')}</p>
        <div class="daily__dates">
          {day !== today && <button type="button" class="btn" onClick={() => openDay(today, true)}>{t('dailyToday')}</button>}
          {dates.map((date) => <button type="button" key={date} class="btn" onClick={() => openDay(date, true)} aria-current={day === date ? 'date' : undefined}>
            <time dateTime={date}>{date}</time>
            {runs.some((run) => run.game === 'daily' && run.level === date) && <span class="visually-hidden"> {t('dailyCompleted')}</span>}
          </button>)}
        </div>
        <label class="daily__date-field">{t('dailyDate')}
          <input type="date" max={today} value={day} onChange={(event) => openDay(event.currentTarget.value)} />
        </label>
      </details>
    </section>
  );
}
