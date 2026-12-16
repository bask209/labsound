import type { Locale } from '../../contracts';
import { dict } from '../../lib/i18n';
import { DEFAULT_VOLUME_DB } from '../../lib/state/audio';

export default function SoundLevel({ locale }: { locale: Locale }) {
  const d = dict(locale).engAudio;
  return (
    <div class="sound-level" data-sound-level>
      <button class="sound-level__toggle" type="button" popovertarget="sound-level-panel"
        aria-label={d.soundLevel} data-level-label={d.soundLevel} aria-controls="sound-level-panel" aria-expanded="false" title={d.soundLevel}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 9h4l5-4v14l-5-4H3z" />
          <path class="sound-level__waves" d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" />
          <path class="sound-level__cross" d="m16 9 6 6m0-6-6 6" />
        </svg>
      </button>
      <div id="sound-level-panel" class="sound-level__panel" popover="auto" role="group" aria-labelledby="sound-level-label">
        <div class="sound-level__heading">
          <label id="sound-level-label" for="sound-level-range">{d.soundLevel}</label>
          <output data-sound-readout for="sound-level-range">−18 dB</output>
        </div>
        <input id="sound-level-range" type="range" min="-40" max="-6" step="1"
          value={DEFAULT_VOLUME_DB} autoFocus />
        <button type="button" class="sound-level__mute" data-sound-mute
          data-muted-copy={d.muted} data-mute-label={d.mute} data-unmute-label={d.unmute}>{d.mute}</button>
      </div>
    </div>
  );
}
