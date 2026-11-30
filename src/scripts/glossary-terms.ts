/**
 * Inline glossary (UX-07): progressive enhancement. Marks the FIRST occurrence of each
 * glossary term inside explanatory text and turns it into a button that opens a native
 * popover with the definition and a link to the glossary entry. No network, no deps.
 * Scope: elements with [data-glossary-scope] (explanations, intros, method cards).
 */
import { GLOSSARY } from '../content/glossary';
type Loc = 'en' | 'es';

function terms(loc: Loc) {
  const out: { id: string; text: string; def: string; term: string }[] = [];
  for (const g of GLOSSARY) {
    const base = g[loc].term.replace(/\s*\(.*\)\s*$/, '');
    for (const text of [base, ...(g.aliases?.[loc] ?? [])]) out.push({ id: g.id, text, def: g[loc].def, term: g[loc].term });
  }
  return out.sort((a, b) => b.text.length - a.text.length); // longest match first
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function enhance(root: ParentNode = document) {
  const loc = (document.documentElement.lang === 'es' ? 'es' : 'en') as Loc;
  const list = terms(loc), done = new Set<string>();
  const href = `/${loc}/${loc === 'es' ? 'glosario' : 'glossary'}#`;
  const seeAll = loc === 'es' ? 'Ver en el glosario' : 'See in the glossary';
  let n = 0;
  const byText = new Map<string, (typeof list)[number] & { exact: boolean }>();
  for (const t of list) { const k = t.text.toLowerCase(); if (!byText.has(k)) byText.set(k, { ...t, exact: t.text === t.text.toUpperCase() }); }
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${list.map((t) => esc(t.text)).join('|')})(?=$|[^\\p{L}\\p{N}])`, 'giu');
  root.querySelectorAll<HTMLElement>('[data-glossary-scope]').forEach((scope) => {
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => (node.parentElement?.closest('a,button,code,math,script,style,.term,summary,select,option,label') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const nodes: Text[] = []; let cur: Node | null; while ((cur = walker.nextNode())) nodes.push(cur as Text);
    for (const node of nodes) {
      // One combined, precompiled pattern (longest alternatives first); first eligible match wins.
      re.lastIndex = 0; let m: RegExpExecArray | null, t: (typeof list)[number] | undefined;
      while ((m = re.exec(node.data))) {
        const cand = byText.get(m[2].toLowerCase());
        if (cand && !done.has(cand.id) && (!cand.exact || m[2] === cand.text)) { t = cand; break; }
        re.lastIndex = m.index + Math.max(1, m[1].length);
      }
      if (!t || !m) continue;
      {
        done.add(t.id);
        const start = m.index + m[1].length, word = m[2];
        const after = node.splitText(start); after.data = after.data.slice(word.length);
        const id = `term-pop-${++n}`;
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'term'; btn.textContent = word; btn.setAttribute('popovertarget', id); btn.setAttribute('aria-describedby', id);
        const pop = document.createElement('span');
        pop.id = id; pop.setAttribute('popover', ''); pop.className = 'term__pop'; pop.setAttribute('role', 'tooltip');
        const h = document.createElement('strong'); h.textContent = t.term;
        const p = document.createElement('span'); p.textContent = t.def;
        const a = document.createElement('a'); a.href = href + t.id; a.textContent = seeAll;
        pop.append(h, p, a);
        node.parentNode!.insertBefore(btn, after); node.parentNode!.insertBefore(pop, after);
      }
    }
  });
  // Position popovers next to their button (anchor positioning is not yet universal)
  document.addEventListener('toggle', (e) => {
    const pop = e.target as HTMLElement;
    if (!pop.classList?.contains('term__pop') || !(e as ToggleEvent).newState || (e as ToggleEvent).newState !== 'open') return;
    const btn = document.querySelector<HTMLElement>(`[popovertarget="${pop.id}"]`); if (!btn) return;
    const r = btn.getBoundingClientRect(), w = Math.min(340, innerWidth - 24);
    pop.style.width = `${w}px`; pop.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, r.left))}px`; pop.style.top = `${Math.min(innerHeight - 40, r.bottom + 8)}px`;
  }, true);
}

if (typeof document !== 'undefined') {
  // Run after islands hydrate (their explanatory text is server-rendered, so a short delay suffices)
  const go = () => ('requestIdleCallback' in window ? requestIdleCallback(() => enhance(), { timeout: 1500 }) : setTimeout(() => enhance(), 50));
  if (document.readyState === 'complete') go(); else addEventListener('load', go);
}
