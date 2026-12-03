import type { ComponentType } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { PlaybackState } from '../../../../contracts';
import type { FileAudio } from '../../../../lib/audio/decode';
import { stft } from '../../../../lib/dsp/stft';
import type { PlaybackEngine } from '../../../../lib/playback/engine';
import { analysisChannel, loadManifest, loadVariant, type Clip } from '../../../../lib/state/library';
import { Plot } from './Plot';
import { devices, type Picker } from './picker';
import type { Surface } from './viewport-input';
import { Workspace } from './Workspace';
import type { Side } from './workspace';

export function Lab({ Splitter, Surface, Pick }: {
  Splitter: ComponentType<{ side: Side }>;
  Surface: Surface;
  Pick: Picker;
}) {
  const [clips, setClips] = useState<Clip[]>([]);
  const [clipId, setClipId] = useState('');
  const [variantId, setVariantId] = useState('flac');
  const [device, setDevice] = useState(devices[0].value);
  const [audio, setAudio] = useState<FileAudio | null>(null);
  const [error, setError] = useState('');
  const [transport, setTransport] = useState<PlaybackState | null>(null);
  const [starting, setStarting] = useState(false);
  const [underrunEvidence, setUnderrunEvidence] = useState<string>();
  const engine = useRef<PlaybackEngine | null>(null);
  const loadedAudio = useRef<FileAudio | null>(null);
  const playbackModule = useRef<Promise<typeof import('../../../../lib/playback/engine')> | null>(null);
  const clip = clips.find((item) => item.id === clipId);
  const variant = clip?.variants.find((item) => item.id === variantId);
  const samples = useMemo(() => clips.map((item) => ({ value: item.id, label: item.concept.en })), [clips]);
  const codecs = useMemo(() => clip?.variants.map((item) => ({
    value: item.id, label: item.id.toUpperCase().replaceAll('-', ' '),
  })) ?? [], [clip]);
  const signal = useMemo(() => audio && analysisChannel(audio, 'mid'), [audio]);
  const spectrum = useMemo(() => signal && audio ? stft(signal, audio.sampleRate, {
    fftSize: 2048, hopSize: 512, window: 'hann', scaling: 'amplitude', center: true, dbFloor: -200,
  }) : null, [signal, audio]);

  useLayoutEffect(() => {
    if (spectrum && !performance.getEntriesByName('labsound-uisdk-audio-ready').length) {
      performance.mark('labsound-uisdk-audio-ready');
    }
  }, [spectrum]);

  useEffect(() => {
    performance.mark('labsound-uisdk-hydrated');
    let mounted = true;
    loadManifest().then((manifest) => {
      if (!mounted) return;
      setClips(manifest.clips);
      setClipId(manifest.clips[0]?.id ?? '');
    }).catch((failure: Error) => mounted && setError(failure.message));
    playbackModule.current = import('../../../../lib/playback/engine');
    return () => {
      mounted = false;
      void engine.current?.dispose();
    };
  }, []);

  useEffect(() => {
    let current = true;
    setAudio(null);
    setError('');
    engine.current?.stop();
    if (clip && variant) loadVariant(clip, variant).then((decoded) => {
      if (current) setAudio(decoded);
    }).catch((failure: Error) => current && setError(failure.message));
    return () => { current = false; };
  }, [clip, variant]);

  function chooseClip(id: string) {
    setClipId(id);
    setVariantId('flac');
  }

  async function play() {
    if (!audio || starting) return;
    setStarting(true);
    setError('');
    try {
      if (engine.current && transport?.status === 'playing') {
        engine.current.pause();
        return;
      }
      if (engine.current && loadedAudio.current !== audio) {
        await engine.current.dispose();
        engine.current = null;
        loadedAudio.current = null;
      }
      if (!engine.current) {
        const { PlaybackEngine } = await playbackModule.current!;
        engine.current = await PlaybackEngine.create();
        engine.current.onState(setTransport);
      }
      if (loadedAudio.current !== audio) {
        await engine.current.load('library', audio);
        const sampleRate = engine.current.diagnostics().contextRate.value;
        if (sampleRate === null) throw new Error('Playback context rate is unavailable.');
        const end = Math.round(audio.frames * (sampleRate / audio.sampleRate));
        engine.current.setLoop({ start: 0, end, sampleRate });
        loadedAudio.current = audio;
      }
      await engine.current.play();
      setUnderrunEvidence(engine.current.diagnostics().underruns.evidence);
    } catch (failure) {
      setError(String(failure));
    } finally {
      setStarting(false);
    }
  }

  return <Workspace
    Splitter={Splitter}
    files={<ul class="file-list">{clips.map((item) => <li key={item.id}>
      <button type="button" aria-pressed={clipId === item.id} disabled={starting} onClick={() => chooseClip(item.id)}>
        {item.concept.en}
      </button>
    </li>)}</ul>}
    plot={<div data-audio-ready={Boolean(spectrum)}>
      <Plot Surface={Surface} spectrogram={spectrum} signal={signal} />
    </div>}
    inspector={<>
      {error && <p role="alert">{error}</p>}
      {clip && <div class="pickers">
        <Pick label="Library sample" options={samples} value={clipId} onChange={chooseClip} />
        <Pick label="Codec" options={codecs} value={variantId} onChange={setVariantId} />
      </div>}
      <Pick label="Playback device (mock)" options={devices} value={device} onChange={setDevice} />
      <p class="device-readout" data-device={device}>{devices.find((item) => item.value === device)?.label}</p>
      {audio && <p>{audio.sampleRate.toLocaleString('en')} Hz · {audio.channels} channels</p>}
      <button type="button" onClick={() => void play()} disabled={!audio || starting}>
        {transport?.status === 'playing' ? 'Pause library clip' : 'Play library clip'}
      </button>
      <p data-transport={transport?.status ?? 'idle'} data-frames={transport?.positionFrames}
        data-underruns={transport?.underruns} data-underrun-evidence={underrunEvidence}>
        {transport ? `Underruns: ${transport.underruns}` : 'Playback ready when audio loads.'}
      </p>
    </>}
  />;
}
