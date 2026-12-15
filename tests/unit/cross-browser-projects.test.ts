import { expect, it } from 'vitest';
import config from '../../playwright.config';

it.each(['firefox-site', 'webkit-site'])('%s includes the cross-browser workflow fixtures', (name) => {
  const project = config.projects?.find((entry) => entry.name === name);
  const pattern = project?.testMatch;
  expect(pattern).toBeInstanceOf(RegExp);
  for (const fixture of ['a11y', 'lab-workspace', 'encode', 'gpu-diagnostic']) {
    expect(`tests/e2e/${fixture}.spec.ts`).toMatch(pattern as RegExp);
  }
});
