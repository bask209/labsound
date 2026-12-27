import { expect, it } from 'vitest';
import { claim, playbackIntent } from '../../src/lib/state/session';
import { stopAll } from '../../src/lib/state/audio';

it('expires waiting playback when another owner takes over, even after reclaiming', () => {
  claim('lab');
  const valid = playbackIntent('lab');
  expect(valid()).toBe(true);
  claim('abx');
  claim('lab');
  expect(valid()).toBe(false);
});

it('expires waiting playback on Stop All without requiring registered sound', () => {
  claim('abx');
  const valid = playbackIntent('abx');
  stopAll();
  expect(valid()).toBe(false);
  expect(playbackIntent('abx')()).toBe(true);
});
