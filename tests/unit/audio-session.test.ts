import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it('asks Safari for the playback category before the first sound, and wakes an interrupted context', async () => {
  const session = { type: 'auto' }, seen: string[] = [], resume = vi.fn(async () => {});
  class Context extends EventTarget { state = 'interrupted'; resume = resume; constructor() { super(); seen.push(session.type); } }
  vi.stubGlobal('window', Object.assign(new EventTarget(), { AudioContext: Context })); vi.stubGlobal('document', new EventTarget()); vi.stubGlobal('AudioContext', Context); vi.stubGlobal('navigator', { audioSession: session });
  const { getAudioContext } = await import('../../src/lib/state/audio');
  await getAudioContext();
  expect(seen).toEqual(['playback']);
  expect(resume).toHaveBeenCalledOnce();
});
