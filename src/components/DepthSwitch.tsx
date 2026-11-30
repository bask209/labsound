/** @jsxImportSource preact */
import type { Locale } from '../contracts';
import { translate } from '../lib/i18n';
import { useDepth, type Depth } from '../lib/state/depth';

export default function DepthSwitch({ locale }: { locale: Locale }) {
  const t = (k: string) => translate(locale, k);
  const [depth, setDepth] = useDepth();
  const levels: Depth[] = ['explore', 'understand', 'investigate'];
  return (
    <div class="depth-switch" role="group" aria-labelledby="depth-label">
      <span id="depth-label" class="depth-switch__label">{t('exhibit.depthLabel')}</span>
      <div class="depth-switch__options">
        {levels.map((l) => (
          <button type="button" aria-pressed={depth === l} onClick={() => setDepth(l)}>
            <strong>{t(`depth.${l}`)}</strong>
            <span>{t(`depth.${l}Hint`)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
