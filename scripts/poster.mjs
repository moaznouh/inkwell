import { launch, URL } from './lib.mjs';
const b = await launch();
for (const [name, vp, dsf] of [['poster', { width: 1440, height: 900 }, 1], ['poster-m', { width: 390, height: 844 }, 2]]) {
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: dsf, isMobile: name === 'poster-m', hasTouch: name === 'poster-m' });
  const pg = await ctx.newPage();
  await pg.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '.hero-ui,.nav,.poster,.cue{opacity:0!important}'; document.head.appendChild(s); }); });
  await pg.goto(URL, { waitUntil: 'networkidle' });
  await pg.waitForTimeout(900);
  await pg.screenshot({ path: `public/${name}.jpg`, type: 'jpeg', quality: 82 });
  await ctx.close();
}
await b.close();
