import { chromium } from '@playwright/test';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1366, height: 800 } });
await p.goto('http://127.0.0.1:47841/es/museo/universo-de-frecuencias'); await p.waitForTimeout(600);
console.log('terms:', await p.locator('.term').allInnerTexts());
await p.locator('.room-intro__lede .term').first().click(); await p.waitForTimeout(300);
await p.screenshot({ path: process.argv[2], clip: { x: 0, y: 150, width: 1366, height: 560 } }); await b.close();
