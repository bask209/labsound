/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../contracts';
import type { DiagnosticReport } from '../lib/gpu/diagnostic';
import { untilAborted } from '../lib/gpu/options';
import { formatFixed, formatNumber, translate } from '../lib/i18n';
import { requireBudget } from '../lib/memory/budget';
import { PlaybackEngine } from '../lib/playback/engine';
import { downloadText } from '../lib/state/depth';
import { claim, currentOwner, getEngine } from '../lib/state/session';
import type { AnalysisClient } from '../lib/worker-client';

const owner = 'labsound-gpu-diagnostic';
const slot = 'gpu-diagnostic';
const CLIP_URL = '/audio/sweep-tones/master.flac';

interface PlaybackResult {
  status: 'measured' | 'interrupted' | 'unavailable';
  underruns: number | null;
}
type Report = DiagnosticReport & { playback: PlaybackResult };

async function startPlayback(engine: PlaybackEngine, client: AnalysisClient, signal: AbortSignal) {
  const response = await fetch(CLIP_URL, { signal });
  if (!response.ok) throw new Error('Diagnostic clip unavailable');
  const audio = await client.decode(new Uint8Array(await response.arrayBuffer()), { signal });
  signal.throwIfAborted();
  const pcmBytes = audio.float.reduce((bytes, channel) => bytes + channel.byteLength, 0);
  const scoped = PlaybackEngine.scopeSource(audio, (bytes) => requireBudget(pcmBytes + bytes + PlaybackEngine.sharedPcmBytes()));
  let unsubscribe: (() => void) | undefined;
  const stop = () => {
    unsubscribe?.();
    if (currentOwner() === owner) {
      engine.stop();
      engine.setLoop(null);
    }
    scoped.release();
  };
  try {
    claim(owner);
    engine.stop();
    engine.setLoop(null);
    await untilAborted(engine.load(slot, scoped.audio), signal);
    signal.throwIfAborted();
    if (currentOwner() !== owner) throw new DOMException('Playback changed', 'AbortError');
    engine.switchTo(slot);
    const rate = engine.diagnostics().contextRate.value ?? audio.sampleRate;
    engine.setLoop({ start: 0, end: Math.min(Math.round(audio.frames * rate / audio.sampleRate), Math.round(rate * 2)), sampleRate: rate });
    const baseline = engine.diagnostics().underruns.value ?? 0;
    let advanced = false, interrupted = false, underruns = baseline;
    unsubscribe = engine.onState((state) => {
      if (state.activeSlot === slot && state.status === 'playing' && state.positionFrames > 0) advanced = true;
      if (advanced && (state.activeSlot !== slot || state.status !== 'playing')) interrupted = true;
      underruns = Math.max(underruns, state.underruns);
    });
    await untilAborted(engine.play(), signal);
    return {
      result: (): PlaybackResult => {
        if (!advanced) return { status: 'unavailable', underruns: null };
        return { status: interrupted || currentOwner() !== owner ? 'interrupted' : 'measured', underruns: underruns - baseline };
      },
      stop,
    };
  } catch (error) {
    stop();
    throw error;
  }
}

export default function GpuDiagnostic({ locale }: { locale: Locale }) {
  const t = (key: string, params?: Record<string, string | number>) => translate(locale, key, params);
  const d = (key: string, params?: Record<string, string | number>) => t(`gpu.diagnostic.${key}`, params);
  const controller = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState('ready');
  const [report, setReport] = useState<Report | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function run() {
    if (controller.current) return;
    const current = controller.current = new AbortController();
    const deadline = AbortSignal.timeout(35000);
    const signal = AbortSignal.any([current.signal, deadline]);
    const engineP = getEngine().catch(() => null);
    setReport(null);
    setProgress(0);
    let client: AnalysisClient | undefined;
    let playback: Awaited<ReturnType<typeof startPlayback>> | undefined;
    try {
      const { AnalysisClient } = await import('../lib/worker-client');
      client = new AnalysisClient();
      const audioSignal = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
      try {
        const engine = await untilAborted(engineP, audioSignal);
        if (engine) playback = await startPlayback(engine, client, audioSignal);
      } catch { /* The compute diagnostic also runs without a working audio output. */ }
      signal.throwIfAborted();
      const metrics = await client.gpuDiagnostic({ signal, onProgress: setProgress });
      signal.throwIfAborted();
      setReport({ ...metrics, playback: playback?.result() ?? { status: 'unavailable', underruns: null } });
      setMessage('finished');
    } catch {
      setMessage(current.signal.aborted ? 'cancelled' : deadline.aborted ? 'timedOut' : 'error');
    } finally {
      playback?.stop();
      client?.dispose();
      controller.current = null;
      setProgress(null);
    }
  }

  const stage = progress === null ? message : progress < 0.04 ? 'preparing'
    : progress < 0.16 ? 'checkingAdapter' : progress < 0.64 ? 'checkingFft'
    : progress < 0.76 ? 'checkingMemory' : progress < 0.9 ? 'checkingPlayback' : 'checkingLoss';
  const num = (value: number) => formatNumber(value, locale);
  const ms = (value: number | null) => value === null ? d('skipped') : formatFixed(value, 3, locale);
  const timing = (result: DiagnosticReport['stft'], count: number) => d('timing', {
    cpu: ms(result.cpuMedianMs), gpu: ms(result.gpuMedianMs), count,
  });
  const err = (value: number | null) => value === null ? d('skipped') : value.toExponential(2);
  const yesNo = (value: boolean) => t(value ? 'common.yes' : 'common.no');

  const selection = report?.selection;
  const stft = selection?.parity?.stft;
  const lag = selection?.parity?.lag;
  const fftPassed = report?.fft.every(({ status }) => status === 'pass');
  const recoveryPassed = report?.deviceLoss?.fallbackObserved && report.deviceLoss.recovery?.backend === 'gpu';
  const verified = selection?.backend === 'gpu' && fftPassed && recoveryPassed;

  return (
    <div class="qc">
      <div class="cluster">
        <button type="button" class="btn btn--solid" onClick={run} disabled={progress !== null}>{d('run')}</button>
        {progress !== null && <button type="button" class="btn" onClick={() => controller.current?.abort()}>{d('cancel')}</button>}
        {report && <button type="button" class="btn" onClick={() => downloadText('labsound-gpu-diagnostic.json', JSON.stringify(report, null, 2))}>
          {d('download')}
        </button>}
      </div>
      <p class="small" role="status" aria-live="polite">{d(stage)}</p>
      {report && selection && (
        <section aria-labelledby="gpu-diagnostic-verdict">
          <h2 id="gpu-diagnostic-verdict">{d(verified ? 'verified' : 'cpuVerdict')}</h2>
          <p>{selection.backend === 'cpu' || verified ? t(`gpu.reason.${selection.reason}`)
            : d(fftPassed ? 'recoveryFailed' : 'fftFailed')}</p>
          <table class="data qc__table">
            <caption>{d('checks')}</caption>
            <tbody>
              <tr><th scope="row">{d('adapter')}</th><td>{d(selection.adapter?.kind ?? 'unknown')}</td></tr>
              <tr><th scope="row">{d('limits')}</th><td>{selection.adapter?.limitsMeetRequirements == null
                ? d('skipped') : yesNo(selection.adapter.limitsMeetRequirements)}</td></tr>
              <tr><th scope="row">{d('shader')}</th><td>{selection.shaderExecuted ? d('ran')
                : selection.reason === 'shader-failed' ? d('fail') : d('skipped')}</td></tr>
              <tr><th scope="row">{d('stft')}</th><td>{stft ? d('stftErrors', {
                strong: err(stft.strong), quiet: err(stft.quiet), floor: err(stft.floor),
              }) : d('skipped')}<br />{timing(report.stft, report.timingRuns)}</td></tr>
              <tr><th scope="row">{d('lag')}</th><td>{lag ? d('lagErrors', {
                lag: yesNo(lag.coarseMatches), polarity: yesNo(lag.polarityMatches),
                fine: err(lag.fine), correlation: err(lag.correlation),
              }) : d('skipped')}<br />{timing(report.lag, report.timingRuns)}</td></tr>
              <tr><th scope="row">{d('memory')}</th><td>{report.memory ? d('memoryResult', {
                cap: formatFixed(report.memory.capBytes / 1024 ** 2, 1, locale),
                steps: report.memory.tested.map(({ bytes, passed }) => d('memoryStep', {
                  size: bytes / 1024 ** 2, result: d(passed ? 'pass' : 'fail'),
                })).join(' · ') || d('skipped'),
              }) : d('skipped')}</td></tr>
              <tr><th scope="row">{d('loss')}</th><td>{report.deviceLoss ? d('lossResult', {
                loss: yesNo(report.deviceLoss.lossObserved), fallback: yesNo(report.deviceLoss.fallbackObserved),
                recovery: report.deviceLoss.recovery ? t(`gpu.reason.${report.deviceLoss.recovery.reason}`) : d('skipped'),
              }) : d('skipped')}</td></tr>
              <tr><th scope="row">{d('playbackLabel')}</th><td>{d(`playback.${report.playback.status}`, {
                underruns: num(report.playback.underruns ?? 0),
              })}</td></tr>
              <tr><th scope="row">{d('load')}</th><td>{d('loadResult', {
                cpu: num(report.load.cpuTransforms), gpu: num(report.load.gpuTransforms),
              })}</td></tr>
            </tbody>
          </table>
          <div class="gpu-diagnostic__fft" role="region" aria-label={d('fftRegion')} tabIndex={0}>
            <table class="data qc__table">
              <caption>{d('fft', { count: report.timingRuns })}</caption>
              <thead><tr>
                <th scope="col">{d('size')}</th>
                <th scope="col">{d('cpuTime')}</th>
                <th scope="col">{d('gpuTime')}</th>
                <th scope="col">{d('fftError')}</th>
                <th scope="col">{d('outcome')}</th>
              </tr></thead>
              <tbody>{report.fft.map((row) => (
                <tr key={row.size}>
                  <th scope="row">{num(row.size)}</th><td>{ms(row.cpuMedianMs)}</td><td>{ms(row.gpuMedianMs)}</td>
                  <td>{err(row.parityError)}</td><td>{d(row.status)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {report.fft.some(({ gpuMedianMs }) => gpuMedianMs !== null) && <p class="small">{d('fftBatchNote')}</p>}
        </section>
      )}
    </div>
  );
}
