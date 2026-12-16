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
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import SampleCaveat from '../SampleCaveat';
import { LabSoundError, type AnalysisConfig, type Locale, type LoudnessReport } from '../../contracts';
import { translate, formatRate, formatBytes, formatDb, formatFixed, formatNumber } from '../../lib/i18n';
import type { FileAudio } from '../../lib/audio/decode';
import { asReference, loadManifest, variantUrl, analysisChannel, type Clip } from '../../lib/state/library';
import { addLabVersion, currentLabItem, encodeSource, labAnalysisStatus, labComparisonError, labComparisonPair, labItemLabel, retainedLabPcmBytes, type LabAnalysisStatus, type LabItem as Item, type LabWorkspace } from '../../lib/state/lab-workspace';
import type { RecordingMatch } from '../../lib/ml/recording-confidence';
import type { RecordingProvenance } from '../../lib/provenance/recording';
import type { Comparison } from '../../lib/compare/pipeline';
import { averageSpectrumScratchBytes, type AveragedSpectrum } from '../../lib/dsp/avgspec';
import { estimateStftBytes, requireBudget } from '../../lib/memory/budget';
import { checkCancelled } from '../../lib/worker-client/checkpoint';
import type { DisplayResult } from '../../lib/gpu/display';
import { useDisplayPreference } from '../../lib/gpu/preference';
import type { AnalysisClient } from '../../lib/worker-client';
import { downloadText } from '../../lib/state/depth';
import { setupPlot, drawSeries, formatHz } from '../../lib/viz/plot2d';
import SpectroView, { DEFAULT_SPECTRO } from '../spectro/SpectroView';
import { homeView, type View } from '../spectro/coordinates';
import ClipPlayer from '../ClipPlayer';
import AbxTest from '../abx/AbxTest';
import WaveformOverview from './WaveformOverview';
import AlignmentEvidence from './AlignmentEvidence';
import { NativeSplitter } from './NativeSplitter';
import ProvenancePanel from './ProvenancePanel';
import EncodePanel, { type MadeVersion } from './EncodePanel';
import { takePreset } from '../../lib/state/journey';
import { publishPosition } from '../../lib/state/transport';
import { PlaybackEngine } from '../../lib/playback/engine';
import FileFiveCard from './FileFiveCard';

const VERSION_LABEL: Record<string, string> = { flac: 'FLAC (lossless)', 'mp3-128': 'MP3 128 kbps', 'mp3-v2': 'MP3 VBR V2', 'mp3-320': 'MP3 320 kbps', 'aac-128': 'AAC 128 kbps', 'opus-64': 'Opus 64 kbps', 'opus-128': 'Opus 128 kbps', 'vorbis-q3': 'Vorbis q3' };
type Workflow = 'examples' | 'files' | 'make';
type ComparisonReadout = Pick<Comparison, 'gain' | 'loudness' | 'residualRelDb' | 'eligible' | 'method'>;
type PairReadout = { match: RecordingMatch; measurement: ComparisonReadout | null; measurementError?: string };
type ComparisonState = { key: string; attemptedBytes: number } & ({ result: PairReadout } | { error: string });
type IntervalResult = { key: string; spec: AveragedSpectrum | null; loud: LoudnessReport | null; specError?: string; loudError?: string };
const DISPLAY_COLUMNS = 1024;
const DISPLAY_MAX_HOP = DEFAULT_SPECTRO.fftSize / 2;
const DISPLAY_MAX_FRAMES = (DISPLAY_COLUMNS - 1) * DISPLAY_MAX_HOP;
// One grid on screen, room for a replacement, and scratch for the viewport raster.
const DISPLAY_GRID_BYTES = 5 * 2 ** 20;
const DISPLAY_BYTES = 2 * DISPLAY_GRID_BYTES + 8 * 2 ** 20;
const inspectorTabs = ['file', 'loudness', 'spectrum', 'compare', 'provenance'] as const;
type InspectorTab = typeof inspectorTabs[number];
let counter = 0;
const errorCode = (error: unknown) => error instanceof LabSoundError ? error.code : 'E_INTERNAL';

function midSignal(audio: FileAudio, start: number, end: number): Float32Array {
  const left = audio.float[0].subarray(start, end);
  if (audio.channels === 1) return left;
  return analysisChannel({ float: [left, audio.float[1].subarray(start, end)] }, 'mid');
}

function decodedSamplesKey(audio: FileAudio) {
  if (audio.int) return 'lab.decodedInteger';
  if (audio.descriptor.codec === 'pcm_float') return audio.bitsPerSample === 64 ? 'lab.decodedFloat64' : 'lab.decodedFloat';
  return null;
}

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
  const [showNames, setShowNames] = useState(false);
  const setSel = (selected: string | null) => changeWorkspace((ws) => ({ ...ws, selected }));
  const [drag, setDrag] = useState(false);
  const [comparison, setComparison] = useState<ComparisonState | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [retentionChange, setRetentionChange] = useState(0);
  const [provenance, setProvenance] = useState<{ key: string; result: RecordingProvenance } | null>(null);
  const [abxPair, setAbxPair] = useState<string | null>(null);
  const [wide, setWide] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('file');
  const [encoderOpen, setEncoderOpen] = useState(false);
  const [clips, setClips] = useState<Clip[]>([]);
  const [ex, setEx] = useState({ clip: 'jazz-trio', a: 'flac', b: 'mp3-128' });
  const example = clips.find((clip) => clip.id === ex.clip);
  const [picked, setPicked] = useState<{ key: string; bounds: [number, number] } | null>(null);
  const [viewport, setViewport] = useState<{ key: string; view: View } | null>(null);
  const [loop, setLoop] = useState(false);
  const [intervalResult, setIntervalResult] = useState<IntervalResult | null>(null);
  const displayPreference = useDisplayPreference();
  const [display, setDisplay] = useState<{ key: string; preference: typeof displayPreference; result?: DisplayResult; error?: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const specCanvas = useRef<HTMLCanvasElement>(null);
  const clientP = useRef<Promise<AnalysisClient> | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const files = useRef(new Map<string, AbortController>());
  const downloads = useRef(new Map<string, number>());

  const workspaceBytes = () => retainedLabPcmBytes(liveWorkspace.current.items) +
    [...downloads.current.values()].reduce((sum, bytes) => sum + bytes, 0) + PlaybackEngine.sharedPcmBytes() + DISPLAY_BYTES;

  useEffect(() => PlaybackEngine.onSharedPcmRelease(() => setRetentionChange((n) => n + 1)), []);

  function recordDownload(key: string, bytes: number) {
    const previous = downloads.current.get(key) ?? 0;
    if (bytes) downloads.current.set(key, bytes);
    else downloads.current.delete(key);
    if (bytes < previous) setRetentionChange((n) => n + 1);
  }

  // Serialize allocations across file reads, encoding, and the analysis worker.
  function runJob<T>(signal: AbortSignal, work: (client: AnalysisClient) => Promise<T>): Promise<T> {
    const job = queue.current.then(async () => {
      checkCancelled(signal);
      const client = await (clientP.current ??= import('../../lib/worker-client').then((m) => new m.AnalysisClient()));
      checkCancelled(signal);
      try { return await work(client); } finally { await client.idle(); }
    });
    queue.current = job.then(() => undefined, () => undefined);
    return job;
  }

  useLayoutEffect(() => () => {
    for (const ac of files.current.values()) ac.abort();
    void clientP.current?.then((client) => client.dispose());
  }, []);

  useEffect(() => { loadManifest().then((m) => setClips(m.clips)).catch(() => { /* examples unavailable offline */ }); }, []);
  // Arriving from a room or a blind test with a public sample pair: open workflow A with it loaded.
  const autoLoad = useRef(false);
  useEffect(() => { const p = takePreset('lab'); if (p) { setWorkflow('examples'); setEx({ clip: p.clip, a: p.a ?? 'flac', b: p.b }); autoLoad.current = true; } }, []);
  useEffect(() => { if (autoLoad.current && clips.length) { autoLoad.current = false; loadExamples(); } }, [clips, ex]);
  const update = (key: string, patch: Partial<Item>) => changeWorkspace((ws) => ws.items.some((item) => item.key === key)
    ? { ...ws, items: ws.items.map((item) => item.key === key ? { ...item, ...patch } : item) }
    : ws);

  async function measureOff(client: AnalysisClient, audio: FileAudio, signal: AbortSignal, start = 0, end = audio.frames) {
    if (audio.sampleRate <= 3400 || end - start < Math.round(0.4 * audio.sampleRate)) return null;
    const channels = audio.float.map((channel) => channel.subarray(start, end));
    requireBudget(workspaceBytes() + channels.reduce((sum, channel) => sum + channel.byteLength, 0) +
      Math.ceil((end - start) / audio.sampleRate * 10) * 64);
    return client.loudness(channels, audio.sampleRate, { signal, channelMask: audio.channelMask });
  }

  function loadItem(name: string, selected: boolean, decode: (client: AnalysisClient, signal: AbortSignal) => Promise<FileAudio>, clip?: Clip) {
    const key = `f${++counter}`, ac = new AbortController();
    files.current.set(key, ac);
    changeWorkspace((ws) => ({
      items: [...ws.items, { key, name, status: 'decoding', builtin: !!clip, referenceEligible: clip ? asReference(clip) : undefined }],
      selected: selected ? key : ws.selected,
    }));
    void runJob(ac.signal, async (client) => {
      const audio = await decode(client, ac.signal);
      checkCancelled(ac.signal);
      requireBudget(workspaceBytes() + retainedLabPcmBytes([{ key, name, audio, status: 'ready' }]));
      update(key, { status: 'ready', audio });
      const loud = await measureOff(client, audio, ac.signal);
      if (!ac.signal.aborted) update(key, { loud });
    }).catch((error) => {
      if (ac.signal.aborted) return;
      const item = liveWorkspace.current.items.find((item) => item.key === key);
      if (item?.status === 'ready') update(key, { loudError: errorCode(error) });
      else update(key, {
        status: 'error', error: error instanceof LabSoundError ? error.code : 'E_DECODE_FAILED',
        errorParams: error instanceof LabSoundError ? error.params : undefined,
      });
    }).finally(() => files.current.delete(key));
  }

  function onFiles(list: File[]) {
    if (!list.length) return;
    setWorkflow((w) => (w === 'make' ? 'make' : 'files'));
    for (const file of list) loadItem(file.name, true, async (client, signal) => {
      const [{ decodeLocalFile }, { isDsd, decodeDsdFileWithinBudget }] = await Promise.all([
        import('../../lib/audio/decode'), import('../../lib/dsd/file'),
      ]);
      return decodeLocalFile({
        size: file.size,
        arrayBuffer: () => {
          checkCancelled(signal);
          requireBudget(workspaceBytes() + file.size * 2);
          return file.arrayBuffer();
        },
      }, (bytes) => {
        checkCancelled(signal);
        const dsd = isDsd(bytes), retained = workspaceBytes();
        return dsd ? decodeDsdFileWithinBudget(bytes, dsd, retained, signal)
          : client.decode(bytes, { signal, workspaceBytes: retained });
      });
    });
  }

  function discardItems(keys: Set<string>, clearWorkspace = false) {
    const discarded = (key: string) => clearWorkspace || keys.has(key);
    for (const [key, controller] of files.current) {
      if (discarded(key)) controller.abort();
    }
    changeWorkspace(({ items, selected }) => {
      const remaining = items.filter((item) => !discarded(item.key));
      return { items: remaining, selected: remaining.some((item) => item.key === selected) ? selected : null };
    });
    setPicked((value) => value && discarded(value.key) ? null : value);
    setViewport((value) => value && discarded(value.key) ? null : value);
    setIntervalResult((value) => value && discarded(value.key.split('/', 1)[0]) ? null : value);
    setDisplay((value) => value && discarded(value.key) ? null : value);
    setProvenance((value) => value && discarded(value.key) ? null : value);
    if (clearWorkspace) {
      setComparison(null);
      setAbxPair(null);
      setRetryCount(0);
      setLoop(false);
      setShowNames(false);
    }
  }

  function clear() {
    discardItems(new Set(), true);
  }

  function loadExamples() {
    const clip = example;
    if (!clip) return;
    clear();
    for (const vid of [ex.a, ex.b]) {
      const v = clip.variants.find((x) => x.id === vid); if (!v) continue;
      loadItem(`${t(`samples.${clip.id}`)} · ${VERSION_LABEL[vid] ?? vid}`, vid === ex.a, async (client, signal) => {
        requireBudget(workspaceBytes() + v.byteLength * 2);
        const response = await fetch(variantUrl(clip, v), { signal });
        if (!response.ok) throw new LabSoundError('E_DECODE_FAILED');
        const bytes = new Uint8Array(await response.arrayBuffer());
        return client.decode(bytes, { signal, workspaceBytes: workspaceBytes() });
      }, clip);
    }
  }
  const remove = (key: string) => {
    const keys = liveWorkspace.current.items
      .filter((item) => item.key === key || item.from === key)
      .map((item) => item.key);
    discardItems(new Set(keys));
  };

  const ready = items.filter((x) => x.status === 'ready');
  const bench = wide && ready.length > 0;
  const current = currentLabItem(workspace);
  const selection = picked && picked.key === current?.key ? picked.bounds : null;
  const setSelection = (bounds: [number, number] | null) => setPicked(current && bounds ? { key: current.key, bounds } : null);
  const label = (item: Item) => labItemLabel(item, items, showNames);
  const pair = labComparisonPair(current, ready);
  const pairKey = pair && `${pair[0].key}/${pair[1].key}`;
  const pairState = comparison?.key === pairKey ? comparison : null;
  const cmp = pairState && 'result' in pairState ? pairState.result : null;
  const cmpError = pairState && 'error' in pairState ? pairState.error : cmp?.measurementError;
  const abxOpen = pairKey !== null && abxPair === pairKey;
  const view = viewport && viewport.key === current?.key ? viewport.view : homeView;
  const changeView = (next: View) => { if (current) setViewport({ key: current.key, view: next }); };
  const overviewPair = bench && pair && pair.some((item) => item.key === current?.key) ? pair : null;
  const overviewLag = cmp?.measurement?.eligible ? Math.round(cmp.match.alignment.fineLag) : 0;
  const overviewLanes = useMemo(() => overviewPair?.map((item, index) => ({
    id: index === 0 ? 'A' : 'B',
    channels: item.audio!.float,
    sampleRate: item.audio!.sampleRate,
    offset: (index - (overviewPair[0].key === current?.key ? 0 : 1)) * overviewLag / overviewPair[0].audio!.sampleRate,
  })), [overviewPair?.[0], overviewPair?.[1], overviewLag, current?.key]);
  // Versions are always made from an original (never from another made version).
  const makeSrc = encodeSource(workspace);
  function onMade(v: MadeVersion) {
    const key = `f${++counter}`;
    const added = changeWorkspace((ws) => addLabVersion(ws, v.sourceId, { key, name: v.format, status: 'ready', audio: v.audio, made: v.format }));
    if (!added) return null;
    const ac = new AbortController();
    files.current.set(key, ac);
    void runJob(ac.signal, async (client) => {
      const loud = await measureOff(client, v.audio, ac.signal);
      if (!ac.signal.aborted) update(key, { loud });
    }).catch((error) => {
      if (!ac.signal.aborted) update(key, { loudError: errorCode(error) });
    }).finally(() => files.current.delete(key));
    return key;
  }
  useEffect(() => { setSelection(null); setLoop(false); }, [current?.key]);

  const audio = current?.audio;
  const playback = useMemo(() => audio && PlaybackEngine.scopeSource(audio, (bytes) => requireBudget(workspaceBytes() + bytes)), [audio]);
  useLayoutEffect(() => () => {
    if (playback?.release()) publishPosition(0, false);
  }, [playback]);
  const sr = audio?.sampleRate ?? 0;
  const s0 = selection ? Math.max(0, Math.floor(selection[0] * sr)) : 0;
  const s1 = selection ? Math.min(audio?.frames ?? 0, Math.ceil(selection[1] * sr)) : audio?.frames ?? 0;
  const intervalKey = audio && `${current.key}/${s0}/${s1}/${selection ? 'selection' : 'whole'}`;
  const measured = intervalResult?.key === intervalKey ? intervalResult : null;
  const spec = measured?.spec;
  const loud = selection ? measured?.loud : current?.loud;
  const loudError = selection ? measured?.loudError : current?.loudError;
  const analysisStatus = {
    loudness: labAnalysisStatus(loud, loudError),
    averageSpectrum: labAnalysisStatus(spec, measured?.specError),
    comparison: labAnalysisStatus(pair ? cmp ?? undefined : null, cmpError ?? undefined),
  };
  const analysisPending = Object.values(analysisStatus).includes('pending');

  useLayoutEffect(() => {
    if (!audio || !intervalKey) return;
    const ac = new AbortController();
    const measureInterval = selection !== null;
    void runJob(ac.signal, async (client) => {
      const count = s1 - s0;
      const result: IntervalResult = { key: intervalKey, spec: null, loud: null };
      if (count >= 4096) {
        try {
          requireBudget(workspaceBytes() + count * (audio.channels > 1 ? 8 : 4) + averageSpectrumScratchBytes);
          result.spec = await client.averageSpectrum(midSignal(audio, s0, s1), sr, { signal: ac.signal });
        } catch (error) { result.specError = errorCode(error); }
      }
      checkCancelled(ac.signal);
      if (measureInterval) {
        try { result.loud = await measureOff(client, audio, ac.signal, s0, s1); }
        catch (error) { result.loudError = errorCode(error); }
      }
      if (!ac.signal.aborted) setIntervalResult(result);
    }).catch((error) => {
      if (!ac.signal.aborted) {
        const code = errorCode(error);
        setIntervalResult({ key: intervalKey, spec: null, loud: null, specError: code, loudError: measureInterval ? code : undefined });
      }
    });
    return () => ac.abort();
  }, [intervalKey]);

  const displayFrames = Math.min(audio?.frames ?? 0, DISPLAY_MAX_FRAMES);
  const displayLimited = !!audio && displayFrames < audio.frames;
  const readDisplaySamples = useMemo(() => audio
    ? (start: number, end: number) => midSignal(audio, start, Math.min(displayFrames, end))
    : undefined, [audio, displayFrames]);

  useLayoutEffect(() => {
    if (!audio || !current) return;
    const ac = new AbortController(), key = current.key;
    void runJob(ac.signal, async (client) => {
      const config: AnalysisConfig = {
        fftSize: DEFAULT_SPECTRO.fftSize, hopSize: Math.max(DEFAULT_SPECTRO.hop, Math.ceil(displayFrames / (DISPLAY_COLUMNS - 1))),
        window: DEFAULT_SPECTRO.window, scaling: 'amplitude', center: true, dbFloor: -200,
      };
      // The display reserve covers both grids. Admit the mixed channel and worker copy here.
      const estimate = estimateStftBytes(displayFrames, config);
      const retained = workspaceBytes() - DISPLAY_GRID_BYTES;
      requireBudget(retained + estimate);
      const result = await client.displayStft(midSignal(audio, 0, displayFrames), sr, config, displayPreference,
        { signal: ac.signal, workspaceBytes: retained });
      if (!ac.signal.aborted) setDisplay({ key, preference: displayPreference, result });
    }).catch((error) => {
      if (!ac.signal.aborted) setDisplay({ key, preference: displayPreference, error: errorCode(error) });
    });
    return () => ac.abort();
  }, [current?.key, audio, displayFrames, displayPreference]);

  const currentDisplay = display?.key === current?.key && display?.preference === displayPreference ? display : null;

  useEffect(() => {
    const c = specCanvas.current; if (!c || !spec) return;
    const draw = () => {
      const f = setupPlot(c, { min: 20, max: sr / 2, scale: 'log', label: t('spectro.axisFreq'), format: formatHz }, { min: -140, max: 0, label: t('spectro.axisLevel') });
      drawSeries(f, spec.freqs.subarray(1), spec.db.subarray(1), f.colors.room, 1.6);
    };
    draw(); const ro = new ResizeObserver(draw); ro.observe(c); return () => ro.disconnect();
  }, [spec, sr, locale]);

  useLayoutEffect(() => {
    const media = matchMedia('(min-width: 1200px)');
    const update = () => setWide(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useLayoutEffect(() => {
    setComparison(null);
    setAbxPair(null);
    setInspectorTab(pairKey ? 'compare' : 'file');
  }, [pairKey]);

  function retryComparison() {
    setComparison(null);
    setRetryCount((n) => n + 1);
  }

  useEffect(() => {
    if (pairState && cmpError === 'E_TOO_LARGE' &&
        workspaceBytes() < pairState.attemptedBytes) retryComparison();
  }, [pairState, cmpError, items, retentionChange]);

  useLayoutEffect(() => {
    if (!pair || !pairKey) return;
    const ac = new AbortController();
    let attemptedBytes = 0;
    void runJob(ac.signal, async (client) => {
      attemptedBytes = workspaceBytes();
      const a = pair[0].audio!, b = pair[1].audio!;
      const options = { signal: ac.signal, workspaceBytes: attemptedBytes };
      const match = await client.matching(a, b, options);
      let measurement: ComparisonReadout | null = null;
      let measurementError: string | undefined;
      if (match.condition === 'stable' && a.channels === b.channels) {
        try {
          const { gain, loudness, residualRelDb, eligible, method } =
            await client.compare(a, b, { ...options, prealigned: match.alignment });
          measurement = { gain, loudness, residualRelDb, eligible, method };
        } catch (error) {
          measurementError = errorCode(error);
        }
      }
      if (!ac.signal.aborted) setComparison({ key: pairKey, attemptedBytes, result: { match, measurement, measurementError } });
    }).catch((error) => {
      if (!ac.signal.aborted) setComparison({ key: pairKey, error: errorCode(error), attemptedBytes });
    });
    return () => ac.abort();
  }, [pairKey, retryCount]);

  const exportJson = () => {
    if (!current?.audio || analysisPending) return;
    const d = current.audio.descriptor;
    const decodedSamples = decodedSamplesKey(current.audio);
    downloadText('labsound-analysis.json', JSON.stringify({
      tool: 'LabSound Audio Lab', exportedAt: new Date().toISOString(),
      source: { name: showNames || current.builtin ? current.name : '(hidden)', container: d.container, codec: d.codec, sampleRateHz: d.sampleRate, channels: d.channels, bitsPerSample: d.bitsPerSample, frames: d.frames, durationS: d.durationSeconds, bytes: d.byteLength, sha256: d.sha256, decoder: d.decoder, delayRemoved: d.delayRemoved, ...(decodedSamples && { decodedSamples: t(decodedSamples) }) },
      interval: { startSample: s0, endSample: s1, sampleRateHz: sr },
      analysisStatus,
      loudness: loud ?? null, averageSpectrum: spec ? { method: 'power-averaged STFT', window: 'hann (periodic)', fftSize: 4096, hop: 1024, channel: 'mid (L+R)/2', scaling: 'amplitude dBFS (full-scale sine = 0 dBFS)', frames: spec.frames, bins: spec.freqs.length } : null,
      comparison: cmp ? {
        lagSamples: cmp.match.condition === 'stable' ? Math.round(cmp.match.alignment.fineLag) : null,
        peakCorrelation: cmp.match.alignment.peakCorrelation, status: cmp.match.alignment.status,
        gainsDb: cmp.measurement?.gain.gainsDb ?? null, residualRelDb: cmp.measurement?.residualRelDb ?? null,
        method: cmp.measurement?.method ?? cmp.match.method, matching: cmp.match,
      } : null,
      provenance: current.key === provenance?.key ? provenance.result : null,
    }, null, 2));
  };
  const exportCsv = () => {
    if (!spec) return;
    const rows = ['frequency_hz,level_dbfs'];
    spec.freqs.forEach((f, i) => rows.push(`${f.toFixed(4)},${spec.db[i].toFixed(4)}`));
    downloadText('labsound-average-spectrum.csv', rows.join('\n'), 'text/csv');
  };

  function measurementMessage(labelKey: string, status: LabAnalysisStatus, error?: string) {
    const params = { measurement: t(labelKey) };
    if (status === 'failed') return <p class="error" role="alert">{t(error === 'E_TOO_LARGE' ? 'lab.measurementMemory' : 'lab.measurementFailed', params)}</p>;
    if (status === 'unavailable') return <p class="small">{t('lab.measurementUnavailable', params)}</p>;
    return null;
  }

  function inspectorPanel(tab: InspectorTab) {
    return {
      id: `lab-panel-${tab}`,
      role: bench ? 'tabpanel' as const : undefined,
      'aria-labelledby': bench ? `lab-tab-${tab}` : undefined,
      hidden: bench && inspectorTab !== tab,
      tabIndex: bench ? 0 : undefined,
    };
  }

  const fiveCard = current?.status === 'ready' && current.audio && !selection
    ? <FileFiveCard locale={locale} loud={current.loud} spec={measured?.spec} float={current.audio.float} /> : null;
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
          <button type="button" class="wf wf--make" aria-pressed={workflow === 'make'} onClick={() => { setWorkflow('make'); setEncoderOpen(true); }}>
            <strong>{t('lab.wfMake')}</strong><span>{t('lab.wfMakeBody')}</span>
          </button>
        </div>
        <p class="small lab__privacy">{t('lab.privacy')}</p>
      </section>

      <div class="lab__bench" data-ready={ready.length > 0 ? '' : undefined}>
        <div id="lab-files-pane" class="lab__files-pane">
          {workflow === 'examples' && (
            <section class="panel lab__ex">
              <div class="field"><label for="ex-clip">{t('samples.choose')}</label>
                <select id="ex-clip" value={ex.clip} onChange={(e) => setEx({ ...ex, clip: (e.target as HTMLSelectElement).value })}><ClipOptions clips={clips} locale={locale} /></select></div>
              <SampleCaveat clip={example} locale={locale} />
              <ClipCredit clip={example} locale={locale} />
              {(['a', 'b'] as const).map((k) => (
                <div class="field"><label for={`ex-${k}`}>{t(k === 'a' ? 'lab.versionA' : 'lab.versionB')}</label>
                  <select id={`ex-${k}`} value={ex[k]} onChange={(e) => setEx({ ...ex, [k]: (e.target as HTMLSelectElement).value })}>
                    {Object.keys(VERSION_LABEL).map((v) => <option value={v}>{VERSION_LABEL[v]}</option>)}</select></div>
              ))}
              <button type="button" class="btn btn--solid" onClick={loadExamples} disabled={!clips.length}>{t('lab.load')}</button>
            </section>
          )}

          {(bench || workflow === 'files' || workflow === 'make') && (
            <div class={`lab__drop${drag ? ' is-drag' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(Array.from(e.dataTransfer?.files ?? [])); }}>
              <button type="button" class="btn btn--solid" onClick={() => input.current?.click()}>{t('lab.open')}</button>
              <span>{t('lab.drop')}</span>
              <span class="small">{t('lab.accepted')}</span>
            </div>
          )}
          <input ref={input} type="file" multiple accept="audio/*,.flac,.wav,.aif,.aiff,.mp3,.m4a,.wv,.opus,.ogg,.dsf,.dff" class="visually-hidden" tabIndex={-1} aria-label={t('lab.open')} onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = '';
            onFiles(files);
          }} />

          {!wide && fiveCard}
          {items.length > 0 && (
            <div class="lab__files">
              <div class="section-row">
                {items.some((x) => !x.builtin) && <label class="fu__check"><input type="checkbox" checked={showNames} onChange={(e) => setShowNames((e.target as HTMLInputElement).checked)} /> {t('lab.fileNameShown')}</label>}
                <button type="button" class="btn btn--small" onClick={clear}>{t('lab.clearAll')}</button>
              </div>
              <ul class="lab__list">
                {items.map((it) => (
                  <li class={it.key === current?.key ? 'is-current' : ''}>
                    <button type="button" class="lab__pick" onClick={() => setSel(it.key)} aria-pressed={it.key === current?.key}>
                      <strong title={label(it)}>{label(it)}</strong>
                      <span class="small">{it.status === 'decoding' ? t('common.loading') : it.status === 'error' ? t(it.error === 'E_TOO_LARGE' ? 'lab.memoryLimit' : 'lab.unsupported') : `${it.audio!.descriptor.codec.toUpperCase()} · ${formatRate(it.audio!.sampleRate, locale)} · ${formatDb(it.loud?.integratedLufs ?? null, 'LUFS', locale)}`}</span>
                    </button>
                    <button type="button" class="btn btn--small" onClick={() => remove(it.key)} aria-label={`${t('lab.remove')} ${label(it)}`}>{t('lab.remove')}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {current?.status === 'error' && <p class="error" role="alert">{t(
            current.error === 'E_TOO_LARGE' ? 'lab.memoryLimit'
              : current.error === 'E_UNSUPPORTED_CODEC' && current.errorParams?.codec === 'WavPack' ? 'lab.wavpackUnsupported'
              : current.error === 'E_UNSUPPORTED_CODEC' && current.errorParams?.codec === 'ALAC' ? 'lab.alacUnsupported'
              : `errors.${current.error ?? 'E_DECODE_FAILED'}`,
            { codec: '?', channels: '?', bits: '?', size: '?', ...current.errorParams },
          )}</p>}
          {bench && makeSrc?.audio && (
            <button type="button" class="btn" aria-controls={workflow === 'make' ? 'lab-encoder' : undefined}
              aria-expanded={workflow === 'make' && encoderOpen} onClick={() => {
                setEncoderOpen(workflow !== 'make' || !encoderOpen);
                setWorkflow('make');
              }}>{t('lab.makeTitle')}</button>
          )}
        </div>
        {ready.length > 0 && <NativeSplitter pane="files" label={t('lab.filesPane')} />}
        <div class="lab__stage">
          {wide && fiveCard}
          {current?.audio && (
            <div class="lab__ws">
              <div class="lab__transport">
                {playback && <ClipPlayer key={current.key} locale={locale} audio={playback.audio} label={label(current)} loopSec={loop ? selection : null} />}
                <div class="cluster">
                  <button type="button" class="btn btn--small" aria-pressed={loop} disabled={!selection} onClick={() => setLoop(!loop)}>{t('lab.playSelection')}</button>
                  <button type="button" class="btn btn--small" disabled={!selection} onClick={() => { setSelection(null); setLoop(false); }}>{t('lab.clearSelection')}</button>
                </div>
              </div>
              {workflow === 'make' && makeSrc?.audio && <div id="lab-encoder" hidden={bench && !encoderOpen}>
                <EncodePanel key={makeSrc.key} locale={locale} sourceId={makeSrc.key} source={makeSrc.audio} sourceLabel={label(makeSrc)} items={items} onMade={onMade}
                  runJob={runJob} workspaceBytes={workspaceBytes}
                  onDownloadSize={(bytes) => recordDownload(makeSrc.key, bytes)} />
              </div>}
              <WaveformOverview locale={locale} channels={current.audio.float} sampleRate={current.audio.sampleRate} selection={selection} onSelect={setSelection} label={label(current)}
                lanes={overviewLanes} viewport={bench && !displayLimited && currentDisplay?.result && !abxOpen ? { view, onView: changeView } : undefined} />
              {!(bench && abxOpen) && currentDisplay?.result && <SpectroView key={current.key} locale={locale} signal={null} spectrogram={currentDisplay.result.spectrogram}
                sourceDuration={displayFrames / sr} fullSourceDuration={displayLimited ? current.audio.frames / sr : undefined} sampleRate={sr} title={label(current)} linkTransport
                displayBackend={currentDisplay.result.evidence.backend} readSamples={readDisplaySamples}
                viewport={bench ? { view, onView: changeView, selection, onSelect: setSelection } : undefined}
                settings={{ ...DEFAULT_SPECTRO, hop: currentDisplay.result.spectrogram.config.hopSize }} />}
              {!(bench && abxOpen) && currentDisplay?.error && <p class="error" role="alert">{t(currentDisplay.error === 'E_TOO_LARGE' ? 'lab.memoryLimit' : 'lab.analysisFailed')}</p>}
            </div>
          )}
          {abxOpen && pair && cmp?.measurement?.eligible && (
            <div class="lab__inline-abx">
              <AbxTest key={pairKey} locale={locale}
                files={[{ name: label(pair[0]), audio: pair[0].audio! }, { name: label(pair[1]), audio: pair[1].audio! }]}
                preparePair={(a, b, signal) => runJob(signal, client => client.compare(a, b, {
                  signal, workspaceBytes: workspaceBytes(), prealigned: cmp.match.alignment,
                }))} />
            </div>
          )}
        </div>
        {ready.length > 0 && <NativeSplitter pane="inspector" label={t('lab.inspectorPane')} />}
        <div id="lab-inspector-pane" class="lab__inspector">
          {bench && current?.audio && <div class="lab__tabs" role="tablist" aria-label={t('lab.inspectorPane')}>
            {inspectorTabs.map((tab, index) => (
              <button key={tab} type="button" role="tab" id={`lab-tab-${tab}`}
                aria-selected={inspectorTab === tab} aria-controls={`lab-panel-${tab}`}
                tabIndex={inspectorTab === tab ? 0 : -1}
                onClick={() => setInspectorTab(tab)}
                onKeyDown={(event) => {
                  const last = inspectorTabs.length - 1;
                  let next: number;
                  if (event.key === 'ArrowRight') next = index === last ? 0 : index + 1;
                  else if (event.key === 'ArrowLeft') next = index === 0 ? last : index - 1;
                  else if (event.key === 'Home') next = 0;
                  else if (event.key === 'End') next = last;
                  else return;
                  event.preventDefault();
                  const nextTab = inspectorTabs[next];
                  setInspectorTab(nextTab);
                  document.getElementById(`lab-tab-${nextTab}`)?.focus();
                }}>{t(`lab.tab_${tab}`)}</button>
            ))}
          </div>}
          {current?.audio && <>
            <div class="lab__cols">
              <section class="panel" hidden={bench && inspectorTab !== 'loudness' && inspectorTab !== 'spectrum'}>
                <div class="section-row">
                  <h3>{bench && inspectorTab === 'spectrum' ? t('lab.avgSpectrum') : selection ? t('lab.selAnalysis') : t('lab.wholeFile')}</h3>
                  <div class="cluster">
                    <button type="button" class="btn btn--small" onClick={exportJson} disabled={analysisPending} aria-describedby={analysisPending ? 'lab-export-pending' : undefined}>{t('lab.exportJson')}</button>
                    <button type="button" class="btn btn--small" onClick={exportCsv} disabled={!spec}>{t('lab.exportCsv')}</button>
                  </div>
                </div>
                {analysisPending && <p id="lab-export-pending" class="small" role="status">{t('lab.exportPending')}</p>}
                <div {...inspectorPanel('loudness')}>
                  {loud && (
                    <dl class="readouts">
                      <div><dt>{t('lab.loudness')}</dt><dd>{formatDb(loud.integratedLufs, 'LUFS', locale)}</dd></div>
                      <div><dt>{t('lab.truePeak')}</dt><dd>{formatDb(loud.truePeakDbtp, 'dBTP', locale)}</dd></div>
                      <div><dt>{t('lab.lra')}</dt><dd>{formatDb(loud.loudnessRangeLu, 'LU', locale, 1, false)}</dd></div>
                      <div><dt>{t('lab.crest')}</dt><dd>{formatDb(loud.crestFactorDb, 'dB', locale, 1, false)}</dd></div>
                    </dl>
                  )}
                  {loud?.notes.includes('loudness.note.undeclaredLayout') && <p class="small">{t('lab.loudnessLayoutEstimate')}</p>}
                  {measurementMessage('lab.loudness', analysisStatus.loudness, loudError)}
                </div>
                <div {...inspectorPanel('spectrum')}>
                  {!bench && <h4 class="lab__h4">{t('lab.avgSpectrum')}</h4>}
                  {spec && <canvas ref={specCanvas} class="ff__plot" role="img" aria-label={t('lab.avgSpectrum')} />}
                  {measurementMessage('lab.avgSpectrum', analysisStatus.averageSpectrum, measured?.specError)}
                  <p class="small">{t('lab.avgSpectrumNote')} {spec && <span class="evidence" data-e="measured">{t('common.measured')}</span>}</p>
                </div>
              </section>
              <section class="panel" {...inspectorPanel('file')}>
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
                    const decodedSamples = decodedSamplesKey(current.audio!);
                    if (decodedSamples) rows.push([t('lab.decodedSamples'), t(decodedSamples), 'measured']);
                    if (d.codec === 'dsd') rows.push([t('lab.dsdConverted'), t('lab.dsdConvertedValue'), 'measured']);
                    if (d.codec === 'flac') rows.push([t('lab.integrity'), d.checksum === 'verified' ? t('lab.md5ok') : t('lab.md5none'), d.checksum === 'verified' ? 'measured' : 'unverified']);
                    return rows.map(([k, v, e]) => <tr><th scope="row">{k}</th><td>{v}</td><td><span class="evidence" data-e={e}>{t(`evidence.${e}`)}</span></td></tr>);
                  })()}
                </tbody></table>
              </section>
            </div>
            <div {...inspectorPanel('provenance')}>
              <ProvenancePanel key={current.key} locale={locale} audio={current.audio}
                analyze={(signal) => runJob(signal, client => client.provenance(current.audio!, { signal, workspaceBytes: workspaceBytes() }))}
                onResult={(result) => setProvenance({ key: current.key, result })} />
            </div>
          </>}
          {(bench || ready.length >= 2) && (
            <section class="panel lab__compare" {...inspectorPanel('compare')}>
              <h3>{t('lab.compareTitle')}</h3>
              {pair && <p class="small">{t('lab.comparePair', { a: label(pair[0]), b: label(pair[1]) })}</p>}
              {cmp ? (
                <>
                  <dl class="readouts">
                    <div><dt>{t('lossy.alignment')}</dt>
                      <dd>{cmp.match.condition === 'stable' ? t('common.samples', { count: Math.abs(Math.round(cmp.match.alignment.fineLag)) }) : '—'}</dd>
                      {cmp.match.condition === 'stable' && pair && (() => {
                        // Positive lag: the second file is delayed relative to the first.
                        const lag = Math.round(cmp.match.alignment.fineLag);
                        const n = t('common.samples', { count: Math.abs(lag) });
                        return <dd class="small" data-lag-direction>{lag === 0 ? t('lab.lagNone')
                          : t(lag > 0 ? 'lab.lagLater' : 'lab.lagEarlier', { a: label(pair[0]), b: label(pair[1]), lag: n })}</dd>;
                      })()}
                      <dd class="small">
                        {cmp.match.condition === 'stable' && <>r = {formatFixed(cmp.match.alignment.peakCorrelation, 4, locale)} · </>}
                        {t(`lab.matchCondition_${cmp.match.condition}`)}
                      </dd>
                    </div>
                    {cmp.measurement && <>
                      <div><dt>{t('lossy.levels')}</dt><dd>{formatDb((cmp.measurement.gain.gainsDb.cand ?? 0) - (cmp.measurement.gain.gainsDb.ref ?? 0), 'dB', locale, 2)}</dd><dd class="small">{formatDb(cmp.measurement.loudness.ref.integratedLufs, 'LUFS', locale)} / {formatDb(cmp.measurement.loudness.cand.integratedLufs, 'LUFS', locale)}</dd></div>
                      <div><dt>{t('lossy.residualLevel')}</dt><dd>{formatDb(cmp.measurement.residualRelDb, 'dB', locale)}</dd></div>
                    </>}
                  </dl>
                  <AlignmentEvidence locale={locale} match={cmp.match} />
                  {cmp.measurementError && <p role="status">{t(labComparisonError(cmp.measurementError))}</p>}
                </>
              ) : <p aria-live="polite">{t(cmpError ? labComparisonError(cmpError) : pair ? 'lab.comparing'
                : ready[0].referenceEligible === false ? 'lab.referenceUnavailable' : 'lab.compareHint')}</p>}
              {cmpError === 'E_TOO_LARGE' && <button type="button" class="btn btn--small" onClick={retryComparison}>{t('lab.compareRetry')}</button>}
              {cmp?.measurement?.residualRelDb != null && cmp.measurement.residualRelDb > -12 && <p class="note small">{t('lossy.noiseNote')}</p>}
              {pair && (
                <div class="lab__abx">
                  <button type="button" class="btn btn--solid" aria-expanded={abxOpen} disabled={!cmp?.measurement?.eligible} onClick={() => setAbxPair(abxOpen ? null : pairKey)}>{t('lab.toAbx')}</button>
                  <p class="small">{t('lab.toAbxNote')}</p>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
