/** @jsxImportSource preact */
import type { ComponentChildren } from 'preact';
import type { Locale, RouteId } from '../../contracts';
import { pathFor, translate } from '../../lib/i18n';
import type { recordPractice } from '../../lib/engagement/practice';

export type PracticeResultData = ReturnType<typeof recordPractice>;

interface Props {
  locale: Locale;
  score: number;
  total: number;
  result: PracticeResultData;
  next: RouteId;
  invitation: string;
  onAgain: () => void;
  children?: ComponentChildren;
}

export default function PracticeResult({ locale, score, total, result, next, invitation, onAgain, children }: Props) {
  const t = (key: string, values?: Record<string, number>) => translate(locale, `engGames.${key}`, values);
  return (
    <div class="game__finish" ref={(element) => element?.focus({ preventScroll: true })} tabIndex={-1}>
      <h2>{t('result', { score, total })}</h2>
      {result.saved && <p class={result.newBest ? 'game__best' : 'small note'}>
        {t(result.newBest ? 'personalBest' : 'saved')}
      </p>}
      {children}
      <div class="cluster">
        <a class="btn btn--solid" href={pathFor(next, locale)}>{invitation}</a>
        <button class="btn" type="button" onClick={onAgain}>{t('again')}</button>
      </div>
    </div>
  );
}
