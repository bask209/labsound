import { it } from 'vitest';
import type { WindowName } from '../../src/contracts';
import { makeWindow, coherentGain, enbwBins } from '../../src/lib/dsp/window';
import cases from '../../fixtures/golden/windows.json';
import { closeArray } from './check';

it.each(cases)('$id SciPy samples, coherent gain and ENBW abs=$absTol', f => {
  const name = f.name as WindowName;
  const w = makeWindow(name, f.n, f.periodic);
  closeArray(w, f.samples, f.absTol);
  if (f.periodic) closeArray(makeWindow(name, f.n), f.samples, f.absTol);
  closeArray([coherentGain(w), enbwBins(w)], [f.cg, f.enbw], f.absTol);
});
