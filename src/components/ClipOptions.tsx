/** @jsxImportSource preact */
import type { Locale } from '../contracts';
import { translate } from '../lib/i18n';
import type { Clip } from '../lib/state/library';

/** Library clips grouped for a <select>: LabSound's synthetic examples first, then real and historical recordings. */
export default function ClipOptions({ clips, locale }: { clips: Clip[]; locale: Locale }) {
  const t = (k: string) => translate(locale, k);
  const groups: [string, Clip[]][] = [
    ['samples.groupSynthetic', clips.filter((c) => !c.kind)],
    ['samples.groupReal', clips.filter((c) => c.kind && c.kind !== 'historical')],
    ['samples.groupHistorical', clips.filter((c) => c.kind === 'historical')],
  ];
  const used = groups.filter(([, g]) => g.length);
  if (used.length === 1) return <>{used[0][1].map((c) => <option key={c.id} value={c.id}>{t(`samples.${c.id}`)}</option>)}</>;
  return <>{used.map(([label, g]) => <optgroup key={label} label={t(label)}>{g.map((c) => <option key={c.id} value={c.id}>{t(`samples.${c.id}`)}</option>)}</optgroup>)}</>;
}

/** Place recording credits beside the selector. Native select options cannot contain links. */
export function ClipCredit({ clip, locale }: { clip?: Clip; locale: Locale }) {
  if (!clip?.kind) return null;
  const text = clip.credit?.text[locale] ?? clip.attribution ?? clip.author;
  const source = clip.credit?.sourceUrl ?? clip.sourcePage;
  const license = clip.credit?.licenseUrl[locale] ?? clip.licenseUrl;
  const label = clip.credit?.licenseLabel ?? (clip.license === 'PD' ? 'Public Domain Mark 1.0' : clip.license);
  return (
    <p class="small sample-credit">
      {text}{' '}
      {source && <><a href={source} rel="noreferrer">{translate(locale, 'sampleCredits.original')}</a>{' · '}</>}
      <a href={license} rel="noreferrer">{label}</a>
    </p>
  );
}
