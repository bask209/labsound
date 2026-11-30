/** @jsxImportSource preact */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale, LoudnessReport } from '../../contracts';
import { translate, formatRate, formatBytes, formatDb, formatFixed, formatNumber } from '../../lib/i18n';
import type { FileAudio } from '../../lib/audio/decode';
import { measureLoudness } from '../../lib/loudness/bs1770';
import { loadManifest, loadVariant, analysisChannel } from '../../lib/state/library';
import { compare, type Comparison } from '../../lib/compare/pipeline';
import SpectroView, { DEFAULT_SPECTRO } from '../spectro/SpectroView';
import ClipPlayer from '../ClipPlayer';
import AbxTest from '../abx/AbxTest';

const MAX_FILE = 512 * 1024 * 1024;
interface Item { key: string; name: string; status: 'decoding' | 'ready' | 'error'; audio?: FileAudio; loud?: LoudnessReport | null; error?: string }
let counter = 0;

export default function AudioLab({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [items, setItems] = useState<Item[]>([]);
  const [showNames, setShowNames] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [cmp, setCmp] = useState<Comparison | null>(null);
  const [abxOpen, setAbxOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const update = (key: string, patch: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  async function addBytes(name: string, bytesP: Promise<ArrayBuffer>, size: number) {
    const key = `f${++counter}`;
    setItems((xs) => [...xs, { key, name, status: 'decoding' }]);
    setSel(key);
    try {
      if (size > MAX_FILE) throw { code: 'E_TOO_LARGE' };
      const { decodeFile } = await import('../../lib/audio/decode');
      const audio = await decodeFile(new Uint8Array(await bytesP));
      let loud: LoudnessReport | null = null;
      try { loud = audio.sampleRate > 3400 ? measureLoudness(audio.float, audio.sampleRate) : null; } catch { loud = null; }
      update(key, { status: 'ready', audio, loud });
    } catch (e: any) { update(key, { status: 'error', error: e?.code ?? e?.message ?? 'E_DECODE_FAILED' }); }
  }
  function onFiles(list: FileList | null) {
    if (!list) return;
    for (const f of Array.from(list)) addBytes(f.name, f.arrayBuffer(), f.size);
  }
  async function useSample() {
    const m = await loadManifest();
    const clip = m.clips[0];
    const key = `f${++counter}`;
    setItems((xs) => [...xs, { key, name: `${t(`samples.${clip.id}`)} (FLAC)`, status: 'decoding' }]);
    setSel(key);
    try {
      const audio = await loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!);
      update(key, { status: 'ready', audio, loud: measureLoudness(audio.float, audio.sampleRate) });
    } catch (e: any) { update(key, { status: 'error', error: e?.code ?? 'E_DECODE_FAILED' }); }
  }
  const remove = (key: string) => { setItems((xs) => xs.filter((x) => x.key !== key)); if (sel === key) setSel(null); setCmp(null); };

  const ready = items.filter((x) => x.status === 'ready');
  const current = items.find((x) => x.key === sel) ?? ready[0];
  const signal = useMemo(() => (current?.audio ? analysisChannel(current.audio, 'mid') : null), [current?.audio]);
  const label = (it: Item, i: number) => (showNames ? it.name : `#${i + 1}`);

  useEffect(() => {
    setCmp(null);
    if (ready.length === 2) {
      const [a, b] = ready;
      try {
        if (a.audio!.channels === b.audio!.channels) setCmp(compare(a.audio!, b.audio!));
      } catch { setCmp(null); }
    }
  }, [ready.length, ready[0]?.audio, ready[1]?.audio]);

  return (
    <div class="lab">
      <p class="note lab__privacy">{t('lab.privacy')}</p>
      <div class={`lab__drop${drag ? ' is-drag' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(e.dataTransfer?.files ?? null); }}>
        <button type="button" class="btn btn--solid" onClick={() => input.current?.click()}>{t('lab.open')}</button>
        <input ref={input} type="file" multiple accept="audio/*,.flac,.wav,.aif,.aiff,.mp3,.m4a,.opus,.ogg" class="visually-hidden" tabIndex={-1} aria-label={t('lab.open')} onChange={(e) => onFiles((e.target as HTMLInputElement).files)} />
        <span>{t('lab.drop')}</span>
        <span class="small">{t('lab.accepted')}</span>
        <span class="small">{t('lab.or')} <button type="button" class="btn btn--small" onClick={useSample}>{t('lab.useSample')}</button></span>
      </div>
      {items.length > 0 && (
        <div class="lab__files">
          <div class="section-row">
            <label class="fu__check"><input type="checkbox" checked={showNames} onChange={(e) => setShowNames((e.target as HTMLInputElement).checked)} /> {t('lab.fileNameShown')}</label>
            <button type="button" class="btn btn--small" onClick={() => { setItems([]); setSel(null); setCmp(null); }}>{t('lab.clearAll')}</button>
          </div>
          <p class="small">{t('lab.fileNameNote')}</p>
          <ul class="lab__list">
            {items.map((it, i) => (
              <li class={it.key === current?.key ? 'is-current' : ''}>
                <button type="button" class="lab__pick" onClick={() => setSel(it.key)} aria-pressed={it.key === current?.key}>
                  <strong>{label(it, i)}</strong>
                  <span class="small">{it.status === 'decoding' ? t('common.loading') : it.status === 'error' ? t('lab.unsupported') : `${it.audio!.descriptor.codec.toUpperCase()} · ${formatRate(it.audio!.sampleRate, locale)}`}</span>
                </button>
                <button type="button" class="btn btn--small" onClick={() => remove(it.key)} aria-label={`${t('lab.remove')} ${label(it, i)}`}>{t('lab.remove')}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {current?.status === 'error' && <p class="error" role="alert">{t(`errors.${current.error?.startsWith('E_') ? current.error : 'E_DECODE_FAILED'}`, { codec: '?', channels: '?', bits: '?', size: '?' })}</p>}
      {current?.audio && (
        <>
          <ClipPlayer locale={locale} audio={current.audio} label={label(current, items.indexOf(current))} />
          <section class="panel">
            <h3>{t('lab.inspect')}</h3>
            <table class="data lab__table"><tbody>
              {(() => {
                const d = current.audio!.descriptor;
                const lossy = d.bitsPerSample === null;
                const rows: [string, string, string][] = [
                  [t('lab.container'), d.container.toUpperCase(), 'measured'],
                  [t('lab.codec'), d.codec, 'measured'],
                  [t('lab.rate'), `${formatRate(d.sampleRate, locale)} — ${t('lab.nativeRate')}`, 'measured'],
                  [t('lab.bits'), lossy ? t('lab.bitsLossy') : `${d.bitsPerSample}`, lossy ? 'unavailable' : 'measured'],
                  [t('lab.channels'), String(d.channels), 'measured'],
                  [t('lab.duration'), `${formatFixed(d.durationSeconds, 3, locale)} s`, 'measured'],
                  [t('lab.size'), formatBytes(d.byteLength, locale), 'measured'],
                  [t('lab.avgBitrate'), `${formatNumber(Math.round((d.byteLength * 8) / d.durationSeconds / 1000), locale)} kbps`, 'measured'],
                  [t('lab.decoderPath'), `${d.decoder.name} (${d.decoder.path})`, 'reported'],
                ];
                if (d.codec === 'flac') rows.push([t('lab.integrity'), d.valid ? t('lab.md5ok') : t('lab.md5none'), d.valid ? 'measured' : 'unverified']);
                const L = current.loud;
                if (L) rows.push(
                  [t('lab.loudness'), formatDb(L.integratedLufs, 'LUFS', locale), 'measured'],
                  [t('lab.truePeak'), formatDb(L.truePeakDbtp, 'dBTP', locale), 'measured'],
                  [t('lab.samplePeak'), formatDb(L.samplePeakDbfs, 'dBFS', locale), 'measured'],
                  [t('lab.lra'), formatDb(L.loudnessRangeLu, 'LU', locale, 1, false), 'measured'],
                  [t('lab.crest'), formatDb(L.crestFactorDb, 'dB', locale, 1, false), 'measured'],
                );
                return rows.map(([k, v, e]) => <tr><th scope="row">{k}</th><td>{v}</td><td><span class="evidence" data-e={e}>{t(`evidence.${e}`)}</span></td></tr>);
              })()}
            </tbody></table>
          </section>
          <SpectroView locale={locale} signal={signal} sampleRate={current.audio.sampleRate} settings={DEFAULT_SPECTRO} title={label(current, items.indexOf(current))} showSlice />
        </>
      )}
      <section class="panel lab__compare">
        <h3>{t('lab.compareTitle')}</h3>
        {cmp ? (
          <dl class="readouts">
            <div><dt>{t('lossy.alignment')}</dt><dd>{t('common.samples', { count: cmp.integerLag })}</dd><dd class="small">r = {formatFixed(cmp.alignment.peakCorrelation, 4, locale)} · {cmp.alignment.status}</dd></div>
            <div><dt>{t('lossy.levels')}</dt><dd>{formatDb((cmp.gain.gainsDb.cand ?? 0) - (cmp.gain.gainsDb.ref ?? 0), 'dB', locale, 2)}</dd><dd class="small">{formatDb(cmp.loudness.ref.integratedLufs, 'LUFS', locale)} / {formatDb(cmp.loudness.cand.integratedLufs, 'LUFS', locale)}</dd></div>
            <div><dt>{t('lossy.residualLevel')}</dt><dd>{cmp.residualRelDb !== null ? formatDb(cmp.residualRelDb, 'dB', locale) : '—'}</dd><dd class="small">{cmp.eligible ? '' : t('lossy.noAlign')}</dd></div>
          </dl>
        ) : <p>{t('lab.compareHint')}</p>}
        {ready.length === 2 && (
          <div class="lab__abx">
            <button type="button" class="btn btn--solid" aria-expanded={abxOpen} onClick={() => setAbxOpen(!abxOpen)}>{t('lab.toAbx')}</button>
            <p class="small">{t('lab.toAbxNote')}</p>
          </div>
        )}
      </section>
      {abxOpen && ready.length === 2 && <AbxTest locale={locale} files={[{ name: ready[0].name, audio: ready[0].audio! }, { name: ready[1].name, audio: ready[1].audio! }]} />}
    </div>
  );
}
