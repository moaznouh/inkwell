// usage: node scripts/shoot.mjs <round> [desktop|mobile|reduced] [chromium|webkit]
import { launch, URL } from './lib.mjs';
import { webkit } from 'playwright-core';
import os from 'os'; import fs from 'fs';
const round = process.argv[2] || 'r1';
const only = process.argv[3];
const engine = process.argv[4] || 'chromium';
const b = engine === 'webkit'
  ? await webkit.launch({ executablePath: `${os.homedir()}/Library/Caches/ms-playwright/webkit-2388/pw_run.sh`, headless: true })
  : await launch();
const sizes = {
  desktop: { vp: { width: 1440, height: 900 } },
  mobile: { vp: { width: 390, height: 844 }, mobile: true },
  reduced: { vp: { width: 1440, height: 900 }, reduced: true },
};
const errs = [];
const dir = `screenshots/${round}`; fs.mkdirSync(dir, { recursive: true });
for (const [name, cfg] of Object.entries(sizes)) {
  if (only && only !== name) continue;
  const ctx = await b.newContext({ viewport: cfg.vp, deviceScaleFactor: cfg.mobile ? 2 : 1, hasTouch: !!cfg.mobile, isMobile: !!cfg.mobile, reducedMotion: cfg.reduced ? 'reduce' : 'no-preference' });
  const pg = await ctx.newPage();
  pg.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(`${engine} ${name} ${m.type()} ${m.text()}`); });
  pg.on('pageerror', (e) => errs.push(`${engine} ${name} pageerror ${e.message}`));
  const out = (n) => `${dir}/${engine === 'webkit' ? 'wk-' : ''}${name}-${n}.png`;
  await pg.goto(URL, { waitUntil: 'networkidle' });
  await pg.waitForTimeout(1200);
  await pg.screenshot({ path: out('00-first-frame') });
  await pg.waitForTimeout(6600);
  await pg.screenshot({ path: out('01-idle-gathered') });
  // empty water
  await pg.click('#freshBtn'); await pg.waitForTimeout(1300);
  await pg.screenshot({ path: out('02-empty') });
  const focus = async () => { await pg.evaluate(() => document.getElementById('sentence').focus({ preventScroll: true })); const ok = await pg.evaluate(() => document.activeElement.id === 'sentence' && scrollY === 0); if (!ok) console.log('WARN input not focused or page scrolled'); };
  await focus();
  if (cfg.reduced) {
    await pg.keyboard.type('Water remembers', { delay: 30 }); await pg.waitForTimeout(900);
    await pg.screenshot({ path: out('03-still-bled') });
    await pg.keyboard.press('Enter'); await pg.waitForTimeout(500);
    await pg.screenshot({ path: out('04-still-gathered') });
  } else {
    await pg.keyboard.type('Water remembers', { delay: 140 });
    await pg.screenshot({ path: out('03-dropping') });
    await pg.waitForTimeout(1700);
    await pg.screenshot({ path: out('04-blooming') });
    await pg.waitForTimeout(1800);
    await pg.screenshot({ path: out('05-blooming-later') });
    await pg.keyboard.press('Enter'); await pg.waitForTimeout(2300);
    await pg.screenshot({ path: out('06-gathered') });
    await pg.waitForTimeout(4200);
    // stir
    const box = await pg.locator('#tankHit').boundingBox();
    const cx = box.x + box.width * 0.5, cy = box.y + box.height * 0.55;
    await pg.mouse.move(cx - box.width * 0.3, cy);
    await pg.mouse.down();
    for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 3; await pg.mouse.move(cx + Math.cos(a) * box.width * 0.22 * (1 - i / 40), cy + Math.sin(a) * box.height * 0.2, { steps: 2 }); await pg.waitForTimeout(16); }
    await pg.mouse.up();
    await pg.waitForTimeout(900);
    await pg.screenshot({ path: out('07-stirred') });
    for (const [i, nm] of [[0, 'iron'], [1, 'indigo'], [2, 'sepia'], [3, 'vermilion']]) {
      await pg.click('#freshBtn'); await focus();
      await pg.evaluate((k) => document.querySelector(`[data-ink="${k}"]`).click(), i);
      await focus();
      await pg.keyboard.type('Slow ink', { delay: 90 }); await pg.waitForTimeout(2600);
      await pg.screenshot({ path: out(`08-ink-${nm}`) });
    }
  }
  if (!cfg.reduced || true) {
    for (const [n, sel] of [['why', '#why'], ['lab', '#lab'], ['gallery', '#gallery'], ['plates', '#plates'], ['plates2', '.p5'], ['cards', '#cards'], ['footer', '#foot']]) {
      await pg.evaluate((s) => { const e = document.querySelector(s); const y = e.getBoundingClientRect().top + scrollY - (s === '.p5' ? 120 : 0); scrollTo({ top: y, behavior: 'instant' }); }, sel);
      await pg.waitForTimeout(n.startsWith('plates') ? 4500 : 2800);
      await pg.screenshot({ path: out(`09-${n}`) });
    }
    // hover a plate for crisp version
    await pg.evaluate(() => document.querySelector('#plates').scrollIntoView({ behavior: 'instant', block: 'start' }));
    await pg.waitForTimeout(800);
    if (!cfg.mobile) { await pg.hover('.p1'); await pg.waitForTimeout(1400); await pg.screenshot({ path: out('09-plate-hover') }); }
  }
  await ctx.close();
}
console.log(errs.join('\n') || `no console errors (${engine})`);
await b.close();
