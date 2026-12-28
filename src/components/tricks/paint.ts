import type { Picture } from '../../lib/tricks/pictures';

/** Same colours in both themes: night, lilac for the sound, lemon for the ingredient that matters. */
const NIGHT = [26, 11, 71], SOUND = [190, 172, 255], KEY = [255, 225, 77];
const css = (c: number[]) => `rgb(${c.join(' ')})`;

export function paint(canvas: HTMLCanvasElement, picture: Picture) {
  const g = canvas.getContext('2d');
  if (!g) return;
  if (picture.kind === 'spectrum') {
    const { cols, rows, layers: [sound, key] } = picture;
    canvas.width = cols; canvas.height = rows;
    const image = g.createImageData(cols, rows);
    for (let i = 0, at = 0; i < sound.length; i++) {
      const a = sound[i] / 255, b = key ? key[i] / 255 : 0;
      for (let c = 0; c < 3; c++) image.data[at++] = (NIGHT[c] + (SOUND[c] - NIGHT[c]) * a) * (1 - b) + KEY[c] * b;
      image.data[at++] = 255;
    }
    g.putImageData(image, 0, 0);
    return;
  }
  const { cols, lanes } = picture, w = canvas.width = cols * 2, h = canvas.height = 480, lane = h / lanes.length;
  g.fillStyle = css(NIGHT);
  g.fillRect(0, 0, w, h);
  g.lineWidth = 5; g.lineJoin = 'round';
  lanes.forEach((pairs, n) => {
    g.strokeStyle = css(n === lanes.length - 1 ? KEY : SOUND);
    g.beginPath();
    for (let c = 0; c < cols; c++) for (const side of [0, 1]) g.lineTo((c + 0.5) * 2, lane * (n + 0.5) - pairs[c * 2 + side] * lane * 0.42);
    g.stroke();
  });
}
