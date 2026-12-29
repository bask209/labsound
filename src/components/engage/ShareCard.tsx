/** @jsxImportSource preact */
/**
 * On-device share card. Draws a PNG with canvas in this browser from a finished practice set or a
 * formal ABX result: game, score, date and the LabSound mark. Never file names, recordings, setup
 * notes or per-trial answers. Nothing is uploaded; Download and (where supported) Share use local blobs.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { pathFor, translate } from '../../lib/i18n';
import { GAMES } from '../../lib/games-meta';
import type { Mark } from '../games/round';

export interface CardData {
  /** Display name of the game or test (already translated). */
  game: string;
  kind: 'practice' | 'blind';
  score: number;
  total: number;
  /** ISO date of the run. */
  at: string;
  /** A finished sentence shown in place of the score, for results that are not "n out of total" (the daily puzzle). */
  line?: string;
  /** Which game this is, for its colour and its link. */
  key?: string;
  /** The run, round by round. */
  marks?: Mark[];
}

const SIZE = 1080, PAD = 76;
const INK = '#1A0B47', PAPER = '#FFFFFF';
const DISPLAY = '"Unbounded Variable", "Unbounded", system-ui, sans-serif', TEXT = '"Onest Variable", "Onest", system-ui, sans-serif';
/** The colour each game has on its own page. A blind test wears the lemon of the ABX button. */
const COLOURS: Record<string, string> = { lilac: '#C9B6FF', pink: '#FF3D8B', sky: '#38A8FF', mint: '#14E0B0', tangerine: '#FF7A1A' };
/** Beyond this many rounds, separate spots get too small to read: a bar shows the share instead. */
const MAX_SPOTS = 10;

function lines(g: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  let current = '';
  for (const word of text.split(' ')) {
    const attempt = current ? `${current} ${word}` : word;
    if (current && g.measureText(attempt).width > maxWidth) { out.push(current); current = word; } else current = attempt;
  }
  return [...out, current];
}
/** Draws text from its top edge, as large as fits in `rows` lines. Returns the bottom edge. */
function block(g: CanvasRenderingContext2D, text: string, y: number, size: number, rows: number): number {
  const width = SIZE - PAD * 2;
  let wrapped: string[] = [];
  for (; size > 40; size -= 4) {
    g.font = `800 ${size}px ${DISPLAY}`;
    wrapped = lines(g, text, width);
    if (wrapped.length <= rows && wrapped.every((line) => g.measureText(line).width <= width)) break;
  }
  wrapped.forEach((line, i) => g.fillText(line, PAD, y + size * (0.82 + i * 1.04), width));
  return y + size * wrapped.length * 1.04;
}

function mark(g: CanvasRenderingContext2D, x: number, y: number, r: number, state: Mark | 'open', back: string) {
  g.lineWidth = 7; g.strokeStyle = INK; g.fillStyle = INK;
  g.beginPath(); g.arc(x, y, r - 3.5, 0, Math.PI * 2);
  if (state === 'hit') g.fill(); else g.stroke();
  const s = r * 0.4;
  g.lineWidth = Math.max(7, r * 0.2); g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = state === 'hit' ? back : INK;
  g.beginPath();
  if (state === 'hit') { g.moveTo(x - s, y + s * 0.1); g.lineTo(x - s * 0.25, y + s * 0.8); g.lineTo(x + s * 1.05, y - s * 0.75); }
  if (state === 'miss') { g.moveTo(x - s, y - s); g.lineTo(x + s, y + s); g.moveTo(x + s, y - s); g.lineTo(x - s, y + s); }
  if (state === 'half') { g.moveTo(x - s, y); g.lineTo(x + s, y); }
  g.stroke();
}

/** Draw the card into a canvas. Pure drawing, no DOM reads beyond the canvas itself. */
export function drawCard(canvas: HTMLCanvasElement, data: CardData, locale: Locale): boolean {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, `engResults.card.${k}`, p);
  const g = canvas.getContext('2d');
  if (!g) return false;
  canvas.width = SIZE; canvas.height = SIZE;
  const back = COLOURS[GAMES.find((game) => game.key === data.key)?.color ?? ''] ?? '#FFE14D';
  g.fillStyle = back; g.fillRect(0, 0, SIZE, SIZE);
  g.textBaseline = 'alphabetic';

  // The LabSound mark: pink over ultraviolet, split by a wave.
  g.save();
  g.translate(PAD, PAD - 8); g.scale(2.1, 2.1);
  g.fillStyle = PAPER; g.beginPath(); g.arc(16, 16, 16, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(16, 16, 15, 0, Math.PI * 2); g.clip();
  g.fillStyle = '#FF3D8B'; g.fillRect(0, 0, 32, 32);
  g.fillStyle = '#5B2EFF'; g.fill(new Path2D('M0 0H32V16C28 16 26 8.5 22 8.5S16 23.5 10 23.5 4 16 0 16Z'));
  g.restore();
  g.fillStyle = INK;
  g.font = `800 42px ${DISPLAY}`; g.fillText(t('mark'), PAD + 86, PAD + 41);
  g.textAlign = 'right';
  g.font = `650 36px ${TEXT}`; g.fillText(t(data.kind === 'blind' ? 'blind' : 'practice'), SIZE - PAD, PAD + 38);
  g.textAlign = 'left';

  let y = block(g, data.game, 214, 96, 2) + 50;
  if (data.line) y = block(g, data.line, y, 84, 3) + 40;
  else {
    g.font = `800 270px ${DISPLAY}`;
    const score = String(data.score), wide = g.measureText(score).width;
    g.fillText(score, PAD - 10, y + 205);
    g.font = `800 62px ${DISPLAY}`;
    g.fillText(t('outOf', { total: data.total }), PAD + wide + 22, y + 205, SIZE - PAD * 2 - wide - 22);
    y += 262;
  }

  const marks = data.marks;
  if (marks && marks.length <= MAX_SPOTS) {
    const r = Math.min(52, (SIZE - PAD * 2) / marks.length / 2 - 8);
    marks.forEach((state, i) => mark(g, PAD + r + i * (r * 2 + 16), y + r, r, state, back));
  } else if (!data.line) {
    // Round-ended strokes rather than roundRect, which older Safari versions do not have.
    const share = data.total > 0 ? Math.max(0, Math.min(1, data.score / data.total)) : 0, from = PAD + 30, to = SIZE - PAD - 30;
    const bar = (end: number, thick: number, colour: string) => { g.lineCap = 'round'; g.lineWidth = thick; g.strokeStyle = colour; g.beginPath(); g.moveTo(from, y + 30); g.lineTo(end, y + 30); g.stroke(); };
    bar(to, 60, INK); bar(to, 48, back);
    if (share > 0) bar(from + (to - from) * share, 60, INK);
  }

  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(data.at));
  g.fillStyle = INK; g.font = `800 40px ${DISPLAY}`; g.fillText(t('site'), PAD, SIZE - PAD);
  g.textAlign = 'right'; g.font = `600 36px ${TEXT}`; g.fillText(date, SIZE - PAD, SIZE - PAD);
  return true;
}

const toBlob = (canvas: HTMLCanvasElement) => new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));

export function canShareFiles(file: File): boolean {
  try { return typeof navigator !== 'undefined' && typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [file] }); } catch { return false; }
}

export default function ShareCard({ locale, data, label }: { locale: Locale; data: CardData; label?: string }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, `engResults.card.${k}`, p);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const fileName = `${t('fileName')}-${data.at.slice(0, 10)}.png`;

  useEffect(() => {
    if (!open || !canvas.current) return;
    const ok = drawCard(canvas.current, data, locale);
    setFailed(!ok);
    // The page's own fonts are normally ready by now; if not, draw once more when they are.
    void Promise.all([document.fonts.load(`800 96px ${DISPLAY}`), document.fonts.load(`600 36px ${TEXT}`)])
      .then(() => { if (canvas.current) drawCard(canvas.current, data, locale); }).catch(() => {});
    if (ok) void toBlob(canvas.current).then((b) => setCanShare(!!b && canShareFiles(new File([b], fileName, { type: 'image/png' }))));
    first.current?.focus();
  }, [open, data.game, data.kind, data.score, data.total, data.at, data.line, locale]);

  const download = async () => {
    if (!canvas.current) return;
    const blob = await toBlob(canvas.current);
    if (!blob) { setFailed(true); return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fileName; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const share = async () => {
    if (!canvas.current) return;
    const blob = await toBlob(canvas.current);
    if (!blob) { setFailed(true); return; }
    try { await navigator.share({ files: [new File([blob], fileName, { type: 'image/png' })], text: t('shareText'), url: new URL(pathFor(GAMES.find((game) => game.key === data.key)?.id ?? 'challenge.abx', locale), location.origin).href }); }
    catch { /* cancelled by the visitor or not allowed: nothing to do */ }
  };
  const close = () => { setOpen(false); queueMicrotask(() => opener.current?.focus()); };

  return (
    <div class="sharecard">
      {!open && <button ref={opener} type="button" class="btn btn--small" aria-expanded="false" onClick={() => setOpen(true)}>{label ?? t('make')}</button>}
      {open && (
        <div class="sharecard__box" role="group" aria-label={t('title')} onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
          <canvas ref={canvas} class="sharecard__canvas" role="img"
            aria-label={t(data.line ? 'dailyAlt' : 'alt', { game: data.game, score: data.score, total: data.total, line: data.line ?? '', date: new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(data.at)) })} />
          {failed && <p class="error" role="alert">{t('failed')}</p>}
          <p class="small">{t('hint')}</p>
          <div class="cluster">
            <button ref={first} type="button" class="btn btn--small btn--solid" onClick={download}>{t('download')}</button>
            {canShare && <button type="button" class="btn btn--small" onClick={share}>{t('share')}</button>}
            <button type="button" class="btn btn--small" onClick={close}>{t('close')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
