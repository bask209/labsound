import { LabSoundError } from '../../contracts';

export type Checkpoint = (fraction?: number) => Promise<void>;

export function checkCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new LabSoundError('E_CANCELLED');
}

export function createCheckpoint(signal: AbortSignal, progress: (fraction: number) => void): Checkpoint {
  return async (fraction) => {
    checkCancelled(signal);
    if (fraction !== undefined) progress(fraction);
    // A task boundary lets posted cancel messages and AbortSignal callbacks run.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    checkCancelled(signal);
  };
}
