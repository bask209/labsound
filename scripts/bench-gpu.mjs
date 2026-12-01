// Run with node scripts/bench-gpu.mjs. Outputs local timings in milliseconds.
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';

export const gpuOrigin = 'http://localhost:49762';
export const gpuLaunchArgs = process.env.LABSOUND_GPU_HARDWARE === '1' ? [] : [
  '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--renderer-process-limit=1',
];

export async function gpuAssets() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const bundle = async (entry) => (await build({
    stdin: { contents: entry, resolveDir: root }, bundle: true, format: 'esm', platform: 'browser', write: false,
  })).outputFiles[0].text;
  const [api, worker] = await Promise.all([
    bundle(`export * from './src/lib/gpu/index.ts';
      export { GpuWorker } from './src/lib/gpu/worker.ts';
      export { kernels } from './src/lib/gpu/shaders.ts';
      export { fftReal as cpuFftReal } from './src/lib/dsp/fft.ts';
      export { stft as cpuStft } from './src/lib/dsp/stft.ts';
      export { estimateLag as cpuEstimateLag } from './src/lib/alignment/xcorr.ts';`),
    bundle("import './src/workers/gpu.worker.ts';"),
  ]);
  return new Map([['/gpu-api.js', api], ['/workers/gpu.worker.ts', worker]]);
}

/** @param {import('@playwright/test').BrowserContext} context @param {Map<string, string>} assets */
export async function routeGpuAssets(context, assets) {
  await context.route(`${gpuOrigin}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"></html>' });
    const body = assets.get(path);
    return body === undefined
      ? route.fulfill({ status: 404 })
      : route.fulfill({ contentType: 'text/javascript', body });
  });
}

async function bench() {
  const browser = await chromium.launch({ args: gpuLaunchArgs });
  try {
    const context = await browser.newContext();
    await routeGpuAssets(context, await gpuAssets());
    const page = await context.newPage();
    await page.goto(gpuOrigin);
    const result = await page.evaluate(async () => {
      const { GpuWorker } = await import('/gpu-api.js');
      let state = 42;
      const noise = (n) => Float32Array.from({ length: n }, () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 2147483648 - 1;
      });
      const n = 1024;
      const fft = [8, 64, 256, 512].map((batches) => {
        const x = noise(batches * n);
        return { name: 'fft', size: `${n}×${batches}`, work: x.length * Math.log2(n),
          run: (worker, opts) => worker.fftRealBatch(x, n, opts) };
      });
      const stft = [8, 64, 256, 512].map((frames) => {
        const hopSize = 256;
        const x = noise(n + (frames - 1) * hopSize);
        const config = { fftSize: n, hopSize, window: 'hann', scaling: 'psd', center: false, dbFloor: -180 };
        return { name: 'stft', size: `${n}×${frames}`, work: frames * n * Math.log2(n),
          run: (worker, opts) => worker.stft(x, 48000, config, opts) };
      });
      const correlation = [4096, 8192, 48000].map((length) => {
        const ref = noise(length);
        const cand = new Float32Array(length);
        cand.set(ref.subarray(0, length - 31), 31);
        const single = 2 ** Math.ceil(Math.log2(length + 96));
        const block = Math.floor((16384 - 2 * 96 + 1) / 2);
        const work = single <= 16384 ? 2 * single * Math.log2(single) : 2 * Math.ceil(length / block) * 16384 * 14;
        return { name: 'lag', size: `${length} (±96)`, work,
          run: (worker, opts) => worker.estimateLag(ref, cand, 48000, { ...opts, maxLagSamples: 96 }) };
      });
      const jobs = [...fft, ...stft, ...correlation];
      const probe = new GpuWorker();
      const available = await probe.gpuAvailable();
      probe.dispose();
      const rows = [];
      for (const { name, size, work, run } of jobs) {
        for (const backend of available ? ['cpu', 'gpu'] : ['cpu']) {
          const worker = new GpuWorker();
          try {
            const timings = [];
            for (let iteration = 0; iteration < 4; iteration++) {
              const begin = performance.now();
              let metrics;
              await run(worker, { backend, onMetrics: (value) => { metrics = value; } });
              timings.push({ ...metrics, wall: performance.now() - begin });
            }
            const warm = timings.slice(1).sort((a, b) => a.wall - b.wall)[1];
            const production = [];
            for (let i = 0; i < 3; i++) {
              const begin = performance.now();
              await run(worker, { backend });
              production.push(performance.now() - begin);
            }
            const productionMs = production.sort((a, b) => a - b)[1];
            rows.push({ name, size, work, requested: backend, cold: timings[0], warm, productionMs });
          } finally {
            worker.dispose();
          }
        }
      }
      return { available, rows };
    });

    const { available, rows } = result;
    const adapter = rows.find((row) => row.requested === 'gpu')?.cold;
    if (!available) console.log('No WebGPU adapter/device completed the compute probe. GPU timings skipped.');
    else if (adapter?.softwareAdapter || process.env.LABSOUND_GPU_HARDWARE !== '1') {
      console.log(`Software adapter (${adapter?.adapter ?? 'unidentified'}). NOT representative of real GPUs.`);
    } else console.log(`Adapter: ${adapter?.adapter ?? 'unidentified'}.`);

    const ms = (value) => Number(value.toFixed(2));
    const phases = ['init', 'compile', 'alloc', 'upload', 'compute', 'readback', 'cleanup', 'cpu'];
    console.table(rows.flatMap(({ name, size, work, requested, cold, warm, productionMs }) =>
      [['cold', cold], ['warm median', warm]].map(([state, run]) => ({
        name, size, work, requested, state, used: run.backend, total: ms(run.wall),
        production: state === 'warm median' ? ms(productionMs) : undefined,
        ...Object.fromEntries(phases.map((phase) => [phase, ms(run[phase])])),
        other: ms(run.wall - phases.reduce((sum, phase) => sum + run[phase], 0)),
        ...(run.fallback ? { fallback: run.fallback } : {}),
      })),
    ));

    if (available) for (const name of ['fft', 'stft', 'lag']) {
      const points = rows.filter((row) => row.name === name && row.requested === 'cpu');
      const crossover = points.findIndex((_, i) => points.slice(i).every((cpu) => {
        const gpu = rows.find((row) => row.name === name && row.work === cpu.work && row.requested === 'gpu');
        return gpu?.warm.backend === 'gpu' && gpu.productionMs <= 0.9 * cpu.productionMs;
      }));
      console.log(`${name} threshold: ${crossover < 0 ? 'none in measured range' : points[crossover].work + ' work units'}`);
    }
    if (available && rows.some((row) => row.requested === 'gpu' && row.warm.backend !== 'gpu')) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await bench();
