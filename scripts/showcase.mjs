// Action script for _tools/record-with-audio.mjs: sound on from the first second, every key motion audible.
export const options = { duration: 30 };
export default async function (p, h) {
  await p.mouse.move(1100, 760);
  await h.soundOn('#soundBtn');
  await p.evaluate(() => { // a visible cursor for the video
    const c = document.createElement('div');
    c.style.cssText = 'position:fixed;z-index:9999;left:0;top:0;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:1.5px solid #16181f;background:rgba(244,241,234,.55);pointer-events:none;opacity:0;transition:opacity .25s,transform .12s;';
    document.body.appendChild(c);
    addEventListener('pointermove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; c.style.opacity = e.target.closest && e.target.closest('#tankHit') ? '0' : '1'; });
    addEventListener('pointerdown', () => (c.style.transform = 'scale(.7)'));
    addEventListener('pointerup', () => (c.style.transform = 'scale(1)'));
  });
  await p.waitForTimeout(1600); // let the headline finish rising so frame 0 is composed
  h.mark();
  const t = Date.now(); const at = async (s) => { const w = s * 1000 - (Date.now() - t); if (w > 0) await p.waitForTimeout(w); };
  const box = await p.locator('#tankHit').boundingBox();
  await at(2.4);
  await p.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.5, { steps: 18 });
  await at(4.4);
  await p.mouse.down(); await p.waitForTimeout(70); await p.mouse.up();   // gather the demo poem
  await at(9.6);
  await p.click('[data-ink="1"]', { delay: 60 });
  await p.click('#sentence', { delay: 60 });
  await p.keyboard.type('Write something slow', { delay: 125 });
  await at(13.0);
  await p.keyboard.press('Enter');   // gather the typed line
  await at(18.4);
  const cx = box.x + box.width * 0.5, cy = box.y + box.height * 0.58;
  await p.mouse.move(cx - box.width * 0.3, cy, { steps: 6 });
  await p.mouse.down();
  for (let k = 0; k < 2; k++) for (let i = 0; i <= 36; i++) { const a = (i / 36) * Math.PI * 2.2 + k; const sp = 1 + 0.9 * Math.sin(i / 36 * Math.PI); await p.mouse.move(cx + Math.cos(a) * box.width * 0.24 * (1 - i / 90), cy + Math.sin(a) * box.height * 0.2, { steps: 2 }); await p.waitForTimeout(24 / sp); }
  await p.mouse.up();
  await at(22.6);
  await p.click('#keepBtn', { delay: 60 });
  await at(23.8);
  await p.evaluate(() => scrollTo({ top: document.querySelector('#why').offsetTop, behavior: 'smooth' }));
  await at(25.6);
  await p.evaluate(() => scrollTo({ top: document.querySelector('#plates').getBoundingClientRect().top + scrollY - 70, behavior: 'smooth' }));
  await at(26.0);
  await p.click('.p1', { delay: 60 });
  await at(27.8);
  await p.evaluate(() => {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;inset:0;z-index:9998;display:grid;place-items:center;align-content:center;gap:14px;background:#14161c;color:#f4f1ea;opacity:0;transition:opacity .7s;text-align:center;font-family:Switzer,sans-serif';
    d.innerHTML = '<div style="font:italic 400 clamp(90px,14vw,210px)/0.9 Gambetta,serif;letter-spacing:-.02em">Inkwell</div><div style="font:italic 400 34px Gambetta,serif;color:#d8d4ca">Type a sentence. Watch it bleed into water.</div><div style="font-size:16px;letter-spacing:.14em;text-transform:uppercase;color:#a9a69e">A portfolio piece by Moaz</div>';
    document.body.appendChild(d); requestAnimationFrame(() => (d.style.opacity = '1'));
  });
  await at(30.8);
}
