import { it } from 'vitest';
import { binomialTail, clopperPearson } from '../../src/lib/experiments/stats';
import cases from '../../fixtures/golden/stats.json';
import { closeArray } from './check';

it.each(cases)('$id SciPy tail relative=$tailRelTol, equal-tail interval abs=$ciAbsTol', f => {
  // Relative tolerance is essential: e.g. P(1000/1000) is still representable.
  const p = f.p === .5 ? undefined : f.p;
  closeArray([binomialTail(f.k, f.n, p) / f.tail], [1], f.tailRelTol);
  closeArray(clopperPearson(f.k, f.n, f.alpha === .05 ? undefined : f.alpha), f.ci, f.ciAbsTol);
});
