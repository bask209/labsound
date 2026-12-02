/** @jsxImportSource preact */
/**
 * Audio Lab — local analysis workspace (spec 07).
 * Workflows: A = prepared examples (recording + two versions), C = your own files
 * (one or many; two-file comparison and ABX hand-off). B (generate variants from one
 * file) uses Sol's browser encoders (EncodePanel); a made version is linked to its source and the
 * comparison/ABX pair it with that source automatically.
 * Workspace: waveform overview with interval selection ↔ shared transport ↔ linked
 * spectrogram; analysis of the selected interval (BS.1770 loudness, average spectrum);
 * JSON/CSV export with method metadata. Nothing leaves the device.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale, LoudnessReport } from '../../contracts';
import { translate, formatRate, formatBytes, formatDb, formatFixed, formatNumber } from '../../lib/i18n';
import type { FileAudio } from '../../lib/audio/decode';
import { measureLoudness } from '../../lib/loudness/bs1770';
import { loadManifest, loadVariant, analysisChannel, type Clip } from '../../lib/state/library';
import { addLabVersion, currentLabItem, encodeSource, type LabItem as Item, type LabWorkspace } from '../../lib/state/lab-workspace';
import type { Comparison } from '../../lib/compare/pipeline';
import { downloadText } from '../../lib/state/depth';
import { setupPlot, drawSeries, formatHz } from '../../lib/viz/plot2d';
import SpectroView, { DEFAULT_SPECTRO } from '../spectro/SpectroView';
import ClipPlayer from '../ClipPlayer';
import AbxTest from '../abx/AbxTest';
import WaveformOverview from './WaveformOverview';
import ProvenancePanel from './ProvenancePanel';
import EncodePanel, { type MadeVersion } from './EncodePanel';

import { averageSpectrum } from '../../lib/dsp/avgspec';
const VERSION_LABEL: Record<string, string> = { flac: 'FLAC (lossless)', 'mp3-128': 'MP3 128 kbps', 'mp3-v2': 'MP3 VBR V2', 'mp3-320': 'MP3 320 kbps', 'aac-128': 'AAC 128 kbps', 'opus-64': 'Opus 64 kbps', 'opus-128': 'Opus 128 kbps', 'vorbis-q3': 'Vorbis q3' };
type Workflow = 'examples' | 'files' | 'make';
let counter = 0;
// One shared analysis worker for the Lab (Sol's WP-E2 client): decode, loudness and comparison run off the main thread.
let clientP: Promise<import('../../lib/worker-client').AnalysisClient> | null = null;
const analysis = () => (clientP ??= import('../../lib/worker-client').then((m) => new m.AnalysisClient()));
async function measureOff(audio: FileAudio): Promise<LoudnessReport | null> {
  if (audio.sampleRate <= 3400) return null;
  try { return await (await analysis()).loudness(audio.float, audio.sampleRate); } catch { return null; }
}


import { takePreset } from '../../lib/state/journey';

export default function AudioLab({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [workflow, setWorkflow] = useState<Workflow | null>(null);
  const [workspace, setWorkspace] = useState<LabWorkspace>({ items: [], selected: null });
  const liveWorkspace = useRef(workspace);
  const { items } = workspace;
  function changeWorkspace(update: (previous: LabWorkspace) => LabWorkspace): boolean {
    const previous = liveWorkspace.current;
    const next = update(previous);
    if (next === previous) return false;
    liveWorkspace.current = next;
    setWorkspace(next);
    return true;
  }
  const setItems = (update: (previous: Item[]) => Item[]) => changeWorkspace((ws) => ({ ...ws, items: update(ws.items) }));
  const [showNames, setShowNames] = useState(false);
  const setSel = (selected: string | null) => changeWorkspace((ws) => ({ ...ws, selected }));
  const [drag, setDrag] = useState(false);
  const [cmp, setCmp] = useState<Comparison | null>(null);
  const [cmpBusy, setCmpBusy] = useState(false);
  const [abxOpen, setAbxOpen] = useState(false);
  const [clips, setClips] = useState<Clip[]>([]);
  const [ex, setEx] = useState({ clip: 'jazz-trio', a: 'flac', b: 'mp3-128' });
  const [selection, setSelection] = useState<[number, number] | null>(null);
  const [loop, setLoop] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const specCanvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => { loadManifest().then((m) => setClips(m.clips)).catch(() => { /* examples unavailable offline */ }); }, []);
  // Arriving from a room or a blind test with a public sample pair: open workflow A with it loaded.
  const autoLoad = useRef(false);
  useEffect(() => { const p = takePreset('lab'); if (p) { setWorkflow('examples'); setEx({ clip: p.clip, a: p.a ?? 'flac', b: p.b }); autoLoad.current = true; } }, []);
  useEffect(() => { if (autoLoad.current && clips.length) { autoLoad.current = false; loadExamples(); } }, [clips, ex]);
  const update = (key: string, patch: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  async function addFile(file: File) {
    const key = `f${++counter}`;
    setItems((xs) => [...xs, { key, name: file.name, status: 'decoding' }]);
    setSel(key);
    try {
      const [{ decodeLocalFile }, { isDsd, decodeDsdFile }, client] = await Promise.all([import('../../lib/audio/decode'), import('../../lib/dsd/file'), analysis()]);
      const audio = await decodeLocalFile(file, (bytes) => { const dsd = isDsd(bytes); return dsd ? decodeDsdFile(bytes, dsd) : client.decode(bytes); });
      update(key, { status: 'ready', audio, loud: await measureOff(audio) });
    } catch (e: any) { update(key, { status: 'error', error: e?.code ?? e?.message ?? 'E_DECODE_FAILED' }); }
  }
  function onFiles(list: FileList | null) {
    if (!list) return;
    setWorkflow((w) => (w === 'make' ? 'make' : 'files'));
    for (const file of Array.from(list)) addFile(file);
  }
  async function loadExamples() {
    const clip = clips.find((c) => c.id === ex.clip); if (!clip) return;
    changeWorkspace(() => ({ items: [], selected: null })); setSelection(null); setCmp(null); setAbxOpen(false);
    for (const vid of [ex.a, ex.b]) {
      const v = clip.variants.find((x) => x.id === vid); if (!v) continue;
      const key = `f${++counter}`, name = `${t(`samples.${clip.id}`)} · ${VERSION_LABEL[vid] ?? vid}`;
      setItems((xs) => [...xs, { key, name, status: 'decoding', builtin: true }]);
      if (vid === ex.a) setSel(key);
      loadVariant(clip, v).then(async (audio) => update(key, { status: 'ready', audio, loud: await measureOff(audio) }))
        .catch((e) => update(key, { status: 'error', error: e?.code ?? 'E_DECODE_FAILED' }));
    }
  }
  const remove = (key: string) => {
    changeWorkspace(({ items: previous, selected }) => {
      const remaining = previous.filter((item) => item.key !== key && item.from !== key);
      return { items: remaining, selected: remaining.some((item) => item.key === selected) ? selected : null };
    });
    setCmp(null); setSelection(null);
  };

  const ready = items.filter((x) => x.status === 'ready');
  const current = currentLabItem(workspace);
  const signal = useMemo(() => (current?.audio ? analysisChannel(current.audio, 'mid') : null), [current?.audio]);
  const label = (it: Item, i: number): string => {
    if (it.from) { const s = items.find((x) => x.key === it.from); return `${s ? label(s, items.indexOf(s)) : '?'} → ${it.made}`; }
    return showNames || it.builtin ? it.name : `#${i + 1}`;
  };
  // The pair that the comparison and ABX use: a made version with its source, else exactly two ready files.
  const pair: [Item, Item] | null = (() => {
    const src = current?.from ? ready.find((x) => x.key === current.from) : undefined;
    if (current?.status === 'ready' && src) return [src, current];
    const child = current && !current.from ? [...ready].reverse().find((x) => x.from === current.key) : undefined;
    if (current?.status === 'ready' && child) return [current, child];
    return ready.length === 2 ? [ready[0], ready[1]] : null;
  })();
  // Versions are always made from an original (never from another made version).
  const makeSrc = encodeSource(workspace);
  function onMade(v: MadeVersion) {
    const key = `f${++counter}`;
    const added = changeWorkspace((ws) => addLabVersion(ws, v.sourceId, { key, name: v.format, status: 'ready', audio: v.audio, loud: null, made: v.format }));
    if (!added) return false;
    measureOff(v.audio).then((loud) => update(key, { loud }));
    return true;
  }
  useEffect(() => { setSelection(null); setLoop(false); }, [current?.key]);

  // Interval analysis (selection or whole file)
  const interval = useMemo(() => {
    if (!current?.audio || !signal) return null;
    const sr = current.audio.sampleRate;
    const [s0, s1] = selection ? [Math.floor(selection[0] * sr), Math.ceil(selection[1] * sr)] : [0, signal.length];
    let loud: LoudnessReport | null = null;
    try { loud = s1 - s0 >= Math.round(0.4 * sr) && sr > 3400 ? measureLoudness(current.audio.float, sr, { range: { start: s0, end: s1, sampleRate: sr } }) : null; } catch { loud = null; }
    return { s0, s1, sr, loud, spec: averageSpectrum(signal.subarray(s0, s1), sr) };
  }, [current?.audio, signal, selection?.[0], selection?.[1]]);

  useEffect(() => {
    const c = specCanvas.current; if (!c || !interval?.spec) return;
    const draw = () => {
      const f = setupPlot(c, { min: 20, max: interval.sr / 2, scale: 'log', label: t('spectro.axisFreq'), format: formatHz }, { min: -140, max: 0, label: t('spectro.axisLevel') });
      drawSeries(f, interval.spec!.freqs.subarray(1), interval.spec!.db.subarray(1), f.colors.room, 1.6);
    };
    draw(); const ro = new ResizeObserver(draw); ro.observe(c); return () => ro.disconnect();
  }, [interval, locale]);

  useEffect(() => {
    setCmp(null); setAbxOpen(false); setCmpBusy(false);
    if (!pair || pair[0].audio!.channels !== pair[1].audio!.channels) return;
    const ac = new AbortController(); setCmpBusy(true);
    analysis().then((c) => c.compare(pair[0].audio!, pair[1].audio!, { signal: ac.signal }))
      .then((r) => { if (!ac.signal.aborted) setCmp(r); })
      .catch(() => { if (!ac.signal.aborted) setCmp(null); })
      .finally(() => { if (!ac.signal.aborted) setCmpBusy(false); });
    return () => ac.abort();
  }, [pair?.[0].audio, pair?.[1].audio]);

  const exportJson = () => {
    if (!current?.audio || !interval) return;
    const d = current.audio.descriptor;
    downloadText('labsound-analysis.json', JSON.stringify({
      tool: 'LabSound Audio Lab', exportedAt: new Date().toISOString(),
      source: { name: showNames || current.builtin ? current.name : '(hidden)', container: d.container, codec: d.codec, sampleRateHz: d.sampleRate, channels: d.channels, bitsPerSample: d.bitsPerSample, frames: d.frames, durationS: d.durationSeconds, bytes: d.byteLength, sha256: d.sha256, decoder: d.decoder, delayRemoved: d.delayRemoved },
      interval: { startSample: interval.s0, endSample: interval.s1, sampleRateHz: interval.sr },
      loudness: interval.loud, averageSpectrum: interval.spec && { method: 'power-averaged STFT', window: 'hann (periodic)', fftSize: 4096, hop: 1024, channel: 'mid (L+R)/2', scaling: 'amplitude dBFS (full-scale sine = 0 dBFS)', frames: interval.spec.frames, bins: interval.spec.freqs.length },
      comparison: cmp ? { lagSamples: cmp.integerLag, peakCorrelation: cmp.alignment.peakCorrelation, status: cmp.alignment.status, gainsDb: cmp.gain.gainsDb, residualRelDb: cmp.residualRelDb, method: cmp.method } : null,
    }, null, 2));
  };
  const exportCsv = () => {
    if (!interval?.spec) return;
    const rows = ['frequency_hz,level_dbfs'];
    interval.spec.freqs.forEach((f, i) => rows.push(`${f.toFixed(4)},${interval.spec!.db[i].toFixed(4)}`));
    downloadText('labsound-average-spectrum.csv', rows.join('\n'), 'text/csv');
  };

  return (
    <div class="lab">
      <section class="lab__wf" aria-labelledby="wf-title">
        <h2 id="wf-title" class="lab__wf-title">{t('lab.wfTitle')}</h2>
        <div class="lab__wf-grid">
          <button type="button" class="wf wf--examples" aria-pressed={workflow === 'examples'} onClick={() => setWorkflow('examples')}>
            <strong>{t('lab.wfExamples')}</strong><span>{t('lab.wfExamplesBody')}</span>
          </button>
          <button type="button" class="wf wf--files" aria-pressed={workflow === 'files'} onClick={() => setWorkflow('files')}>
            <strong>{t('lab.wfFiles')}</strong><span>{t('lab.wfFilesBody')}</span>
          </button>
          <button type="button" class="wf wf--make" aria-pressed={workflow === 'make'} onClick={() => setWorkflow('make')}>
            <strong>{t('lab.wfMake')}</strong><span>{t('lab.wfMakeBody')}</span>
          </button>
        </div>
        <p class="small lab__privacy">{t('lab.privacy')}</p>
      </section>

      {workflow === 'examples' && (
        <section class="panel lab__ex">
          <div class="field"><label for="ex-clip">{t('samples.choose')}</label>
            <select id="ex-clip" value={ex.clip} onChange={(e) => setEx({ ...ex, clip: (e.target as HTMLSelectElement).value })}>{clips.map((c) => <option value={c.id}>{t(`samples.${c.id}`)}</option>)}</select></div>
          {(['a', 'b'] as const).map((k) => (
            <div class="field"><label for={`ex-${k}`}>{t(k === 'a' ? 'lab.versionA' : 'lab.versionB')}</label>
              <select id={`ex-${k}`} value={ex[k]} onChange={(e) => setEx({ ...ex, [k]: (e.target as HTMLSelectElement).value })}>
                {Object.keys(VERSION_LABEL).map((v) => <option value={v}>{VERSION_LABEL[v]}</option>)}</select></div>
          ))}
          <button type="button" class="btn btn--solid" onClick={loadExamples} disabled={!clips.length}>{t('lab.load')}</button>
        </section>
      )}

      {(workflow === 'files' || workflow === 'make') && (
        <div class={`lab__drop${drag ? ' is-drag' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(e.dataTransfer?.files ?? null); }}>
          <button type="button" class="btn btn--solid" onClick={() => input.current?.click()}>{t('lab.open')}</button>
          <span>{t('lab.drop')}</span>
          <span class="small">{t('lab.accepted')}</span>
        </div>
      )}
      <input ref={input} type="file" multiple accept="audio/*,.flac,.wav,.aif,.aiff,.mp3,.m4a,.opus,.ogg" class="visually-hidden" tabIndex={-1} aria-label={t('lab.open')} onChange={(e) => onFiles((e.target as HTMLInputElement).files)} />

      {items.length > 0 && (
        <div class="lab__files">
          <div class="section-row">
            {items.some((x) => !x.builtin) && <label class="fu__check"><input type="checkbox" checked={showNames} onChange={(e) => setShowNames((e.target as HTMLInputElement).checked)} /> {t('lab.fileNameShown')}</label>}
            <button type="button" class="btn btn--small" onClick={() => { changeWorkspace(() => ({ items: [], selected: null })); setCmp(null); setSelection(null); }}>{t('lab.clearAll')}</button>
          </div>
          <ul class="lab__list">
            {items.map((it, i) => (
              <li class={it.key === current?.key ? 'is-current' : ''}>
                <button type="button" class="lab__pick" onClick={() => setSel(it.key)} aria-pressed={it.key === current?.key}>
                  <strong>{label(it, i)}</strong>
                  <span class="small">{it.status === 'decoding' ? t('common.loading') : it.status === 'error' ? t('lab.unsupported') : `${it.audio!.descriptor.codec.toUpperCase()} · ${formatRate(it.audio!.sampleRate, locale)} · ${formatDb(it.loud?.integratedLufs ?? null, 'LUFS', locale)}`}</span>
                </button>
                <button type="button" class="btn btn--small" onClick={() => remove(it.key)} aria-label={`${t('lab.remove')} ${label(it, i)}`}>{t('lab.remove')}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {current?.status === 'error' && <p class="error" role="alert">{t(`errors.${current.error?.startsWith('E_') ? current.error : 'E_DECODE_FAILED'}`, { codec: '?', channels: '?', bits: '?', size: '?' })}</p>}

      {current?.audio && (
        <div class="lab__ws">
          <div class="lab__transport">
            <ClipPlayer locale={locale} audio={current.audio} label={label(current, items.indexOf(current))} loopSec={loop ? selection : null} />
            <div class="cluster">
              <button type="button" class="btn btn--small" aria-pressed={loop} disabled={!selection} onClick={() => setLoop(!loop)}>{t('lab.playSelection')}</button>
              <button type="button" class="btn btn--small" disabled={!selection} onClick={() => { setSelection(null); setLoop(false); }}>{t('lab.clearSelection')}</button>
            </div>
          </div>
          {workflow === 'make' && makeSrc?.audio && <EncodePanel key={makeSrc.key} locale={locale} sourceId={makeSrc.key} source={makeSrc.audio} sourceLabel={label(makeSrc, items.indexOf(makeSrc))} onMade={onMade} decodeVersion={async (bytes, signal) => (await analysis()).decode(bytes, { signal })} />}
          <WaveformOverview locale={locale} channels={current.audio.float} sampleRate={current.audio.sampleRate} selection={selection} onSelect={setSelection} label={label(current, items.indexOf(current))} />
          <SpectroView locale={locale} signal={signal} sampleRate={current.audio.sampleRate} settings={DEFAULT_SPECTRO} title={label(current, items.indexOf(current))} linkTransport />

          <div class="lab__cols">
            <section class="panel">
              <div class="section-row"><h3>{selection ? t('lab.selAnalysis') : t('lab.wholeFile')}</h3>
                <div class="cluster"><button type="button" class="btn btn--small" onClick={exportJson}>{t('lab.exportJson')}</button><button type="button" class="btn btn--small" onClick={exportCsv} disabled={!interval?.spec}>{t('lab.exportCsv')}</button></div></div>
              {interval?.loud && (
                <dl class="readouts">
                  <div><dt>{t('lab.loudness')}</dt><dd>{formatDb(interval.loud.integratedLufs, 'LUFS', locale)}</dd></div>
                  <div><dt>{t('lab.truePeak')}</dt><dd>{formatDb(interval.loud.truePeakDbtp, 'dBTP', locale)}</dd></div>
                  <div><dt>{t('lab.lra')}</dt><dd>{formatDb(interval.loud.loudnessRangeLu, 'LU', locale, 1, false)}</dd></div>
                  <div><dt>{t('lab.crest')}</dt><dd>{formatDb(interval.loud.crestFactorDb, 'dB', locale, 1, false)}</dd></div>
                </dl>
              )}
              <h4 class="lab__h4">{t('lab.avgSpectrum')}</h4>
              <canvas ref={specCanvas} class="ff__plot" role="img" aria-label={t('lab.avgSpectrum')} />
              <p class="small">{t('lab.avgSpectrumNote')} <span class="evidence" data-e="measured">{t('common.measured')}</span></p>
            </section>
            <section class="panel">
              <h3>{t('lab.inspect')}</h3>
              <table class="data lab__table"><tbody>
                {(() => {
                  const d = current.audio!.descriptor, lossy = d.bitsPerSample === null;
                  const rows: [string, string, string][] = [
                    [t('lab.container'), d.container.toUpperCase(), 'measured'], [t('lab.codec'), d.codec, 'measured'],
                    [t('lab.rate'), d.codec === 'dsd' ? `${formatRate(d.sampleRate, locale)} — ${t('lab.dsdRate')}` : `${formatRate(d.sampleRate, locale)} — ${t('lab.nativeRate')}`, 'measured'],
                    [t('lab.bits'), lossy ? t('lab.bitsLossy') : `${d.bitsPerSample}`, lossy ? 'unavailable' : 'measured'],
                    [t('lab.channels'), String(d.channels), 'measured'], [t('lab.duration'), `${formatFixed(d.durationSeconds, 3, locale)} s`, 'measured'],
                    [t('lab.size'), formatBytes(d.byteLength, locale), 'measured'],
                    [t('lab.avgBitrate'), `${formatNumber(Math.round((d.byteLength * 8) / d.durationSeconds / 1000), locale)} kbps`, 'measured'],
                    [t('lab.decoderPath'), `${d.decoder.name} (${d.decoder.path})`, d.decoder.path === 'ts-native' ? 'measured' : 'reported'],
                  ];
                  if (d.codec === 'dsd') rows.push([t('lab.dsdConverted'), t('lab.dsdConvertedValue'), 'measured']);
                  if (d.codec === 'flac') rows.push([t('lab.integrity'), d.valid ? t('lab.md5ok') : t('lab.md5none'), d.valid ? 'measured' : 'unverified']);
                  return rows.map(([k, v, e]) => <tr><th scope="row">{k}</th><td>{v}</td><td><span class="evidence" data-e={e}>{t(`evidence.${e}`)}</span></td></tr>);
                })()}
              </tbody></table>
            </section>
          </div>
          <ProvenancePanel locale={locale} audio={current.audio} />
        </div>
      )}

      {ready.length >= 2 && (
        <section class="panel lab__compare">
          <h3>{t('lab.compareTitle')}</h3>
          {pair && <p class="small">{t('lab.comparePair', { a: label(pair[0], items.indexOf(pair[0])), b: label(pair[1], items.indexOf(pair[1])) })}</p>}
          {cmp ? (
            <dl class="readouts">
              <div><dt>{t('lossy.alignment')}</dt><dd>{t('common.samples', { count: cmp.integerLag })}</dd><dd class="small">r = {formatFixed(cmp.alignment.peakCorrelation, 4, locale)} · {cmp.alignment.status}</dd></div>
              <div><dt>{t('lossy.levels')}</dt><dd>{formatDb((cmp.gain.gainsDb.cand ?? 0) - (cmp.gain.gainsDb.ref ?? 0), 'dB', locale, 2)}</dd><dd class="small">{formatDb(cmp.loudness.ref.integratedLufs, 'LUFS', locale)} / {formatDb(cmp.loudness.cand.integratedLufs, 'LUFS', locale)}</dd></div>
              <div><dt>{t('lossy.residualLevel')}</dt><dd>{cmp.residualRelDb !== null ? formatDb(cmp.residualRelDb, 'dB', locale) : '—'}</dd><dd class="small">{cmp.eligible ? '' : t('lossy.noAlign')}</dd></div>
            </dl>
          ) : <p aria-live="polite">{cmpBusy ? t('lab.comparing') : t('lab.compareHint')}</p>}
          {cmp?.residualRelDb != null && cmp.residualRelDb > -12 && <p class="note small">{t('lossy.noiseNote')}</p>}
          {pair && (
            <div class="lab__abx">
              <button type="button" class="btn btn--solid" aria-expanded={abxOpen} onClick={() => setAbxOpen(!abxOpen)}>{t('lab.toAbx')}</button>
              <p class="small">{t('lab.toAbxNote')}</p>
            </div>
          )}
        </section>
      )}
      {abxOpen && pair && <AbxTest locale={locale} files={[{ name: label(pair[0], items.indexOf(pair[0])), audio: pair[0].audio! }, { name: label(pair[1], items.indexOf(pair[1])), audio: pair[1].audio! }]} />}
    </div>
  );
}
