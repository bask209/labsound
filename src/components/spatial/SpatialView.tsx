import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { dict } from '../../lib/i18n';
import { disposeModel, type SpatialModel } from './types';
import type { createSpatialRenderer } from './spatialRenderer';
import './spatial.css';

export type SpatialMode = '2d' | '3d';

export function useSpatialView(locale: Locale) {
  const [state, setState] = useState<SpatialMode | 'lost' | 'unavailable'>('2d');
  const text = dict(locale).spatial;
  return {
    mode: state === '3d' ? '3d' : '2d',
    mountScene: state === '3d' || state === 'lost',
    notice: state === 'lost' ? text.contextLost : state === 'unavailable' ? text.fallback : '',
    setMode(mode: SpatialMode) {
      setState((current) => current === 'lost' && mode === '3d' ? current : mode);
    },
    onFallback: () => setState('unavailable'),
    onContextChange(lost: boolean) {
      setState((current) => {
        if (lost && current === '3d') return 'lost';
        if (!lost && current === 'lost') return '3d';
        return current;
      });
    },
  } as const;
}

export function SpatialToggle({ locale, mode, setMode }: {
  locale: Locale; mode: SpatialMode; setMode: (mode: SpatialMode) => void;
}) {
  return <div class="seg spatial__toggle" role="group" aria-label={dict(locale).spatial.view}>
    <button type="button" aria-pressed={mode === '2d'} onClick={() => setMode('2d')}>2D</button>
    <button type="button" aria-pressed={mode === '3d'} onClick={() => setMode('3d')}>3D</button>
  </div>;
}

export function SpatialView({ locale, label, presets, load, onFallback, onContextChange, hidden, readout }: {
  locale: Locale;
  label: string;
  presets: readonly [string, string, string];
  load: (host: HTMLElement) => Promise<SpatialModel>;
  onFallback: () => void;
  onContextChange: (lost: boolean) => void;
  hidden: boolean;
  readout: string;
}) {
  const t = dict(locale).spatial;
  const host = useRef<HTMLDivElement>(null);
  const renderer = useRef<ReturnType<typeof createSpatialRenderer> | undefined>(undefined);
  const fallback = useRef(onFallback);
  fallback.current = onFallback;
  const contextChange = useRef(onContextChange);
  contextChange.current = onContextChange;
  const [ready, setReady] = useState(false);
  const [hasModel, setHasModel] = useState(false);
  const [preset, setPreset] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const target = host.current!;
    import('./spatialRenderer').then(({ createSpatialRenderer }) => {
      if (cancelled) return;
      renderer.current = createSpatialRenderer(target, setPreset, (lost) => contextChange.current(lost));
      setReady(true);
    }).catch(() => { if (!cancelled) fallback.current(); });
    return () => {
      cancelled = true;
      renderer.current?.dispose();
      renderer.current = undefined;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    load(host.current!).then((model) => {
      if (cancelled || !renderer.current) disposeModel(model);
      else {
        renderer.current.setModel(model);
        setHasModel(true);
      }
    }).catch(() => { if (!cancelled) fallback.current(); });
    return () => { cancelled = true; };
  }, [ready, load]);

  return <div class="spatial room-key-scope" hidden={hidden} data-testid="spatial-view">
    <div class="spatial__presets" role="group" aria-label={t.camera}>
      {presets.map((name, index) => <button type="button" key={name} class="btn btn--small"
        disabled={!hasModel} aria-pressed={preset === index} onClick={() => renderer.current?.preset(index)}>{name}</button>)}
    </div>
    <div class="spatial__viewport room-key-target" ref={host} tabIndex={0} role="group" aria-label={label}
      aria-describedby="spatial-keys" aria-busy={!hasModel} data-testid="spatial-viewport" />
    <p class="spatial__status" role="status" aria-atomic="true" data-testid="spatial-readout">{readout || t.pick}</p>
    <p class="small spatial__keys">{t.touch}</p>
    <p id="spatial-keys" class="small spatial__keys room-key-hint">{t.keys}</p>
  </div>;
}
