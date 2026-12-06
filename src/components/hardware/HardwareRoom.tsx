/** @jsxImportSource preact */
import { useEffect, useState } from 'preact/hooks';
import type { Evidence, Locale } from '../../contracts';
import { translate, formatFixed, formatRate, pathFor } from '../../lib/i18n';
import { peekAudioContext } from '../../lib/state/audio';
import { useDepth, atLeast, usePersisted } from '../../lib/state/depth';
import { getActiveProfile } from '../../lib/state/results';

const NODES = ['file', 'decoder', 'app', 'browser', 'os', 'link', 'dac', 'amp', 'transducer', 'ear'] as const;
type Node = (typeof NODES)[number];
const EVIDENCE: Record<Node, Evidence> = { file: 'measured', decoder: 'measured', app: 'measured', browser: 'reported', os: 'unavailable', link: 'unavailable', dac: 'unavailable', amp: 'unavailable', transducer: 'unavailable', ear: 'unavailable' };
const DECLARED_NODE = { laptop: 'transducer', wired: 'transducer', bluetooth: 'transducer', monitors: 'transducer', 'usb-dac': 'dac', other: null };

/** Example negotiated bitrates computed from each codec's frame format (Astra A2); identifiers are not translated. */
const BT = [
  { codec: 'SBC', kbps: '328 / 345', note: 'sbc' },
  { codec: 'AAC (A2DP)', kbps: '≈ 256–320', note: 'aac' },
  { codec: 'aptX', kbps: '352.8 / 384', note: 'aptx' },
  { codec: 'aptX HD', kbps: '529.2 / 576', note: 'aptxhd' },
  { codec: 'LDAC', kbps: '303 / 606 / 909 · 330 / 660 / 990', note: 'ldac' },
];

/** Voltage for a target SPL. unit 'mW': S in dB SPL/mW; 'V': S in dB SPL/V. Returns V RMS and mW. */
export function requiredVoltage(S: number, unit: 'mW' | 'V', Z: number, L: number) {
  if (unit === 'mW') { const P = Math.pow(10, (L - S) / 10); return { v: Math.sqrt((P / 1000) * Z), mw: P }; }
  const v = Math.pow(10, (L - S) / 20); return { v, mw: ((v * v) / Z) * 1000 };
}

export default function HardwareRoom({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [depth] = useDepth();
  const [sel, setSel] = useState<Node>('browser');
  const [calc, setCalc] = usePersisted('hardware.calc', { s: 100, unit: 'mW' as 'mW' | 'V', z: 32, l: 100 });
  const [live, setLive] = useState<string | null>(null);
  const [profile, setProfile] = useState<ReturnType<typeof getActiveProfile>>(null);

  useEffect(() => {
    const refresh = () => setProfile(getActiveProfile());
    refresh();
    window.addEventListener('labsound:profile', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('labsound:profile', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  useEffect(() => {
    const ctx = peekAudioContext();
    const sink = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
    setLive(ctx ? `${formatRate(ctx.sampleRate, locale)} · ${sink ? t('quality.sinkSupported') : t('quality.sinkUnsupported')}` : null);
  }, [sel, locale]);

  const r = requiredVoltage(calc.s, calc.unit, calc.z, calc.l);
  const n = (k: string) => t(`hardware.nodes.${sel}.${k}`);
  const declaredNode = profile && DECLARED_NODE[profile.kind];
  const evidence = (id: Node) => id === declaredNode ? 'user-confirmed' : EVIDENCE[id];
  const evidenceLabel = (id: Node) => t(id === declaredNode ? 'hardware.selfReported'
    : EVIDENCE[id] === 'unavailable' ? 'hardware.unknown' : `evidence.${EVIDENCE[id]}`);

  return (
    <div class="hw">
      <ol class="hw__chain" aria-label={t('hardware.chainLabel')}>
        {NODES.map((id, i) => (
          <li>
            <button type="button" class="hw__node" data-e={evidence(id)} aria-pressed={sel === id} onClick={() => setSel(id)}>
              <span class="hw__idx" aria-hidden="true">{i + 1}</span>
              <span class="hw__name">{t(`hardware.nodes.${id}.name`)}</span>
              <span class="evidence" data-e={evidence(id)}>{evidenceLabel(id)}</span>
            </button>
          </li>
        ))}
      </ol>
      <section class="hw__detail panel" aria-live="polite" aria-labelledby="hw-sel">
        <h3 id="hw-sel">{n('name')}</h3>
        <dl class="hw__dl">
          <div><dt>{t('hardware.happens')}</dt><dd>{n('happens')}</dd></div>
          <div><dt>{t('hardware.pitfalls')}</dt><dd>{n('pitfalls')}</dd></div>
          <div><dt>{t('hardware.know')}</dt><dd>{n('know')} <span class="evidence" data-e={evidence(sel)}>{evidenceLabel(sel)}</span></dd></div>
          {sel === declaredNode && profile && <div><dt>{t('hardware.declaration')}</dt><dd>{t('hardware.activeDeclaration', { name: profile.name, kind: t(`results.kinds.${profile.kind}`) })}</dd></div>}
          {sel === 'browser' && live && <div><dt>{t('hardware.live')}</dt><dd>{live}</dd></div>}
        </dl>
        {(sel === 'browser' || sel === 'os' || sel === 'dac' || sel === 'link') && <p class="small"><a href={pathFor('quality', locale)}>{t('nav.quality')}</a></p>}
      </section>

      <div class="explain">
        <p>{t('hardware.explore')}</p>
        {atLeast(depth, 'understand') && <p>{t('hardware.understand')}</p>}
      </div>

      <section class="panel hw__calc" aria-labelledby="calc-t">
        <h3 id="calc-t">{t('hardware.calcTitle')}</h3>
        <p>{t('hardware.calcBody')}</p>
        <div class="hw__grid">
          <label class="field"><span class="label">{t('hardware.sens')}</span><input type="number" min={70} max={130} step={0.5} value={calc.s} onInput={(e) => setCalc({ ...calc, s: +(e.target as HTMLInputElement).value || 0 })} /></label>
          <label class="field"><span class="label">{t('hardware.sensUnit')}</span>
            <select value={calc.unit} onChange={(e) => setCalc({ ...calc, unit: (e.target as HTMLSelectElement).value as 'mW' | 'V' })}><option value="mW">dB SPL / mW</option><option value="V">dB SPL / V</option></select></label>
          <label class="field"><span class="label">{t('hardware.impedance')} (Ω)</span><input type="number" min={4} max={1000} step={1} value={calc.z} onInput={(e) => setCalc({ ...calc, z: Math.max(1, +(e.target as HTMLInputElement).value || 1) })} /></label>
          <label class="field"><span class="label">{t('hardware.target')} (dB SPL)</span><input type="number" min={60} max={120} step={1} value={calc.l} onInput={(e) => setCalc({ ...calc, l: +(e.target as HTMLInputElement).value || 0 })} /></label>
        </div>
        <p class="hw__result" aria-live="polite">{t('hardware.resultV', { v: formatFixed(r.v, 3, locale), mw: formatFixed(r.mw, r.mw < 1 ? 3 : 1, locale) })}</p>
        <p class="small"><span class="evidence">{t('common.illustrative')}</span> {t('hardware.calcNote')}</p>
        {atLeast(depth, 'investigate') && <p class="small">{t('hardware.investigate')}</p>}
      </section>

      <section class="panel" aria-labelledby="bt-t">
        <h3 id="bt-t">{t('hardware.btTitle')}</h3>
        <div class="table-wrap" role="region" tabIndex={0} aria-labelledby="bt-t"><table class="data hw__bt"><thead><tr><th scope="col">Codec</th><th scope="col">kbps</th><th scope="col">{t('hardware.btCond')}</th></tr></thead>
          <tbody>{BT.map((b) => <tr><td>{b.codec}</td><td>{b.kbps}</td><td>{t(`hardware.bt.${b.note}`)}</td></tr>)}</tbody></table></div>
        <p class="small">{t('hardware.btNote')}</p>
      </section>
    </div>
  );
}
