import type { ComponentChildren } from 'preact';
import type { Locale } from '../../contracts';
import { translate } from '../../lib/i18n';
import Predict, { type PredictOption } from '../engage/Predict';

export default function RoomOpening({ locale, question, options, correct, reveal, stamped, action, children }: {
  locale: Locale;
  question: string;
  options: PredictOption[];
  correct?: string;
  reveal?: string;
  stamped: boolean;
  action: ComponentChildren;
  children: ComponentChildren;
}) {
  return (
    <div class="room-play">
      <Predict locale={locale} question={question} options={options} correct={correct} revealed={Boolean(reveal)}>
        <p role="status">{reveal}</p>
      </Predict>
      <div class="room-play__action">{action}</div>
      <div class="room-play__visual">{children}</div>
      <div role="status" class="room-play__earned">
        {stamped && <span class="stamp"><span aria-hidden="true">✦ </span>{translate(locale, 'engCore.passport.stamped')}</span>}
      </div>
    </div>
  );
}

export function RoomPlayButton({ play, stop, playing, disabled, secondary = false, onClick }: {
  play: string; stop: string; playing: boolean; disabled?: boolean; secondary?: boolean; onClick: () => void;
}) {
  return (
    <button type="button" class={`btn room-play__toggle${secondary ? '' : ' btn--solid'}`} aria-pressed={playing} disabled={disabled} onClick={onClick}>
      <span aria-hidden={playing}>{play}</span><span aria-hidden={!playing}>{stop}</span>
    </button>
  );
}
