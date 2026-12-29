import {
  LabSoundError, type Datum, type DecodedAudio, type DeviceDiagnostic,
  type PlaybackState, type ProcessingRecord, type TimeRange,
} from '../../contracts';

export type PlaybackEvent =
  | { type: 'route-change'; source: 'devicechange' | 'sinkchange' }
  | { type: 'interrupted' }
  | { type: 'visibility-hidden' }
  | { type: 'error'; code: 'E_DECODE_FAILED' | 'E_NO_AUDIO_CONTEXT' }
  | { type: 'underrun'; frame: number; underruns: number }
  | { type: 'late'; frame: number; underruns: number; missedFrames: number };

type StateListener = (state: PlaybackState, event?: PlaybackEvent) => void;
type WorkletReport =
  | { type: 'stopped'; revision: number }
  | { type: 'state'; status: PlaybackState['status']; activeSlot: string | null; positionFrames: number; revision: number; rendered?: Record<string, number> }
  | Extract<PlaybackEvent, { type: 'underrun' | 'late' }>;

interface RoutedContext extends AudioContext {
  readonly sinkId: string | { type: string };
  setSinkId(sinkId: string): Promise<void>;
}

const unavailable = <T>(): Datum<T> => ({ value: null, evidence: 'unavailable' });
const reported = <T>(value: T): Datum<T> => ({ value, evidence: 'reported' });
const publicSlot = <T extends string | null>(slot: T) => slot === 'XA' || slot === 'XB' ? 'X' : slot;
type SourceScope = { released: boolean; engine?: PlaybackEngine; admit: (bytes: number) => void };
const sourceScopes = new WeakMap<DecodedAudio, SourceScope>();

function latency(value: number | undefined): Datum<number> {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? reported(value) : unavailable();
}

// Finite marker used by ABX to detect mute in the recorded conditions.
export const MUTED_PLAYBACK_DB = -120;

export class PlaybackEngine {
  private static shared: PlaybackEngine | undefined;
  private static readonly pcmReleaseListeners = new Set<() => void>();
  private readonly listeners = new Set<StateListener>();
  private readonly slots = new Map<string, { channels: number; frames: number; gainDb: number; records: ProcessingRecord[]; scope?: SourceScope; peak: number }>();
  private pendingPcm: { node: AudioWorkletNode; revision: number; bytes: number }[] = [];
  private readonly state: PlaybackState;
  private readonly devices = globalThis.navigator?.mediaDevices;
  private readonly document = globalThis.document;
  private destinationLayout?: Pick<AudioDestinationNode, 'channelCount' | 'channelInterpretation'>;
  private node: AudioWorkletNode | undefined;
  private loadQueue = Promise.resolve();
  private sinkLabel: { id: string; label: string } | undefined;
  private routeChanges = 0;
  private revision = 0;
  private playIntent = 0;
  private rampedStop?: { revision: number; done: Promise<void>; resolve: () => void };
  private waitingForPlay = false;
  private disposed = false;
  private muted = false;
  private levelDb = -18;
  /** Frames the current worklet node has rendered per private slot (monotonic; resets with a new node). */
  private rendered: Record<string, number> = {};

  private constructor(private readonly context: AudioContext, private readonly ownsContext = true) {
    this.state = {
      status: 'idle', mode: 'pure', activeSlot: null, positionFrames: 0,
      contextRate: context.sampleRate, loop: null, underruns: 0, volumeDb: -18,
    };
    context.addEventListener('statechange', this.onContextState);
    context.addEventListener('sinkchange', this.onSinkChange);
    this.devices?.addEventListener('devicechange', this.onDeviceChange);
    this.document?.addEventListener('visibilitychange', this.onVisibility);
    void this.refreshSinkLabel(0);
  }

  /** Call directly from a user gesture. Creating and loading the engine stays silent. */
  static async create(opts?: { sinkId?: string; context?: AudioContext }): Promise<PlaybackEngine> {
    if (globalThis.navigator?.userActivation?.hasBeenActive === false ||
        typeof AudioContext !== 'function' || typeof AudioWorkletNode !== 'function') {
      throw new LabSoundError('E_NO_AUDIO_CONTEXT');
    }
    if (opts?.sinkId !== undefined && !('setSinkId' in AudioContext.prototype)) {
      throw new LabSoundError('E_SINK_UNAVAILABLE');
    }
    // Prefer the app-wide shared AudioContext (spec 06: one shared context/output route).
    const shared = opts?.context;
    let context: AudioContext;
    try {
      context = shared ?? new AudioContext({ latencyHint: 'playback' });
    } catch {
      throw new LabSoundError('E_NO_AUDIO_CONTEXT');
    }
    try {
      if (opts?.sinkId !== undefined) {
        try {
          await (context as RoutedContext).setSinkId(opts.sinkId);
        } catch {
          throw new LabSoundError('E_SINK_UNAVAILABLE');
        }
      }
      const base = import.meta.env?.BASE_URL ?? '/';
      await context.audioWorklet.addModule(`${base.replace(/\/$/, '')}/worklets/transport-processor.js`);
      const engine = new PlaybackEngine(context, !shared);
      if (shared) PlaybackEngine.shared = engine;
      return engine;
    } catch (error) {
      if (!shared) await context.close().catch(() => {});
      if (error instanceof LabSoundError) throw error;
      throw new LabSoundError('E_NO_AUDIO_CONTEXT');
    }
  }

  /** Bind a player's loads to a single mount, even when a load is still queued at release. */
  static scopeSource(audio: DecodedAudio, admit: (bytes: number) => void) {
    const scoped = { ...audio };
    const scope: SourceScope = { released: false, admit };
    sourceScopes.set(scoped, scope);
    return { audio: scoped, release: () => {
      scope.released = true;
      return scope.engine?.releaseSource(scope) ?? false;
    } };
  }

  /** PCM transferred to the app's shared worklet, including changes awaiting acknowledgement. */
  static sharedPcmBytes(): number {
    const engine = PlaybackEngine.shared;
    if (!engine) return 0;
    let bytes = 0;
    for (const { channels, frames } of engine.slots.values()) bytes += channels * frames * 4;
    for (const pending of engine.pendingPcm) bytes += pending.bytes;
    return bytes;
  }

  static onSharedPcmRelease(listener: () => void): () => void {
    PlaybackEngine.pcmReleaseListeners.add(listener);
    return () => PlaybackEngine.pcmReleaseListeners.delete(listener);
  }

  load(slot: string, audio: DecodedAudio, gainDb = 0): Promise<void> {
    const task = this.loadQueue.then(() => this.prepareSlot(slot, audio, gainDb));
    this.loadQueue = task.catch(() => {});
    return task;
  }

  private async prepareSlot(slot: string, audio: DecodedAudio, gainDb: number): Promise<void> {
    this.ensureOpen();
    const scope = sourceScopes.get(audio);
    if (scope?.released) throw new LabSoundError('E_CANCELLED');
    const { channels, frames, sampleRate, float } = audio;
    if (!Number.isInteger(channels) || channels < 1 || channels > 32 ||
        // Mono/stereo play on any device: a mono output (or a browser reporting 0 for an unknown device, e.g. headless
        // WebKit) gets Web Audio's standard down-mix, and the device's count is shown in the Quality Center. Layouts
        // beyond stereo are routed discretely (connectNode), so they still need that many device channels.
        (channels > 2 && channels > this.context.destination.maxChannelCount) ||
        float.length !== channels || [...this.slots.values()].some((loaded) => loaded.channels !== channels)) {
      throw new LabSoundError('E_UNSUPPORTED_LAYOUT');
    }
    const gain = 10 ** (gainDb / 20);
    if (!slot || !Number.isSafeInteger(frames) || frames <= 0 ||
        !Number.isFinite(sampleRate) || sampleRate <= 0 || !Number.isFinite(gainDb) || !Number.isFinite(gain) ||
        float.some((channel) => channel.length !== frames)) {
      throw new LabSoundError('E_DECODE_FAILED');
    }
    const convert = sampleRate !== this.context.sampleRate;
    if (convert && !Number.isSafeInteger(sampleRate)) throw new LabSoundError('E_DECODE_FAILED');
    const outputFrames = Math.round(frames * (this.context.sampleRate / sampleRate));
    if (![outputFrames, channels * outputFrames * 4].every(Number.isSafeInteger) ||
        channels * outputFrames * 4 >= 2 ** 31) throw new LabSoundError('E_TOO_LARGE');
    const resample = convert ? (await import('../dsp/resample')).resample : undefined;
    if (this.rampedStop) await this.rampedStop.done; // never replace samples that are still fading out
    this.ensureOpen();
    if (scope?.released) throw new LabSoundError('E_CANCELLED');
    if (outputFrames < 1 || (this.state.loop && outputFrames < this.state.loop.end)) {
      throw new LabSoundError('E_DECODE_FAILED');
    }
    scope?.admit(channels * outputFrames * 4);
    const data = float.map((channel) => resample ? resample(channel, sampleRate, this.context.sampleRate) : channel.slice());
    if (data.some((channel) => channel.length !== outputFrames)) throw new LabSoundError('E_DECODE_FAILED');
    // Float files can hold samples far above full scale; remember the loudest sample this slot will play.
    let peak = 0;
    for (const channel of data) for (let i = 0; i < channel.length; i++) { const v = Math.abs(channel[i]); if (v > peak) peak = v; }
    peak *= gain;
    const records: ProcessingRecord[] = [];
    const mode = gainDb === 0 ? 'pure' : 'scientific';
    if (convert) records.push({
      kind: 'resample', method: 'labsound.resample.sinc@1', appliedTo: 'playback', mode,
      params: { slot: publicSlot(slot), fromRate: sampleRate, toRate: this.context.sampleRate },
    });
    if (gainDb !== 0) records.push({
      kind: 'gain', method: 'labsound.playback.constant-gain@1', appliedTo: 'playback', mode,
      params: { slot: publicSlot(slot), gainDb },
    });
    if (!this.node) this.connectNode(channels);
    this.node!.port.postMessage(
      { type: 'load', slot, channels: data, gain, revision: ++this.revision },
      data.map((channel) => channel.buffer),
    );
    this.retainPreviousPcm(slot);
    this.slots.set(slot, { channels, frames: outputFrames, gainDb, records, scope, peak });
    this.sendVolume();
    if (scope) scope.engine = this;
    this.state.mode = [...this.slots.values()].some((loaded) => loaded.gainDb !== 0) ? 'scientific' : 'pure';
    if (this.state.activeSlot === null) {
      this.state.activeSlot = slot;
      this.state.status = 'ready';
    }
    this.emit();
  }

  private retainPreviousPcm(slot: string): void {
    const previous = this.slots.get(slot);
    if (this.node && previous) this.pendingPcm.push({
      node: this.node, revision: this.revision, bytes: previous.channels * previous.frames * 4,
    });
  }

  private releaseSource(scope: SourceScope): boolean {
    const owned = [...this.slots].filter(([, slot]) => slot.scope === scope);
    if (!owned.length || !this.node) return false;
    const active = owned.some(([slot]) => slot === this.state.activeSlot);
    this.stop();
    this.setLoop(null);
    for (const [slot] of owned) {
      // The worklet replaces the slot's backing arrays on load. A stopped slot needs no samples.
      this.send('load', { slot, channels: [new Float32Array(0)], gain: 0 });
      this.retainPreviousPcm(slot);
      this.slots.delete(slot);
    }
    this.sendVolume();
    this.state.mode = [...this.slots.values()].some((slot) => slot.gainDb !== 0) ? 'scientific' : 'pure';
    if (!this.slots.size) {
      // Retire the node after acknowledgement so a subsequent clip can use a new output layout.
      this.node = undefined;
      this.restoreDestinationLayout();
      this.state.activeSlot = null;
      this.state.status = 'idle';
    } else if (active) {
      this.state.activeSlot = this.slots.keys().next().value!;
      this.switchTo(this.state.activeSlot);
    }
    this.emit();
    return true;
  }

  async play(valid = () => true): Promise<void> {
    this.ensureOpen();
    if (!valid() || !this.node || !this.slots.size || this.document?.hidden) return;
    const intent = ++this.playIntent;
    if (this.rampedStop) await this.rampedStop.done;
    if (!valid() || intent !== this.playIntent) return;
    if (this.context.state !== 'running') {
      this.waitingForPlay = true;
      try {
        await this.context.resume();
      } catch {
        if (!this.disposed && intent === this.playIntent) this.emit({ type: 'error', code: 'E_NO_AUDIO_CONTEXT' });
        return;
      } finally {
        if (intent === this.playIntent) this.waitingForPlay = false;
      }
    }
    if (!valid() || this.disposed || intent !== this.playIntent || this.context.state !== 'running' || this.document?.hidden) return;
    this.send('play');
    this.state.status = 'playing';
    this.emit();
  }

  pause(): void {
    if (this.disposed || !this.node) return;
    this.cancelPlay();
    this.send('pause');
    this.state.status = 'paused';
    this.emit();
  }

  stop(): void {
    if (this.disposed || !this.node) return;
    this.cancelPlay();
    this.send('stop');
    this.finishRampedStop();
    this.state.positionFrames = 0;
    this.state.status = 'paused';
    this.emit();
  }

  /** Rewind only after the audio thread has finished fading out. */
  stopRamped(): Promise<void> {
    this.cancelPlay();
    if (this.rampedStop) return this.rampedStop.done;
    if (this.disposed || !this.node || this.context.state !== 'running' || this.document?.hidden) {
      this.stop();
      return Promise.resolve();
    }
    const revision = this.revision + 1;
    let resolve!: () => void;
    const done = new Promise<void>((finish) => { resolve = finish; });
    this.rampedStop = { revision, done, resolve };
    this.send('stop-ramped');
    // An output that stopped rendering never acknowledges; loads and plays must not wait for it.
    const stalled = setTimeout(() => { if (this.rampedStop?.revision === revision) this.stop(); }, 500);
    void done.then(() => clearTimeout(stalled));
    return done;
  }

  private finishRampedStop(): void {
    const pending = this.rampedStop;
    this.rampedStop = undefined;
    pending?.resolve();
  }

  pauseImmediately(): void { this.interrupt(); }

  seek(frame: number): void {
    this.ensureOpen();
    if (!Number.isSafeInteger(frame) || frame < 0) throw new LabSoundError('E_DECODE_FAILED');
    const loaded = this.state.activeSlot === null ? undefined : this.slots.get(this.state.activeSlot);
    const end = this.state.loop ? this.state.loop.end - 1 : loaded?.frames ?? 0;
    const position = Math.max(this.state.loop?.start ?? 0, Math.min(frame, end));
    this.send('seek', { frame: position });
    if (this.state.status !== 'playing') this.state.positionFrames = position;
    this.emit();
  }

  private smoothLoop = false;

  setLoop(range: TimeRange | null, mode: 'exact' | 'click-reduced' = 'exact'): void {
    this.ensureOpen();
    if (range && (range.sampleRate !== this.context.sampleRate || !Number.isSafeInteger(range.start) ||
        !Number.isSafeInteger(range.end) || range.start < 0 || range.end <= range.start ||
        [...this.slots.values()].some((loaded) => range.end > loaded.frames))) {
      throw new LabSoundError('E_DECODE_FAILED');
    }
    this.state.loop = range && { ...range };
    this.smoothLoop = range !== null && mode === 'click-reduced';
    this.send('loop', { range: this.state.loop, ...(this.smoothLoop && { smooth: true }) });
    this.emit();
  }

  switchTo(slot: string): void {
    this.ensureOpen();
    if (!this.slots.has(slot)) throw new LabSoundError('E_DECODE_FAILED');
    this.send('switch', { slot });
  }

  /**
   * Output gain = the user's volume, lowered further if any loaded slot would otherwise exceed full scale
   * (Astra 6.3 audit N2). The protection applies to every slot equally, so comparisons keep their relative levels,
   * and it is reported in the state so the interface can say so.
   */
  private sendVolume(force = false, ramp = false): void {
    const volume = 10 ** (this.levelDb / 20);
    let loudest = 0;
    for (const loaded of this.slots.values()) loudest = Math.max(loudest, loaded.peak);
    const protection = loudest * volume > 1 ? 1 / (loudest * volume) : 1;
    this.state.protectionDb = protection < 1 ? 20 * Math.log10(protection) : 0;
    const gain = this.muted ? 0 : volume * protection;
    if (!force && gain === this.sentGain) return;
    this.sentGain = gain;
    this.send('volume', { gain, ...(ramp && { ramp }) });
  }
  private sentGain: number | undefined;

  /** The digital level (dB), or the finite mute marker for ABX. */
  get volumeDb(): number { return this.state.volumeDb; }

  setVolumeDb(db: number, muted = this.muted): void {
    this.ensureOpen();
    if (Number.isNaN(db)) throw new LabSoundError('E_DECODE_FAILED');
    const unmuting = this.muted && !muted;
    this.muted = muted;
    this.levelDb = Math.min(0, db);
    this.state.volumeDb = muted ? MUTED_PLAYBACK_DB : this.levelDb;
    this.sendVolume(true, unmuting);
    this.emit();
  }

  diagnostics(): DeviceDiagnostic {
    const context = this.context;
    const sink = (context as Partial<RoutedContext>).sinkId;
    return {
      secureContext: globalThis.isSecureContext === true,
      requestedRate: unavailable(), contextRate: reported(context.sampleRate),
      baseLatency: latency(context.baseLatency), outputLatency: latency(context.outputLatency),
      sinkSelectionSupported: typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype,
      sinkId: typeof sink === 'string' ? reported(sink) : unavailable(),
      sinkLabel: this.sinkLabel && this.sinkLabel.id === sink ? reported(this.sinkLabel.label) : unavailable(),
      outputChannels: reported(context.destination.channelCount),
      appProcessing: [...this.slots.values()].flatMap(({ records }) => records.map((record) => ({
        ...record, params: { ...record.params },
      }))),
      underruns: this.node ? { value: this.state.underruns, evidence: 'measured' } : unavailable(),
      routeChanges: this.routeChanges, bitPerfect: unavailable(), crossOriginIsolated: globalThis.crossOriginIsolated === true,
      webgpu: globalThis.navigator ? reported('gpu' in globalThis.navigator) : unavailable(),
    };
  }

  onState(cb: StateListener): () => void {
    this.listeners.add(cb);
    cb(this.snapshot());
    return () => { this.listeners.delete(cb); };
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.context.removeEventListener('statechange', this.onContextState);
    this.context.removeEventListener('sinkchange', this.onSinkChange);
    this.devices?.removeEventListener('devicechange', this.onDeviceChange);
    this.document?.removeEventListener('visibilitychange', this.onVisibility);
    const nodes = new Set(this.pendingPcm.map(({ node }) => node));
    if (this.node) nodes.add(this.node);
    for (const node of nodes) {
      node.disconnect();
      node.port.close();
    }
    this.node = undefined;
    this.restoreDestinationLayout();
    this.pendingPcm = [];
    this.listeners.clear();
    this.slots.clear();
    if (PlaybackEngine.shared === this) PlaybackEngine.shared = undefined;
    if (this.ownsContext && this.context.state !== 'closed') await this.context.close();
  }

  private connectNode(channels: number): void {
    const context = this.context;
    const node = new AudioWorkletNode(context, 'labsound-transport', {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [channels], channelInterpretation: 'discrete',
    });
    if (channels > 2) {
      const { channelCount, channelInterpretation } = context.destination;
      this.destinationLayout = { channelCount, channelInterpretation };
      context.destination.channelCount = channels;
      context.destination.channelInterpretation = 'discrete';
    }
    node.port.onmessage = ({ data }: MessageEvent<WorkletReport>) => {
      if (this.disposed) return;
      if (data.type === 'state' && this.pendingPcm.length) {
        const pendingCount = this.pendingPcm.length;
        this.pendingPcm = this.pendingPcm.filter((pending) => pending.node !== node || pending.revision > data.revision);
        if (this === PlaybackEngine.shared && this.pendingPcm.length < pendingCount) {
          for (const listener of PlaybackEngine.pcmReleaseListeners) listener();
        }
        if (node !== this.node && !this.pendingPcm.some((pending) => pending.node === node)) {
          node.disconnect();
          node.port.close();
        }
      }
      if (node !== this.node) return;
      if (data.type === 'stopped') {
        if (this.rampedStop?.revision === data.revision) {
          this.finishRampedStop();
          this.state.positionFrames = 0;
          this.state.status = 'paused';
          this.emit();
        }
        return;
      }
      // Rendered-frame counters are monotonic, so even a report for an older revision carries true values.
      if (data.type === 'state' && data.rendered) this.rendered = { ...data.rendered };
      if (data.type !== 'state') {
        this.state.underruns = data.underruns;
        this.emit(data);
      } else if (data.revision === this.revision) {
        this.state.status = data.status;
        this.state.activeSlot = data.activeSlot;
        this.state.positionFrames = data.positionFrames;
        this.emit();
      }
    };
    node.onprocessorerror = () => {
      if (this.disposed || node !== this.node) return;
      this.finishRampedStop();
      this.state.status = 'error';
      this.emit({ type: 'error', code: 'E_DECODE_FAILED' });
    };
    node.connect(context.destination);
    this.node = node;
    this.rendered = {};
    this.sendVolume(true);
    if (this.state.loop) this.send('loop', { range: this.state.loop, ...(this.smoothLoop && { smooth: true }) });
  }

  private restoreDestinationLayout(): void {
    if (!this.destinationLayout) return;
    const { channelCount, channelInterpretation } = this.destinationLayout;
    this.destinationLayout = undefined;
    if (this.context.state === 'closed') return;
    const destination = this.context.destination;
    const max = destination.maxChannelCount;
    destination.channelCount = max > 0 ? Math.min(channelCount, max) : channelCount;
    destination.channelInterpretation = channelInterpretation;
  }

  private send(type: string, params: object = {}): void {
    this.revision++;
    this.node?.port.postMessage({ type, ...params, revision: this.revision });
  }

  private ensureOpen(): void {
    if (this.disposed) throw new LabSoundError('E_NO_AUDIO_CONTEXT');
  }

  private snapshot(): PlaybackState {
    // Blinding: both private X slots are summed into one public 'X' counter.
    const renderedFrames: Record<string, number> = {};
    for (const [slot, frames] of Object.entries(this.rendered)) {
      const key = publicSlot(slot);
      renderedFrames[key] = (renderedFrames[key] ?? 0) + frames;
    }
    return { ...this.state, activeSlot: publicSlot(this.state.activeSlot), loop: this.state.loop && { ...this.state.loop }, renderedFrames };
  }

  private emit(event?: PlaybackEvent): void {
    for (const listener of this.listeners) listener(this.snapshot(), event);
  }

  private cancelPlay(): void {
    this.playIntent++;
    this.waitingForPlay = false;
  }

  private interrupt(event?: PlaybackEvent): void {
    this.cancelPlay();
    this.send('interrupt');
    this.finishRampedStop();
    if (this.node && this.state.status !== 'error') this.state.status = 'paused';
    this.emit(event);
  }

  private readonly onContextState = () => {
    if (String(this.context.state) === 'interrupted' ||
        (this.context.state === 'suspended' && !this.waitingForPlay && (this.state.status === 'playing' || this.rampedStop))) {
      this.interrupt({ type: 'interrupted' });
    }
  };

  private readonly onVisibility = () => {
    if (this.document?.hidden) this.interrupt({ type: 'visibility-hidden' });
  };

  private async refreshSinkLabel(route: number): Promise<void> {
    const id = (this.context as Partial<RoutedContext>).sinkId;
    this.sinkLabel = undefined;
    if (typeof id !== 'string' || !this.devices?.enumerateDevices) return;
    try {
      const devices = await this.devices.enumerateDevices();
      if (this.disposed || route !== this.routeChanges) return;
      const device = devices.find((item) => item.kind === 'audiooutput' && item.deviceId === (id || 'default'));
      if (device?.label) {
        this.sinkLabel = { id, label: device.label };
        this.emit();
      }
    } catch {
      // Enumeration can be blocked by browser policy.
    }
  }

  private readonly onDeviceChange = () => {
    void this.refreshSinkLabel(++this.routeChanges);
    this.interrupt({ type: 'route-change', source: 'devicechange' });
  };

  private readonly onSinkChange = () => {
    void this.refreshSinkLabel(++this.routeChanges);
    this.interrupt({ type: 'route-change', source: 'sinkchange' });
  };
}
