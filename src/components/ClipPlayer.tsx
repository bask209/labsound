/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale, PlaybackState } from '../contracts';
import { translate, formatFixed } from '../lib/i18n';
import { getEngine, claim } from '../lib/state/session';
import { publishPosition, onSeekRequest } from '../lib/state/transport';

interface Props { locale: Locale; audio: DecodedAudio; label: string; gainDb?: number }

let seq = 0;

/** Single-source transport on the shared engine (pure mode: no processing besides user volume). */
export default function ClipPlayer({ locale, audio, label, gainDb = 0 }: Props) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const id = useRef(`clip-${++seq}`);
  const [st, setSt] = useState<PlaybackState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const loadedFor = useRef<DecodedAudio | null>(null);
  const unsub = useRef<(() => void) | null>(null);

  useEffect(() => () => { unsub.current?.(); }, []);
  // Publish position for linked views; accept seek requests from them (e.g. clicking a spectrogram).
  useEffect(() => {
    if (!st || loadedFor.current !== audio) return;
    publishPosition(st.positionFrames / (st.contextRate || audio.sampleRate), st.status === 'playing');
  }, [st]);
  useEffect(() => onSeekRequest(async (sec) => {
    try {
      const engine = await ensure();
      const rate = engine.diagnostics().contextRate.value ?? audio.sampleRate;
      engine.seek(Math.max(0, Math.round(sec * rate)));
    } catch { /* engine not available until a user gesture */ }
  }), [audio]);
  useEffect(() => { loadedFor.current = null; }, [audio]);

  const ensure = async () => {
    const engine = await getEngine();
    if (claim(id.current) || loadedFor.current !== audio) {
      engine.stop();
      await engine.load('A', audio, gainDb);
      engine.switchTo('A');
      loadedFor.current = audio;
      unsub.current?.();
      unsub.current = engine.onState((s) => setSt({ ...s }));
    }
    return engine;
  };

  const toggle = async () => {
    setBusy(true); setErr(null);
    try {
      const engine = await ensure();
      if (st?.status === 'playing') engine.pause(); else await engine.play();
    } catch (e: any) { setErr(e?.code ?? 'E_NO_AUDIO_CONTEXT'); } finally { setBusy(false); }
  };

  const ctxRate = st?.contextRate ?? audio.sampleRate;
  const total = Math.round((audio.frames * ctxRate) / audio.sampleRate);
  const pos = st && loadedFor.current === audio ? st.positionFrames : 0;
  const playing = st?.status === 'playing' && loadedFor.current === audio;

  const seek = async (frac: number) => {
    const engine = await ensure();
    engine.seek(Math.round(frac * total));
  };

  return (
    <div class="clip-player" role="group" aria-label={label}>
      <button type="button" class="btn btn--solid clip-player__play" onClick={toggle} disabled={busy} aria-pressed={playing}>
        {playing ? t('common.pause') : t('common.play')}
      </button>
      <input type="range" class="clip-player__seek" min={0} max={1000} value={total ? Math.round((pos / total) * 1000) : 0}
        aria-label={t('abx.position')} aria-valuetext={`${formatFixed(pos / ctxRate, 1, locale)} s`}
        onChange={(e) => seek(+(e.target as HTMLInputElement).value / 1000)} />
      <span class="clip-player__time">{formatFixed(pos / ctxRate, 1, locale)} / {formatFixed(total / ctxRate, 1, locale)} s</span>
      <span class="small clip-player__safety">{t('safety.short')}</span>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
    </div>
  );
}
