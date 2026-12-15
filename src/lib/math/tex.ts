/**
 * A small, dependency-free TeX-subset → MathML Core converter.
 *
 * Why not KaTeX/MathJax: the site only needs a few dozen short formulas, every
 * engine we target (Chromium ≥ 109, Firefox, WebKit) renders MathML Core
 * natively, and a self-hosted OpenType MATH font (Noto Sans Math, OFL) gives
 * stretchy operators and proper script sizes. Output is a plain string so the
 * same formula renders identically at build time (Astro `set:html`) and after
 * hydration (Preact `dangerouslySetInnerHTML`). Every text token is escaped,
 * so the output never contains author-controlled markup or attributes.
 *
 * Supported: letters, numbers, ^ _ with or without braces, \frac, \sqrt, \text,
 * \mathrm, \operatorname, \left/\right, \sum/\prod/\int/\lim/\max/\min (limits
 * in display mode), Greek letters (\pi or π), common relations and arrows,
 * spacing commands, and literal Unicode symbols.
 */

const GREEK: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ',
  kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ',
  chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Omega: 'Ω',
};
const OPS: Record<string, string> = {
  cdot: '·', times: '×', pm: '±', mp: '∓', approx: '≈', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', infty: '∞', partial: '∂', ldots: '…', cdots: '⋯',
  lvert: '|', rvert: '|', vert: '|', lVert: '‖', rVert: '‖', langle: '⟨', rangle: '⟩', in: '∈', propto: '∝',
  sim: '∼', equiv: '≡', star: '⋆', ast: '∗', circ: '∘', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉',
};
/** Large operators: limits go under/over in display mode. */
const BIG: Record<string, string> = { sum: '∑', prod: '∏', int: '∫', oint: '∮' };
/** Named functions rendered upright; the ones in LIMITS take under-scripts like \lim. */
const FUNCS = new Set(['sin', 'cos', 'tan', 'log', 'ln', 'exp', 'lim', 'max', 'min', 'arg', 'sup', 'inf', 'sinc', 'det', 'Re', 'Im', 'sgn']);
const LIMITS = new Set(['lim', 'max', 'min', 'sup', 'inf']);
const SPACE: Record<string, string> = { ',': '0.1667em', ':': '0.2222em', ';': '0.2778em', ' ': '0.25em', quad: '1em', qquad: '2em', '!': '-0.1667em' };
const OPERATOR_CHARS = new Set([...'+-=<>()[]|,/!:;*~?\'.', ...'−±∓×·÷≈≤≥≠→←⇒∞∂…⋯∈∝∼≡∘⌊⌋⌈⌉⟨⟩‖∑∏∫√∗%']);
const FENCES = new Set([...'()[]|⟨⟩‖⌊⌋⌈⌉{}']);

export function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

type Token = { k: 'raw'; v: string } | { k: 'cmd'; v: string } | { k: 'ch'; v: string } | { k: 'num'; v: string } | { k: 'open' } | { k: 'close' } | { k: 'sup' } | { k: 'sub' };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  const chars = [...src];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (c === '\\') {
      const next = chars[i + 1] ?? '';
      if (/[A-Za-z]/.test(next)) {
        let name = '';
        while (i + 1 < chars.length && /[A-Za-z]/.test(chars[i + 1])) name += chars[++i];
        out.push({ k: 'cmd', v: name });
        if (RAW_ARG.has(name) && chars[i + 1] === '{') {
          // Text arguments keep their spaces: read them verbatim up to the matching brace.
          let depth = 0, raw = '';
          for (i++; i < chars.length; i++) {
            if (chars[i] === '{' && depth++ === 0) continue;
            if (chars[i] === '}' && --depth === 0) break;
            raw += chars[i];
          }
          out.push({ k: 'raw', v: raw });
        }
      } else { out.push({ k: 'cmd', v: next }); i++; }
    } else if (c === '{') out.push({ k: 'open' });
    else if (c === '}') out.push({ k: 'close' });
    else if (c === '^') out.push({ k: 'sup' });
    else if (c === '_') out.push({ k: 'sub' });
    else if (/\s/.test(c)) continue;
    else if (/[0-9]/.test(c)) {
      let n = c;
      while (i + 1 < chars.length && /[0-9.]/.test(chars[i + 1]) && !(chars[i + 1] === '.' && !/[0-9]/.test(chars[i + 2] ?? ''))) n += chars[++i];
      out.push({ k: 'num', v: n });
    } else out.push({ k: 'ch', v: c });
  }
  return out;
}

interface Node { xml: string; big?: boolean; limits?: boolean }

class Parser {
  private i = 0;
  constructor(private readonly t: Token[], private readonly display: boolean) {}

  parseRow(stop?: 'close' | 'right'): string {
    const parts: string[] = [];
    while (this.i < this.t.length) {
      const tok = this.t[this.i];
      if (stop === 'close' && tok.k === 'close') { this.i++; break; }
      if (stop === 'right' && tok.k === 'cmd' && tok.v === 'right') break;
      const atom = this.parseAtom();
      if (atom) parts.push(this.scripts(atom));
    }
    return parts.join('');
  }

  private group(): string {
    const tok = this.t[this.i];
    if (!tok) return '<mrow></mrow>';
    if (tok.k === 'open') { this.i++; return `<mrow>${this.parseRow('close')}</mrow>`; }
    const atom = this.parseAtom();
    return atom ? atom.xml : '<mrow></mrow>';
  }

  private rawGroup(): string {
    const tok = this.t[this.i];
    if (tok?.k !== 'raw') return '';
    this.i++;
    return tok.v.replace(/\\([A-Za-z]+)/g, (m, n: string) => GREEK[n] ?? OPS[n] ?? m);
  }

  private scripts(base: Node): string {
    let sub: string | undefined, sup: string | undefined;
    for (;;) {
      const tok = this.t[this.i];
      if (tok?.k === 'sub' && sub === undefined) { this.i++; sub = this.group(); }
      else if (tok?.k === 'sup' && sup === undefined) { this.i++; sup = this.group(); }
      else if (tok?.k === 'ch' && tok.v === "'" && sup === undefined) { this.i++; sup = '<mo>′</mo>'; }
      else break;
    }
    if (sub === undefined && sup === undefined) return base.xml;
    const under = base.limits || (base.big && this.display);
    if (under) {
      if (sub !== undefined && sup !== undefined) return `<munderover>${base.xml}${sub}${sup}</munderover>`;
      if (sub !== undefined) return `<munder>${base.xml}${sub}</munder>`;
      return `<mover>${base.xml}${sup}</mover>`;
    }
    if (sub !== undefined && sup !== undefined) return `<msubsup>${base.xml}${sub}${sup}</msubsup>`;
    if (sub !== undefined) return `<msub>${base.xml}${sub}</msub>`;
    return `<msup>${base.xml}${sup}</msup>`;
  }

  private parseAtom(): Node | undefined {
    const tok = this.t[this.i++];
    switch (tok.k) {
      case 'num': return { xml: `<mn>${escapeXml(tok.v)}</mn>` };
      case 'raw': return { xml: `<mtext>${escapeXml(tok.v)}</mtext>` };
      case 'open': return { xml: `<mrow>${this.parseRow('close')}</mrow>` };
      case 'close': return undefined; // stray brace
      case 'sup': case 'sub': return { xml: '<mrow></mrow>' };
      case 'ch': return this.char(tok.v);
      case 'cmd': return this.command(tok.v);
    }
  }

  private char(c: string): Node {
    if (c === '-') return { xml: '<mo>−</mo>' };
    if (c === '~') return { xml: '<mspace width="0.25em"></mspace>' };
    if (c in BIG_CHARS) return { xml: `<mo largeop="true" movablelimits="true">${c}</mo>`, big: true };
    if (OPERATOR_CHARS.has(c)) {
      // Fences hug their contents (no operator spacing) and stay text-sized in running prose.
      const fence = FENCES.has(c) ? ' stretchy="false" lspace="0" rspace="0"' : '';
      return { xml: `<mo${fence}>${escapeXml(c)}</mo>` };
    }
    return { xml: `<mi>${escapeXml(c)}</mi>` };
  }

  private command(name: string): Node | undefined {
    if (name in SPACE) return { xml: `<mspace width="${SPACE[name]}"></mspace>` };
    if (name in GREEK) return { xml: `<mi>${GREEK[name]}</mi>` };
    if (name in BIG) return { xml: `<mo largeop="true" movablelimits="true">${BIG[name]}</mo>`, big: true };
    if (name in OPS) return { xml: `<mo>${OPS[name]}</mo>` };
    if (FUNCS.has(name)) return { xml: `<mi>${name}</mi>`, limits: LIMITS.has(name) && this.display };
    if (name === '{' || name === '}' || name === '|' || name === '%' || name === '#' || name === '&' || name === '_') {
      return { xml: `<mo>${escapeXml(name === '|' ? '‖' : name)}</mo>` };
    }
    switch (name) {
      case 'frac': case 'dfrac': case 'tfrac': {
        const num = this.group(), den = this.group();
        return { xml: `<mfrac>${num}${den}</mfrac>` };
      }
      case 'sqrt': return { xml: `<msqrt>${this.group()}</msqrt>` };
      case 'text': case 'mathrm': case 'textrm': return { xml: `<mtext>${escapeXml(this.rawGroup())}</mtext>` };
      case 'operatorname': return { xml: `<mi>${escapeXml(this.rawGroup().trim())}</mi>`, limits: false };
      case 'mathit': return { xml: `<mi>${escapeXml(this.rawGroup().trim())}</mi>` };
      case 'left': case 'right': case 'big': case 'Big': case 'bigl': case 'bigr': case 'Bigl': case 'Bigr': {
        const d = this.t[this.i++];
        if (!d) return undefined;
        const ch = d.k === 'ch' ? d.v : d.k === 'cmd' ? (OPS[d.v] ?? (d.v === '{' || d.v === '}' ? d.v : d.v === '|' ? '‖' : '')) : '';
        if (!ch || ch === '.') return { xml: '' };
        const stretch = name === 'left' || name === 'right' ? ' stretchy="true"' : ' stretchy="true" symmetric="true"';
        return { xml: `<mo${stretch}>${escapeXml(ch)}</mo>` };
      }
      default: return { xml: `<mi>${escapeXml(name)}</mi>` };
    }
  }
}
const BIG_CHARS: Record<string, true> = { '∑': true, '∏': true, '∫': true };
const RAW_ARG = new Set(['text', 'mathrm', 'textrm', 'operatorname', 'mathit']);

/** Convert a TeX-subset formula to a MathML `<math>` string. */
export function texToMathML(tex: string, opts: { display?: boolean; label?: string } = {}): string {
  const display = Boolean(opts.display);
  const body = new Parser(tokenize(tex), display).parseRow();
  const label = opts.label ? ` aria-label="${escapeXml(opts.label)}"` : '';
  return `<math class="tex" display="${display ? 'block' : 'inline'}"${label}><mrow>${body}</mrow></math>`;
}

export type RichPart = { kind: 'text'; text: string } | { kind: 'math'; tex: string; display: boolean };

/**
 * Split prose into text and formula parts. `$…$` is an inline formula, `$$…$$`
 * a display formula. A literal dollar sign is written `\$`.
 */
export function splitMath(src: string): RichPart[] {
  const out: RichPart[] = [];
  let text = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\' && src[i + 1] === '$') { text += '$'; i++; continue; }
    if (c !== '$') { text += c; continue; }
    const display = src[i + 1] === '$';
    const open = display ? 2 : 1;
    const end = src.indexOf(display ? '$$' : '$', i + open);
    if (end < 0) { text += src.slice(i); break; }
    if (text) out.push({ kind: 'text', text });
    text = '';
    out.push({ kind: 'math', tex: src.slice(i + open, end), display });
    i = end + open - 1;
  }
  if (text) out.push({ kind: 'text', text });
  return out;
}

/** Plain-text rendering (for aria-labels, exports and canvases): drops TeX markup. */
export function mathToPlain(src: string): string {
  return splitMath(src).map((p) => p.kind === 'text' ? p.text : texPlain(p.tex)).join('');
}

const SUB: Record<string, string> = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉',
  '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎', a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', x: 'ₓ' };
function subscript(s: string): string {
  const plain = s.replace(/\\([A-Za-z]+)/g, (m, n: string) => GREEK[n] ?? OPS[n] ?? m).replace(/\s+/g, '');
  return [...plain].every((c) => c in SUB) ? [...plain].map((c) => SUB[c]).join('') : `_(${plain})`;
}

function texPlain(tex: string): string {
  return tex
    .replace(/\\(?:frac)\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\text\{([^{}]*)\}/g, '$1')
    .replace(/_\{([^{}]*)\}|_(\\?[A-Za-z0-9+−-])/g, (_, a: string | undefined, b: string | undefined) => subscript(a ?? b ?? ''))
    .replace(/\\([A-Za-z]+)/g, (_, n: string) => GREEK[n] ?? OPS[n] ?? BIG[n] ?? (FUNCS.has(n) ? n : ''))
    .replace(/\\[,;: !]/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/-/g, '−')
    .replace(/\s+/g, ' ')
    .trim();
}
