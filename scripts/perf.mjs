// Constrained-device measurement: Chromium, 390px, 4x CPU throttle, Fast-3G-like network (CDP). Cold cache per route.
import { chromium } from '@playwright/test';
const base = process.argv[2] || 'http://127.0.0.1:47841';
const routes = ['/en', '/es/museo/ondas', '/en/museum/fourier', '/en/museum/frequency', '/es/museo/con-perdida', '/en/challenges/abx', '/en/lab', '/es/guias/flac-vs-mp3'];
const b = await chromium.launch();
console.log('route | LCP ms | CLS | long tasks ms | JS KiB (transfer) | total KiB');
for (const r of routes) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage(); const cdp = await ctx.newCDPSession(p);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await p.addInitScript(() => {
    (window).__lcp = 0; (window).__cls = 0; (window).__lt = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) (window).__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) (window).__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) (window).__lt += Math.max(0, e.duration - 50); }).observe({ type: 'longtask', buffered: true });
  });
  let js = 0, tot = 0;
  cdp.on('Network.loadingFinished', (e) => { tot += e.encodedDataLength; });
  cdp.on('Network.responseReceived', (e) => { if (/javascript/.test(e.response.mimeType)) js += e.response.encodedDataLength || 0; });
  const jsReq = new Map(); cdp.on('Network.responseReceived', (e) => { if (/javascript/.test(e.response.mimeType)) jsReq.set(e.requestId, 1); });
  let jsBytes = 0; cdp.on('Network.loadingFinished', (e) => { if (jsReq.has(e.requestId)) jsBytes += e.encodedDataLength; });
  await p.goto(base + r, { waitUntil: 'networkidle', timeout: 120000 });
  await p.waitForTimeout(1500);
  const m = await p.evaluate(() => [(window).__lcp, (window).__cls, (window).__lt]);
  console.log(`${r} | ${Math.round(m[0])} | ${m[1].toFixed(3)} | ${Math.round(m[2])} | ${Math.round(jsBytes / 1024)} | ${Math.round(tot / 1024)}`);
  await ctx.close();
}
await b.close();
