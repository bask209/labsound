/** @jsxImportSource preact */
import { useEffect, useState } from 'preact/hooks';
import { loadManifest, type Clip } from '../lib/state/library';
import { pathFor } from '../lib/i18n';
import './lossless/formats-viz.css';
import type { Locale } from '../contracts';
import { translate, formatRate, formatNumber } from '../lib/i18n';

type Sup = 'native' | 'nativePcm' | 'convert' | 'browser' | 'none';
interface Row { format: string; sup: Sup; ver: 'exact' | 'pcmExact' | 'e2e' | 'dsd' | 'none'; probe?: string }
const ROWS: Row[] = [
  { format: 'WAV / RF64 (PCM 8–32-bit int, 32/64-bit float)', sup: 'nativePcm', ver: 'pcmExact' },
  { format: 'AIFF / AIFC (NONE, sowt, fl32)', sup: 'nativePcm', ver: 'pcmExact' },
  { format: 'FLAC (4–32-bit, 1–8 ch, MD5 + CRC)', sup: 'native', ver: 'exact' },
  { format: 'MP3', sup: 'browser', ver: 'e2e', probe: '/audio/piano-nocturne/mp3-128.mp3' },
  { format: 'AAC-LC (M4A)', sup: 'browser', ver: 'none', probe: '/audio/piano-nocturne/aac-128.m4a' },
  { format: 'Opus (Ogg)', sup: 'browser', ver: 'e2e', probe: '/audio/piano-nocturne/opus-64.opus' },
  { format: 'Vorbis (Ogg)', sup: 'browser', ver: 'none', probe: '/audio/piano-nocturne/vorbis-q3.ogg' },
  { format: 'ALAC (M4A, 1–2 ch)', sup: 'native', ver: 'exact' },
  { format: 'WavPack (.wv, 1–2 ch)', sup: 'native', ver: 'exact' },
  { format: 'DSF / DFF (DSD64–512, uncompressed, 1–2 ch)', sup: 'convert', ver: 'dsd' },
];

type Kind = 'pcm' | 'lossless' | 'lossy' | 'dsd';
interface Bar { id: string; name: string; kbps: number; kind: Kind; row: string; room: 'exhibit.lossless' | 'exhibit.lossy' | 'exhibit.dsd' }
const LOSSY_NAMES: Record<string, string> = { 'opus-64': 'Opus 64', 'vorbis-q3': 'Vorbis q3', 'mp3-128': 'MP3 128', 'aac-128': 'AAC 128', 'opus-128': 'Opus 128', 'mp3-v2': 'MP3 V2', 'mp3-320': 'MP3 320' };
const ROW_FOR: Record<string, string> = { opus: 'Opus (Ogg)', vorbis: 'Vorbis (Ogg)', mp3: 'MP3', aac: 'AAC-LC (M4A)' };

/** Bitrates of one real clip in every format LabSound ships, from the sample manifest (bytes ÷ duration). */
export function sizeBars(clip: Clip): Bar[] {
  const secs = clip.source.frames / clip.source.sampleRate;
  const pcm = (clip.source.sampleRate * clip.source.bitsPerSample * clip.source.channels) / 1000;
  const out: Bar[] = [{ id: 'pcm', name: `WAV ${clip.source.bitsPerSample}-bit / ${clip.source.sampleRate / 1000} kHz`, kbps: pcm, kind: 'pcm', row: ROWS[0].format, room: 'exhibit.lossless' },
    { id: 'dsd', name: 'DSD64 (DSF)', kbps: (2_822_400 * clip.source.channels) / 1000, kind: 'dsd', row: ROWS[9].format, room: 'exhibit.dsd' }];
  for (const v of clip.variants) {
    const kbps = (v.byteLength * 8) / secs / 1000;
    if (v.id === 'flac') out.push({ id: 'flac', name: 'FLAC', kbps, kind: 'lossless', row: ROWS[2].format, room: 'exhibit.lossless' });
    else if (LOSSY_NAMES[v.id]) out.push({ id: v.id, name: LOSSY_NAMES[v.id], kbps, kind: 'lossy', row: ROWS.find((r) => r.format === ROW_FOR[v.id.split('-')[0]])!.format, room: 'exhibit.lossy' });
  }
  return out.sort((a, b) => b.kbps - a.kbps);
}

function SizeMap({ locale, onRow }: { locale: Locale; onRow: (row: string | null) => void }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [bars, setBars] = useState<Bar[]>([]);
  const [on, setOn] = useState<string | null>(null);
  useEffect(() => { loadManifest().then((m) => { const c = m.clips.find((x) => x.id === 'piano-nocturne'); if (c) setBars(sizeBars(c)); }).catch(() => {}); }, []);
  const max = Math.max(1, ...bars.map((b) => b.kbps));
  const pick = (b: Bar | null) => { setOn(b?.id ?? null); onRow(b?.row ?? null); };
  const cur = bars.find((b) => b.id === on);
  const pcm = bars.find((b) => b.id === 'pcm');
  if (!bars.length) return null;
  return (
    <section class="fz fm__map" aria-labelledby="fm-map">
      <h3 id="fm-map">{t('fmt.map.title')}</h3>
      <p>{t('fmt.map.intro')}</p>
      <ul class="fz__sizes">
        {bars.map((b) => (
          <li class="fz__size" data-kind={b.kind} data-on={on === b.id ? '' : undefined} onPointerEnter={() => pick(b)}>
            <button type="button" aria-pressed={on === b.id} aria-describedby="fm-explain" onClick={() => pick(b)} onFocus={() => pick(b)}>
              <span class="fz__size-name">{b.name}</span>
              <span class="fz__size-bar"><span class="fz__size-fill" ref={(el) => { if (el) el.style.width = `${Math.max(1.5, (b.kbps / max) * 100)}%`; }} />
                <span class="fz__size-num">{formatNumber(Math.round(b.kbps), locale)} kbit/s · {t('fmt.map.perMin', { mb: formatNumber(Math.round((b.kbps * 60) / 8 / 100) / 10, locale) })}</span></span>
            </button>
          </li>
        ))}
      </ul>
      <div class="fz__explain" id="fm-explain" aria-live="polite">
        {cur ? <p><strong>{cur.name}:</strong> {t(`fmt.map.kind.${cur.kind}`, { pct: pcm ? formatNumber(Math.round((cur.kbps / pcm.kbps) * 100), locale) : '—' })} <a href={pathFor(cur.room, locale)}>{t('fmt.map.see')}</a></p>
          : <p>{t('fmt.map.hint')}</p>}
      </div>
      <p class="small"><span class="evidence" data-e="measured">{t('common.measured')}</span> {t('fmt.map.method')}</p>
    </section>
  );
}

export default function FormatMatrix({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [row, setRow] = useState<string | null>(null);
  const [here, setHere] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    const { decodeFile } = await import('../lib/audio/decode');
    for (const r of ROWS.filter((x) => x.probe)) {
      try {
        const bytes = new Uint8Array(await (await fetch(r.probe!)).arrayBuffer());
        const a = await decodeFile(bytes);
        setHere((h) => ({ ...h, [r.format]: t('quality.here.ok', { rate: formatRate(a.sampleRate, locale) }) }));
      } catch { setHere((h) => ({ ...h, [r.format]: t('quality.here.fail') })); }
    }
    setBusy(false);
  }
  return (
    <div class="fm">
      <SizeMap locale={locale} onRow={setRow} />
      <p>{t('quality.formatsIntro')}</p>
      <button type="button" class="btn" onClick={run} disabled={busy}>{busy ? t('common.loading') : t('quality.formatsRun')}</button>
      <div role="status">
        {Object.keys(here).length > 0 && <ul class="fm__results small">
          {ROWS.filter((r) => here[r.format]).map((r) => <li><strong>{r.format}:</strong> {here[r.format]}</li>)}
        </ul>}
      </div>
      <div class="table-wrap" role="region" tabIndex={0} aria-label={t('quality.formatsTitle')}><table class="data fm__table">
        <thead><tr><th scope="col">{t('quality.colFormat')}</th><th scope="col">{t('quality.colDecode')}</th><th scope="col">{t('quality.colVerified')}</th><th scope="col">{t('quality.colHere')}</th></tr></thead>
        <tbody>{ROWS.map((r) => (
          <tr data-sup={r.sup} data-on={row === r.format ? '' : undefined}>
            <th scope="row">{r.format}</th><td data-label={t('quality.colDecode')}>{t(`quality.sup.${r.sup}`)}</td><td data-label={t('quality.colVerified')}>{t(`quality.ver.${r.ver}`)}</td>
            <td data-label={t('quality.colHere')}>{r.sup === 'native' ? t('quality.here.na') : r.sup === 'none' ? '—' : here[r.format] ?? t('quality.here.untested')}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}
