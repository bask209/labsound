/** @jsxImportSource preact */
import type { Locale } from '../contracts';
import { translate } from '../lib/i18n';
import type { ManifestLoad } from './useManifest';

/** Says why the list of recordings is missing, with Retry. Renders nothing while all is well. */
export default function ManifestError({ locale, load }: { locale: Locale; load: Pick<ManifestLoad, 'error' | 'retrying' | 'retry'> }) {
  const t = (k: string) => translate(locale, k);
  if (!load.error) return null;
  return (
    <div class="manifest-error">
      <p class="error" role="alert">{load.retrying ? t('common.loading') : t(`errors.${load.error}`)}</p>
      <button type="button" class="btn btn--solid btn--small" aria-disabled={load.retrying} onClick={() => { if (!load.retrying) load.retry(); }}>{t('common.retry')}</button>
    </div>
  );
}
