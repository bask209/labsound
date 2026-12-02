/** @jsxImportSource preact */
import { useEffect, useState } from 'preact/hooks';
import type { Locale, RouteId } from '../../contracts';
import { dict, pathFor, translate } from '../../lib/i18n';
import { JOURNEYS, JOURNEY_KEY, STATIONS } from '../../lib/atlas';

interface Props { locale: Locale; routeId: RouteId }

/** "You are on a journey" strip in a room: where you are on the chosen line and the next stop. Renders nothing otherwise. */
export default function JourneyBar({ locale, routeId }: Props) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const d = dict(locale);
  const [id, setId] = useState<string | null>(null);
  useEffect(() => { try { setId(sessionStorage.getItem(JOURNEY_KEY)); } catch { /* no storage, no bar */ } }, []);
  const j = JOURNEYS.find((x) => x.id === id);
  const here = j ? j.stops.findIndex((s) => STATIONS.find((x) => x.id === s)?.route === routeId) : -1;
  if (!j || here < 0) return null;
  const nextId = j.stops[here + 1];
  const next = nextId ? STATIONS.find((x) => x.id === nextId)! : null;
  const label = (sid: string) => { const s = STATIONS.find((x) => x.id === sid)!; return s.terminal ? t(`atlas.terminals.${sid}`) : d.museum.rooms[sid as keyof typeof d.museum.rooms].title; };
  const leave = () => { try { sessionStorage.removeItem(JOURNEY_KEY); } catch { /* ignore */ } setId(null); };
  return (
    <nav class="journey-bar" style={`--jl:${j.color}`} aria-label={`${t('atlas.bar.label')}: ${t(`atlas.journeys.${j.id}.title`)}`}>
      <span class="journey-bar__dots" aria-hidden="true">{j.stops.map((s, i) => <i key={s} class={i < here ? 'is-past' : i === here ? 'is-here' : ''} />)}</span>
      <span class="journey-bar__text"><strong>{t(`atlas.journeys.${j.id}.title`)}</strong> {t('atlas.bar.stopOf', { n: here + 1, total: j.stops.length })}</span>
      {next
        ? <a class="btn btn--solid btn--small journey-bar__next" href={pathFor(next.route, locale)}>{t('atlas.bar.next', { name: label(next.id) })}</a>
        : <span class="journey-bar__done">{t('atlas.bar.last')}</span>}
      <a class="journey-bar__map" href={pathFor('museum', locale)}>{t('atlas.bar.map')}</a>
      <button type="button" class="journey-bar__leave" onClick={leave}>{t('atlas.bar.leave')}</button>
    </nav>
  );
}
