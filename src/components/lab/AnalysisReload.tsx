import type { Locale } from '../../contracts';
import { translate } from '../../lib/i18n';

export default function AnalysisReload({ locale }: { locale: Locale }) {
  return <div class="note" role="alert">
    <p>{translate(locale, 'lab.reloadAnalysis')}</p>
    <button type="button" class="btn btn--small" onClick={() => location.reload()}>{translate(locale, 'lab.reloadButton')}</button>
  </div>;
}
