import { launch, URL } from './lib.mjs';
const round = process.argv[2] || 'tmp';
const vpName = process.argv[3] || 'desktop';
const b = await launch();
const cfg = vpName === 'mobile' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } };
const ctx = await b.newContext(cfg);
const pg = await ctx.newPage();
const errs = [];
pg.on('console', (m) => { if (['error','warning'].includes(m.type())) errs.push(m.type()+': '+m.text()); });
pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await pg.goto(URL, { waitUntil: 'networkidle' });
await pg.waitForTimeout(1500);
const dir = round === 'tmp' ? '/tmp/iw-sec' : `screenshots/${round}`;
import fs from 'fs'; fs.mkdirSync(dir, { recursive: true });
for (const [n, sel] of [['why', '#why'], ['lab', '#lab'], ['gallery', '#gallery'], ['plates', '#plates'], ['cards', '#cards'], ['footer', '#foot']]) {
  await pg.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'start', behavior: 'instant' }), sel);
  await pg.waitForTimeout(n === 'plates' ? 5500 : 2600);
  await pg.screenshot({ path: `${dir}/${vpName}-sec-${n}.png` });
}
console.log(JSON.stringify(await pg.evaluate(() => window.__inkwell.stats())));
console.log(errs.join('\n') || 'no console errors');
await b.close();
