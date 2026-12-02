/** @jsxImportSource preact */
import { useEffect, useState } from 'preact/hooks';
import type { Evidence, Locale } from '../contracts';
import { translate, formatRate, formatFixed } from '../lib/i18n';
import { getAudioContext, peekAudioContext } from '../lib/state/audio';
import { getRouteStats } from '../lib/state/route';

interface Row { key: string; value: string; evidence: Evidence; note?: string }
const LIBRARY_RATE = 48000;

type SelectAudioOutput = (opts?: { deviceId?: string }) => Promise<MediaDeviceInfo>;

export default function QualityCenter({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [device, setDevice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rate, setRate] = useState<number | null>(null);
  const picker = typeof navigator !== 'undefined' && (navigator.mediaDevices as any)?.selectAudioOutput as SelectAudioOutput | undefined;
  const sinkSupported = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;

  async function gpuStatus(): Promise<Row> {
    const gpu = (navigator as any).gpu;
    if (!gpu) return { key: 'quality.webgpu', value: t('common.no'), evidence: 'reported' };
    try {
      const adapter = await gpu.requestAdapter();
      return { key: 'quality.webgpu', value: adapter ? t('common.yes') : t('common.no'), evidence: 'reported' };
    } catch { return { key: 'quality.webgpu', value: t('common.no'), evidence: 'reported' }; }
  }

  async function run() {
    setBusy(true);
    try {
      const ctx = await getAudioContext();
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
        { key: 'quality.channelsOut', value: ctx.destination.maxChannelCount > 0 ? String(ctx.destination.maxChannelCount) : '—', evidence: ctx.destination.maxChannelCount > 0 ? 'reported' : 'unavailable' },
        { key: 'quality.sinkSupport', value: sinkSupported ? t('quality.sinkSupported') : t('quality.sinkUnsupported'), evidence: 'reported' },
        { key: 'quality.device', value: device ?? t('quality.deviceDefault'), evidence: device ? 'user-confirmed' : 'unverified' },
        { key: 'quality.appProcessing', value: t('quality.appProcessingNone'), evidence: 'measured' },
        { key: 'quality.underruns', value: String(stats.underruns), evidence: stats.engineStarted ? 'measured' : 'unavailable' },
        { key: 'quality.routeChanges', value: String(stats.routeChanges), evidence: 'reported' },
        { key: 'quality.bitPerfect', value: t('quality.bitPerfectValue'), evidence: 'unavailable' },
        await gpuStatus(),
        { key: 'quality.isolation', value: crossOriginIsolated ? t('common.yes') : t('common.no'), evidence: 'reported' },
      ];
      setRows(out); setRate(ctx.sampleRate);
    } catch {
      setRows([{ key: 'quality.contextRate', value: t('errors.E_NO_AUDIO_CONTEXT'), evidence: 'unavailable' }]);
    } finally { setBusy(false); }
  }

  async function choose() {
    if (!picker) return;
    try {
      const info = await picker.call(navigator.mediaDevices);
      const ctx = await getAudioContext();
      if (sinkSupported) await (ctx as any).setSinkId(info.deviceId);
      setDevice(info.label || info.deviceId.slice(0, 8));
      run();
    } catch { /* user cancelled the browser picker */ }
  }

  useEffect(() => { if (peekAudioContext()) run(); }, [locale, device]);

  return (
    <div class="qc">
      <p class="qc__honest">{t('quality.honest')}</p>
      <div class="cluster">
        <button type="button" class="btn btn--solid" onClick={run} disabled={busy}>{t('quality.run')}</button>
        {picker && sinkSupported && <button type="button" class="btn" onClick={choose}>{t('quality.chooseDevice')}</button>}
      </div>
      <p class="small">{t('quality.runNote')}</p>
      {rows && (
        <table class="data qc__table">
          <tbody>
            {rows.map((r) => (
              <tr><th scope="row">{t(r.key)}</th><td>{r.value}</td><td><span class="evidence" data-e={r.evidence}>{t(`evidence.${r.evidence}`)}</span></td></tr>
            ))}
          </tbody>
        </table>
      )}
      {rate !== null && rate !== LIBRARY_RATE && (
        <div class="note qc__mismatch" role="status">
          <p><strong>{t('quality.mismatchTitle', { rate: formatRate(rate, locale) })}</strong></p>
          <p>{t('quality.mismatchBody')}</p>
          <p><a href="#guide-title">{t('quality.mismatchLink')}</a></p>
        </div>
      )}
    </div>
  );
}
