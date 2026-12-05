import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './notices/inventory.mjs';
import { renderNotices } from './notices/notices.mjs';

const { markdown, plainText } = renderNotices();
writeFileSync(join(root, 'THIRD_PARTY_NOTICES.md'), markdown);
writeFileSync(join(root, 'public/third-party-licenses.txt'), plainText);
