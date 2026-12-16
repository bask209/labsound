/** @jsxImportSource preact */
/**
 * The stamp moment, shown wherever the visitor is: a small, non-blocking toast with the count and the way to the next room.
 * It appears only when a room is newly stamped (PROGRESS_EVENT with detail.stamped), hides itself after a few seconds,
 * pauses while hovered or focused, and can be dismissed. Nothing is stored or sent.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, pathFor, EXHIBIT_ORDER, ROOM_KEY, LIVE_ROUTES } from '../../lib/i18n';
import { PROGRESS_EVENT, getProgress, nextUnstamped, stampCount } from '../../lib/engagement/progress';

const SHOW_MS = 6000;

export default function StampToast({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [shown, setShown] = useState<{ n: number; total: number; next: (typeof EXHIBIT_ORDER)[number] | null } | null>(null);
  const timer = useRef(0);
  const paused = useRef(false);
  const arm = () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { if (paused.current) arm(); else setShown(null); }, SHOW_MS);
  };
  useEffect(() => {
    const on = (e: Event) => {
      const stamped = (e as CustomEvent<{ stamped?: string } | undefined>).detail?.stamped;
      if (!stamped) return;
      const p = getProgress();
      const live = EXHIBIT_ORDER.filter((id) => LIVE_ROUTES.has(id));
      const next = nextUnstamped(p) && live.find((id) => !p.stamps[id]) || null;
      setShown({ n: stampCount(p), total: EXHIBIT_ORDER.length, next });
      arm();
    };
    window.addEventListener(PROGRESS_EVENT, on);
    return () => { window.removeEventListener(PROGRESS_EVENT, on); clearTimeout(timer.current); };
  }, []);
  const close = () => { clearTimeout(timer.current); setShown(null); };
  return (
    <div class="stamp-toast" role="status" aria-live="polite" data-stamp-toast>
      {shown && (
        <div class="stamp-toast__card" onMouseEnter={() => { paused.current = true; }} onMouseLeave={() => { paused.current = false; }}
          onFocusIn={() => { paused.current = true; }} onFocusOut={() => { paused.current = false; }}
          onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
          <span class="stamp-toast__mark" aria-hidden="true">✓</span>
          <div class="stamp-toast__text">
            <strong>{t('engCore.toast.title', { n: shown.n, total: shown.total })}</strong>
            {shown.next
              ? <a class="stamp-toast__go" href={pathFor(shown.next, locale)}>{t('engCore.toast.next', { room: t(`museum.rooms.${ROOM_KEY[shown.next]}.title`) })} →</a>
              : <a class="stamp-toast__go" href={pathFor('results', locale)}>{t('engCore.toast.done', { total: shown.total })} · {t('engCore.toast.results')} →</a>}
          </div>
          <button type="button" class="stamp-toast__close" aria-label={t('engCore.toast.dismiss')} onClick={close}>×</button>
        </div>
      )}
    </div>
  );
}
