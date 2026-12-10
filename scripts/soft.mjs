// software rendering (no GPU): does adaptive quality step down and recover? usage: node scripts/soft.mjs
import { chromium } from 'playwright-core';
import { EXE, URL } from './lib.mjs';
const b = await chromium.launch({ executablePath: EXE, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = []; pg.on('pageerror', (e) => errs.push(e.message)); pg.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await pg.goto(URL, { waitUntil: 'load' });
for (let i = 0; i < 6; i++) { await pg.waitForTimeout(4000); const s = await pg.evaluate(() => window.__inkwell?.stats()); console.log(i * 4 + 4 + 's', JSON.stringify({ fps: s.fps, tier: s.tier + 1, sim: s.sim, dye: s.dye, dpr: s.dpr })); }
console.log(errs.join('\n') || 'no errors');
await b.close();
