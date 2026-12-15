import type { Reporter, Suite } from '@playwright/test/reporter';

export default class SkipSummary implements Reporter {
  private suite?: Suite;

  onBegin(_config: unknown, suite: Suite) {
    this.suite = suite;
  }

  onEnd() {
    const counts = new Map<string, number>();
    for (const test of this.suite?.allTests() ?? []) {
      if (!test.results.length || test.outcome() !== 'skipped') continue;
      const project = test.parent.project()?.name ?? 'default';
      const reason = test.annotations.find(({ type }) => type === 'skip' || type === 'fixme')?.description ?? 'no reason recorded';
      const key = `${project} — ${reason}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    if (counts.size) {
      console.log('Browser skips by project and reason');
      for (const [key, count] of [...counts].sort()) console.log(`  ${count}  ${key}`);
    }
  }

  printsToStdio() { return true; }
}
