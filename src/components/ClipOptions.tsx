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
