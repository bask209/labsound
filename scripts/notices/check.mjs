import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dist } from './inventory.mjs';
import { renderNotices } from './notices.mjs';

function requireContents(path, expected) {
  assert.ok(readFileSync(path, 'utf8') === expected, `${path} differs from the required notices`);
}

const { markdown, plainText, components, chunks } = renderNotices();
requireContents('THIRD_PARTY_NOTICES.md', markdown);
requireContents('public/third-party-licenses.txt', plainText);
requireContents(join(dist, 'third-party-licenses.txt'), plainText);
for (const name of ['LICENSE', 'NOTICE']) {
  requireContents(join(dist, `${name}.txt`), readFileSync(name, 'utf8'));
}
requireContents(join(dist, 'models/LICENSES.txt'), readFileSync('scripts/notices/model-licenses.txt', 'utf8'));
console.log(`third-party notices: ${components} components verified against ${chunks} shipped JavaScript chunks and their assets`);
