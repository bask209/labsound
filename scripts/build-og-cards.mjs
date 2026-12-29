// One Open Graph image (1200×630) per room, per game, per guide and for the speaker check, and one for the page for teachers, in both languages, taken from the built site so
// titles, colours and artwork always match. Usage: npm run build && node scripts/serve.mjs 4711 &
// then: node scripts/build-og-cards.mjs http://localhost:4711
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
const base = process.argv[2] ?? 'http://localhost:4711';
const b64 = (p) => readFileSync(p).toString('base64');
const disp = b64('node_modules/@fontsource-variable/unbounded/files/unbounded-latin-wght-normal.woff2');
const text = b64('node_modules/@fontsource-variable/onest/files/onest-latin-wght-normal.woff2');
const HUB = { en: ['/en/museum', '/en/challenges', '/en/guides'], es: ['/es/museo', '/es/retos', '/es/guias'] };
const GLYPH = { 'guide-flacmp3': 'MP3?', 'guide-hires': '24/96', 'guide-lufs': '−14', 'guide-fakeflac': 'FLAC?', 'guide-abx': 'A B X', 'guide-spectrogram': 'Hz' };
const TEACH = { en: ['/en/for-teachers', '30–35 min'], es: ['/es/para-docentes', '30–35 min'] };
const PLAY = { en: 'Free, in your browser', es: 'Gratis, en tu navegador' };
const ONLY = process.argv[3]; // one image, for example game-tricks
// Ear Tricks shows its opened disc: two halves and the sound between them.
const DISC = '<svg viewBox="0 0 200 200"><path d="M12 78a88 74 0 0 1 176 0ZM12 122a88 74 0 0 0 176 0Z" fill="#fff"/><path d="M-14 76H214V124H-14Z" fill="#1A0B47"/><path d="M-14 110H214" stroke="#BEACFF" stroke-width="4"/><path d="M-14 92H26M38 92H78M90 92H130M142 92H182M194 92H214" stroke="#FFE14D" stroke-width="7"/></svg>';
// The speaker check: someone between two speakers, seen from above.
const CHECK = { en: ['/en/headphone-speaker-test', 'L', 'R'], es: ['/es/prueba-audifonos-altavoces', 'I', 'D'] };
const between = (left, right) => `<svg viewBox="0 0 400 220"><g fill="#fff"><path d="M30 20A90 90 0 0 1 30 200ZM370 20A90 90 0 0 0 370 200Z"/><path d="M186 66L200 46L214 66Z"/><circle cx="200" cy="112" r="50"/></g><g fill="none" stroke="#FFE14D" stroke-width="7" stroke-linecap="round"><path d="M132 90a34 34 0 0 0 0 44M268 90a34 34 0 0 1 0 44"/></g><g fill="#1A0B47" style="font:800 44px D" text-anchor="middle"><text x="70" y="126">${left}</text><text x="330" y="126">${right}</text></g></svg>`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const browser = await chromium.launch();
const read = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
const out = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const l of ['en', 'es']) {
  mkdirSync(`public/og/${l}`, { recursive: true });
  await read.goto(base + HUB[l][0]);
  const rooms = await read.$$eval('.bento .tile[data-stamp]', (tiles) => tiles.map((t) => {
    const s = getComputedStyle(t), v = (n) => s.getPropertyValue(n).trim();
    return { file: t.dataset.room, title: t.querySelector('h3').textContent, line: t.querySelector('p').textContent, art: t.querySelector('svg').outerHTML, bg: v('--room'), fg: v('--room-fg'), accent: v('--art-accent') };
  }));
  await read.goto(base + HUB[l][1]);
  const links = await read.$$eval('main a[href*="/challenges/"], main a[href*="/retos/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))]);
  const games = [];
  for (const href of links) {
    await read.goto(base + href);
    const g = await read.evaluate(() => {
      const st = document.querySelector('.gstage'), h = document.querySelector('main h1');
      return { file: document.querySelector('meta[property="og:image"]').content.match(/([^/]+)\.png$/)[1], title: h.textContent.trim(), line: (st ?? document.querySelector('main')).querySelector('.lede, .trick__lede').textContent.trim(),
        tricks: !!document.querySelector('.trick'), glyph: st ? st.querySelector('.gstage__glyph').textContent : 'A B X', bg: document.querySelector('.trick') ? '#FF3D8B' : st ? getComputedStyle(st).backgroundColor : '#FFE14D' };
    });
    games.push({ ...g, art: g.tricks ? DISC : undefined, fg: '#1A0B47' });
  }
  const [check, left, right] = CHECK[l];
  await read.goto(base + check);
  games.push({ file: 'sound-check', title: (await read.locator('main h1').textContent()).trim(), line: (await read.locator('.sc .lede').textContent()).trim(), art: between(left, right), bg: '#5B2EFF', fg: '#fff' });
  await read.goto(base + HUB[l][2]);
  const cards = await read.$$eval('.guides a', (as) => as.map((a) => ({ href: a.getAttribute('href'), bg: getComputedStyle(a).backgroundColor })));
  const guides = [];
  for (const { href, bg } of cards) {
    await read.goto(base + href);
    const file = await read.evaluate(() => document.querySelector('meta[property="og:image"]').content.match(/([^/]+)\.png$/)[1]);
    guides.push({ file, bg, fg: '#1A0B47', glyph: GLYPH[file], title: (await read.locator('main h1').textContent()).trim(), line: '', guide: true });
  }
  await read.goto(base + TEACH[l][0]);
  guides.push({ file: 'teachers', bg: '#FFE14D', fg: '#1A0B47', glyph: TEACH[l][1], title: (await read.locator('main h1').textContent()).trim(), line: '', guide: true });
  for (const c of [...rooms, ...games, ...guides].filter((x) => !ONLY || x.file.startsWith(ONLY))) {
    const long = c.title.length > 16;
    await out.setContent(`<!doctype html><html lang="${l}"><style>
    @font-face{font-family:D;src:url(data:font/woff2;base64,${disp});font-weight:200 900} @font-face{font-family:T;src:url(data:font/woff2;base64,${text});font-weight:100 900}
    *{box-sizing:border-box;margin:0} body{width:1200px;height:630px;background:${c.bg};color:${c.fg};--art-accent:${c.accent ?? c.fg};font-family:T;position:relative;overflow:hidden}
    .brand{position:absolute;left:64px;top:52px;font:800 32px D;letter-spacing:-.04em;display:flex;gap:14px;align-items:center}
    .copy{position:absolute;left:64px;bottom:56px;width:${c.guide ? 1040 : c.art ? 620 : 700}px} h1{font:800 ${c.guide ? 62 : long ? 66 : 80}px/${c.guide ? 1.06 : 1} D;letter-spacing:-.05em;overflow-wrap:break-word}
    p{font:600 34px/1.28 T;margin-top:22px} .free{position:absolute;right:64px;top:54px;font:700 26px T}
    .art{position:absolute;right:48px;top:150px;width:460px;height:400px;display:grid;place-items:center} .art svg{width:460px;height:auto;overflow:visible}
    .glyph{position:absolute;right:64px;top:${c.guide ? 130 : 170}px;font:800 ${c.glyph?.length > 5 ? 92 : 124}px/1 D;letter-spacing:-.05em;white-space:nowrap}</style>
    <div class="brand"><svg width="46" height="46" viewBox="0 0 32 32"><clipPath id="d"><circle cx="16" cy="16" r="15"/></clipPath><circle cx="16" cy="16" r="16" fill="#fff"/><g clip-path="url(#d)"><rect width="32" height="32" fill="#FF3D8B"/><path d="M0 0H32V16C28 16 26 8.5 22 8.5S16 23.5 10 23.5 4 16 0 16Z" fill="#5B2EFF"/></g></svg>LabSound</div>
    <div class="free">${PLAY[l]}</div>${c.art ? `<div class="art">${c.art}</div>` : `<div class="glyph">${esc(c.glyph)}</div>`}
    <div class="copy"><h1>${esc(c.title)}</h1><p>${esc(c.line)}</p></div></html>`);
    await out.evaluate(() => document.fonts.ready);
    const box = await out.evaluate(() => { const r = document.querySelector('.copy').getBoundingClientRect(); return { top: r.top, over: document.querySelector('h1').scrollWidth > document.querySelector('.copy').clientWidth }; });
    if (box.top < 110 || box.over) console.warn(`check ${l}/${c.file}: top ${box.top}, overflow ${box.over}`);
    await out.screenshot({ path: `public/og/${l}/${c.file}.png` });
  }
  console.log(l, rooms.length, 'rooms', games.length, 'games', guides.length, 'guides');
}
await browser.close();
