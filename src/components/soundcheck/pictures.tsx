/** @jsxImportSource preact */
/** The pictures of the speaker check. Waves are drawn from the sounds themselves, at the scale the caption gives. */
import type { CheckText } from '../../content/soundcheck';
import type { Setup, Sides } from '../../lib/soundcheck/result';
import { pair } from '../../lib/soundcheck/sounds';

export function SetupIcon({ setup }: { setup: Setup }) {
  return <svg viewBox="0 0 64 64" aria-hidden="true">
    {setup === 'headphones' && <><path class="line" d="M12 40V33a20 20 0 0 1 40 0v7" /><rect x="7" y="36" width="13" height="19" rx="6" /><rect x="44" y="36" width="13" height="19" rx="6" /></>}
    {setup === 'speakers' && [6, 36].map((x) => <g key={x}><rect x={x} y="10" width="22" height="44" rx="5" /><circle class="hole" cx={x + 11} cy="21" r="4" /><circle class="hole" cx={x + 11} cy="39" r="7.5" /></g>)}
    {setup === 'device' && <><rect x="6" y="14" width="38" height="27" rx="4" /><path d="M2 45h36v5H8a6 6 0 0 1-6-5z" /><rect class="cut" x="37" y="22" width="23" height="34" rx="6" /><rect x="40" y="25" width="17" height="28" rx="3.5" /></>}
  </svg>;
}

/** Someone seen from above, with what each side turned out to do. A dashed side is one that nothing came from (or, before the answers, not known yet). */
export function Head({ sides, t }: { sides?: Sides; t: CheckText }) {
  const both = `${t.leftLetter}·${t.rightLetter}`, question = '?';
  const [left, right] = !sides ? ['', ''] : ({
    fine: [t.leftLetter, t.rightLetter], swapped: [t.rightLetter, t.leftLetter], mono: [both, both], onePlace: [both, ''],
    leftSilent: ['', t.rightLetter], rightSilent: [t.leftLetter, ''], silent: ['', ''], unclear: [question, question],
  } satisfies Record<Sides, [string, string]>)[sides];
  const side = (x: 1 | -1, label: string) => {
    const at = (r: number, a: number) => `${200 + x * (62 + r * Math.cos(a))} ${100 + r * Math.sin(a)}`;
    return <g data-off={label ? undefined : ''}>
      <path class="driver" d={`M${200 + x * 200} 26A74 74 0 0 ${x === 1 ? 0 : 1} ${200 + x * 200} 174Z`} />
      {label && label !== question && [26, 42, 58].map((r) => <path key={r} class="wave" d={`M${at(r, -0.75)}A${r} ${r} 0 0 ${x === 1 ? 1 : 0} ${at(r, 0.75)}`} />)}
      <text x={200 + x * 167} y="100" data-long={label.length > 1 ? '' : undefined}>{label}</text>
    </g>;
  };
  return <svg class="sc__head" viewBox="0 0 400 200" aria-hidden="true">
    {side(-1, left)}{side(1, right)}
    {sides && <><path class="nose" d="M188 58L200 42L212 58Z" /><ellipse class="ear" cx="154" cy="102" rx="9" ry="15" /><ellipse class="ear" cx="246" cy="102" rx="9" ry="15" /><circle class="skull" cx="200" cy="100" r="46" /></>}
  </svg>;
}

/** A stretch of the noise as left, right and their sum, in step or with the right side upside down. */
const LANES = (['in', 'out'] as const).map((kind) => {
  const rate = 48000;
  return () => {
    const { left, right } = pair(kind === 'out', rate), from = Math.round(0.6 * rate), n = 96, every = 10;
    const points = (channel: Float32Array) => Array.from({ length: n }, (_, k) => channel.subarray(from + k * every, from + (k + 1) * every).reduce((sum, v) => sum + v, 0) / every);
    const l = points(left), r = points(right!), scale = 24 / Math.max(...l.map(Math.abs)); // one scale for all three lanes
    const lane = (values: number[], middle: number) => 'M' + values.map((v, k) => `${(k * 200 / (n - 1)).toFixed(1)} ${(middle - v * scale).toFixed(1)}`).join('L');
    return [lane(l, 32), lane(r, 92), lane(l.map((v, k) => v + r[k]), 168)];
  };
});
let lanes: string[][] | null = null;
export function Waves({ first, t, chosen }: { first: 'in' | 'out'; t: CheckText; chosen?: 1 | 2 }) {
  lanes ??= LANES.map((make) => make());
  return <figure class="sc__waves" role="img" aria-label={t.polarity.picture}>
    {([1, 2] as const).map((n) => {
      const out = (n === 1) === (first === 'out'), [left, right, sum] = lanes![out ? 1 : 0];
      return <div key={n} aria-hidden="true" data-chosen={chosen === n ? '' : undefined}>
        <strong>{t.polarity.sound.replace('{n}', String(n))}: {out ? t.polarity.upside : t.polarity.inStep}</strong>
        <div class="sc__lanes">
          <svg viewBox="0 0 200 216" preserveAspectRatio="none"><path d={left} /><path d={right} /><path class="sum" d={sum} /></svg>
          <span>{t.left}</span><span>{t.right}</span><span>{t.polarity.sum}</span>
        </div>
      </div>;
    })}
  </figure>;
}

/** The wave of one tone, running down a column of `span` seconds. */
export function toneColumn(hz: number, span: number) {
  const cycles = hz * span, n = Math.max(24, Math.ceil(cycles * 16));
  return 'M' + Array.from({ length: n + 1 }, (_, i) => `${(20 + 12 * Math.sin(2 * Math.PI * cycles * i / n)).toFixed(1)} ${(200 * i / n).toFixed(1)}`).join('L');
}
export const SPAN = { bass: 1 / 25, treble: 1 / 1000 } as const;
export const Column = ({ hz, kind }: { hz: number; kind: 'bass' | 'treble' }) =>
  <svg viewBox="0 0 40 200" preserveAspectRatio="none" aria-hidden="true"><path d={toneColumn(hz, SPAN[kind])} /></svg>;
