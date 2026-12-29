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
import AnalysisReload from './AnalysisReload';
import { retryableLoad } from '../../lib/worker-client/retry';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import SampleCaveat from '../SampleCaveat';
import { LabSoundError, type AnalysisConfig, type Locale, type LoudnessReport } from '../../contracts';
import { translate, formatRate, formatBytes, formatDb, formatFixed, formatNumber } from '../../lib/i18n';
import type { FileAudio } from '../../lib/audio/decode';
import { asReference, loadManifest, variantUrl, analysisChannel, type Clip } from '../../lib/state/library';
import { addLabVersion, currentLabItem, encodeSource, labAnalysisStatus, labComparisonError, labItemLabel, labPair, retainedLabPcmBytes, type LabAnalysisStatus, type LabItem as Item, type LabPicks, type LabWorkspace } from '../../lib/state/lab-workspace';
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
import { compareAligned, prepareStandaloneComparison } from '../abx/abx-files';
import { identicalPlayback } from '../abx/abx-material';
import { alignmentScratchBytes } from '../../lib/alignment/recording';
import { canRetryDecodeExcerpt, sliceAudio, type DecodeRange } from '../../lib/audio/pcm';
import { EXCERPT_SECONDS, excerptWindows, listeningPair, type Excerpt } from '../../lib/compare/excerpt';
import ExcerptOffer, { excerptLabel } from './ExcerptOffer';
import WaveformOverview from './WaveformOverview';
import AlignmentEvidence from './AlignmentEvidence';
import { NativeSplitter } from './NativeSplitter';
import ProvenancePanel, { provenanceEligible } from './ProvenancePanel';
import EncodePanel, { type MadeVersion } from './EncodePanel';
import { takePreset } from '../../lib/state/journey';
import { PlaybackEngine } from '../../lib/playback/engine';
import FileFiveCard from './FileFiveCard';
import { compareVerdict, originalSamplesIdentical } from './verdict';

const VERSION_LABEL: Record<string, string> = { flac: 'FLAC (lossless)', 'mp3-128': 'MP3 128 kbps', 'mp3-v2': 'MP3 VBR V2', 'mp3-320': 'MP3 320 kbps', 'aac-128': 'AAC 128 kbps', 'opus-64': 'Opus 64 kbps', 'opus-128': 'Opus 128 kbps', 'vorbis-q3': 'Vorbis q3' };
type Workflow = 'examples' | 'files' | 'make';
type ComparisonReadout = Pick<Comparison, 'gain' | 'loudness' | 'residualRelDb' | 'residualExactlyZero' | 'eligible' | 'method'> & { identical: boolean; bitIdentical: boolean; excerpt: Excerpt | null };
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
  // Names are shown on this screen only; exports and saved results never contain them.
  const [showNames, setShowNames] = useState(true);
  const [picks, setPicks] = useState<LabPicks | null>(null);
  /** The part under comparison when the whole recordings do not fit in memory. */
  const [pairExcerpt, setPairExcerpt] = useState<{ key: string; excerpt: Excerpt } | null>(null);
  const [madeExcerpt, setMadeExcerpt] = useState<string | null>(null);
  const setSel = (selected: string | null) => changeWorkspace((ws) => ({ ...ws, selected }));
  const [drag, setDrag] = useState(false);
  const [comparison, setComparison] = useState<ComparisonState | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [retentionChange, setRetentionChange] = useState(0);
  const [provenance, setProvenance] = useState<{ key: string; result: RecordingProvenance } | null>(null);
  const [abxPair, setAbxPair] = useState<string | null>(null);
  const [wide, setWide] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('file');
  /** The visitor picked a tab since the last files were opened: a file that finishes loading must not take them away from it. */
  const tabChosen = useRef(false);
  const [encoderOpen, setEncoderOpen] = useState(false);
  const [clips, setClips] = useState<Clip[]>([]);
  const [ex, setEx] = useState({ clip: 'jazz-trio', a: 'flac', b: 'mp3-128' });
  const example = clips.find((clip) => clip.id === ex.clip);
  const [picked, setPicked] = useState<{ key: string; bounds: [number, number] } | null>(null);
  const [viewport, setViewport] = useState<{ key: string; view: View } | null>(null);
  const [loop, setLoop] = useState(false);
  const [intervalResult, setIntervalResult] = useState<IntervalResult | null>(null);
  const displayPreference = useDisplayPreference();
  const [display, setDisplay] = useState<{ key: string; preference: typeof displayPreference; start: number; result?: DisplayResult; error?: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const specCanvas = useRef<HTMLCanvasElement>(null);
  const [analysisReload, setAnalysisReload] = useState(false);
  const clientP = useRef<Promise<AnalysisClient> | null>(null);
  // The blind test is a large part of this page's code, so it arrives once there is a pair to test.
  const [AbxTest, setAbxTest] = useState<typeof import('../abx/AbxTest').default | null>(null);
  const loadClient = useMemo(() => {
    let failures = 0;
    const suggestReload = () => setAnalysisReload(true);
    return retryableLoad(() => {
      const pending = import('../../lib/worker-client').then(({ AnalysisClient }) =>
        new AnalysisClient({ onRepeatedStartupFailure: suggestReload }));
      clientP.current = pending;
      return pending;
    }, () => {
      clientP.current = null;
      if (++failures === 2) suggestReload();
    });
  }, []);

  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const files = useRef(new Map<string, AbortController>());
  const downloads = useRef(new Map<string, number>());

  const workspaceBytes = (extra: ArrayBufferView[] = []) => retainedLabPcmBytes(liveWorkspace.current.items, extra) +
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
      const client = await loadClient();
      checkCancelled(signal);
      try { return await work(client); } finally { await client.idle(); }
    });
    queue.current = job.then(() => undefined, () => undefined);
    return job;
  }

  useLayoutEffect(() => () => {
    for (const ac of files.current.values()) ac.abort();
    void clientP.current?.then((client) => client.dispose(), () => {});
  }, []);

  useEffect(() => { loadManifest().then((m) => setClips(m.clips)).catch(() => { /* examples unavailable offline */ }); }, []);
  // Arriving from a room or a blind test with a public sample pair: open workflow A with it loaded.
  const autoLoad = useRef(false);
  /** Set when a visitor adds files: the first results are brought into view once. */
  const reveal = useRef<{ y: number } | null>(null);
  useEffect(() => { const p = takePreset('lab'); if (p && !liveWorkspace.current.items.length) { setWorkflow('examples'); setEx({ clip: p.clip, a: p.a ?? 'flac', b: p.b }); autoLoad.current = true; } }, []);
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

  function loadItem(name: string, selected: boolean, decode: (client: AnalysisClient, signal: AbortSignal) => Promise<FileAudio>, clip?: Clip, file?: File) {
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
        file: file && canRetryDecodeExcerpt(error, workspaceBytes()) ? file : undefined,
      });
    }).finally(() => files.current.delete(key));
  }

  useLayoutEffect(() => {
    if (input.current) readFileInput(input.current);
  }, []);

  function readFileInput(picker: HTMLInputElement) {
    const selected = Array.from(picker.files ?? []);
    picker.value = '';
    onFiles(selected);
  }

  function onFiles(list: File[]) {
    if (!list.length) return;
    reveal.current = { y: window.scrollY };
    autoLoad.current = false; // an example pair still on its way must not replace these files
    tabChosen.current = false;
    setWorkflow((w) => (w === 'make' ? 'make' : 'files'));
    for (const file of list) openFile(file);
  }

  function openFile(file: File, startSeconds?: number) {
    const range: DecodeRange | undefined = startSeconds === undefined ? undefined : { startSeconds, seconds: EXCERPT_SECONDS };
    loadItem(file.name, true, async (client, signal) => {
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
        if (!dsd) return client.decode(bytes, { signal, workspaceBytes: retained, range });
        return decodeDsdFileWithinBudget(bytes, dsd, retained, signal).then((audio) => range ? sliceAudio(audio, range) : audio);
      });
    }, undefined, range ? undefined : file);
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
      setPicks(null);
      setPairExcerpt(null);
      setMadeExcerpt(null);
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
  function label(item: Item) {
    const name = labItemLabel(item, items, showNames);
    const { audio } = items.find((entry) => entry.key === item.from) ?? item;
    return audio?.excerpt ? `${name} · ${excerptLabel(locale, { startSeconds: audio.excerpt.startSeconds, seconds: audio.frames / audio.sampleRate })}` : name;
  }
  const pair = labPair(current, ready, picks);
  const pairKey = pair && `${pair[0].key}/${pair[1].key}`;
  const pairState = comparison?.key === pairKey ? comparison : null;
  const cmp = pairState && 'result' in pairState ? pairState.result : null;
  const cmpError = pairState && 'error' in pairState ? pairState.error : cmp?.measurementError;
  const excerpt = pairExcerpt?.key === pairKey ? pairExcerpt?.excerpt ?? null : null;
  /** What is lined up, measured, heard and tested: the whole recordings, or the same stretch of both. */
  const material = useMemo(() => pair && (excerpt ? excerptWindows(pair[0].audio!, pair[1].audio!, excerpt) : [pair[0].audio!, pair[1].audio!] as const),
    [pair?.[0].audio, pair?.[1].audio, excerpt]);
  const pairSeconds = pair ? Math.min(...pair.map((item) => item.audio!.frames / item.audio!.sampleRate)) : 0;
  const abxOpen = pairKey !== null && abxPair === pairKey;
  const pane = useRef<HTMLDivElement>(null);
  /** On a phone the chosen panel opens below the fold: bring it into view, or the press seems to do nothing. */
  const [opened, setOpened] = useState(0);
  const openWorkflow = (next: typeof workflow) => { setWorkflow(next); if (next === 'make') setEncoderOpen(true); setOpened((n) => n + 1); };
  useEffect(() => {
    // The pane itself has no box on a narrow screen.
    const panel = pane.current?.querySelector<HTMLElement>('.lab__ex, .lab__drop');
    if (!opened || !panel || panel.getBoundingClientRect().top < window.innerHeight / 2) return;
    panel.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    panel.focus({ preventScroll: true });
  }, [opened]);
  const testable = !!cmp?.measurement?.eligible;
  // A failed download is reported by the page itself (Base.astro).
  useEffect(() => { if (testable && !AbxTest) void import('../abx/AbxTest').then((module) => setAbxTest(() => module.default)); }, [testable]);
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
    setPicks(null);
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
  /** Continue with part of a recording that is too long to encode whole. */
  function addExcerpt(source: Item, startSeconds: number) {
    const key = `f${++counter}`, ac = new AbortController();
    try {
      const { audio } = source;
      requireBudget(workspaceBytes() + EXCERPT_SECONDS * audio!.sampleRate * audio!.channels * (audio!.int ? 8 : 4));
      const part = sliceAudio(audio!, { startSeconds, seconds: EXCERPT_SECONDS });
      const { from: _, made: __, loud: ___, ...rest } = source;
      changeWorkspace((ws) => ({ items: [...ws.items, { ...rest, key, audio: part, excerptOf: source.key }], selected: key }));
      setPicks(null);
      setMadeExcerpt(key);
      files.current.set(key, ac);
      void runJob(ac.signal, async (client) => {
        const loud = await measureOff(client, part, ac.signal);
        if (!ac.signal.aborted) update(key, { loud });
      }).catch((error) => {
        if (!ac.signal.aborted) update(key, { loudError: errorCode(error) });
      }).finally(() => files.current.delete(key));
      return null;
    } catch (error) { return errorCode(error); }
  }
  function pick(side: 'a' | 'b', key: string) {
    if (!pair) return;
    const now = { a: pair[0].key, b: pair[1].key }, other = side === 'a' ? 'b' : 'a';
    // Choosing the file that is already on the other side swaps them.
    setPicks(now[other] === key ? { a: now.b, b: now.a } : { ...now, [side]: key });
  }
  useEffect(() => { if (picked?.key !== current?.key) { setSelection(null); setLoop(false); } }, [current?.key]);

  const audio = current?.audio;
  const measurement = cmp?.measurement ?? null;
  const matched = !!measurement?.eligible && measurement.gain.status !== 'refused';
  const versions = useMemo(() => {
    if (!matched || !material || !cmp || !measurement) return null;
    const base = excerpt ? material[0].excerpt?.startSeconds ?? 0 : 0;
    const views = listeningPair(material[0], material[1], cmp.match.alignment, measurement.excerpt && {
      ...measurement.excerpt, startSeconds: measurement.excerpt.startSeconds - base,
    });
    const { ref = 0, cand = 0 } = measurement.gain.gainsDb;
    return views && views.map((view, index) => ({ ...view, offsetSec: view.offsetSec + (excerpt ? base - (pair![0].audio!.excerpt?.startSeconds ?? 0) : 0), gainDb: index === 0 ? ref : cand }));
  }, [material, cmp, matched]);
  const [listening, setListening] = useState<{ key: string; versions: typeof versions; excerpt?: Excerpt | null } | null>(null);
  const side = pair ? pair.findIndex((item) => item.key === current?.key) : -1;
  const playerKey = side >= 0 ? pairKey : current?.key;
  const held = listening?.key === playerKey ? listening : null;
  const playable = held ? held.versions : versions;
  const playingExcerpt = held ? held.excerpt : measurement?.excerpt;
  const version = (side >= 0 && playable?.[side]) || (audio && { audio, gainDb: 0, offsetSec: 0 });
  const admitPlayback = (bytes: number) => requireBudget(workspaceBytes() + bytes);

  /** Hear the other version from the same moment. The selected passage moves with it, so a loop goes on. */
  function hearSide(next: 0 | 1) {
    if (!pair || !playable || side < 0 || side === next) return;
    const shift = playable[next].offsetSec - playable[side].offsetSec;
    const { frames, sampleRate } = pair[next].audio!;
    const bounds = selection && selection.map((sec) => Math.max(0, Math.min(frames / sampleRate, sec + shift))) as [number, number] | null;
    // Hold this pair: with several versions, selecting the source alone would pair it with the newest one.
    setPicks((now) => now ?? { a: pair[0].key, b: pair[1].key, held: true });
    setSel(pair[next].key);
    setPicked(bounds && bounds[1] > bounds[0] ? { key: pair[next].key, bounds } : null);
    if (viewport?.key === current?.key) setViewport({ key: pair[next].key, view });
    const start = Math.round((displayStart / sr + shift) * sampleRate);
    setDisplayWindow({ key: pair[next].key, start: Math.max(0, Math.min(frames - Math.min(frames, DISPLAY_MAX_FRAMES), start)) });
  }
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
  // A long recording is analyzed around the selected passage; the window moves only when the selection leaves it.
  const [displayWindow, setDisplayWindow] = useState<{ key: string; start: number } | null>(null);
  const displayStart = displayLimited && displayWindow?.key === current?.key ? displayWindow?.start ?? 0 : 0;
  useEffect(() => {
    if (!displayLimited || !selection || !current || !audio) return;
    const from = s0, to = s1;
    if (from >= displayStart && Math.min(to, from + displayFrames) <= displayStart + displayFrames) return;
    const timer = setTimeout(() => {
      const start = to - from >= displayFrames ? from : from - (displayFrames - (to - from)) / 2;
      setDisplayWindow({ key: current.key, start: Math.max(0, Math.min(audio.frames - displayFrames, Math.round(start))) });
      setViewport(null);
    }, 300);
    return () => clearTimeout(timer);
  }, [current?.key, s0, s1, selection === null]);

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
      const result = await client.displayStft(midSignal(audio, displayStart, displayStart + displayFrames), sr, config, displayPreference,
        { signal: ac.signal, workspaceBytes: retained });
      if (!ac.signal.aborted) setDisplay({ key, preference: displayPreference, start: displayStart, result });
    }).catch((error) => {
      if (!ac.signal.aborted) setDisplay({ key, preference: displayPreference, start: displayStart, error: errorCode(error) });
    });
    return () => ac.abort();
  }, [current?.key, audio, displayStart, displayFrames, displayPreference]);

  const currentDisplay = display?.key === current?.key && display?.preference === displayPreference ? display : null;
  const shownStart = currentDisplay?.start ?? 0;
  const readDisplaySamples = useMemo(() => audio
    ? (start: number, end: number) => midSignal(audio, shownStart + start, shownStart + Math.min(displayFrames, end))
    : undefined, [audio, displayFrames, shownStart]);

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
    if (!tabChosen.current) setInspectorTab(pairKey ? 'compare' : 'file');
    else if (!pairKey) setInspectorTab((tab) => tab === 'compare' ? 'file' : tab);
  }, [pairKey]);

  function retryComparison() {
    setComparison(null);
    setRetryCount((n) => n + 1);
  }

  useEffect(() => {
    if (pairState && cmpError === 'E_TOO_LARGE' &&
        workspaceBytes() < pairState.attemptedBytes) retryComparison();
  }, [pairState, cmpError, items, retentionChange]);

  // Not even the search for the offset fits: compare the same 30 seconds of both instead of stopping, once per pair.
  const triedExcerpt = useRef(new Set<string>());
  useEffect(() => {
    if (cmpError !== 'E_TOO_LARGE' || !pairKey || excerpt || pairSeconds <= EXCERPT_SECONDS || triedExcerpt.current.has(pairKey)) return;
    triedExcerpt.current.add(pairKey);
    setComparison(null);
    setPairExcerpt({ key: pairKey, excerpt: { startSeconds: Math.max(0, Math.round(pairSeconds / 2 - EXCERPT_SECONDS / 2)), seconds: EXCERPT_SECONDS } });
  }, [cmpError, pairKey, excerpt, pairSeconds]);

  useLayoutEffect(() => {
    if (!pair || !pairKey || !material) return;
    const ac = new AbortController();
    const [a, b] = material;
    let attemptedBytes = workspaceBytes();
    // Find out before the queue and the search for the alignment, not after them.
    try { requireBudget(attemptedBytes + alignmentScratchBytes(a, b)); }
    catch (error) { setComparison({ key: pairKey, error: errorCode(error), attemptedBytes }); return; }
    void runJob(ac.signal, async (client) => {
      attemptedBytes = workspaceBytes();
      const options = { signal: ac.signal, workspaceBytes: attemptedBytes };
      const match = await client.matching(a, b, options);
      let measurement: ComparisonReadout | null = null;
      let measurementError: string | undefined;
      if (match.condition === 'stable' && a.channels === b.channels) {
        try {
          // Too long to measure whole on this device: measure 30 seconds from the middle, at the offset just found, and say so.
          const middle = { startSeconds: Math.max(0, Math.round(pairSeconds / 2 - EXCERPT_SECONDS / 2)), seconds: EXCERPT_SECONDS };
          let part = excerpt;
          const attempt = () => compareAligned(client, a, b, match.alignment, attemptedBytes, { signal: ac.signal, excerpt: part });
          const { comparison, excerpt: used } = await attempt().catch((error) => {
            if (part || errorCode(error) !== 'E_TOO_LARGE' || pairSeconds <= EXCERPT_SECONDS) throw error;
            part = middle;
            return attempt();
          });
          const { gain, loudness, residualRelDb, residualExactlyZero, eligible, method, ref, cand } = comparison;
          measurement = {
            gain, loudness, residualRelDb, residualExactlyZero, eligible, method, excerpt: part && used,
            bitIdentical: eligible && originalSamplesIdentical(a, b, comparison, !!part),
            identical: eligible && identicalPlayback(ref, cand, gain.gainsDb.ref ?? 0, gain.gainsDb.cand ?? 0),
          };
        } catch (error) {
          measurementError = errorCode(error);
        }
      }
      if (!ac.signal.aborted) setComparison({ key: pairKey, attemptedBytes, result: { match, measurement, measurementError } });
    }).catch((error) => {
      if (!ac.signal.aborted) setComparison({ key: pairKey, error: errorCode(error), attemptedBytes });
    });
    return () => ac.abort();
  }, [pairKey, retryCount, excerpt]);

  const exportJson = () => {
    if (!current?.audio || analysisPending) return;
    const d = current.audio.descriptor;
    const decodedSamples = decodedSamplesKey(current.audio);
    downloadText('labsound-analysis.json', JSON.stringify({
      tool: 'LabSound Audio Lab', exportedAt: new Date().toISOString(),
      source: { name: current.builtin ? current.name : '(hidden)', container: d.container, codec: d.codec, sampleRateHz: d.sampleRate, channels: d.channels, bitsPerSample: d.bitsPerSample, frames: d.frames, durationS: d.durationSeconds, bytes: d.byteLength, sha256: d.sha256, decoder: d.decoder, delayRemoved: d.delayRemoved, ...(decodedSamples && { decodedSamples: t(decodedSamples) }) },
      excerpt: current.audio.excerpt ? { startS: current.audio.excerpt.startSeconds, durationS: current.audio.frames / sr, note: 'Samples and measurements cover this part of the source file only.' } : null,
      interval: { startSample: s0, endSample: s1, sampleRateHz: sr },
      analysisStatus,
      loudness: loud ?? null, averageSpectrum: spec ? { method: 'power-averaged STFT', window: 'hann (periodic)', fftSize: 4096, hop: 1024, channel: 'mid (L+R)/2', scaling: 'amplitude dBFS (full-scale sine = 0 dBFS)', frames: spec.frames, bins: spec.freqs.length } : null,
      comparison: cmp && pair && side >= 0 ? {
        sourceRole: side === 0 ? 'reference' : 'candidate',
        referenceId: pair[0].audio!.descriptor.id, candidateId: pair[1].audio!.descriptor.id,
        lagSamples: cmp.match.condition === 'stable' ? Math.round(cmp.match.alignment.fineLag) : null,
        peakCorrelation: cmp.match.alignment.peakCorrelation, status: cmp.match.alignment.status,
        gainsDb: cmp.measurement?.gain.gainsDb ?? null, residualRelDb: cmp.measurement?.residualRelDb ?? null,
        residualExactlyZero: cmp.measurement?.residualExactlyZero ?? false,
        sampleIdentity: cmp.measurement?.bitIdentical ? 'original-pcm' : cmp.measurement?.identical ? 'prepared-playback-on-compared-part' : null,
        excerpt: cmp.measurement?.excerpt ?? null,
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

  const pairHeadline = (() => {
    if (!pair) return null;
    const say = (v: { key: string; params?: Record<string, string | number> }) => t(`engResults.five.verdict.${v.key}`, v.params);
    if (!cmp) return { text: cmpError ? t(labComparisonError(cmpError)) : say({ key: 'pairComparing' }), notes: '' };
    const m = cmp.measurement;
    const verdict = compareVerdict(cmp.match, m ? {
      loudnessRefLufs: m.loudness.ref.integratedLufs, loudnessCandLufs: m.loudness.cand.integratedLufs,
      residualRelDb: m.residualRelDb, identical: m.identical, bitIdentical: m.bitIdentical,
    } : null, (v, d) => formatFixed(v, d, locale));
    return { text: `${verdict.parts.map(say).join(', ')}.`, notes: [...(m?.excerpt ? [t('lab.excerptPair', { excerpt: excerptLabel(locale, m.excerpt) })] : []), ...verdict.notes.map(say), ...(cmp.measurementError ? [t(labComparisonError(cmp.measurementError))] : [])].join(' ') };
  })();
  const pairCard = pairHeadline && current?.audio
    ? <p class="lab__verdict" role="status" data-testid="pair-verdict">{pairHeadline.text}<small>{pairHeadline.notes}</small></p> : null;
  /** Whether a lossless file may have been lossy before: the answer if it was checked, else the way to check it, else why not. */
  const originResult = current && provenance?.key === current.key ? provenance.result : null;
  const lossless = !!current?.audio && ['flac', 'alac', 'pcm_int', 'pcm_float'].includes(current.audio.descriptor.codec);
  const origin = !lossless ? undefined : {
    text: originResult ? t(`lab.provStatus_${originResult.status}`) : provenanceEligible(current!.audio!) ? t('lab.originUnchecked') : t('lab.originCannot'),
    onOpen: originResult || !provenanceEligible(current!.audio!) ? undefined : () => {
      tabChosen.current = true; setInspectorTab('provenance');
      requestAnimationFrame(() => {
        const title = document.getElementById('prov-title');
        title?.scrollIntoView({ block: 'start' }); title?.focus({ preventScroll: true });
      });
    },
  };
  const fiveCard = current?.status === 'ready' && current.audio && !selection
    ? <FileFiveCard locale={locale} origin={origin} loud={current.loud} loudError={current.loudError} spec={measured?.spec} specError={measured?.specError} float={current.audio.float} descriptor={current.audio.descriptor} sampleRate={current.audio.sampleRate} /> : null;
  const revealKey = fiveCard ? current?.key : null;
  useEffect(() => {
    const pending = reveal.current;
    if (!pending || !revealKey) return;
    reveal.current = null;
    const active = document.activeElement as HTMLElement | null;
    const typing = !!active && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) && active.getAttribute('type') !== 'file' || active.isContentEditable);
    if (typing || Math.abs(window.scrollY - pending.y) > 40) return;
    const heading = document.getElementById('five-title');
    if (!heading) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // With two files the answer about the pair comes first, just above the numbers.
    const first = document.querySelector('.lab__verdict') ?? heading;
    first.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
    heading.focus({ preventScroll: true });
  }, [revealKey]);
  return (
    <div class="lab">
      {analysisReload && <AnalysisReload locale={locale} />}
      <section class="lab__wf" aria-labelledby="wf-title">
        <h2 id="wf-title" class="lab__wf-title">{t('lab.wfTitle')}</h2>
        <div class="lab__wf-grid">
          <button type="button" class="wf wf--examples" aria-pressed={workflow === 'examples'} onClick={() => openWorkflow('examples')}>
            <strong>{t('lab.wfExamples')}</strong><span>{t('lab.wfExamplesBody')}</span>
          </button>
          <button type="button" class="wf wf--files" aria-pressed={workflow === 'files'} onClick={() => openWorkflow('files')}>
            <strong>{t('lab.wfFiles')}</strong><span>{t('lab.wfFilesBody')}</span>
          </button>
          <button type="button" class="wf wf--make" aria-pressed={workflow === 'make'} onClick={() => openWorkflow('make')}>
            <strong>{t('lab.wfMake')}</strong><span>{t('lab.wfMakeBody')}</span>
          </button>
        </div>
        <p class="small lab__privacy">{t('lab.privacy')}</p>
      </section>

      <div class="lab__bench" data-ready={ready.length > 0 ? '' : undefined}>
        <div id="lab-files-pane" class="lab__files-pane" ref={pane}>
          {workflow === 'examples' && (
            <section class="panel lab__ex" tabIndex={-1} aria-label={t('lab.wfExamples')}>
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

          {(bench || workflow !== 'examples') && (
            <div class={`lab__drop${drag ? ' is-drag' : ''}`} tabIndex={-1} role="group" aria-label={t(workflow === 'make' ? 'lab.wfMake' : 'lab.wfFiles')}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(Array.from(e.dataTransfer?.files ?? [])); }}>
              <label class="btn btn--solid lab__open" for="lab-file-input">{t('lab.open')}</label>
              <span>{t('lab.drop')}</span>
              <span class="small">{t('lab.accepted')}</span>
            </div>
          )}
          <input ref={input} id="lab-file-input" type="file" multiple accept="audio/*,.flac,.wav,.aif,.aiff,.mp3,.m4a,.wv,.opus,.ogg,.dsf,.dff" class="visually-hidden" tabIndex={bench || workflow !== 'examples' ? undefined : -1} aria-label={t('lab.open')} onChange={(e) => readFileInput(e.currentTarget)} />

          {!wide && pairCard}
          {!wide && fiveCard}
          {items.length > 0 && (
            <div class="lab__files">
              <div class="section-row">
                {items.some((x) => !x.builtin) && <label class="fu__check"><input type="checkbox" checked={showNames} onChange={(e) => setShowNames((e.target as HTMLInputElement).checked)} /> {t('lab.fileNameShown')}</label>}
                {items.some((x) => !x.builtin) && <span class="small lab__names-note">{t('lab.fileNameNote')}</span>}
                <button type="button" class="btn btn--small" onClick={clear}>{t('lab.clearAll')}</button>
              </div>
              <ul class="lab__list">
                {items.map((it) => (
                  <li class={it.key === current?.key ? 'is-current' : ''}>
                    <button type="button" class="lab__pick" onClick={() => { if (picks?.held && !pair?.some((item) => item.key === it.key)) setPicks(null); setSel(it.key); }} aria-pressed={it.key === current?.key}>
                      <strong title={label(it)}>{label(it)}</strong>
                      <span class="small">{it.status === 'decoding' ? t('lab.stepDecode') : it.status === 'error' ? t(it.error === 'E_TOO_LARGE' ? 'lab.memoryLimit' : 'lab.unsupported') : `${it.audio!.descriptor.codec.toUpperCase()} · ${formatRate(it.audio!.sampleRate, locale)} · ${formatDb(it.loud?.integratedLufs ?? null, 'LUFS', locale)}`}</span>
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
          {current?.status === 'error' && current.error === 'E_TOO_LARGE' && !current.builtin && (current.file
            ? <><p class="small">{t('lab.excerptOpen')}</p>
              <ExcerptOffer key={current.key} locale={locale} onUse={(start) => { const { key, file } = current; remove(key); openFile(file!, start); }} /></>
            : <p class="small">{t('lab.excerptFailed')}</p>)}
          {madeExcerpt !== null && madeExcerpt === current?.key && <p class="small" role="status">{t('lab.excerptAdded', { label: label(current) })}</p>}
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
          {wide && pairCard}
          {wide && fiveCard}
          {current?.audio && (
            <div class="lab__ws">
              <div class="lab__transport">
                {version && <ClipPlayer key={playerKey} locale={locale} {...version} partner={side >= 0 ? playable?.[1 - side] : null}
                  onListeningChange={(on) => setListening((previous) => on
                    ? { key: playerKey!, versions, excerpt: measurement?.excerpt }
                    : previous?.key === playerKey ? null : previous)}
                  admit={admitPlayback} label={label(current)} loopSec={loop ? selection : null} />}
                {pair && side >= 0 && <div class="lab__ear" role="group" aria-label={t('lab.byEar')}>
                  <div class="seg">
                    {([0, 1] as const).map((index) => <button type="button" aria-pressed={side === index} disabled={!playable} onClick={() => hearSide(index)}>
                      <b>{index === 0 ? 'A' : 'B'}</b> <span>{label(pair[index])}</span></button>)}
                  </div>
                  <p class="small" role="status">{playable
                    ? t('lab.byEarMatched', { a: formatDb(playable[0].gainDb, 'dB', locale), b: formatDb(playable[1].gainDb, 'dB', locale) })
                    : t(held && versions ? 'lab.byEarStopToMatch' : pairState ? 'lab.byEarUnmatched' : 'lab.byEarPending')}{playable && playingExcerpt && ` ${t('lab.byEarExcerpt', { excerpt: excerptLabel(locale, playingExcerpt) })}`} {playable && t('lab.byEarHint')}</p>
                </div>}
                <div class="cluster">
                  <button type="button" class="btn btn--small" aria-pressed={loop} disabled={!selection} onClick={() => setLoop(!loop)}>{t('lab.playSelection')}</button>
                  <button type="button" class="btn btn--small" disabled={!selection} onClick={() => { setSelection(null); setLoop(false); }}>{t('lab.clearSelection')}</button>
                </div>
              </div>
              {workflow === 'make' && makeSrc?.audio && <div id="lab-encoder" hidden={bench && !encoderOpen}>
                <EncodePanel key={makeSrc.key} locale={locale} sourceId={makeSrc.key} source={makeSrc.audio} sourceLabel={label(makeSrc)} items={items} onMade={onMade} onExcerpt={(start) => addExcerpt(makeSrc, start)}
                  runJob={runJob} workspaceBytes={workspaceBytes}
                  onDownloadSize={(bytes) => recordDownload(makeSrc.key, bytes)} />
              </div>}
              <WaveformOverview locale={locale} channels={current.audio.float} sampleRate={current.audio.sampleRate} selection={selection} onSelect={setSelection} label={label(current)}
                lanes={overviewLanes} viewport={bench && !displayLimited && currentDisplay?.result && !abxOpen ? { view, onView: changeView } : undefined} />
              {!(bench && abxOpen) && currentDisplay?.result && <SpectroView key={`${current.key}/${shownStart}`} timeOffset={shownStart / sr} locale={locale} signal={null} spectrogram={currentDisplay.result.spectrogram}
                sourceDuration={displayFrames / sr} fullSourceDuration={displayLimited ? current.audio.frames / sr : undefined} sampleRate={sr} title={label(current)} linkTransport
                displayBackend={currentDisplay.result.evidence.backend} readSamples={readDisplaySamples}
                viewport={bench ? { view, onView: changeView, selection, onSelect: setSelection } : undefined}
                settings={{ ...DEFAULT_SPECTRO, hop: currentDisplay.result.spectrogram.config.hopSize }} />}
              {!(bench && abxOpen) && currentDisplay?.error && <p class="error" role="alert">{t(currentDisplay.error === 'E_TOO_LARGE' ? 'lab.memoryLimit' : 'lab.analysisFailed')}</p>}
            </div>
          )}
          {abxOpen && testable && !AbxTest && <p role="status">{t('common.loading')}</p>}
          {abxOpen && AbxTest && pair && cmp?.measurement?.eligible && (
            <div class="lab__inline-abx">
              <AbxTest key={`${pairKey}/${excerpt?.startSeconds ?? ''}`} locale={locale}
                files={[{ name: label(pair[0]), audio: pair[0].audio! }, { name: label(pair[1]), audio: pair[1].audio! }]}
                initialExcerpt={cmp.measurement.excerpt} parentWorkspaceBytes={workspaceBytes}
                preparePair={(a, b, options) => runJob(options.signal!, client => {
                  const measured = cmp.measurement!.excerpt, requested = options.excerpt;
                  if (measured?.startSeconds === requested?.startSeconds && measured?.seconds === requested?.seconds) {
                    return compareAligned(client, ...material!, cmp.match.alignment, workspaceBytes(), options);
                  }
                  const inputs = requested ? excerptWindows(a, b, requested) : [a, b] as const;
                  return prepareStandaloneComparison(client, ...inputs, workspaceBytes(), options);
                })} />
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
                onClick={() => { tabChosen.current = true; setInspectorTab(tab); }}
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
                  tabChosen.current = true;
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
                  <p class="small">{t('lab.avgSpectrumNote')} {spec && audio && audio.channels > 1 && t('lab.midCancellation')} {spec && <span class="evidence" data-e="measured">{t('common.measured')}</span>}</p>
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
              {pair && ready.length >= 3 && <div class="lab__picks">
                {(['a', 'b'] as const).map((which, index) => (
                  <div class="field"><label for={`lab-pick-${which}`}>{t(which === 'a' ? 'lab.pickA' : 'lab.pickB')}</label>
                    <select id={`lab-pick-${which}`} value={pair[index].key} onChange={(e) => pick(which, e.currentTarget.value)}>
                      {ready.map((item) => <option value={item.key} disabled={which === 'a' && item.referenceEligible === false}>{label(item)}</option>)}
                    </select></div>
                ))}
              </div>}
              {pair && <p class="small">{t('lab.comparePair', { a: label(pair[0]), b: label(pair[1]) })}</p>}
              {measurement?.excerpt && <p class="small" role="status">{t('lab.excerptPair', { excerpt: excerptLabel(locale, measurement.excerpt) })}</p>}
              {measurement?.identical && <p class="note" role="note">{t('lab.identicalPair')}</p>}
              {cmp?.match.condition === 'stable' && cmp.match.alignment.polarityInverted && <p class="note" role="note">{t('lab.invertedPair')}</p>}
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
                      <div><dt>{t('lossy.residualLevel')}</dt><dd>{cmp.measurement.residualExactlyZero ? t('lab.residualExactlyZero') : formatDb(cmp.measurement.residualRelDb, 'dB', locale)}</dd></div>
                    </>}
                  </dl>
                  <AlignmentEvidence locale={locale} match={cmp.match} />
                  {cmp.measurementError && <p role="status">{t(labComparisonError(cmp.measurementError))}</p>}
                </>
              ) : <p aria-live="polite">{t(cmpError ? labComparisonError(cmpError) : pair ? 'lab.comparing'
                : ready[0].referenceEligible === false ? 'lab.referenceUnavailable' : 'lab.compareHint')}</p>}
              {(cmpError === 'E_TOO_LARGE' || cmpError === 'E_INTERNAL') && <button type="button" class="btn btn--small" onClick={retryComparison}>{t('lab.compareRetry')}</button>}
              {(cmpError === 'E_TOO_LARGE' || (cmp?.measurement?.excerpt && !excerpt)) && pair && !excerpt && pairSeconds > EXCERPT_SECONDS && <>
                <p>{t('lab.excerptCompare')}</p>
                <ExcerptOffer key={pairKey} locale={locale} totalSeconds={pairSeconds}
                  onUse={(startSeconds) => { setComparison(null); setPairExcerpt({ key: pairKey!, excerpt: { startSeconds, seconds: EXCERPT_SECONDS } }); }} />
              </>}
              {excerpt && <button type="button" class="btn btn--small" onClick={() => { setComparison(null); setAbxPair(null); setPairExcerpt(null); }}>{t('lab.excerptWhole')}</button>}
              {cmp?.measurement?.residualRelDb != null && cmp.measurement.residualRelDb > -12 && !cmp.match.alignment.polarityInverted && <p class="note small">{t('lossy.noiseNote')}</p>}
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
