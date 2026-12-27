/** @jsxImportSource preact */
import type { Locale } from '../contracts';
import { formatNumber, translate } from '../lib/i18n';
import type { ClipLoad } from './useClipLoad';

/** Says what can be played while a recording downloads, and when the whole of it is waiting for the next Play. */
export default function ClipLoadStatus({ locale, load, seconds = 2, ready = !!load.prefix, waiting = false }: {
  locale: Locale;
  /** `prefix` only has to say whether something can already be played. */
  load: Pick<ClipLoad, 'progress' | 'loading' | 'error' | 'retry'> & { prefix: unknown };
  /** Length of the excerpt that plays before the whole recording is here. */
  seconds?: number;
  /** That excerpt can be played now. */
  ready?: boolean;
  /** The whole recording is here, but an excerpt of it is still playing. */
  waiting?: boolean;
}) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const s = formatNumber(seconds, locale);
  const failed = load.error !== null;
  return (
    <div class="clip-load">
      {load.loading && <progress aria-label={t('common.clipLoading')} max={1} value={load.progress} />}
      {failed && !load.prefix ? <p class="error" role="alert">{t(`errors.${load.error}`)}</p>
        : <p class="small" aria-live="polite">{failed ? t('common.clipFailed', { s }) : waiting ? t('common.clipReady')
          : load.loading ? (ready ? t('common.clipFirst', { s }) : t('common.loading')) : ''}</p>}
      {failed && <button type="button" class="btn btn--small" onClick={load.retry}>{t('common.retry')}</button>}
    </div>
  );
}
