/** @jsxImportSource preact */
/** Compact museum passport: "3 of 12 rooms", one pip per room (filled once stamped), links to the museum and the quick games. */
import { useEffect, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate } from '../../lib/i18n';
import { getProgress, onProgress } from '../../lib/engagement/progress';

export interface PassportRoom { id: string; key: string; title: string }

export default function PassportStrip({ locale, rooms, museumHref, gamesHref }: { locale: Locale; rooms: PassportRoom[]; museumHref?: string; gamesHref: string }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [stamps, setStamps] = useState<Record<string, string>>({});
  useEffect(() => { const read = () => setStamps(getProgress().stamps as Record<string, string>); read(); return onProgress(read); }, []);
  const n = rooms.filter((r) => stamps[r.id]).length;
  return (
    <section class="passport" aria-label={t('engNav.passport.label')} data-passport>
      <div class="passport__text">
        <strong class="passport__count" data-passport-count>{n > 0 ? t('engNav.passport.count', { n, total: rooms.length }) : t('engNav.passport.zero', { total: rooms.length })}</strong>
        <span class="passport__label">{t('engNav.passport.label')}</span>
      </div>
      <ol class="passport__pips">
        {rooms.map((r) => (
          <li data-room={r.key} class={stamps[r.id] ? 'is-stamped' : ''}>
            <span class="visually-hidden">{r.title}: {stamps[r.id] ? t('engNav.passport.stamped') : t('engNav.passport.open')}</span>
          </li>
        ))}
      </ol>
      <div class="passport__links">
        {museumHref && <a class="btn btn--small" href={museumHref}>{t('engNav.passport.go')}</a>}
        <a class="btn btn--small" href={gamesHref}>{t('engNav.passport.games')}</a>
      </div>
    </section>
  );
}
