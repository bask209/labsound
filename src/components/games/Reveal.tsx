/** @jsxImportSource preact */
/** The answer, made visible: a picture of the samples just played, one line that reads it, and what else can be heard. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { RevealPicture } from '../../lib/games/reveal';
import { paint } from '../tricks/paint';

const NIGHT = '#1A0B47', SOUND = '#BEACFF', KEY = '#FFE14D', GUIDE = 'rgb(190 172 255 / .28)';

function draw(canvas: HTMLCanvasElement, picture: RevealPicture, marked?: 0 | 1) {
  if (picture.kind === 'spectrum') return paint(canvas, picture);
  const g = canvas.getContext('2d');
  if (!g) return;
  if (picture.kind === 'levels') {
    const { loud, quiet } = picture, w = canvas.width = 960, h = canvas.height = 300, step = w / loud.length;
    g.fillStyle = NIGHT; g.fillRect(0, 0, w, h);
    for (const [levels, colour] of [[loud, KEY], [quiet, SOUND]] as const) {
      g.fillStyle = colour;
      levels.forEach((v, c) => { const tall = Math.max(2, v * h * 0.94); g.fillRect(c * step, (h - tall) / 2, step - 2, tall); });
    }
    return;
  }
  const side = 400, gap = 16;
  canvas.width = side * 2 + gap; canvas.height = side;
  picture.versions.forEach((map, v) => {
    const x0 = v * (side + gap), at = (value: number, sign = 1) => side / 2 + sign * value * side * 0.46;
    g.fillStyle = NIGHT; g.fillRect(x0, 0, side, side);
    g.fillStyle = GUIDE; g.fillRect(x0 + side / 2 - 1, 0, 2, side); g.fillRect(x0, side / 2 - 1, side, 2);
    g.fillStyle = v === marked ? KEY : SOUND; g.globalAlpha = 0.5;
    for (let p = 0; p < map.length; p += 2) g.fillRect(x0 + at(map[p]) - 2, at(map[p + 1], -1) - 2, 4, 4);
    g.globalAlpha = 1;
  });
}

interface Props {
  picture: RevealPicture;
  /** What a person who cannot see the picture should know. */
  label: string;
  /** Which of the two maps is drawn in yellow. */
  marked?: 0 | 1;
  children: ComponentChildren;
}

export default function Reveal({ picture, label, marked, children }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (canvas.current) draw(canvas.current, picture, marked); }, [picture, marked]);
  return <figure class="reveal" data-kind={picture.kind} data-stacked={picture.kind === 'spectrum' && picture.rows > 200 ? '' : undefined}>
    <canvas ref={canvas} role="img" aria-label={label} />
    <figcaption class="small">{children}</figcaption>
  </figure>;
}
