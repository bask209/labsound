/** @jsxImportSource preact */
/**
 * Waveform overview with interval selection, linked to the shared transport.
 * Min/max envelope per pixel column (no peak aliasing). Drag = select interval,
 * click = seek, keyboard: ←/→ move selection start, Shift+←/→ extend, Enter = play from start.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed } from '../../lib/i18n';
import { onPosition, requestSeek } from '../../lib/state/transport';
import { themeColors } from '../../lib/viz/plot2d';
import { boundedView, visibleTime, type View } from '../spectro/coordinates';

interface Props {
  locale: Locale;
  channels: Float32Array[];
  sampleRate: number;
  selection: [number, number] | null;  // seconds
  onSelect: (sel: [number, number] | null) => void;
  label: string;
  lanes?: { id: string; channels: Float32Array[]; sampleRate: number; offset: number }[];
  viewport?: { view: View; onView: (view: View) => void };
}

export default function WaveformOverview({ locale, channels, sampleRate, selection, onSelect, label, lanes, viewport }: Props) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const canvas = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x0: number; moved: boolean } | null>(null);
  const bracketDrag = useRef<{ id: number; x: number; view: View } | null>(null);
  const [tick, setTick] = useState(0);
  const dur = channels[0].length / sampleRate;
  const visible = viewport ? visibleTime(viewport.view, dur) : null;

  useEffect(() => { const on = () => setTick((x) => x + 1); window.addEventListener('labsound:theme', on); return () => window.removeEventListener('labsound:theme', on); }, []);

  useEffect(() => {
    const c = canvas.current!;
    const draw = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2), w = c.clientWidth, h = c.clientHeight;
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      const g = c.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
      const col = themeColors(c);
      const sources = lanes ?? channels.slice(0, 2).map((channel) => ({ id: '', channels: [channel], sampleRate, offset: 0 }));
      const laneH = (h - 18) / sources.length;
      for (let ch = 0; ch < sources.length; ch++) {
        const source = sources[ch];
        const mid = laneH * ch + laneH / 2, amp = laneH * 0.46;
        g.strokeStyle = col.grid; g.beginPath(); g.moveTo(0, mid + .5); g.lineTo(w, mid + .5); g.stroke();
        g.fillStyle = ch === 0 ? col.a : col.b;
        const per = dur * source.sampleRate / w, offset = source.offset * source.sampleRate;
        for (let px = 0; px < w; px++) {
          let lo = 1, hi = -1;
          const s0 = Math.max(0, Math.floor(px * per + offset));
          const s1 = Math.min(source.channels[0].length, Math.floor((px + 1) * per + offset) + 1);
          for (const channel of source.channels) {
            for (let i = s0; i < s1; i++) {
              const v = channel[i];
              if (v < lo) lo = v;
              if (v > hi) hi = v;
            }
          }
          if (hi < lo) continue;
          g.fillRect(px, mid - hi * amp, 1, Math.max(1, (hi - lo) * amp));
        }
        if (source.id) {
          g.fillStyle = col.paper;
          g.fillRect(3, laneH * ch + 4, 19, 17);
          g.fillStyle = col.ink;
          g.textBaseline = 'middle';
          g.font = 'bold 12px system-ui';
          g.fillText(source.id, 8, laneH * ch + 13);
        }
      }
      // time axis
      g.fillStyle = col.ink2; g.font = '11px system-ui'; g.textBaseline = 'bottom';
      const step = dur > 60 ? 10 : dur > 20 ? 5 : dur > 6 ? 1 : 0.5;
      for (let s = 0; s <= dur; s += step) { const px = (s / dur) * w; g.fillRect(px, h - 18, 1, 4); g.fillText(formatFixed(s, step < 1 ? 1 : 0, locale), Math.min(w - 20, px + 2), h); }
    };
    draw();
    const ro = new ResizeObserver(draw); ro.observe(c);
    return () => ro.disconnect();
  }, [channels, lanes, dur, sampleRate, tick, locale]);

  useEffect(() => onPosition((sec) => {
    const el = head.current, c = canvas.current; if (!el || !c) return;
    el.style.transform = `translateX(${(Math.min(dur, Math.max(0, sec)) / dur) * c.clientWidth}px)`;
    el.hidden = sec <= 0;
  }), [dur]);

  const secAt = (e: PointerEvent) => { const r = canvas.current!.getBoundingClientRect(); return Math.min(dur, Math.max(0, ((e.clientX - r.left) / r.width) * dur)); };
  const down = (e: PointerEvent) => { (e.target as Element).setPointerCapture(e.pointerId); drag.current = { x0: secAt(e), moved: false }; };
  const move = (e: PointerEvent) => {
    if (!drag.current) return;
    const s = secAt(e);
    if (Math.abs(s - drag.current.x0) > dur / 400) { drag.current.moved = true; onSelect([Math.min(s, drag.current.x0), Math.max(s, drag.current.x0)]); }
  };
  const up = (e: PointerEvent) => {
    if (!drag.current) return;
    if (!drag.current.moved) requestSeek(secAt(e));
    drag.current = null;
  };
  const key = (e: KeyboardEvent) => {
    const stepS = e.altKey ? 0.01 : dur / 100;
    const sel = selection ?? [0, Math.min(dur, 2)];
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault(); const d = e.key === 'ArrowRight' ? stepS : -stepS;
      if (e.shiftKey) onSelect([sel[0], Math.min(dur, Math.max(sel[0] + 0.01, sel[1] + d))]);
      else { const len = sel[1] - sel[0], s0 = Math.min(dur - len, Math.max(0, sel[0] + d)); onSelect([s0, s0 + len]); }
    } else if (e.key === 'Enter') { e.preventDefault(); requestSeek(sel[0]); }
    else if (e.key === 'Escape') onSelect(null);
  };

  return (
    <figure class="wov">
      <div class="wov__stage">
        {selection && <div class="lab__wave-selection" aria-hidden="true" data-start={selection[0]} data-end={selection[1]}
          style={{ left: `${selection[0] / dur * 100}%`, width: `${(selection[1] - selection[0]) / dur * 100}%` }} />}
        <div ref={head} class="spectro__playhead wov__head" hidden aria-hidden="true" />
        <canvas ref={canvas} class="wov__canvas" tabIndex={0} role="slider" aria-label={`${label}: ${t('lab.selectHint')}`}
          aria-valuemin={0} aria-valuemax={+dur.toFixed(3)} aria-valuenow={+(selection?.[0] ?? 0).toFixed(3)}
          aria-valuetext={selection ? t('lab.selection', { a: formatFixed(selection[0], 3, locale), b: formatFixed(selection[1], 3, locale) }) : t('lab.noSelection')}
          onPointerDown={down as any} onPointerMove={move as any} onPointerUp={up as any} onKeyDown={key as any}
          onLostPointerCapture={() => { drag.current = null; }} />
        {viewport && visible && viewport.view.zoom > 1 && (
          <div class="lab__view-window" style={{ left: `${visible[0] / dur * 100}%`, width: `${(visible[1] - visible[0]) / dur * 100}%` }}>
            <div role="slider" tabIndex={0} class="lab__view-handle" aria-label={t('lab.viewWindow')}
              aria-valuemin={0} aria-valuemax={+(dur - (visible[1] - visible[0])).toFixed(3)} aria-valuenow={+visible[0].toFixed(3)}
              aria-valuetext={t('lab.viewWindowRange', { a: formatFixed(visible[0], 3, locale), b: formatFixed(visible[1], 3, locale) })}
              onPointerDown={(event) => {
                if (event.button !== 0 || bracketDrag.current) return;
                event.currentTarget.focus({ preventScroll: true });
                event.currentTarget.setPointerCapture(event.pointerId);
                bracketDrag.current = { id: event.pointerId, x: event.clientX, view: viewport.view };
              }}
              onPointerMove={(event) => {
                const active = bracketDrag.current, width = canvas.current?.clientWidth;
                if (active?.id !== event.pointerId || !width) return;
                viewport.onView(boundedView({ ...active.view, x: active.view.x - (event.clientX - active.x) * active.view.zoom / width }));
              }}
              onLostPointerCapture={() => { bracketDrag.current = null; }}
              onKeyDown={(event) => {
                const { zoom, x } = viewport.view;
                let next: number;
                if (event.key === 'ArrowLeft') next = x + zoom / 100;
                else if (event.key === 'ArrowRight') next = x - zoom / 100;
                else if (event.key === 'Home') next = 0;
                else if (event.key === 'End') next = 1 - zoom;
                else return;
                event.preventDefault();
                viewport.onView(boundedView({ zoom, x: next }));
              }} />
          </div>
        )}
      </div>
      <figcaption class="small">{selection ? t('lab.selection', { a: formatFixed(selection[0], 3, locale), b: formatFixed(selection[1], 3, locale) }) : t('lab.selectHint')}</figcaption>
    </figure>
  );
}
