import { LabSoundError } from '../contracts';
import { runAnalysis, resultTransfers } from '../lib/worker-client/operations';
import { ANALYSIS_VERSION, type AnalysisRequest, type ReplyBody } from '../lib/worker-client/protocol';

const scope = self as unknown as DedicatedWorkerGlobalScope;
let active: { id: number; controller: AbortController } | undefined;

scope.addEventListener('message', async ({ data }: MessageEvent<AnalysisRequest>) => {
  if (!data || !Number.isSafeInteger(data.id) || data.id < 1) return;
  const { id } = data;
  const send = (reply: ReplyBody, transfer: ArrayBuffer[] = []) => {
    scope.postMessage({ v: ANALYSIS_VERSION, id, ...reply }, transfer);
  };

  if (data.v !== ANALYSIS_VERSION) {
    send({ type: 'error', code: 'E_INTERNAL', params: { reason: 'protocol-version' } });
    return;
  }
  if (data.op === 'cancel') {
    if (active?.id === id) active.controller.abort();
    return;
  }
  if (active) {
    if (active.id !== id) send({ type: 'error', code: 'E_INTERNAL', params: { reason: 'worker-busy' } });
    return;
  }

  const controller = new AbortController();
  active = { id, controller };
  try {
    const result = await runAnalysis(data, controller.signal, fraction => send({ type: 'progress', fraction }), true);
    send({ type: 'result', result }, resultTransfers(result));
  } catch (cause) {
    const error = cause instanceof LabSoundError ? cause : new LabSoundError('E_INTERNAL');
    send({ type: 'error', code: error.code, params: error.params });
  } finally {
    active = undefined;
  }
});
