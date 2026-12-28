/** @jsxImportSource preact */
/**
 * On-device share card. Draws a PNG with canvas in this browser from a finished practice set or a
 * formal ABX result: game, score, date and the LabSound mark. Never file names, recordings, setup
 * notes or per-trial answers. Nothing is uploaded; Download and (where supported) Share use local blobs.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate } from '../../lib/i18n';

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
}

const SIZE = 1080;
const FONT = '"Inter", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';

/** Draw the card into a canvas. Pure drawing, no DOM reads beyond the canvas itself. */
export function drawCard(canvas: HTMLCanvasElement, data: CardData, locale: Locale): boolean {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, `engResults.card.${k}`, p);
  const g = canvas.getContext('2d');
  if (!g) return false;
  canvas.width = SIZE; canvas.height = SIZE;
  // Ultraviolet night background with a soft glow, then a ring that fills with the score.
  const bg = g.createLinearGradient(0, 0, SIZE, SIZE);
  bg.addColorStop(0, '#1A0F4A'); bg.addColorStop(1, '#0B0624');
  g.fillStyle = bg; g.fillRect(0, 0, SIZE, SIZE);
  const glow = g.createRadialGradient(SIZE / 2, 520, 40, SIZE / 2, 520, 520);
  glow.addColorStop(0, 'rgba(120, 90, 255, .45)'); glow.addColorStop(1, 'rgba(120, 90, 255, 0)');
  g.fillStyle = glow; g.fillRect(0, 0, SIZE, SIZE);
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';

  g.fillStyle = '#CFC6F5'; g.font = `600 40px ${FONT}`;
  g.fillText((data.kind === 'blind' ? t('blind') : t('practice')).toUpperCase(), SIZE / 2, 150);
  g.fillStyle = '#FFFFFF'; g.font = `700 68px ${FONT}`;
  fitText(g, data.game, SIZE / 2, 240, SIZE - 160);

  const cx = SIZE / 2, cy = 560, r = 230, lw = 36;
  g.lineWidth = lw; g.lineCap = 'round';
  g.strokeStyle = 'rgba(255,255,255,.14)'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  const frac = data.total > 0 ? Math.max(0, Math.min(1, data.score / data.total)) : 0;
  if (frac > 0 && !data.line) {
    g.strokeStyle = '#4BE3B5'; g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); g.stroke();
  }
  if (data.line) {
    wrapText(g, data.line, cx, cy, 2 * r - 90, 76);
  } else {
    g.fillStyle = '#FFFFFF'; g.font = `800 190px ${FONT}`;
    g.fillText(String(data.score), cx, cy + 50);
    g.fillStyle = '#CFC6F5'; g.font = `600 44px ${FONT}`;
    g.fillText(t('outOf', { total: data.total }), cx, cy + 120);
  }

  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(data.at));
  g.fillStyle = '#CFC6F5'; g.font = `500 40px ${FONT}`;
  g.fillText(date, SIZE / 2, 910);
  g.fillStyle = '#FFFFFF'; g.font = `800 52px ${FONT}`;
  g.fillText(t('mark'), SIZE / 2, 990);
  g.fillStyle = '#ABA0DA'; g.font = `500 30px ${FONT}`;
  g.fillText(t('site'), SIZE / 2, 1035);
  return true;
}

/** The sentence in white, centred on (x, y), broken into lines that fit the width. */
function wrapText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number) {
  g.fillStyle = '#FFFFFF'; g.font = `700 60px ${FONT}`;
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(' ')) {
    const attempt = current ? `${current} ${word}` : word;
    if (current && g.measureText(attempt).width > maxWidth) { lines.push(current); current = word; } else current = attempt;
  }
  lines.push(current);
  const top = y - ((lines.length - 1) * lineHeight) / 2 + 20;
  lines.forEach((line, i) => g.fillText(line, x, top + i * lineHeight, maxWidth));
}

function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number) {
  let size = 68;
  while (size > 30) {
    g.font = `700 ${size}px ${FONT}`;
    if (g.measureText(text).width <= maxWidth) break;
    size -= 4;
  }
  g.fillText(text, x, y, maxWidth);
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
    try { await navigator.share({ files: [new File([blob], fileName, { type: 'image/png' })], text: t('shareText') }); }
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
