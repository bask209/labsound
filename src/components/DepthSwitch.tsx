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

export default function DepthSwitch({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [depth, setDepth] = useDepth();
  const [change, setChange] = useState<Change>();
  const first = useRef<Element | undefined>(undefined);
  const marked = useRef<Element[]>([]);
  const busy = useRef(0);
  const flash = useRef(0);
  const [stepped, setStepped] = useState(0);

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
    for (const el of marked.current) { el.classList.remove('depth-new'); el.removeAttribute('data-depth-new'); }
    setStepped(0);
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
    // The outline is a short, one-time pulse; the "New in ..." marker stays until the level changes again.
    window.setTimeout(() => {
      if (run !== busy.current) return;
      for (const el of added) el.classList.remove('depth-new');
    }, prefersReducedMotion() ? 6000 : 3200);
  }

  const show = () => {
    const items = marked.current.filter((x) => x.isConnected) as HTMLElement[];
    if (!items.length) return;
    const el = items[stepped % items.length];
    setStepped(stepped + 1);
    // pulse the item we are stepping to, so the eye finds it
    el.classList.remove('depth-new'); void el.offsetWidth; el.classList.add('depth-new');
    window.clearTimeout(flash.current);
    flash.current = window.setTimeout(() => el.classList.remove('depth-new'), prefersReducedMotion() ? 6000 : 3200);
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
      <span id="depth-label" class="depth-switch__label">{t('exhibit.depthLabel')}</span>
      <div class="depth-switch__options">
        {DEPTHS.map((l) => (
          <button type="button" aria-pressed={depth === l} title={t(`depth.${l}Hint`)} onClick={() => choose(l)} data-level={l}>{t(`depth.${l}`)}</button>
        ))}
      </div>
      <p class="depth-switch__lens">{t(`depthUx.lens.${depth}`)}</p>
      <p class="depth-switch__change" role="status" aria-live="polite">
        {summary && <span>{summary}</span>}
        {deeper && change.added > 0 && <button type="button" class="btn btn--small" onClick={show}>{stepped === 0 ? t('depthUx.showFirst') : t('depthUx.showNext', { n: (stepped % change.added) + 1, total: change.added })}</button>}
      </p>
    </div>
  );
}
