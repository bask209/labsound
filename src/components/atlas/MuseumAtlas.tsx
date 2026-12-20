/** @jsxImportSource preact */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { dict, pathFor, translate } from '../../lib/i18n';
import { getProgress, onProgress } from '../../lib/engagement/progress';
import { JOURNEYS, JOURNEY_KEY, STATIONS, journeyPaths, journeysThrough, type Station } from '../../lib/atlas';

interface Props { locale: Locale }

const R = 13;
const W = 1220, H = 660;

export default function MuseumAtlas({ locale }: Props) {
  const d = dict(locale);
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [sel, setSel] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [stamps, setStamps] = useState<Record<string, string>>({});
  useEffect(() => { const read = () => setStamps(getProgress().stamps as Record<string, string>); read(); return onProgress(read); }, []);
  const paths = useMemo(() => journeyPaths(9), []);
  const mapRef = useRef<SVGSVGElement>(null);
  const lineRefs = useRef<Record<string, SVGPathElement | null>>({});
  const journey = JOURNEYS.find((j) => j.id === sel) ?? null;

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const fitTargets = () => {
      for (const artwork of map.querySelectorAll<SVGGElement>('.atlas__station-art')) {
        const target = artwork.previousElementSibling!;
        const { x, y, width, height } = artwork.getBBox();
        const pad = 5;
        target.setAttribute('x', String(x - pad));
        target.setAttribute('y', String(y - pad));
        target.setAttribute('width', String(width + 2 * pad));
        target.setAttribute('height', String(height + 2 * pad));
      }
    };
    fitTargets();
    void document.fonts.ready.then(() => {
      if (map.isConnected) fitTargets();
    });
  }, [locale]);

  // The single orchestrated motion: the chosen line draws itself from its first stop (skipped with reduced motion).
  useEffect(() => {
    const el = sel ? lineRefs.current[sel] : null;
    if (!el) return;
    // On a narrow screen the map pans: bring the chosen line into view.
    const box = el.getBBox(), svg = el.ownerSVGElement!, sc = svg.parentElement!;
    const k = svg.clientWidth / W;
    if (sc.scrollWidth > sc.clientWidth) sc.scrollTo({ left: (box.x + box.width / 2) * k - sc.clientWidth / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const len = el.getTotalLength();
    el.style.transition = 'none'; el.style.strokeDasharray = `${len}`; el.style.strokeDashoffset = `${len}`;
    el.getBoundingClientRect();
    el.style.transition = 'stroke-dashoffset .9s cubic-bezier(.2,.8,.1,1)'; el.style.strokeDashoffset = '0';
    return () => { el.style.transition = ''; el.style.strokeDasharray = ''; el.style.strokeDashoffset = ''; };
  }, [sel]);

  const room = (s: Station) => d.museum.rooms[s.id as keyof typeof d.museum.rooms];
  const name = (s: Station) => s.terminal ? t(`atlas.terminals.${s.id}`) : room(s).title;
  const question = (s: Station) => s.terminal ? '' : room(s).question;
  const href = (s: Station) => pathFor(s.route, locale);
  const byId = (id: string) => STATIONS.find((s) => s.id === id)!;
  const start = (id: string) => {
    try { sessionStorage.setItem(JOURNEY_KEY, id); } catch { /* storage unavailable: the journey bar simply won't show */ }
    location.assign(href(byId(JOURNEYS.find((j) => j.id === id)!.stops[0])));
  };

  const hotStation = hot ? byId(hot) : null;
  return (
    <div class="atlas">
      <div class="atlas__stage">
        <div class="atlas__scroll">
          <svg ref={mapRef} class="atlas__map" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={t('atlas.mapLabel')}>
            <g aria-hidden="true">
              {JOURNEYS.map((j) => (
                <path key={j.id} ref={(el) => { lineRefs.current[j.id] = el; }} d={paths[j.id]} stroke={j.color}
                  class={`atlas__line${sel === j.id ? ' is-on' : ''}`} />
              ))}
            </g>
            {STATIONS.map((s) => {
              const lines = journeysThrough(s.id);
              const onJourney = journey?.stops.includes(s.id);
              const stamped = !s.terminal && !!stamps[s.route];
              const line = onJourney ? journey?.color : lines[0]?.color;
              const [lx, ly, anchor] = s.label === 'n' ? [s.x, s.y - 28, 'middle'] : s.label === 's' ? [s.x, s.y + 42, 'middle'] : s.label === 'e' ? [s.x + 26, s.y + 7, 'start'] : [s.x - 26, s.y + 7, 'end'];
              return (
                <a key={s.id} href={href(s)} class={`atlas__station${s.terminal ? ' atlas__station--terminal' : ''}${onJourney ? ' is-on' : ''}${stamped ? ' is-stamped' : ''}`}
                  ref={(el) => { if (el && line) el.style.setProperty('--station-line', line); }}
                  data-room={s.terminal ? 'challenges' : s.id} aria-label={`${t(`atlas.short.${s.id}`)}, ${name(s)}${s.terminal ? '' : `: ${question(s)}`}${stamped ? `. ${t('engNav.passport.stamped')}` : ''}`}
                  onMouseEnter={() => setHot(s.id)} onFocus={() => setHot(s.id)} onMouseLeave={() => setHot(null)} onBlur={() => setHot(null)}>
                  <rect class="atlas__hit" aria-hidden="true" />
                  <g class="atlas__station-art" aria-hidden="true">
                    {s.terminal
                      ? <rect class="atlas__marker" x={s.x - R} y={s.y - R} width={R * 2} height={R * 2} rx={6} />
                      : <circle class="atlas__marker" cx={s.x} cy={s.y} r={lines.length > 1 ? R + 4 : R} />}
                    {stamped && <g class="atlas__stamp"><circle cx={s.x + R * 0.95} cy={s.y - R * 0.95} r={9} /><text x={s.x + R * 0.95} y={s.y - R * 0.95 + 4} text-anchor="middle">✓</text></g>}
                    <text class="atlas__label" x={lx} y={ly} text-anchor={anchor}>{t(`atlas.short.${s.id}`)}</text>
                  </g>
                </a>
              );
            })}
            {journey && (
              <g class="atlas__nums" aria-hidden="true">
                {journey.stops.map((id, i) => { const s = byId(id); return <text key={id} class={`atlas__num${s.terminal ? ' atlas__num--terminal' : ''}`} x={s.x} y={s.y + 5} text-anchor="middle">{i + 1}</text>; })}
              </g>
            )}
          </svg>
        </div>
        <p class="atlas__count small" data-atlas-count>{Object.keys(stamps).length > 0 ? t('engNav.passport.mapCount', { n: STATIONS.filter((x) => !x.terminal && stamps[x.route]).length, total: STATIONS.filter((x) => !x.terminal).length }) : t('engNav.passport.mapNone')}</p>
        <p class="atlas__swipe small">{t('atlas.swipe')}</p>
        <p class="atlas__card" aria-live="polite">
          {hotStation ? (<><strong>{name(hotStation)}</strong>{question(hotStation) && <span>{question(hotStation)}</span>}
            <em>{journeysThrough(hotStation.id).length ? `${t('atlas.through')}: ${journeysThrough(hotStation.id).map((j) => t(`atlas.journeys.${j.id}.title`)).join(' · ')}` : t('atlas.none')}</em></>)
            : <span>{t('atlas.hint')}</span>}
        </p>
      </div>
      <section class="atlas__journeys" aria-labelledby="atlas-j">
        <h2 id="atlas-j">{t('atlas.journeysTitle')}</h2>
        <ul class="atlas__chips">
          {JOURNEYS.map((j) => (
            <li key={j.id}><button type="button" class="atlas__chip" aria-pressed={sel === j.id}
              ref={(el) => el?.style.setProperty('--jl', j.color)}
              onClick={() => setSel(sel === j.id ? null : j.id)}>
              <span class="atlas__swatch" aria-hidden="true" />{t(`atlas.journeys.${j.id}.title`)}
            </button></li>
          ))}
        </ul>
        {journey && (
          <div class="atlas__detail" ref={(el) => el?.style.setProperty('--jl', journey.color)}>
            <p class="atlas__desc">{t(`atlas.journeys.${journey.id}.desc`)} <span class="atlas__time">{t('atlas.minutes', { n: journey.minutes })}</span></p>
            <ol class="atlas__stops" aria-label={t('atlas.stops')}>
              {journey.stops.map((id) => <li key={id}><a href={href(byId(id))}>{name(byId(id))}</a></li>)}
            </ol>
            <div class="cluster">
              <button type="button" class="btn btn--solid" onClick={() => start(journey.id)}>{t('atlas.start')}</button>
              <button type="button" class="btn" onClick={() => setSel(null)}>{t('atlas.allLines')}</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
