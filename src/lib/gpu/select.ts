import { GpuDevice, isSoftwareAdapter, supportsCompute } from './device';
import { AUTO_WORK, GpuCompute } from './index';
import { untilAborted } from './options';
import { compareSpeed, gpuTooSlow, parityPass, runParity, type ParityCompute, type ParityErrors, type SpeedCheck } from './parity';
import { browserGpu, type Device } from './webgpu';

export type DisplayPreference = 'auto' | 'cpu';
export type BackendReason = 'unprobed' | 'disabled' | 'small-workload' | 'unavailable' | 'software'
  | 'limits' | 'shader-failed' | 'timeout' | 'parity-failed' | 'slower' | 'verified' | 'device-lost' | 'job-fallback';
export interface AdapterSummary {
  kind: 'hardware' | 'software' | 'unknown';
  limitsMeetRequirements: boolean | null;
}
export interface BackendEvidence {
  backend: 'cpu' | 'gpu';
  reason: BackendReason;
  parity: ParityErrors | null;
  adapter: AdapterSummary | null;
  shaderExecuted: boolean;
  speed?: SpeedCheck;
}

type Compute = ParityCompute & Pick<GpuCompute, 'dispose' | 'fftRealBatch'>;
type OpenDevice = { adapter: AdapterSummary; reason: 'software' | 'unavailable' | 'limits' | 'shader-failed' }
  | { adapter: AdapterSummary; device: Device; compute: Compute };
type Session = Extract<OpenDevice, { device: Device }> & { loss: AbortController };

export function cpuEvidence(reason: BackendReason, base?: BackendEvidence): BackendEvidence {
  return { adapter: null, parity: null, shaderExecuted: false, ...base, backend: 'cpu', reason };
}

async function openDevice(signal: AbortSignal, describe: (summary: AdapterSummary) => void): Promise<OpenDevice> {
  const adapter = await browserGpu()?.requestAdapter();
  signal.throwIfAborted();
  if (!adapter) return { reason: 'unavailable', adapter: { kind: 'unknown', limitsMeetRequirements: null } };
  const software = isSoftwareAdapter(adapter);
  const summary: AdapterSummary = {
    kind: software ? 'software' : adapter.info || adapter.isFallbackAdapter === false ? 'hardware' : 'unknown',
    limitsMeetRequirements: adapter.limits ? supportsCompute(adapter.limits) : null,
  };
  describe(summary);
  if (software) return { reason: 'software', adapter: summary };
  if (summary.kind === 'unknown') return { reason: 'unavailable', adapter: summary };
  if (summary.limitsMeetRequirements === false) return { reason: 'limits', adapter: summary };
  const gpu = await GpuDevice.create(adapter, signal);
  if (!gpu) return { reason: 'shader-failed', adapter: summary };
  summary.limitsMeetRequirements = true;
  return { adapter: summary, device: gpu.device, compute: new GpuCompute(AUTO_WORK, async () => gpu) };
}

/** Owned by one worker. Each acquired device must pass parity before it can serve display jobs. */
export class GpuSelector {
  #session?: Session;
  #pending?: Promise<BackendEvidence>;
  #evidence = cpuEvidence('unprobed');
  #attempted = false;
  #retriedLoss = false;

  constructor(
    private readonly open = openDevice,
    private readonly probe = runParity,
    private readonly timeoutMs = 8000,
    private readonly diagnostic = false,
    private readonly speed: (compute: Compute, signal: AbortSignal) => Promise<SpeedCheck> = compareSpeed,
  ) {}

  static forDiagnostic(): GpuSelector {
    return new GpuSelector(openDevice, runParity, 8000, true);
  }

  get evidence(): BackendEvidence { return this.#evidence; }

  async select(preference: DisplayPreference, work: number, signal: AbortSignal): Promise<BackendEvidence> {
    signal.throwIfAborted();
    if (preference === 'cpu') return cpuEvidence('disabled', this.#evidence);
    if (work < AUTO_WORK) return cpuEvidence('small-workload', this.#evidence);
    if (this.#pending) return untilAborted(this.#pending, signal);
    if (this.#attempted && (this.#evidence.reason !== 'device-lost' || this.#retriedLoss)) return this.#evidence;
    if (this.#evidence.reason === 'device-lost') this.#retriedLoss = true;
    const pending = this.#check(signal);
    this.#pending = pending;
    try {
      return await pending;
    } finally {
      this.#pending = undefined;
    }
  }

  async #check(caller: AbortSignal): Promise<BackendEvidence> {
    const deadline = AbortSignal.timeout(this.timeoutMs);
    const signal = AbortSignal.any([caller, deadline]);
    const previous = this.#evidence;
    const attempted = this.#attempted;
    let observed = cpuEvidence('unprobed');
    let session: Session | undefined;
    try {
      const opened = await untilAborted(this.open(signal, (adapter) => {
        observed = { ...observed, adapter };
      }), signal);
      observed = { ...observed, adapter: opened.adapter };
      if ('reason' in opened) return this.#store(cpuEvidence(opened.reason, observed));
      const active = { ...opened, loss: new AbortController() };
      session = this.#session = active;
      void active.device.lost.then(() => {
        active.loss.abort();
        if (this.#session === active) {
          this.#session = undefined;
          this.#store(cpuEvidence('device-lost', this.#evidence));
        }
      });
      observed.shaderExecuted = true;
      const probeSignal = AbortSignal.any([signal, active.loss.signal]);
      const parity = await untilAborted(this.probe(active.compute, probeSignal), probeSignal);
      observed = { ...observed, parity };
      if (!parityPass(parity)) {
        if (!this.diagnostic) this.#release(active);
        return this.#store(cpuEvidence('parity-failed', observed));
      }
      // Some browsers wait about 100 ms for every GPU job; then the CPU draws the display sooner.
      const speed = await untilAborted(this.speed(active.compute, probeSignal), probeSignal);
      observed = { ...observed, speed };
      if (gpuTooSlow(speed)) {
        if (!this.diagnostic) this.#release(active);
        return this.#store(cpuEvidence('slower', observed));
      }
      return this.#store({ ...observed, backend: 'gpu', reason: 'verified' });
    } catch {
      if (session) this.#release(session);
      if (caller.aborted) {
        // A cancelled selection leaves the previous session verdict available for the next job.
        this.#evidence = previous;
        this.#attempted = attempted;
        if (previous.reason === 'device-lost') this.#retriedLoss = false;
        caller.throwIfAborted();
      }
      return this.#store(cpuEvidence(deadline.aborted ? 'timeout' : session?.loss.signal.aborted
        ? 'device-lost' : 'shader-failed', observed));
    }
  }

  #store(evidence: BackendEvidence): BackendEvidence {
    this.#attempted = true;
    return this.#evidence = evidence;
  }

  #release(session: Session): void {
    if (this.#session === session) this.#session = undefined;
    session.compute.dispose();
    session.device.destroy();
  }

  async withGpu<T>(signal: AbortSignal, work: (compute: Compute, signal: AbortSignal, device: Device) => Promise<T>): Promise<T | null> {
    signal.throwIfAborted();
    const active = this.#session;
    if (!active || (this.#evidence.backend !== 'gpu' && !this.diagnostic)) return null;
    const combined = AbortSignal.any([signal, active.loss.signal]);
    try {
      return await untilAborted(work(active.compute, combined, active.device), combined);
    } catch (error) {
      signal.throwIfAborted();
      if (active.loss.signal.aborted) return null;
      throw error;
    }
  }

  async simulateDeviceLoss(signal: AbortSignal): Promise<boolean> {
    const active = this.#session;
    if (!active) return false;
    active.device.destroy();
    await untilAborted(active.device.lost, signal);
    return this.#evidence.reason === 'device-lost';
  }

  dispose(): void {
    if (this.#session) this.#release(this.#session);
    this.#evidence = cpuEvidence('unprobed');
    this.#attempted = false;
    this.#retriedLoss = false;
  }
}
