/** @jsxImportSource preact */
import type { Locale } from '../../contracts';
import { formatFixed, pathFor, translate } from '../../lib/i18n';
import type { RecordingMatch } from '../../lib/ml/recording-confidence';

export default function AlignmentEvidence({ locale, match }: {
  locale: Locale;
  match: RecordingMatch;
}) {
  const t = (key: string, params?: Record<string, string | number>) => translate(locale, `lab.${key}`, params);
  const fmt = (value: number, digits = 2) => formatFixed(value, digits, locale);
  return (
    <>
      {match.layout !== 'mono' && match.layout !== 'unsupported' && <p class="small">{t('matchDownmix')}</p>}
      {match.differentMaster && <p class="note small">{t('matchMaster')}</p>}
      {match.alignment.driftPpm !== null && <p class="note small">{t('matchDrift', {
        ppm: fmt(match.alignment.driftPpm, 1), uncertainty: fmt(match.driftUncertaintyPpm ?? 0, 1),
      })}</p>}
      {match.layout === 'mixed-mid' && match.condition === 'stable' && <p class="small">{t('matchNoMeasurement')}</p>}
      {match.advisoryScore !== null && <p class="small">{t(match.advisoryAbstains ? 'matchModelAbstains' : 'matchModelScore', {
        score: fmt(match.advisoryScore),
      })}</p>}
      <p class="small">{t('matchModelExplanation')}</p>
      <p class="small"><a href={pathFor('science.matchingV2', locale)}>{translate(locale, 'science.matchingCard')}</a></p>
      {match.candidates.length > 1 && <p class="small">{t('matchCandidates', {
        lags: match.candidates.map(candidate => fmt(candidate.lagSeconds, 4)).join(' / '),
      })}</p>}
      {match.segments.length > 0 && (
        <details class="small">
          <summary>{t('matchSegments', { agreement: fmt(100 * match.agreement, 0) })}</summary>
          <div class="table-wrap table-wrap--scroll" tabIndex={0} role="region" aria-label={t('matchSegmentCaption')}>
            <table>
              <caption>{t('matchSegmentCaption')}</caption>
              <thead><tr>
                <th scope="col">{t('matchReferenceTime')}</th>
                <th scope="col">{t('matchCandidateTime')}</th>
                <th scope="col">{t('matchOffset')}</th>
                <th scope="col">{t('matchCorrelation')}</th>
                <th scope="col">{t('evidenceStatus')}</th>
              </tr></thead>
              <tbody>{match.segments.map((segment, index) => (
                <tr key={index}>
                  <th scope="row">{fmt(segment.referenceSeconds)} s</th>
                  <td>{fmt(segment.candidateSeconds)} s</td>
                  <td>{fmt(segment.lagSeconds, 5)} s</td>
                  <td>{fmt(segment.correlation, 3)}</td>
                  <td>{t(segment.agrees ? 'matchAgrees' : 'matchOther')}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}
