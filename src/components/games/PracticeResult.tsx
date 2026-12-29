/** @jsxImportSource preact */
import type { ComponentChildren } from 'preact';
import type { Locale, RouteId } from '../../contracts';
import { useState } from 'preact/hooks';
import { pathFor, translate } from '../../lib/i18n';
import ShareCard from '../engage/ShareCard';
import { gameTitle } from './game-titles';
import { nextGame } from './next-game';
import { Pips, type Mark } from './round';
import type { recordPractice } from '../../lib/engagement/practice';

/** Games about pitch and memory; the blind test, which compares two versions, does not follow from them. */
const HEARING_ONLY = new Set(['pitch', 'memory', 'daily', 'tricks', 'detective']);

export type PracticeResultData = ReturnType<typeof recordPractice>;

interface Props {
  locale: Locale;
  /** Practice game id (for the title on the card and the next game). */
  game: string;
  score: number;
  total: number;
  result: PracticeResultData;
  /** One honest line about what this score can and cannot say. */
  meaning?: string;
  room?: { id: RouteId; label: string };
  onAgain: () => void;
  /** The run, round by round. */
  marks?: Mark[];
  children?: ComponentChildren;
}

export default function PracticeResult({ locale, game, score, total, result, meaning, room, onAgain, marks, children }: Props) {
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, `engGames.${key}`, values);
  const [at] = useState(() => new Date().toISOString());
  const [next] = useState(() => nextGame(game));
  const previous = result.previousBest;
  return (
    <div class="game__finish" data-step-view="">
      <h2 data-step="" tabIndex={-1}>{t('result', { score, total })}</h2>
      {marks && <Pips locale={locale} marks={marks} total={marks.length} />}
      {result.saved && <p class={result.newBest ? 'game__best' : 'small note'}>
        {t(result.newBest ? 'personalBest' : 'saved')}
      </p>}
      {meaning && <p class="game__meaning">{meaning}</p>}
      {previous && <p class="small game__previous" data-previous-best>{t('previousBest', { score: previous.score, total: previous.total })}</p>}
      {children}
      <div class="cluster">
        <button class="btn btn--solid" type="button" onClick={onAgain}>{t('again')}</button>
        <a class="btn" data-next-game href={pathFor(next.id, locale)}>{t('nextGame', { game: gameTitle(locale, next.key) })}</a>
      </div>
      {!HEARING_ONLY.has(game) && <a class="game__room" href={pathFor('challenge.abx', locale)}>{t('toAbx')}</a>}
      {room && <a class="game__room" href={pathFor(room.id, locale)}>{room.label}</a>}
      <ShareCard locale={locale} data={{ game: gameTitle(locale, game), kind: 'practice', key: game, marks, score, total, at }} />
    </div>
  );
}
