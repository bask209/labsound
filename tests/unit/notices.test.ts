import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkNotices } from '../../scripts/notices/check.mjs';
import { emittedInventory } from '../../scripts/notices/inventory.mjs';
import { renderNotices } from '../../scripts/notices/notices.mjs';

type Record = { file: string; hash: string; isChunk: boolean; ids: string[] };

const checkedInPreamble = readFileSync(new URL('../../THIRD_PARTY_NOTICES.md', import.meta.url), 'utf8')
  .split('\n\n').slice(0, 4).join('\n\n') + '\n';

describe('shipped notice provenance', () => {
  let rootDirectory: string;
  let distDirectory: string;
  let graph: Record[];

  function write(file: string, content: string) {
    const path = join(rootDirectory, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }

  function record(file: string, content: string, isChunk: boolean, ids: string[]) {
    graph.push({ file, hash: createHash('sha256').update(content).digest('hex'), isChunk, ids });
  }

  const options = () => ({ rootDirectory, distDirectory, graph });

  beforeEach(() => {
    rootDirectory = mkdtempSync(join(tmpdir(), 'labsound-notices-'));
    distDirectory = join(rootDirectory, 'dist');
    graph = [];
    const worker = 'self.onmessage = () => {};';
    write('src/encoder.worker.js', worker);
    write('dist/_assets/encoder.worker.js', worker);
    record('_assets/encoder.worker.js', worker, true, ['src/encoder.worker.js']);
  });

  afterEach(() => rmSync(rootDirectory, { recursive: true, force: true }));

  it('rejects the correct worker path and hash with an empty module list', () => {
    graph[0].ids = [];
    expect(() => emittedInventory(options())).toThrow('Missing module IDs for executable chunk _assets/encoder.worker.js');
  });

  it('resolves virtual package provenance from a shared parent installation', () => {
    write('node_modules/vite/package.json', JSON.stringify({ name: 'vite', version: '1.2.3', license: 'MIT' }));
    graph[0].ids = ['\0vite/modulepreload-polyfill.js'];
    const result = emittedInventory({ ...options(), rootDirectory: join(rootDirectory, 'checkout') });
    expect(result.packages).toEqual([
      { name: 'vite', version: '1.2.3', license: 'MIT', dir: join(rootDirectory, 'node_modules', 'vite') },
    ]);
  });

  it.each(['page.css', 'font.woff2', 'encoder.wasm'])('rejects a traced asset %s with empty source IDs', (asset) => {
    const file = `_assets/${asset}`;
    write(`dist/${file}`, 'synthetic asset');
    record(file, 'synthetic asset', false, []);
    expect(() => emittedInventory(options())).toThrow(`Missing source IDs for emitted asset ${file}`);
  });

  it('requires a virtual stylesheet page to resolve to a source file', () => {
    const id = 'virtual:astro:page:src/pages/demo@_@astro';
    const file = '_assets/demo.css';
    write(`dist/${file}`, 'p{color:blue}');
    record(file, 'p{color:blue}', false, [id]);
    expect(() => emittedInventory(options())).toThrow(`Unknown source ${id} for emitted asset ${file}`);
    write('src/pages/demo.astro', '<style>p { color: blue }</style>');
    expect(emittedInventory(options()).chunks).toBe(1);
  });

  it.each([
    ['classic', '<script>globalThis.extra = 1</script>'],
    ['text/plain', '<SCRIPT type="text/plain" data-label="a > b">unreviewed data</SCRIPT>'],
  ])('rejects an extra %s inline script body', (kind, script) => {
    write('dist/index.html', '<!-- <script>comment</script> -->');
    expect(emittedInventory(options()).chunks).toBe(1);
    write('dist/index.html', script);
    expect(() => emittedInventory(options())).toThrow(`Unaccounted inline script in index.html (${kind})`);
  });

  it('only accepts graph-backed inline module bodies with module IDs', () => {
    const body = 'globalThis.fixture = 1;';
    write('dist/index.html', `<script type="module">${body}</script>`);
    record('_assets/inline.js', body, true, []);
    expect(() => emittedInventory(options())).toThrow('Missing module IDs for executable chunk inline module in index.html');
    graph[1].ids.push('src/inline.js');
    expect(emittedInventory(options()).chunks).toBe(1);
  });

  it('allows route-specific JSON-LD once and rejects an extra copy', () => {
    const script = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","url":"https://example.org/en","inLanguage":"en"}</script>';
    write('dist/en.html', script);
    expect(emittedInventory(options()).chunks).toBe(1);
    write('dist/en.html', script + script);
    expect(() => emittedInventory(options())).toThrow('Unaccounted JSON-LD script in en.html');
  });

  it('rejects a new public worklet even when the distributed bytes match its source', () => {
    const script = 'registerProcessor("new-worklet", AudioWorkletProcessor);';
    write('public/worklets/unreviewed.js', script);
    write('dist/worklets/unreviewed.js', script);
    expect(() => emittedInventory(options())).toThrow('Unaccounted public script worklets/unreviewed.js');
  });

  it('requires an allowlisted worklet to match the public source', () => {
    const file = 'worklets/transport-core.js';
    write(`public/${file}`, 'export const fixture = 0;');
    write(`dist/${file}`, 'export const fixture = 0;');
    expect(emittedInventory(options()).chunks).toBe(1);
    write(`dist/${file}`, 'export const fixture = 1;');
    expect(() => emittedInventory(options())).toThrow(`Unaccounted public script ${file}`);
  });

  it.each(['mp3.wasm', 'ogg.wasm'])('checks the published binary digest even when the trace matches %s', (binary) => {
    const source = `node_modules/wasm-media-encoders/wasm/${binary}`;
    const emitted = `_assets/${binary.replace('.wasm', '-hashed.wasm')}`;
    write('node_modules/wasm-media-encoders/package.json',
      JSON.stringify({ name: 'wasm-media-encoders', version: '0.7.0', license: 'MIT' }));
    write('public/sources/README.txt', [
      `  ${binary}  test fixture`,
      '    sha256 ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    ].join('\n'));
    write(source, 'abc');
    write(`dist/${emitted}`, 'abc');
    record(emitted, 'abc', false, [source]);
    expect(emittedInventory(options()).codecs).toEqual(new Set([binary]));

    write(source, 'abd');
    write(`dist/${emitted}`, 'abd');
    record(emitted, 'abd', false, [source]);
    expect(() => emittedInventory(options())).toThrow(`${emitted} differs from its published SHA-256`);
  });

  it('hashes the deployed source archives against the published README', () => {
    const lame = 'lame-3.100-wme-98db548.tar.gz';
    const wrapper = 'wasm-media-encoders-0.7.0-src.tar.gz';
    // SHA-256 test vectors for the ASCII string "abc" and the empty string.
    const readme = [
      lame, '    sha256 ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      wrapper, '    sha256 e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    ].join('\n');
    for (const directory of ['public/sources', 'dist/sources']) {
      write(`${directory}/README.txt`, readme);
      write(`${directory}/${lame}`, 'abc');
      write(`${directory}/${wrapper}`, '');
    }
    expect(renderNotices(options()).markdown).toContain('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    write(`dist/sources/${lame}`, 'abd');
    expect(() => checkNotices(options())).toThrow(`dist/sources/${lame} differs from its published SHA-256`);
    expect(readFileSync(join(rootDirectory, 'public/sources', lame), 'utf8')).toBe('abc');
  });

  it.each(['THIRD_PARTY_NOTICES.md', 'public/third-party-licenses.txt'])('rejects stale %s without rewriting it', (file) => {
    write('THIRD_PARTY_NOTICES.md', checkedInPreamble);
    write(file, 'stale committed notice\n');
    expect(() => checkNotices(options())).toThrow(`${file} differs from the required notices`);
    expect(readFileSync(join(rootDirectory, file), 'utf8')).toBe('stale committed notice\n');
  });
});
