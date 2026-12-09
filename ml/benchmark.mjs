import { writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { cpus } from 'node:os';

const [executablePath, output] = process.argv.slice(2);
if (!executablePath || !output) {
  throw new Error('Usage: node ml/benchmark.mjs /path/to/chrome-headless-shell docs/ml/browser-benchmark.json');
}
const bundle = await build({
  entryPoints: ['ml/benchmark-entry.ts'], bundle: true, format: 'iife', globalName: 'LabSoundBenchmark', write: false,
});
const browser = await chromium.launch({
  executablePath,
  args: ['--single-process', '--no-zygote', '--disable-gpu', '--renderer-process-limit=1', '--js-flags=--single-threaded'],
});
try {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const latency = await page.evaluate(() => LabSoundBenchmark.benchmark());
  const report = {
    browser: `Chromium ${browser.version()}`, cpu: cpus()[0].model,
    notes: 'Synthetic PCM in an offline about:blank page. Warm calls, one browser process. Estimator excludes feature extraction.',
    ...latency,
  };
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
}
