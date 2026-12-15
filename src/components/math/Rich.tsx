/** @jsxImportSource preact */
import { useMemo } from 'preact/hooks';
import { splitMath, texToMathML } from '../../lib/math/tex';
import '../../styles/math.css';

/**
 * Prose with embedded formulas: `$…$` inline, `$$…$$` on its own line. The
 * MathML comes from our own escaped converter (no author markup passes through).
 */
export function Rich({ text, as: Tag = 'span', class: cls }: { text: string; as?: 'span' | 'p' | 'div' | 'li'; class?: string }) {
  const parts = useMemo(() => splitMath(text), [text]);
  return <Tag class={cls}>{parts.map((p, i) => p.kind === 'text' ? p.text
    : <span key={i} class={p.display ? 'math-block' : 'math-inline'} dangerouslySetInnerHTML={{ __html: texToMathML(p.tex, { display: p.display }) }} />)}</Tag>;
}

/** One formula, optionally with a caption (used for the "key formula" cards). */
export function Formula({ tex, caption, display = true }: { tex: string; caption?: string; display?: boolean }) {
  const html = useMemo(() => texToMathML(tex, { display }), [tex, display]);
  if (!caption) return <span class={display ? 'math-block' : 'math-inline'} dangerouslySetInnerHTML={{ __html: html }} />;
  return <figure class="formula">
    <figcaption>{caption}</figcaption>
    <span class="math-block" dangerouslySetInnerHTML={{ __html: html }} />
  </figure>;
}
