/** @jsxImportSource preact */
import type { Locale } from '../contracts';
import { translate } from '../lib/i18n';
import { asReference, type Clip } from '../lib/state/library';

export default function SampleCaveat({ clip, locale }: { clip?: Clip; locale: Locale }) {
  if (!clip || asReference(clip)) return null;
  const key = clip.kind === 'historical' ? 'historicalCaveat'
    : clip.id === 'electronic-xedone-inter1' ? 'xedoneCaveat' : 'referenceCaveat';
  return <p class="small note" role="note">{translate(locale, `samples.${key}`)}</p>;
}
