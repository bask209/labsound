/** @jsxImportSource preact */
import type { ComponentChildren } from 'preact';
import type { Locale, RouteId } from '../../contracts';
import { useState } from 'preact/hooks';
import { pathFor, translate } from '../../lib/i18n';
import ShareCard from '../engage/ShareCard';
import { gameTitle } from './game-titles';
import type { recordPractice } from '../../lib/engagement/practice';

export type PracticeResultData = ReturnType<typeof recordPractice>;

interface Props {
  locale: Locale;
  /** Practice game id (for the title on the card). */
  game: string;
  score: number;
  total: number;
  result: PracticeResultData;
  next: RouteId;
  invitation: string;
  onAgain: () => void;
  children?: ComponentChildren;
}

export default function PracticeResult({ locale, game, score, total, result, next, invitation, onAgain, children }: Props) {
  const t = (key: string, values?: Record<string, number>) => translate(locale, `engGames.${key}`, values);
  const [at] = useState(() => new Date().toISOString());
  const ratio = total > 0 ? score / total : 0;
  const previous = result.previousBest;
  return (
    <div class="game__finish" ref={(element) => element?.focus({ preventScroll: true })} tabIndex={-1}>
      <h2>{t('result', { score, total })}</h2>
      {result.saved && <p class={result.newBest ? 'game__best' : 'small note'}>
        {t(result.newBest ? 'personalBest' : 'saved')}
      </p>}
      <p class="game__meaning">{t(ratio >= 0.8 ? 'meaningHigh' : ratio >= 0.5 ? 'meaningMid' : 'meaningLow')}</p>
      {previous && <p class="small game__previous" data-previous-best>{t('previousBest', { score: previous.score, total: previous.total })}</p>}
      {children}
      <div class="cluster">
        <a class="btn btn--solid" href={pathFor(next, locale)}>{invitation}</a>
        <button class="btn" type="button" onClick={onAgain}>{t('again')}</button>
      </div>
      <ShareCard locale={locale} data={{ game: gameTitle(locale, game), kind: 'practice', score, total, at }} />
    </div>
  );
}
