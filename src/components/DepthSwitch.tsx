/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../contracts';
import { translate } from '../lib/i18n';
import { DEPTHS, applyDepthToDocument, depthIndex, getDepth, prefersReducedMotion, useDepth, type Depth } from '../lib/state/depth';
import '../styles/depth.css';

/** Content blocks whose appearance or disappearance counts as "this level changed the page". */
const BLOCKS = 'p, li, table, figure, details, dl, h2, h3, h4, .panel, .formula, .math-block, canvas, [data-depth-min], [data-depth-max]';

function visibleBlocks(): Set<Element> {
  const scope = document.querySelector('main') ?? document.body;
  const out = new Set<Element>();
  for (const el of scope.querySelectorAll(BLOCKS)) {
    if (el.closest('.depth-switch')) continue;
    const shown = typeof (el as HTMLElement).checkVisibility === 'function'
      ? (el as HTMLElement).checkVisibility() : el.getClientRects().length > 0;
    if (shown) out.add(el);
  }
  return out;
}
/** Keep only the outermost elements of a set (a new panel counts once, not once per paragraph). */
function outermost(items: Element[]): Element[] {
  const set = new Set(items);
  return items.filter((el) => { for (let p = el.parentElement; p; p = p.parentElement) if (set.has(p)) return false; return true; });
}
const frames = (n: number) => new Promise<void>((done) => {
  const step = () => (--n <= 0 ? done() : requestAnimationFrame(step));
  requestAnimationFrame(step);
});

interface Change { from: Depth; to: Depth; added: number; removed: number }

/** One bar per level; filled bars show how deep this level goes. */
function Meter({ level }: { level: number }) {
  return <svg class="depth-meter" viewBox="0 0 18 16" width="18" height="16" aria-hidden="true" focusable="false">
    {[0, 1, 2].map((i) => <rect x={i * 6 + 1} y={10 - i * 4} width="4" height={4 + i * 4} rx="1.5" class={i <= level ? 'on' : ''} />)}
  </svg>;
}

export default function DepthSwitch({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [depth, setDepth] = useDepth();
  const [change, setChange] = useState<Change>();
  const first = useRef<Element | undefined>(undefined);
  const marked = useRef<Element[]>([]);
  const busy = useRef(0);

  useEffect(() => { applyDepthToDocument(getDepth()); }, []);
  // A level chosen elsewhere (settings dialog) also gets the "what changed" summary.
  useEffect(() => {
    const on = (e: Event) => {
      const to = (e as CustomEvent<Depth>).detail;
      if (DEPTHS.includes(to)) applyDepthToDocument(to);
    };
    window.addEventListener('labsound:depth', on);
    return () => window.removeEventListener('labsound:depth', on);
  }, []);

  async function choose(to: Depth) {
    const from = depth;
    if (to === from) return;
    const run = ++busy.current;
    const before = visibleBlocks();
    for (const el of marked.current) el.classList.remove('depth-new');
    setDepth(to);
    await frames(3); // islands re-render on the event; CSS-gated blocks flip on <html data-depth>
    if (run !== busy.current) return;
    const after = visibleBlocks();
    const added = outermost([...after].filter((el) => !before.has(el)));
    const removed = outermost([...before].filter((el) => !after.has(el)));
    const label = t('depthUx.newIn', { level: t(`depth.${to}`) });
    for (const el of added) {
      el.classList.add('depth-new');
      if (!(el instanceof HTMLCanvasElement) && !(el instanceof HTMLTableElement)) el.setAttribute('data-depth-new', label);
    }
    marked.current = added;
    first.current = added[0];
    setChange({ from, to, added: added.length, removed: removed.length });
    window.setTimeout(() => {
      if (run !== busy.current) return;
      for (const el of added) { el.classList.remove('depth-new'); el.removeAttribute('data-depth-new'); }
    }, prefersReducedMotion() ? 6000 : 3200);
  }

  const show = () => {
    const el = first.current as HTMLElement | undefined;
    if (!el?.isConnected) return;
    el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
    if (!el.hasAttribute('tabindex') && !el.matches('a, button, input, select, textarea, summary, details')) el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
  };

  const deeper = change && depthIndex(change.to) > depthIndex(change.from);
  const summary = !change ? '' : deeper
    ? (change.added ? t('depthUx.added', { level: t(`depth.${change.to}`), count: change.added }) : t('depthUx.addedNone', { level: t(`depth.${change.to}`) }))
    : t('depthUx.removed', { level: t(`depth.${change.to}`), count: change.removed });

  return (
    <div class="depth-switch" role="group" aria-labelledby="depth-label" data-level={depth}>
      <div class="depth-switch__head">
        <span id="depth-label" class="depth-switch__label">{t('exhibit.depthLabel')}</span>
        <p class="depth-switch__lens" key={depth}><Meter level={depthIndex(depth)} /> <span>{t(`depthUx.lens.${depth}`)}</span></p>
      </div>
      <div class="depth-switch__options">
        {DEPTHS.map((l, i) => (
          <button type="button" aria-pressed={depth === l} onClick={() => choose(l)} data-level={l}>
            <span class="depth-switch__name"><Meter level={i} /><strong>{t(`depth.${l}`)}</strong></span>
            <span class="depth-switch__hint">{t(`depth.${l}Hint`)}</span>
          </button>
        ))}
      </div>
      <p class="depth-switch__change" role="status" aria-live="polite">
        {summary && <span>{summary}</span>}
        {deeper && change.added > 0 && <button type="button" class="btn btn--small" onClick={show}>{t('depthUx.showFirst')}</button>}
      </p>
    </div>
  );
}
