/** @jsxImportSource preact */
/**
 * Audio Lab workflow B — make lossy (or FLAC) versions of the visitor's own file with Sol's browser encoders
 * (src/lib/encode). Encoding runs in a worker on this device; the result is decoded back by the same decoders
 * as any opened file and handed to the Lab as a new item linked to its source, so alignment, level matching,
 * the difference spectrum and ABX all apply. Nothing is uploaded; the download is a local Blob.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed, formatBytes, formatNumber } from '../../lib/i18n';
import type { FileAudio } from '../../lib/audio/decode';
import type { CodecCapability, EncodeSpec } from '../../lib/encode';
import { estimateDecodeBytes, requireBudget } from '../../lib/memory/budget';
import type { AnalysisClient } from '../../lib/worker-client';
import { EXCERPT_SECONDS } from '../../lib/compare/excerpt';
import ExcerptOffer from './ExcerptOffer';
import { labVersionLabel, type LabItem } from '../../lib/state/lab-workspace';

export interface MadeVersion { sourceId: string; format: string; audio: FileAudio }

export const PRESETS: { id: string; label: string; spec: EncodeSpec; ext: string }[] = [
  { id: 'mp3-128', label: 'MP3 128 kbps', spec: { codec: 'mp3', mode: 'cbr', bitrateKbps: 128 }, ext: 'mp3' },
  { id: 'mp3-320', label: 'MP3 320 kbps', spec: { codec: 'mp3', mode: 'cbr', bitrateKbps: 320 }, ext: 'mp3' },
  { id: 'mp3-v2', label: 'MP3 VBR V2', spec: { codec: 'mp3', mode: 'vbr', vbrQuality: 2 }, ext: 'mp3' },
  { id: 'aac-128', label: 'AAC 128 kbps', spec: { codec: 'aac', mode: 'cbr', bitrateKbps: 128 }, ext: 'm4a' },
  { id: 'opus-64', label: 'Opus 64 kbps', spec: { codec: 'opus', mode: 'vbr', bitrateKbps: 64 }, ext: 'opus' },
  { id: 'opus-128', label: 'Opus 128 kbps', spec: { codec: 'opus', mode: 'vbr', bitrateKbps: 128 }, ext: 'opus' },
  { id: 'vorbis-q3', label: 'Vorbis q3', spec: { codec: 'vorbis', mode: 'vbr', vbrQuality: 3 }, ext: 'ogg' },
  { id: 'flac-16', label: 'FLAC 16-bit', spec: { codec: 'flac', mode: '16-bit' }, ext: 'flac' },
];

interface EncodePanelProps {
  locale: Locale;
  sourceId: string;
  source: FileAudio;
  sourceLabel: string;
  items: readonly Pick<LabItem, 'key'>[];
  onMade: (version: MadeVersion) => string | null;
  runJob: (signal: AbortSignal, work: (client: AnalysisClient) => Promise<void>) => Promise<void>;
  workspaceBytes: () => number;
  onDownloadSize: (bytes: number) => void;
  /** Add part of the source as its own item; returns an error code when even that does not fit. */
  onExcerpt: (startSeconds: number) => string | null;
}

export default function EncodePanel({ locale, sourceId, source, sourceLabel, items, onMade, runJob, workspaceBytes, onDownloadSize, onExcerpt }: EncodePanelProps) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [caps, setCaps] = useState<CodecCapability[] | null>(null);
  const [preset, setPreset] = useState('mp3-128');
  const [progress, setProgress] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [last, setLast] = useState<{ key: string; format: string; url: string; name: string; bytes: number; encoder: string; flacChanges?: { rounded: number; clipped: number } } | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const download = useRef<string | null>(null);

  useEffect(() => { import('../../lib/encode').then((m) => m.capabilities()).then(setCaps).catch(() => setCaps([])); }, []);
  useLayoutEffect(() => () => {
    const active = ctl.current;
    ctl.current = null;
    active?.abort();
    if (download.current) {
      URL.revokeObjectURL(download.current);
      download.current = null;
      onDownloadSize(0);
    }
  }, []);
  useEffect(() => { setErr(null); }, [source, preset]);

  const canDownload = last !== null && items.some((item) => item.key === last.key);
  useLayoutEffect(() => {
    if (canDownload || !last || download.current !== last.url) return;
    URL.revokeObjectURL(last.url);
    download.current = null;
    setLast(null);
    onDownloadSize(0);
  }, [canDownload, last]);

  const supported = (codec: string) => caps?.find((c) => c.codec === codec)?.supported ?? false;
  const p = PRESETS.find((x) => x.id === preset)!;

  /** Throws when encoding and reading back this version cannot fit in memory. */
  function admitVersion(retained: number) {
    const { frames, channels, sampleRate } = source;
    const flac = p.spec.codec === 'flac';
    const outputRate = flac ? sampleRate : Math.max(48000, sampleRate);
    const durationSeconds = frames / sampleRate;
    // Allow for container overhead, encoder priming and an output using PCM-sized storage.
    const byteLength = Math.ceil(durationSeconds * outputRate) * channels * (flac ? 3 : 4) + 2 ** 20;
    requireBudget(estimateDecodeBytes({
      durationSeconds, sampleRate: outputRate, channels, bitsPerSample: flac ? 16 : null,
      byteLength, codec: p.spec.codec, workspaceBytes: retained + 16 * 2 ** 20,
    }));
  }

  async function run() {
    if (ctl.current) return;
    // Say so at once, instead of after waiting for other work.
    try { admitVersion(workspaceBytes()); } catch { setErr('E_TOO_LARGE'); return; }
    setErr(null); setProgress(0);
    const ac = new AbortController(); ctl.current = ac;
    const isCurrent = () => ctl.current === ac && !ac.signal.aborted;
    try {
      await runJob(ac.signal, async (client) => {
        const { encodeVariant } = await import('../../lib/encode');
        if (!isCurrent()) return;
        const { sampleRate } = source;
        const flac = p.spec.codec === 'flac';
        const retained = workspaceBytes();
        admitVersion(retained);
        const encoded = await encodeVariant({ channels: source.float, sampleRate }, p.spec, { signal: ac.signal, onProgress: (fraction) => { if (isCurrent()) setProgress(fraction); } });
        if (!isCurrent()) return;
        const audio = await client.decode(encoded.bytes, { signal: ac.signal, workspaceBytes: retained });
        if (!isCurrent()) return;
        const pcmBytes = [...audio.float, ...(audio.int ?? [])].reduce((sum, channel) => sum + channel.byteLength, 0);
        requireBudget(workspaceBytes() + pcmBytes + encoded.bytes.byteLength * 2);
        const key = onMade({ sourceId, format: p.label, audio });
        if (!key || !isCurrent()) return;
        const url = URL.createObjectURL(new Blob([encoded.bytes as BlobPart], { type: encoded.mime }));
        if (download.current) URL.revokeObjectURL(download.current);
        download.current = url;
        onDownloadSize(encoded.bytes.byteLength);
        const { roundedSamples, clippedSamples } = encoded.encoder.settings;
        const flacChanges = flac && typeof roundedSamples === 'number' && typeof clippedSamples === 'number'
          && (roundedSamples > 0 || clippedSamples > 0) ? { rounded: roundedSamples, clipped: clippedSamples } : undefined;
        setLast({ key, format: p.label, url, name: `labsound-version-${p.id}.${p.ext}`,
          bytes: encoded.bytes.byteLength, encoder: `${encoded.encoder.name} ${encoded.encoder.version}`, flacChanges });
      });
    } catch (e: any) {
      const code = e?.code ?? 'E_INTERNAL';
      if (isCurrent() && code !== 'E_CANCELLED') setErr(code);
    } finally {
      if (ctl.current === ac) { setProgress(null); ctl.current = null; }
    }
  }

  const busy = progress !== null;
  return (
    <section class="panel lab__make" aria-labelledby="make-title">
      <h3 id="make-title">{t('lab.makeTitle')}</h3>
      <p>{t('lab.makeIntro', { name: sourceLabel })}</p>
      <div class="lab__make-row">
        <div class="field"><label for="make-preset">{t('lab.makeFormat')}</label>
          <select id="make-preset" value={preset} disabled={busy} onChange={(e) => setPreset((e.target as HTMLSelectElement).value)}>
            {PRESETS.map((x) => <option value={x.id} disabled={caps !== null && !supported(x.spec.codec)}>{x.label}{caps !== null && !supported(x.spec.codec) ? ` — ${t('lab.makeNotHere')}` : ''}</option>)}
          </select></div>
        {busy
          ? <button type="button" class="btn" onClick={() => ctl.current?.abort()}>{t('lab.makeCancel')}</button>
          : <button type="button" class="btn btn--solid" disabled={caps === null || !supported(p.spec.codec)} onClick={run}>{t('lab.makeRun', { format: p.label })}</button>}
      </div>
      {p.spec.codec === 'flac' && <p class="note">{t('lab.makeFlacNotice')}</p>}
      {p.spec.codec === 'mp3' && <p class="note">
        <strong>{t('lab.makeLameNotice')}</strong>{' '}
        <a href="/third-party-licenses.txt">{t('lab.makeLameLicense')}</a>{' · '}
        <a href="/sources/README.txt">{t('lab.makeLameSource')}</a>
      </p>}
      {busy && <div class="lab__make-progress"><progress max={1} value={progress ?? 0} aria-label={t('lab.makeProgressLabel')} /><span class="small" aria-live="polite">{t('lab.makeProgress', { pct: formatFixed((progress ?? 0) * 100, 0, locale) })}</span></div>}
      {err && <p class="error" role="alert">{err === 'E_UNSUPPORTED_CODEC' || err === 'E_UNSUPPORTED_LAYOUT' ? t('lab.makeUnsupported', { format: p.label }) : err === 'E_TOO_LARGE' ? t('lab.makeTooLarge') : t('lab.makeFailed')}</p>}
      {err === 'E_TOO_LARGE' && source.frames / source.sampleRate > EXCERPT_SECONDS && <>
        <p>{t('lab.excerptMake')}</p>
        <ExcerptOffer locale={locale} totalSeconds={source.frames / source.sampleRate} onUse={(start) => { const code = onExcerpt(start); if (code) setErr(code); }} />
      </>}
      {last && canDownload && !busy && (
        <p class="small" role="status">{t('lab.makeDone', { label: labVersionLabel(sourceLabel, last.format), size: formatBytes(last.bytes, locale) })} <a href={last.url} download={last.name}>{t('lab.makeDownload')}</a><br /><span class="evidence" data-e="reported">{t('evidence.reported')}</span> {t('lab.makeEncoder', { encoder: last.encoder })}
          {last.flacChanges && <><br />{t('lab.makeFlacChanges', {
            rounded: formatNumber(last.flacChanges.rounded, locale), clipped: formatNumber(last.flacChanges.clipped, locale),
          })}</>}
        </p>
      )}
      <p class="small note">{t('lab.makeNote')}</p>
    </section>
  );
}
