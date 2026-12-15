import { describe, expect, it } from 'vitest';
import { mathToPlain, splitMath, texToMathML } from '../../src/lib/math/tex';

describe('TeX subset → MathML', () => {
  it('renders sub/superscripts with and without braces', () => {
    expect(texToMathML('a_n')).toContain('<msub><mi>a</mi><mi>n</mi></msub>');
    expect(texToMathML('e^{i2\\pi n}')).toContain('<msup><mi>e</mi><mrow><mi>i</mi><mn>2</mn><mi>π</mi><mi>n</mi></mrow></msup>');
    expect(texToMathML('c_{\\pm n}')).toContain('<msub><mi>c</mi><mrow><mo>±</mo><mi>n</mi></mrow></msub>');
    expect(texToMathML('x_1^2')).toContain('<msubsup><mi>x</mi><mn>1</mn><mn>2</mn></msubsup>');
  });
  it('puts limits under large operators only in display mode', () => {
    expect(texToMathML('\\sum_{n=1}^{H} a_n', { display: true })).toContain('<munderover><mo largeop="true" movablelimits="true">∑</mo>');
    expect(texToMathML('\\sum_{n=1}^{H} a_n')).toContain('<msubsup><mo largeop="true"');
    expect(texToMathML('\\lim_{H\\to\\infty} S', { display: true })).toContain('<munder><mi>lim</mi>');
  });
  it('handles fractions, roots, text with spaces, minus signs and decimals', () => {
    const m = texToMathML('\\frac{4}{\\pi n} - \\sqrt{2} \\approx 0.0895\\,\\text{of the jump}');
    expect(m).toContain('<mfrac><mrow><mn>4</mn></mrow><mrow><mi>π</mi><mi>n</mi></mrow></mfrac>');
    expect(m).toContain('<mo>−</mo>');
    expect(m).toContain('<msqrt><mrow><mn>2</mn></mrow></msqrt>');
    expect(m).toContain('<mn>0.0895</mn>');
    expect(m).toContain('<mtext>of the jump</mtext>');
  });
  it('escapes everything it emits and never passes markup through', () => {
    const m = texToMathML('a<b \\text{<script>&"} \\evil');
    expect(m).not.toMatch(/<script|<b\b/);
    expect(m).toContain('&lt;script&gt;&amp;&quot;');
    expect(m).toContain('<mi>evil</mi>');
  });
  it('splits prose into text and formulas', () => {
    expect(splitMath('Sum $a_n$ and $$x=1$$ costs \\$5')).toEqual([
      { kind: 'text', text: 'Sum ' }, { kind: 'math', tex: 'a_n', display: false },
      { kind: 'text', text: ' and ' }, { kind: 'math', tex: 'x=1', display: true }, { kind: 'text', text: ' costs $5' },
    ]);
    expect(splitMath('unclosed $a')).toEqual([{ kind: 'text', text: 'unclosed $a' }]);
  });
  it('produces readable plain text for labels and exports', () => {
    expect(mathToPlain('Square: $a_n = \\frac{4}{\\pi n}$')).toBe('Square: aₙ = (4)/(π n)');
  });
});
