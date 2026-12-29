/** @jsxImportSource preact */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, formatFixed, pathFor } from '../../lib/i18n';
import type { RecordingProvenance } from '../../lib/provenance/recording';
import { setupPlot, formatHz } from '../../lib/viz/plot2d';

export function provenanceEligible(a: DecodedAudio): boolean {
  return (a.bitsPerSample === 16 || a.bitsPerSample === 24) && !!a.int && (a.sampleRate === 44100 || a.sampleRate === 48000) && a.channels <= 2 && a.frames >= 4 * a.sampleRate;
}

interface Props {
  locale: Locale;
  audio: DecodedAudio;
  analyze: (signal: AbortSignal) => Promise<RecordingProvenance>;
  onResult: (result: RecordingProvenance) => void;
}

export default function ProvenancePanel({ locale, audio, analyze, onResult }: Props) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [res, setRes] = useState<RecordingProvenance | null>(null);
  const [busy, setBusy] = useState(false);
  const cv = useRef<HTMLCanvasElement>(null);
  const request = useRef<AbortController | null>(null);
  const [error, setError] = useState(false);
  useLayoutEffect(() => () => request.current?.abort(), []);

  async function run() {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(false);
    try {
      const result = await analyze(controller.signal);
      if (!controller.signal.aborted) {
        setRes(result);
        onResult(result);
      }
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    const ev = res?.evidence; const c = cv.current; if (!ev || !c) return;
    const draw = () => {
      const { timeSeconds: ts, bandEdgesHz: edges, powerDbfs: p } = ev.highBandSpectrogram;
      if (!ts.length || edges.length < 2) return;
      const tEnd = ts[ts.length - 1] + (ts.length > 1 ? ts[1] - ts[0] : 0.1);
      const f = setupPlot(c, { min: 0, max: tEnd, label: t('lab.provAxisT'), format: (v) => formatFixed(v, 1, locale) }, { min: edges[0], max: edges[edges.length - 1], label: t('lab.provAxisF'), format: formatHz });
      const { ctx } = f;
      let lo = Infinity, hi = -Infinity; for (const row of p) for (const v of row) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      lo = hi - 60; // fixed 60 dB span: small differences must not look dramatic
      for (let i = 0; i < ts.length; i++) for (let b = 0; b < edges.length - 1; b++) {
        const v = p[i]?.[b]; if (!Number.isFinite(v)) continue;
        const z = Math.max(0, Math.min(1, (v - lo) / Math.max(1, hi - lo)));
        ctx.fillStyle = `hsl(${265 - 215 * z} 85% ${12 + 58 * z}%)`;
        const x0 = f.xToPx(ts[i]), x1 = f.xToPx(i + 1 < ts.length ? ts[i + 1] : tEnd), y0 = f.yToPx(edges[b + 1]), y1 = f.yToPx(edges[b]);
        ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
      }
      if (ev.cutoff) {
        ctx.strokeStyle = f.colors.paper; ctx.setLineDash([6, 4]); ctx.lineWidth = 2;
        const y = f.yToPx(ev.cutoff.estimateHz); ctx.beginPath(); ctx.moveTo(f.plot.x, y); ctx.lineTo(f.plot.x + f.plot.w, y); ctx.stroke(); ctx.setLineDash([]);
      }
    };
    draw(); const ro = new ResizeObserver(draw); ro.observe(c); return () => ro.disconnect();
  }, [res, locale]);

  const eligible = provenanceEligible(audio);
  return (
    <section class="panel prov" aria-labelledby="prov-title">
      <h3 id="prov-title" tabIndex={-1}>{t('lab.provTitle')}</h3>
      <p>{t('lab.provIntro')}</p>
      {error && <p role="alert">{t('lab.provError')}</p>}
      {!eligible ? <p class="small note">{t('lab.provIneligible')}</p> : (
        <button type="button" class="btn btn--solid" disabled={busy} onClick={run}>{busy ? t('lab.provBusy') : t('lab.provRun')}</button>
      )}
      {res && (
        <div class="prov__result" data-status={res.status}>
          <p role="status" aria-live="polite" class="prov__verdict" data-testid="prov-verdict"><strong>{t(`lab.provStatus_${res.status}`)}</strong>{res.status === 'inconclusive' && <> {t(`lab.provReason_${res.reason}`)}</>}</p>
          <div class="table-wrap" tabIndex={0} role="region" aria-label={t('lab.provIntervals')}>
            <table>
              <caption>{t('lab.provIntervals')}</caption>
              <thead><tr>
                <th scope="col">{t('lab.evidenceInterval')}</th>
                <th scope="col">{t('lab.provClueScore')}</th>
                <th scope="col">{t('lab.provCutoff')}</th>
                <th scope="col">{t('lab.evidenceStatus')}</th>
              </tr></thead>
              <tbody>{res.intervals.map(interval => <tr key={interval.startSeconds}>
                <th scope="row">{formatFixed(interval.startSeconds, 2, locale)}–{formatFixed(interval.endSeconds, 2, locale)} s</th>
                <td>{interval.score === null ? '—' : formatFixed(interval.score, 2, locale)}</td>
                <td>{interval.cutoffHz === null ? '—' : `${formatFixed(interval.cutoffHz / 1000, 1, locale)} kHz`}</td>
                <td>{t(`lab.provStatus_${interval.status}`)}{interval.score === null && <> {t(`lab.provReason_${interval.reason}`)}</>}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {res.evidence && <>
            <p class="small">{t('lab.provChartInterval', { start: formatFixed(res.intervals[res.evidenceInterval!].startSeconds, 2, locale) })}</p>
            <dl class="readouts">
              <div><dt>{t('lab.provCutoff')}</dt><dd>{res.evidence.cutoff ? `${formatFixed(res.evidence.cutoff.estimateHz / 1000, 1, locale)} kHz (${formatFixed(res.evidence.cutoff.lowerHz / 1000, 1, locale)}–${formatFixed(res.evidence.cutoff.upperHz / 1000, 1, locale)})` : t('lab.provNoCutoff')}</dd></div>
              <div><dt>{t('lab.provBits')}</dt><dd>{formatFixed(res.evidence.effectiveBits, 1, locale)}</dd></div>
            </dl>
            <canvas ref={cv} class="ff__plot prov__plot" role="img" aria-label={t('lab.provChart')} />
            <p class="small">{t('lab.provChartNote')}</p>
          </>}
          <p class="small note">{t('lab.provAccuracy')}</p>
        </div>
      )}
      <p class="small">{t('lab.provPrivacy')}</p>
      <p class="small"><a href={pathFor('guide.fakeflac', locale)}>{t('guide.fakeLink')}</a></p>
      <p class="small"><a href={pathFor('science.provenanceV2', locale)}>{t('science.provenanceCard')}</a></p>
    </section>
  );
}
