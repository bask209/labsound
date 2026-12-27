/** @jsxImportSource preact */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import SampleCaveat from '../SampleCaveat';
import type { DecodedAudio, Locale, WindowName } from '../../contracts';
import { translate, formatRate } from '../../lib/i18n';
import { loadManifest, analysisChannel, type Clip } from '../../lib/state/library';
import ClipLoadStatus from '../ClipLoadStatus';
import { useClipLoad, useHeld } from '../useClipLoad';
import { useDepth, atLeast, usePersisted } from '../../lib/state/depth';
import SpectroView, { DEFAULT_SPECTRO, type SpectroSettings } from './SpectroView';
import ClipPlayer, { ClipPlayerWaiting } from '../ClipPlayer';
import SpectroExplorer from './SpectroExplorer';

import { stampRoom } from '../../lib/engagement/progress';
import { onPosition, publishPosition } from '../../lib/state/transport';
import { stopAll } from '../../lib/state/audio';
import RoomOpening from '../waves/RoomOpening';

interface S { clip: string; channel: 'mid' | 'left' | 'right'; settings: SpectroSettings }

export default function FrequencyUniverse({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [depth] = useDepth();
  const [s, setS] = usePersisted<S>('frequency', { clip: 'piano-nocturne', channel: 'mid', settings: DEFAULT_SPECTRO });
  const [clips, setClips] = useState<Clip[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const [reveal, setReveal] = useState<string>();
  const earned = useRef(false);
  // The stamp needs the visitor to move the probe or tap the map while the clip is playing: they must hear what they pointed at.
  const record = (response: string) => {
    if (!playing.current) return;
    setReveal(response);
    if (earned.current) return;
    earned.current = true;
    stampRoom('exhibit.frequency');
  };
  const [precise, setPrecise] = useState(false);
  useEffect(() => { if (atLeast(depth, 'understand')) setPrecise(true); }, [depth]);

  useEffect(() => { loadManifest().then((m) => setClips(m.clips)).catch(() => setErr('E_INTERNAL')); }, []);
  const clip = clips.find((c) => c.id === s.clip);
  const load = useClipLoad(clip, 2);
  // Only the whole recording is drawn: a map of its first seconds would mislead.
  const audio = load.full;
  const playing = useRef(false);
  const [sounding, setSounding] = useState(false);
  // The first seconds can be heard before that; the whole recording takes over at the next Play.
  const latest = useMemo<DecodedAudio | null>(() => load.full ?? (load.prefix && { ...load.prefix, sourceId: 'prefix' }), [load.full, load.prefix]);
  const audible = useHeld(latest, sounding);
  const excerpt = audible?.sourceId === 'prefix' ? audible.frames / audible.sampleRate : null;
  useEffect(() => onPosition((_time, active) => setSounding(active)), []);
  useEffect(() => {
    setReveal(undefined);
    if (!audio) return;
    return onPosition((_time, active) => {
      playing.current = active;
      if (!active) return;
      setReveal((current) => current ?? t('engRoomsA.uReveal'));
    });
  }, [audio, locale]);
  const workspaceBytes = audio?.float.reduce((bytes, channel) => bytes + channel.byteLength, 0);
  const signal = useMemo(() => (audio ? analysisChannel(audio, s.channel) : null), [audio, s.channel]);
  const set = (patch: Partial<SpectroSettings>) => setS({ ...s, settings: { ...s.settings, ...patch } });

  return (
    <div class="fu">
      <RoomOpening locale={locale} question={t('engRoomsA.uQuestion')} correct="bright"
        options={[{ id: 'bright', label: t('engRoomsA.uBright') }, { id: 'high', label: t('engRoomsA.uHigh') }]}
        reveal={reveal} action={<>
          {clip && audible ? <ClipPlayer locale={locale} audio={audible} label={t(`samples.${clip.id}`)}
            loopSec={excerpt ? [0, excerpt] : null} />
            : <ClipPlayerWaiting locale={locale} seconds={clip && clip.source.frames / clip.source.sampleRate} />}
          <ClipLoadStatus locale={locale} load={load} waiting={audible !== latest} /></>}>
        <SpectroExplorer locale={locale} signal={signal} sampleRate={audio?.sampleRate ?? 48000} clipId={s.clip}
          log={s.settings.log} dbMin={s.settings.dbMin} dbMax={s.settings.dbMax}
          onExplore={(point) => record(t('engRoomsA.uProbe', { point }))} />
      </RoomOpening>
      <div class="fu__controls">
        <div class="field">
          <label for="fu-clip">{t('samples.choose')}</label>
          <select id="fu-clip" value={s.clip} onChange={(e) => {
            if (playing.current) stopAll();
            publishPosition(0, false);
            setCursor(null);
            setS({ ...s, clip: e.currentTarget.value });
          }}>
            <ClipOptions clips={clips} locale={locale} />
          </select>
        </div>
        <div class="field">
          <label for="fu-ch">{t('frequency.channel')}</label>
          <select id="fu-ch" value={s.channel} onChange={(e) => setS({ ...s, channel: (e.target as HTMLSelectElement).value as S['channel'] })}>
            {(['mid', 'left', 'right'] as const).map((c) => <option value={c}>{t(`frequency.channels.${c}`)}</option>)}
          </select>
        </div>
        <label class="fu__check"><input type="checkbox" checked={s.settings.log} onChange={(e) => set({ log: (e.target as HTMLInputElement).checked })} /> {t('spectro.logFreq')}</label>
        {atLeast(depth, 'understand') && (
          <>
            <div class="field">
              <label for="fu-n">{t('spectro.fftSize')}</label>
              <select id="fu-n" value={s.settings.fftSize} onChange={(e) => { const n = +(e.target as HTMLSelectElement).value; set({ fftSize: n, hop: Math.min(s.settings.hop, n / 2) }); }}>
                {[256, 512, 1024, 2048, 4096, 8192].map((n) => <option value={n}>{n}</option>)}
              </select>
            </div>
            <div class="field">
              <label for="fu-hop">{t('spectro.hop')}</label>
              <select id="fu-hop" value={s.settings.hop} onChange={(e) => set({ hop: +(e.target as HTMLSelectElement).value })}>
                {[128, 256, 512, 1024, 2048].filter((h) => h <= s.settings.fftSize).map((n) => <option value={n}>{n}</option>)}
              </select>
            </div>
          </>
        )}
        {atLeast(depth, 'investigate') && (
          <>
            <div class="field">
              <label for="fu-w">{t('spectro.windowName')}</label>
              <select id="fu-w" value={s.settings.window} onChange={(e) => set({ window: (e.target as HTMLSelectElement).value as WindowName })}>
                {(['hann', 'hamming', 'blackman', 'blackman-harris', 'rectangular', 'flattop'] as WindowName[]).map((w) => <option value={w}>{t(`fourier.windows.${w}`)}</option>)}
              </select>
            </div>
            <div class="field">
              <label for="fu-db">{t('spectro.range')}</label>
              <select id="fu-db" value={s.settings.dbMin} onChange={(e) => set({ dbMin: +(e.target as HTMLSelectElement).value })}>
                {[-80, -100, -120, -140, -160].map((n) => <option value={n}>{n} … 0 dBFS</option>)}
              </select>
            </div>
          </>
        )}
      </div>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
      <SampleCaveat clip={clip} locale={locale} />
      <details class="fu__precise" open={precise} onToggle={(e) => setPrecise((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>{t('sx.precise')}</summary>
        {/* Mounted only when opened: its GPU display path is not needed for the explorer above. */}
        {precise && <SpectroView locale={locale} signal={signal} sampleRate={audio?.sampleRate ?? 48000} settings={s.settings} workspaceBytes={workspaceBytes}
          title={clip ? t(`samples.${clip.id}`) : ''} cursor={cursor} onCursor={setCursor} showSlice linkTransport height={420} allow3d={false} />}
      </details>
      <p class="small fu__src">
        {clip && <>
          {t('spectro.computedFrom', { name: t(`samples.${clip.id}`), rate: formatRate(clip.variants.find((v) => v.id === 'flac')!.sampleRate, locale), channel: t(`frequency.channels.${s.channel}`) })}{' '}
          {!clip.kind && t('samples.credit')} <span class="evidence" data-e="measured">{t('common.measured')}</span>
        </>}
      </p>
      <ClipCredit clip={clip} locale={locale} />
      <div class="explain">
        <p>{t('frequency.explore')}</p>
        {atLeast(depth, 'understand') && <p>{t('frequency.understand')}</p>}
        {atLeast(depth, 'investigate') && <p>{t('frequency.investigate')}</p>}
        <p class="note">{t('frequency.hearingRange')}</p>
      </div>
    </div>
  );
}
