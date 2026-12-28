/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Evidence, Locale } from '../contracts';
import { translate, formatRate, formatFixed } from '../lib/i18n';
import { getAudioContext, peekAudioContext } from '../lib/state/audio';
import { setDisplayPreference, useDisplayPreference } from '../lib/gpu/preference';
import type { BackendEvidence, DisplayPreference } from '../lib/gpu/select';
import { getRouteStats } from '../lib/state/route';
import type { AnalysisClient } from '../lib/worker-client';
import { downloadText } from '../lib/state/depth';

interface Row { key: string; value: string; evidence: Evidence; note?: string }
const LIBRARY_RATE = 48000;

type SelectAudioOutput = (opts?: { deviceId?: string }) => Promise<MediaDeviceInfo>;
type RoutedContext = AudioContext & { setSinkId?: (id: string) => Promise<void>; sinkId?: string | { type: 'none' } };
interface OutputOption { id: string; label: string }
interface HardwareReadout {
  contextSampleRateHz: number;
  contextOutputChannels: number;
  reportedMaximumChannels: number | null;
  output: 'default' | 'selected' | 'unverified';
  label: string | null;
}

export default function QualityCenter({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [device, setDevice] = useState<OutputOption | null>(null);
  const [outputs, setOutputs] = useState<OutputOption[] | null>(null);
  const [outputChoice, setOutputChoice] = useState('');
  const [switching, setSwitching] = useState(false);
  const [routeIssue, setRouteIssue] = useState(false);
  const [connected, setConnected] = useState(false);
  const [hardware, setHardware] = useState<HardwareReadout | null>(null);
  const [busy, setBusy] = useState(false);
  const [rate, setRate] = useState<number | null>(null);
  const [canChoose, setCanChoose] = useState(false);
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices as (MediaDevices & { selectAudioOutput?: SelectAudioOutput }) | undefined : undefined;
  const picker = media?.selectAudioOutput;
  const sinkSupported = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
  const supportsRouteSelection = sinkSupported && !!(picker || media?.enumerateDevices);

  const preference = useDisplayPreference();
  const [display, setDisplay] = useState<{ preference: DisplayPreference; evidence: BackendEvidence } | null>(null);
  const evidence = display?.preference === preference ? display.evidence : null;
  const reason = preference === 'cpu' ? 'disabled' : evidence?.reason ?? 'unprobed';
  const gpuEvidence: Evidence = evidence?.parity ? 'measured'
    : reason === 'unprobed' || reason === 'disabled' ? 'inferred' : 'reported';
  const analysis = useRef<Promise<AnalysisClient> | null>(null);
  useEffect(() => () => {
    void analysis.current?.then((client) => client.dispose()).catch(() => {});
  }, []);

  async function probeDisplay() {
    try {
      const client = await (analysis.current ??= import('../lib/worker-client').then(({ AnalysisClient }) => new AnalysisClient()));
      setDisplay({ preference, evidence: await client.displayStatus(preference) });
    } catch {
      setDisplay({ preference, evidence: { backend: 'cpu', reason: 'unavailable', adapter: null, parity: null, shaderExecuted: false } });
    }
  }

  async function run(selected = device) {
    setBusy(true);
    const displayProbe = probeDisplay();
    try {
      const ctx = await getAudioContext() as RoutedContext;
      const explicit = selected && selected.id !== '' && selected.id === ctx.sinkId ? selected : null;
      const output = explicit ? 'selected' : ctx.sinkId === '' || ctx.sinkId === 'default' ? 'default' : 'unverified';
      const readout: HardwareReadout = {
        contextSampleRateHz: ctx.sampleRate,
        contextOutputChannels: ctx.destination.channelCount,
        reportedMaximumChannels: ctx.destination.maxChannelCount > 0 ? ctx.destination.maxChannelCount : null,
        output, label: explicit?.label ?? null,
      };
      const stats = getRouteStats();
      const ms = (s: number | undefined) => (typeof s === 'number' && Number.isFinite(s) ? `${formatFixed(s * 1000, 1, locale)} ms` : '—');
      const out: Row[] = [
        { key: 'quality.secure', value: isSecureContext ? t('common.yes') : t('common.no'), evidence: 'reported' },
        { key: 'quality.contextRate', value: formatRate(ctx.sampleRate, locale), evidence: 'reported' },
        // LabSound's library is 48 kHz. If the context runs at another rate, Web Audio resamples every buffer on playback.
        { key: 'quality.libraryRate', value: ctx.sampleRate === LIBRARY_RATE ? t('quality.noResample') : t('quality.resample', { from: formatRate(LIBRARY_RATE, locale), to: formatRate(ctx.sampleRate, locale) }), evidence: 'inferred' },
        { key: 'quality.osRate', value: t('quality.osRateValue'), evidence: 'unavailable' },
        { key: 'quality.baseLatency', value: ms(ctx.baseLatency), evidence: typeof ctx.baseLatency === 'number' ? 'reported' : 'unavailable' },
        { key: 'quality.outputLatency', value: ms((ctx as any).outputLatency), evidence: typeof (ctx as any).outputLatency === 'number' && (ctx as any).outputLatency > 0 ? 'reported' : 'unavailable' },
        { key: 'quality.contextChannels', value: String(readout.contextOutputChannels), evidence: 'reported' },
        { key: 'quality.channelsOut', value: readout.reportedMaximumChannels === null ? '—' : String(readout.reportedMaximumChannels), evidence: readout.reportedMaximumChannels === null ? 'unavailable' : 'reported' },
        { key: 'quality.sinkSupport', value: supportsRouteSelection ? t('quality.sinkSupported') : t('quality.sinkUnsupported'), evidence: 'reported' },
        { key: 'quality.device', value: explicit?.label ?? (output === 'default' ? t('quality.deviceDefault') : t('quality.hardwareRouteUnknown')), evidence: output === 'unverified' ? 'unverified' : 'reported' },
        { key: 'quality.appProcessing', value: t('quality.appProcessingPure'), evidence: 'reported' },
        { key: 'quality.underruns', value: String(stats.underruns), evidence: stats.engineStarted ? 'measured' : 'unavailable' },
        { key: 'quality.routeChanges', value: String(stats.routeChanges), evidence: 'reported' },
        { key: 'quality.bitPerfect', value: t('quality.bitPerfectValue'), evidence: 'unavailable' },
        { key: 'quality.webgpu', value: t('gpu.adapter.' + ((typeof navigator !== 'undefined' && 'gpu' in navigator) ? 'present' : 'absent')), evidence: 'reported' },
        { key: 'quality.isolation', value: crossOriginIsolated ? t('common.yes') : t('common.no'), evidence: 'reported' },
      ];
      setRows(out); setRate(ctx.sampleRate); setHardware(readout);
    } catch {
      setRows([{ key: 'quality.contextRate', value: t('errors.E_NO_AUDIO_CONTEXT'), evidence: 'unavailable' }]);
      setHardware(null);
    } finally { await displayProbe; setBusy(false); }
  }

  async function changeOutput(option: OutputOption) {
    setSwitching(true);
    setRouteIssue(false);
    try {
      const ctx = await getAudioContext() as RoutedContext;
      if (!ctx.setSinkId) throw new Error('setSinkId');
      await ctx.setSinkId(option.id);
      setDevice(option);
      await run(option);
    } catch { setRouteIssue(true); }
    finally { setSwitching(false); }
  }

  async function choose() {
    if (!media || !canChoose) return;
    setSwitching(true);
    setRouteIssue(false);
    try {
      if (picker) {
        const info = await picker.call(media);
        await changeOutput({ id: info.deviceId === 'default' ? '' : info.deviceId, label: info.label || t('quality.hardwareOutput', { number: 1 }) });
      } else {
        const devices = (await media.enumerateDevices()).filter((entry) =>
          entry.kind === 'audiooutput' && entry.deviceId && entry.deviceId !== 'default');
        const options = [{ id: '', label: t('quality.deviceDefault') }, ...devices.map((entry, i) => ({
          id: entry.deviceId, label: entry.label || t('quality.hardwareOutput', { number: i + 1 }),
        }))];
        setOutputs(options);
        setOutputChoice(device && options.some((entry) => entry.id === device.id) ? device.id : '');
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setRouteIssue(true);
    } finally { setSwitching(false); }
  }

  function exportHardware() {
    if (!hardware) return;
    const reported = (value: number | string | null) => ({ value, evidence: value === null ? 'unavailable' : 'reported' });
    downloadText('labsound-audio-hardware.json', JSON.stringify({
      schema: 1,
      contextSampleRateHz: reported(hardware.contextSampleRateHz),
      contextOutputChannels: reported(hardware.contextOutputChannels),
      reportedMaximumChannels: reported(hardware.reportedMaximumChannels),
      browserOutput: { value: hardware.output, label: hardware.label, evidence: hardware.output === 'unverified' ? 'unverified' : 'reported' },
      connectedExternalInterface: { value: connected ? true : null, evidence: connected ? 'user-confirmed' : 'unverified' },
      physicalDacSampleRateHz: { value: null, evidence: 'unavailable' },
      physicalBitTransparency: { value: null, evidence: 'unavailable' },
    }, null, 2));
  }

  useEffect(() => {
    setCanChoose(supportsRouteSelection);
    if (peekAudioContext()) void run();
  }, [locale, supportsRouteSelection]);

  return (
    <div class="qc">
      <section class="qc__summary" aria-labelledby="qc-summary-title">
        <h2 id="qc-summary-title">{t('quality.summaryTitle')}</h2>
        <p><strong>{t('quality.summaryCanLead')}</strong> {t('quality.summaryCan')}</p>
        <p class="qc__honest"><strong>{t('quality.summaryCannotLead')}</strong> {t('quality.honest')}</p>
        <div class="cluster">
          <button type="button" class="btn btn--solid" onClick={() => void run()} disabled={busy || switching}>{t('quality.run')}</button>
          <span class="small">{t('quality.runNote')}</span>
        </div>
      </section>
      <h2 id="qc-path-title" class="qc__path-title">{t('quality.pathTitle')}</h2>
      <div class="field">
        <label for="qc-display-backend">{t('gpu.preference')}</label>
        <select id="qc-display-backend" value={preference} disabled={busy}
          onChange={(event) => {
            setDisplay(null);
            setDisplayPreference(event.currentTarget.value === 'cpu' ? 'cpu' : 'auto');
          }}>
          <option value="auto">{t('gpu.auto')}</option>
          <option value="cpu">{t('gpu.cpuOnly')}</option>
        </select>
      </div>
      <table class="data qc__table">
        <tbody>
          <tr>
            <th scope="row">{t('gpu.display')}</th>
            <td>{t(preference === 'auto' && evidence?.backend === 'gpu' ? 'gpu.gpuBackend' : 'gpu.cpuBackend')}. {t(`gpu.reason.${reason}`)}</td>
            <td><span class="evidence" data-e={gpuEvidence}>{t(`evidence.${gpuEvidence}`)}</span></td>
          </tr>
          {rows?.map((r) => (
            <tr key={r.key}><th scope="row">{t(r.key)}</th><td>{r.value}</td><td><span class="evidence" data-e={r.evidence}>{t(`evidence.${r.evidence}`)}</span></td></tr>
          ))}
        </tbody>
      </table>
      {rate !== null && rate !== LIBRARY_RATE && (
        <div class="note qc__mismatch" role="status">
          <p><strong>{t('quality.mismatchTitle', { rate: formatRate(rate, locale) })}</strong></p>
          <p>{t('quality.mismatchBody')}</p>
          <p><a href="#guide-title">{t('quality.mismatchLink')}</a></p>
        </div>
      )}
      <section class="panel" aria-labelledby="qc-hardware-title">
        <h2 id="qc-hardware-title">{t('quality.hardwareTitle')}</h2>
        <p>{t('quality.hardwareIntro')} <a href="#guide-title">{t('quality.hardwareOsSteps')}</a></p>
        <label class="fu__check"><input type="checkbox" checked={connected} onChange={(event) => setConnected(event.currentTarget.checked)} /> {t('quality.hardwareConfirm')}</label>
        <div class="cluster">
          <button type="button" class="btn" onClick={() => void run()} disabled={busy || switching}>{t('quality.run')}</button>
          {canChoose && <button type="button" class="btn" onClick={choose} disabled={busy || switching}>{t('quality.chooseDevice')}</button>}
          {hardware && <button type="button" class="btn" onClick={exportHardware} disabled={busy || switching}>{t('quality.hardwareExport')}</button>}
        </div>
        {outputs && (
          <div class="cluster">
            <label>{t('quality.device')} <select value={outputChoice} onChange={(event) => setOutputChoice(event.currentTarget.value)} disabled={switching}>
              {outputs.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select></label>
            <button type="button" class="btn" disabled={busy || switching} onClick={() => {
              const option = outputs.find((entry) => entry.id === outputChoice);
              if (option) void changeOutput(option);
            }}>{t('quality.hardwareApply')}</button>
          </div>
        )}
        {outputs?.length === 1 && <p class="small" role="status">{t('quality.hardwareNoOther')}</p>}
        {routeIssue && <p class="error" role="alert">{t('quality.hardwareRouteError')}</p>}
        <p class="small">{t('quality.hardwareLimits')}</p>
      </section>
    </div>
  );
}
