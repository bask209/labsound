/**
 * "Guess first, then hear" prompt (engagement idea #2). Shared by all rooms.
 * The visitor picks an option (optional: they can skip by just playing). The parent decides when the
 * answer is revealed, usually after the visitor has made the sound themselves, and passes `revealed`.
 * It never stores anything. In blind tests it must not be used (it would reveal answers).
 */
import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Locale } from '../../contracts';
import { translate } from '../../lib/i18n';

export interface PredictOption { id: string; label: string }

export default function Predict({ locale, question, options, correct, revealed, nextAction, onGuess, children }: {
  locale: Locale;
  question: string;
  options: PredictOption[];
  /** Id of the right option, if the question has one. Omit for open questions. */
  correct?: string;
  /** Show the answer/explanation (children). Parent sets this after the visitor acts. */
  revealed: boolean;
  nextAction?: string;
  onGuess?: (id: string) => void;
  /** The reveal: what happened and why, in one or two sentences. */
  children?: ComponentChildren;
}) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [guess, setGuess] = useState<string | null>(null);
  const verdict = revealed && guess && correct ? (guess === correct ? 'right' : 'wrong') : null;
  return (
    <div class="predict" data-verdict={verdict ?? undefined}>
      <p class="predict__q">{question}</p>
      <div class="predict__opts" role="group" aria-label={t('engCore.predict.guessLabel')}>
        {options.map((o) => (
          <button type="button" class="predict__opt" aria-pressed={guess === o.id}
            data-correct={revealed && correct === o.id ? '' : undefined}
            onClick={() => { setGuess(o.id); onGuess?.(o.id); }}>{o.label}</button>
        ))}
      </div>
      <p class="predict__hint small" aria-live="polite">
        {revealed
          ? (verdict === 'right' ? t('engCore.predict.right') : verdict === 'wrong' ? t('engCore.predict.wrong') : null)
          : guess ? (nextAction ?? t('engCore.predict.nowListen')) : t('engCore.predict.optional')}
      </p>
      {revealed && children && <div class="predict__reveal">{children}</div>}
    </div>
  );
}
