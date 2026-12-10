// usage: node scripts/record.mjs   -> recording/raw/*.webm then ffmpeg to recording/inkwell.mp4
import { launch, URL } from './lib.mjs';
import fs from 'fs'; import { execSync } from 'child_process';
fs.mkdirSync('recording/raw', { recursive: true });
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: 'recording/raw', size: { width: 1440, height: 900 } } });
const T_CTX = Date.now();
await ctx.addInitScript(() => {
  addEventListener('DOMContentLoaded', () => {
    const c = document.createElement('div');
    c.style.cssText = 'position:fixed;z-index:9999;left:0;top:0;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:1.5px solid #16181f;background:rgba(244,241,234,.55);pointer-events:none;opacity:0;transition:opacity .25s,transform .12s;';
    document.body.appendChild(c);
    addEventListener('pointermove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; c.style.opacity = e.target.closest && e.target.closest('#tankHit') ? '0' : '1'; });
    addEventListener('pointerdown', () => (c.style.transform = 'scale(.7)'));
    addEventListener('pointerup', () => (c.style.transform = 'scale(1)'));
  });
});
const pg = await ctx.newPage();
await pg.goto(URL, { waitUntil: 'networkidle' });
const T0 = (Date.now() - T_CTX) / 1000 - 0.35;
const t = Date.now(); const at = async (s) => { const w = s * 1000 - (Date.now() - t); if (w > 0) await pg.waitForTimeout(w); };
await pg.mouse.move(1100, 760);
await at(3.2);
const box = await pg.locator('#tankHit').boundingBox();
await pg.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.5, { steps: 18 });
await at(4.2);
await pg.mouse.down(); await pg.waitForTimeout(70); await pg.mouse.up();   // gather
await at(9.4);
await pg.click('[data-ink="1"]', { delay: 60 });
await pg.click('#sentence', { delay: 60 });
await pg.keyboard.type('Write something slow', { delay: 125 });
await at(15.0);
await pg.keyboard.press('Enter');   // gather again
await at(20.2);
const cx = box.x + box.width * 0.5, cy = box.y + box.height * 0.58;
await pg.mouse.move(cx - box.width * 0.3, cy, { steps: 6 });
await pg.mouse.down();
for (let i = 0; i <= 40; i++) { const a = (i / 40) * Math.PI * 3.2; await pg.mouse.move(cx + Math.cos(a) * box.width * 0.24 * (1 - i / 70), cy + Math.sin(a) * box.height * 0.2, { steps: 2 }); await pg.waitForTimeout(24); }
await pg.mouse.up();
await at(23.4);
await pg.evaluate(() => scrollTo({ top: document.querySelector('#why').offsetTop + 0, behavior: 'smooth' }));
await at(26.4);
await pg.evaluate(() => scrollTo({ top: document.querySelector('#plates').getBoundingClientRect().top + scrollY - 70, behavior: 'smooth' }));
await at(29.2);
await pg.hover('.p1');
await at(31.2);
await pg.evaluate(() => {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;inset:0;z-index:9998;display:grid;place-items:center;align-content:center;gap:14px;background:#14161c;color:#f4f1ea;opacity:0;transition:opacity .7s;text-align:center;font-family:Switzer,sans-serif';
  d.innerHTML = '<div style="font:italic 400 clamp(90px,14vw,210px)/0.9 Gambetta,serif;letter-spacing:-.02em">Inkwell</div><div style="font:italic 400 34px Gambetta,serif;color:#d8d4ca">Type a sentence. Watch it bleed into water.</div><div style="font-size:16px;letter-spacing:.14em;text-transform:uppercase;color:#a9a69e">A portfolio piece by Moaz</div>';
  document.body.appendChild(d); requestAnimationFrame(() => (d.style.opacity = '1'));
});
await at(34.6);
await ctx.close(); await b.close();
const f = fs.readdirSync('recording/raw').filter((x) => x.endsWith('.webm')).map((x) => `recording/raw/${x}`).sort((a, z) => fs.statSync(z).mtimeMs - fs.statSync(a).mtimeMs)[0];
console.log('raw', f, 'trim from', T0.toFixed(2));
execSync(`ffmpeg -loglevel error -y -ss ${T0.toFixed(2)} -i "${f}" -t 31.5 -vf "fps=30,format=yuv420p" -c:v libx264 -crf 17 -preset slow -pix_fmt yuv420p -movflags +faststart recording/inkwell.mp4`, { stdio: 'inherit' });
