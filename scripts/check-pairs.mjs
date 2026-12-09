// For every built-in clip × lossy variant, run the real browser pipeline (Lab workflow A) and report alignment status.
import { chromium, firefox, webkit } from '@playwright/test';
const base = process.argv[2] || 'http://127.0.0.1:47841';
const B = { chromium, firefox, webkit }[process.argv[3] || 'chromium'];
const b = await B.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
await p.goto(base + '/en/lab'); await p.locator('.wf--examples').click();
const clips = await p.locator('#ex-clip option').evaluateAll((os) => os.map((o) => o.value));
const variants = ['mp3-128', 'mp3-v2', 'mp3-320', 'aac-128', 'opus-64', 'opus-128', 'vorbis-q3'];
const rows = [];
for (const c of clips) for (const v of variants) {
  await p.selectOption('#ex-clip', c); await p.selectOption('#ex-a', 'flac'); await p.selectOption('#ex-b', v);
  await p.locator('.lab__ex .btn--solid').click();
  try { await p.waitForFunction(() => /provenance|uncertain|incompatible|verified/.test(document.querySelector('.lab__compare')?.textContent || ''), null, { timeout: 30000 }); } catch { rows.push(`${c} ${v} TIMEOUT`); continue; }
  const txt = await p.locator('.lab__compare .readouts').innerText();
  rows.push(`${c.padEnd(22)} ${v.padEnd(10)} ${txt.replace(/\n/g, ' | ')}`);
}
console.log(rows.join('\n')); await b.close();
