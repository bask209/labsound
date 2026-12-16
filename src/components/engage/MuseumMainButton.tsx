/** @jsxImportSource preact */
/** The Museum page's main button: "Start with the first room" until a room is stamped, then "Continue: <next unstamped room>". */
import { useEffect, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, pathFor, EXHIBIT_ORDER, ROOM_KEY, LIVE_ROUTES } from '../../lib/i18n';
import { getProgress, onProgress } from '../../lib/engagement/progress';

export default function MuseumMainButton({ locale, firstHref, firstLabel }: { locale: Locale; firstHref: string; firstLabel: string }) {
  const [next, setNext] = useState<(typeof EXHIBIT_ORDER)[number] | null>(null);
  useEffect(() => {
    const read = () => {
      const p = getProgress();
      const any = EXHIBIT_ORDER.some((id) => p.stamps[id]);
      setNext(any ? EXHIBIT_ORDER.find((id) => LIVE_ROUTES.has(id) && !p.stamps[id]) ?? null : null);
    };
    read();
    return onProgress(read);
  }, []);
  if (!next) return <a class="btn btn--solid" href={firstHref} data-museum-main="start">{firstLabel}</a>;
  const room = translate(locale, `museum.rooms.${ROOM_KEY[next]}.title`);
  return <a class="btn btn--solid" href={pathFor(next, locale)} data-museum-main="continue">{translate(locale, 'engCore.toast.continue', { room })}</a>;
}
