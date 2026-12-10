// FPS via a requestAnimationFrame counter, plus tap and stir checks. usage: node scripts/fps.mjs
import { launch, URL } from './lib.mjs';
const b = await launch();
const raf = `new Promise(res=>{let n=0,t0=performance.now(),min=1e9,last=t0;const f=t=>{n++;min=Math.min(min,1000/(t-last));last=t;if(t-t0<8000)requestAnimationFrame(f);else res({fps:+(n*1000/(t-t0)).toFixed(1),worst:+min.toFixed(1)})};requestAnimationFrame(f)})`;
const runs = [['desktop 1440x900 dpr1', { width: 1440, height: 900 }, 1, false], ['desktop 1440x900 dpr2', { width: 1440, height: 900 }, 2, false], ['mobile 390x844 dpr3', { width: 390, height: 844 }, 3, true]];
for (const [name, vp, dpr, mobile] of runs) {
  for (const throttle of [1, 4]) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: dpr, hasTouch: mobile, isMobile: mobile });
    const pg = await ctx.newPage();
    const cdp = await ctx.newCDPSession(pg);
    await pg.goto(URL, { waitUntil: 'networkidle' }); await pg.waitForTimeout(1500);
    if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
    // keep ink moving while measuring
    await pg.evaluate(() => window.__inkwell.type('Slow down the water listens'));
    const r = await pg.evaluate(raf);
    const s = await pg.evaluate(() => window.__inkwell.stats());
    console.log(name, throttle > 1 ? `cpu x${throttle}` : 'no throttle', JSON.stringify(r), 'tier', s.tier + 1, 'sim', s.sim.join('x'), 'ink', s.dye.join('x'), 'dpr', s.dpr);
    await ctx.close();
  }
}
// tap to gather on touch, drag to stir
{
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const pg = await ctx.newPage();
  await pg.goto(URL, { waitUntil: 'networkidle' }); await pg.waitForTimeout(1200);
  const box = await pg.locator('#tankHit').boundingBox();
  await pg.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await pg.waitForTimeout(600);
  console.log('touch tap -> gatherer phase:', await pg.evaluate(() => window.__inkwell.gatherer.phase));
  await ctx.close();
}
await b.close();
