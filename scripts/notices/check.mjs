import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dist, root } from './inventory.mjs';
import { renderNotices } from './notices.mjs';

export const licenseDocuments = {
  'LICENSE.txt': 'LICENSE',
  'NOTICE.txt': 'NOTICE',
  'models/LICENSES.txt': 'scripts/notices/model-licenses.txt',
};

function requireContents(path, expected) {
  if (readFileSync(path, 'utf8') !== expected) {
    throw new Error(`${path} differs from the required notices. Run npm run notices and rebuild.`);
  }
}

export function checkNotices({ rootDirectory = root, distDirectory = dist, ...trace } = {}) {
  const { markdown, plainText, components, chunks } = renderNotices({ rootDirectory, distDirectory, ...trace });
  requireContents(join(rootDirectory, 'THIRD_PARTY_NOTICES.md'), markdown);
  requireContents(join(rootDirectory, 'public/third-party-licenses.txt'), plainText);
  requireContents(join(distDirectory, 'third-party-licenses.txt'), plainText);
  for (const [destination, source] of Object.entries(licenseDocuments)) {
    requireContents(join(distDirectory, destination), readFileSync(join(rootDirectory, source), 'utf8'));
  }
  return `third-party notices: ${components} components verified against ${chunks} shipped JavaScript chunks and their assets`;
}

if (import.meta.main) console.log(checkNotices());
