/** @jsxImportSource preact */
/** "Pick up where you left off": one button to the last room or game opened on this device. Renders nothing for a first visit. */
import { useEffect, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate } from '../../lib/i18n';
import { getProgress } from '../../lib/engagement/progress';

export interface ResumeTarget { title: string; href: string; kind: 'room' | 'game'; key?: string }

export default function ResumeCard({ locale, targets }: { locale: Locale; targets: Record<string, ResumeTarget> }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [target, setTarget] = useState<ResumeTarget | null>(null);
  useEffect(() => { const last = getProgress().last; setTarget(last ? targets[last.id] ?? null : null); }, []);
  if (!target) return null;
  return (
    <a class="resume" href={target.href} data-room={target.key} data-resume>
      <span class="resume__kicker">{t('engNav.resume.kicker')}</span>
      <strong class="resume__name">{target.title}</strong>
      <span class="resume__kind">{target.kind === 'room' ? t('engNav.resume.room') : t('engNav.resume.game')}</span>
      <span class="resume__go btn btn--small" aria-hidden="true">{t('engNav.resume.go', { name: target.title })}</span>
    </a>
  );
}
