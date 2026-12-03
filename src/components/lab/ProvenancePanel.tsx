/** @jsxImportSource preact */
/**
 * "Was this lossless file ever lossy?" — Sol's CPU-trained provenance analyzer (labsound.provenance@1), run
 * locally on the visitor's own decoded file. The model abstains when unsure and never shows a probability for
 * these weights; the accuracy panel quotes the held-out evaluation from docs/ml/MODEL_CARD_provenance.md.
 * Nothing about the file or the result is stored or sent.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, formatFixed } from '../../lib/i18n';
import type { ProvenanceAssessment } from '../../lib/provenance';
import { AnalysisClient } from '../../lib/worker-client';
import { setupPlot, formatHz } from '../../lib/viz/plot2d';

export function provenanceEligible(a: DecodedAudio): boolean {
  return (a.bitsPerSample === 16 || a.bitsPerSample === 24) && !!a.int && (a.sampleRate === 44100 || a.sampleRate === 48000) && a.channels <= 2 && a.frames >= 4 * a.sampleRate;
}

export default function ProvenancePanel({ locale, audio }: { locale: Locale; audio: DecodedAudio }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [res, setRes] = useState<ProvenanceAssessment | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const job = useRef<AnalysisClient | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    setRes(null);
    setBusy(false);
    setFailed(false);
    return () => {
      job.current?.dispose();
      job.current = null;
    };
  }, [audio]);

  async function run() {
    if (job.current) return;
    const client = new AnalysisClient();
    job.current = client;
    setBusy(true);
    setFailed(false);
    try {
      const result = await client.provenance(audio);
      if (job.current === client) setRes(result);
    } catch {
      if (job.current === client) setFailed(true);
    } finally {
      client.dispose();
      if (job.current === client) {
        job.current = null;
        setBusy(false);
      }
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
      <h3 id="prov-title">{t('lab.provTitle')}</h3>
      <p>{t('lab.provIntro')}</p>
      {!eligible ? <p class="small note">{t('lab.provIneligible')}</p> : (
        <button type="button" class="btn btn--solid" disabled={busy} onClick={run}>{busy ? t('lab.provBusy') : t('lab.provRun')}</button>
      )}
      {failed && <p class="error" role="alert">{t('lab.analysisFailed')}</p>}
      {res && (
        <div class="prov__result" data-status={res.status}>
          <p role="status" aria-live="polite" class="prov__verdict" data-testid="prov-verdict"><strong>{t(`lab.provStatus_${res.status}`)}</strong>{res.status === 'inconclusive' && <> {t(`lab.provReason_${res.reason}`)}</>}</p>
          {res.evidence && <>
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
    </section>
  );
}
