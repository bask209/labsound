// Minimal static server mirroring Cloudflare Workers Static Assets behaviour for
// local tests: "/x" -> "/x.html", 404 -> /404.html with status 404, and rules from
// dist/_headers applied (path patterns with trailing *). Usage: node scripts/serve.mjs [port]
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';

const root = 'dist', port = Number(process.argv[2] ?? 47831);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.flac': 'audio/flac', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.opus': 'audio/ogg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.txt': 'text/plain' };
const rules = [];
if (existsSync(join(root, '_headers'))) {
  let cur = null;
  for (const line of readFileSync(join(root, '_headers'), 'utf8').split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) { cur = { re: new RegExp('^' + line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'), headers: [] }; rules.push(cur); }
    else if (cur && /^\s*!/.test(line)) cur.headers.push([line.trim().slice(1).trim(), null]); // Cloudflare "! Name": detach a header set by an earlier rule
    else if (cur) { const i = line.indexOf(':'); cur.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]); }
  }
}
createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  const candidates = p.endsWith('/') ? [p + 'index.html'] : [p, p + '.html'];
  let file = candidates.map((c) => join(root, c)).find((f) => existsSync(f) && statSync(f).isFile());
  let status = 200;
  if (!file) { file = join(root, '404.html'); status = 404; }
  // Cloudflare merges values of the same header from several matching rules; "! Name" removes it first.
  for (const r of rules) if (r.re.test(url.pathname)) for (const [k, v] of r.headers) {
    if (v === null) { res.removeHeader(k); continue; }
    const prev = res.getHeader(k); res.setHeader(k, prev ? `${prev}, ${v}` : v);
  }
  res.writeHead(status, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
}).listen(port, '127.0.0.1', () => console.log(`serving ${root} on http://127.0.0.1:${port}`));
