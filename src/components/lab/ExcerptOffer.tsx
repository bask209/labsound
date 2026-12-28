/** @jsxImportSource preact */
/** The way forward when a file is too long for the memory budget: pick where a 30-second part starts. */
import { useId, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate } from '../../lib/i18n';
import { EXCERPT_SECONDS, formatStart, parseStart, type Excerpt } from '../../lib/compare/excerpt';

/** For example "30 s excerpt from 1:05". */
export function excerptLabel(locale: Locale, { startSeconds, seconds }: Excerpt): string {
  return translate(locale, 'lab.excerptLabel', { n: Math.round(seconds), start: formatStart(startSeconds) });
}

export default function ExcerptOffer({ locale, totalSeconds, disabled, onUse, useKey }: {
  locale: Locale; totalSeconds?: number; disabled?: boolean; /** Full message key for the button, with {n}. */ useKey?: string; onUse: (startSeconds: number) => void;
}) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, `lab.${k}`, p);
  const id = useId();
  const [value, setValue] = useState('0:00');
  const [invalid, setInvalid] = useState(false);
  return (
    <form class="lab__excerpt" noValidate onSubmit={(event) => {
      event.preventDefault();
      const start = parseStart(value);
      setInvalid(start === null);
      if (start !== null) onUse(totalSeconds === undefined ? start : Math.max(0, Math.min(start, totalSeconds - EXCERPT_SECONDS)));
    }}>
      <div class="field">
        <label for={id}>{t('excerptStart')}</label>
        <input id={id} type="text" inputMode="text" autoComplete="off" value={value} disabled={disabled}
          aria-invalid={invalid} aria-describedby={`${id}-hint`} onInput={(event) => { setValue(event.currentTarget.value); setInvalid(false); }} />
      </div>
      <button type="submit" class="btn btn--solid" disabled={disabled}>{useKey ? translate(locale, useKey, { n: EXCERPT_SECONDS }) : t('excerptUse', { n: EXCERPT_SECONDS })}</button>
      <p id={`${id}-hint`} class={invalid ? 'error' : 'small'} role={invalid ? 'alert' : undefined}>
        {invalid ? t('excerptInvalid') : totalSeconds === undefined ? t('excerptExample') : t('excerptTotal', { total: formatStart(totalSeconds) })}
      </p>
    </form>
  );
}
