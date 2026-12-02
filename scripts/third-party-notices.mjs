import { copyFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dist } from './notices/inventory.mjs';
import { renderNotices } from './notices/notices.mjs';

const { markdown, plainText } = renderNotices();
writeFileSync('THIRD_PARTY_NOTICES.md', markdown);
writeFileSync('public/third-party-licenses.txt', plainText);
writeFileSync(join(dist, 'third-party-licenses.txt'), plainText);
for (const name of ['LICENSE', 'NOTICE']) {
  copyFileSync(name, join(dist, `${name}.txt`));
}
copyFileSync('scripts/notices/model-licenses.txt', join(dist, 'models/LICENSES.txt'));
