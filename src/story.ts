import { audio } from './audio';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { Fluid, INKS } from './fluid';
import { Gatherer } from './gather';
import { POEMS, paint } from './poems';
import { Letter } from './text';
import type { HeroApi } from './hero';

const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const COARSE = matchMedia('(pointer: coarse)').matches;

function onVisible(el: Element, cb: (v: boolean) => void, margin = '0px') {
  new IntersectionObserver((e) => cb(e[0].isIntersecting), { rootMargin: margin }).observe(el);
}

/* ------------------------------------------------------------------ lab: the small dish */
function initLab() {
  const canvas = $<HTMLCanvasElement>('#labCanvas');
  const box = canvas.parentElement!;
  const dpr = Math.min(devicePixelRatio || 1, COARSE ? 1.25 : 1.5);
  const fit = () => { const r = box.getBoundingClientRect(); canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr); };
  fit();
  let fluid: Fluid;
  try { fluid = new Fluid(canvas, { aspect: 16 / 11, simH: COARSE ? 80 : 104, dyeH: COARSE ? 300 : 420 }); } catch { box.classList.add('no-gl'); return; }
  fluid.params.gravity = 0.13;
  const rC = $<HTMLInputElement>('#rCarry'), rS = $<HTMLInputElement>('#rSpread'), rV = $<HTMLInputElement>('#rCurl');
  const cap = $('#labCap');
  const apply = () => {
    const c = +rC.value / 100, s = +rS.value / 100, v = +rV.value / 100;
    fluid.params.advect = c; fluid.params.diffusion = s * 0.2; fluid.params.vorticity = v * 40;
    $('#oCarry').textContent = rC.value + '%'; $('#oSpread').textContent = rS.value + '%'; $('#oCurl').textContent = rV.value + '%';
    const low = Math.min(c, v);
    cap.textContent = c < 0.25 ? 'No advection: the ink stays where it landed and only leaks sideways. Nothing is carried.'
      : v < 0.2 ? 'No vorticity: the rolls flatten, and a drop smears into a soft cloud instead of a ring.'
      : s > 0.85 ? 'Too much diffusion: the edges dissolve at once, like ink on wet tissue.'
      : s < 0.05 && low > 0.5 ? 'No diffusion: filaments stay razor sharp, which is how a simulation looks, not how ink looks.'
      : 'All three on: the ink behaves like ink.';
  };
  [rC, rS, rV].forEach((r) => r.addEventListener('input', () => { apply(); if (RM) bake(); }));
  apply();
  const aspect = () => canvas.width / canvas.height;
  const dropAt = (x: number, y: number, ink: number) => fluid.drop(x, ink, 1.9, 1.5, y);
  let inkI = 0, touched = false, last = 0, vis = false;
  const rnd = () => Math.random();
  const randomDrop = () => { inkI = [0, 1, 3, 2, 1][Math.floor(rnd() * 5)]; const x = 0.2 + rnd() * 0.6; dropAt(x, 0.78 + rnd() * 0.16, inkI); if (touched && vis) audio.plink(String.fromCharCode(97 + Math.floor(x * 26)), 0.9); };
  const bake = () => { fluid.clear(); randomDrop(); for (let i = 0; i < 100; i++) fluid.step(1 / 60); fluid.renderDish({ vig: 0.18, paper: [0.972, 0.965, 0.94] }); };
  $('#labDrop').addEventListener('click', () => { touched = true; if (RM) { bake(); return; } randomDrop(); });
  $('#labClear').addEventListener('click', () => { touched = true; fluid.clear(); if (RM) fluid.renderDish({ vig: 0.18, paper: [0.972, 0.965, 0.94] }); });
  // pointer: click drops, drag stirs
  let down: { x: number; y: number; moved: number; t: number } | null = null;
  const uv = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: 1 - (e.clientY - r.top) / r.height }; };
  canvas.addEventListener('pointerdown', (e) => { down = { ...uv(e), moved: 0, t: performance.now() }; touched = true; $('#labTip').style.opacity = '0'; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!down || RM) return;
    const p = uv(e), dx = p.x - down.x, dy = p.y - down.y;
    down.moved += Math.hypot(dx, dy);
    const h = canvas.getBoundingClientRect();
    const k = 55 / Math.max(8, 16);
    audio.stir(Math.hypot(dx, dy) * 14);
    fluid.splatVel(Math.min(1, Math.max(0, p.x)), Math.min(1, Math.max(0, p.y)), 0.07, (dx * aspect() / (h.width / h.height)) * k * 6, dy * k * 6);
    down.x = p.x; down.y = p.y;
  });
  canvas.addEventListener('pointerup', (e) => {
    if (down && down.moved < 0.02 && performance.now() - down.t < 450) { const p = uv(e); inkI = (inkI + 1) % 4; dropAt(Math.min(0.96, Math.max(0.04, p.x)), Math.min(0.97, Math.max(0.2, p.y)), inkI); audio.plink(String.fromCharCode(97 + Math.floor(p.x * 25)), 1); if (RM) { for (let i = 0; i < 80; i++) fluid.step(1 / 60); fluid.renderDish({ vig: 0.18, paper: [0.972, 0.965, 0.94] }); } }
    down = null;
  });
  canvas.addEventListener('pointercancel', () => { down = null; });
  onVisible(box, (v) => { vis = v; });
  if (RM) { bake(); return; }
  fluid.clear(); randomDrop(); for (let i = 0; i < 90; i++) fluid.step(1 / 60); randomDrop(); for (let i = 0; i < 30; i++) fluid.step(1 / 60);
  let idleAt = 0;
  const loop = (ts: number) => {
    requestAnimationFrame(loop);
    if (!vis || document.hidden) { last = ts; return; }
    const dt = Math.min(0.05, (ts - last) / 1000 || 0.016); last = ts;
    if (!touched && ts > idleAt) { randomDrop(); idleAt = ts + 4200; }
    fluid.step(dt);
    fluid.renderDish({ vig: 0.18, paper: [0.972, 0.965, 0.94] });
  };
  requestAnimationFrame(loop);
}

/* ------------------------------------------------------------------ gallery stills */
const PLATES = [
  { cls: 'p1', aspect: 4 / 5 }, { cls: 'p2', aspect: 1 }, { cls: 'p3', aspect: 3 / 4 },
  { cls: 'p4', aspect: 1 }, { cls: 'p5', aspect: 3 / 4 }, { cls: 'p6', aspect: 4 / 5 },
];
async function initGallery() {
  const wrap = $('#plates');
  const figs: HTMLElement[] = [];
  PLATES.forEach((pl, i) => {
    const p = POEMS[i];
    const f = document.createElement('figure');
    f.className = `plate ${pl.cls}`; f.tabIndex = 0; f.setAttribute('role', 'button'); f.setAttribute('aria-pressed', 'false');
    f.setAttribute('aria-label', `${p.text}, ${p.by}. Press to gather the ink into the line.`);
    f.innerHTML = `<div class="img" style="aspect-ratio:${pl.aspect}"><div class="skel"></div><img class="bled" alt="" decoding="async" /><img class="crisp" alt="${p.text}" decoding="async" /></div><figcaption><b>${p.text}</b><span>${p.by}, ${p.src}</span></figcaption>`;
    const toggle = () => { const on = f.classList.toggle('on'); f.setAttribute('aria-pressed', String(on)); audio.plate(on); };
    f.addEventListener('click', toggle);
    f.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    wrap.appendChild(f); figs.push(f);
  });
  let started = false;
  onVisible(wrap, async (v) => {
    if (!v || started) return;
    started = true;
    const cv = document.createElement('canvas');
    const W = COARSE ? 480 : 620;
    cv.width = W; cv.height = W;
    let fluid: Fluid;
    try { fluid = new Fluid(cv, { aspect: 1, simH: 120, dyeH: W, preserve: true }); } catch { return; }
    const g = new Gatherer(fluid, 0.2);
    g.maxLines = 4; g.box = { x: 0.06, y: 0.14, w: 0.88, h: 0.66 };
    const toURL = () => new Promise<string>((res) => cv.toBlob((b) => res(URL.createObjectURL(b!)), 'image/jpeg', 0.92));
    for (let i = 0; i < PLATES.length; i++) {
      const { aspect } = PLATES[i], p = POEMS[i];
      const H = Math.round(W / aspect);
      cv.width = W; cv.height = H;
      fluid.setAspect(aspect); fluid.setQuality(120, H);
      fluid.params = { ...fluid.params, gravity: 0.2 * p.bleed, vorticity: 6, diffusion: 0.03, advect: 1, velDamp: 0.2, dyeDecay: 0, wobble: 0 };
      const letters: Letter[] = paint(p.text, p.ink);
      g.build(letters, 1200);
      // crisp: the line as written
      fluid.clear(); fluid.stampMask(2.5); fluid.renderDish({ vig: 0.22 });
      const crisp = await toURL();
      // bled: the same ink, released into water for a moment
      fluid.clear(); fluid.stampMask(2.3);
      const steps = Math.round(34 * p.bleed);
      for (let s = 0; s < steps; s++) fluid.step(1 / 60);
      fluid.renderDish({ vig: 0.22 });
      const bled = await toURL();
      const f = figs[i];
      (f.querySelector('img.bled') as HTMLImageElement).src = bled;
      (f.querySelector('img.crisp') as HTMLImageElement).src = crisp;
      f.classList.add('loaded');
      await frame(); await wait(60);
    }
    fluid.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }, '400px');
}

/* ------------------------------------------------------------------ cards */
function initCards() {
  const canvas = $<HTMLCanvasElement>('#cardCanvas');
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  const r = canvas.getBoundingClientRect();
  const aspect = r.width / Math.max(1, r.height);
  canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
  let fluid: Fluid;
  try { fluid = new Fluid(canvas, { aspect, simH: COARSE ? 84 : 110, dyeH: Math.min(canvas.height, 520) }); } catch { return; }
  const g = new Gatherer(fluid, 0.2);
  g.box = { x: 0.08, y: 0.22, w: 0.84, h: 0.5 }; g.maxLines = 4; g.tHold = 1e9;
  fluid.params.gravity = 0.15; fluid.params.dyeDecay = 0;
  let inkI = 1;
  const to = $<HTMLInputElement>('#cardTo'), line = $<HTMLInputElement>('#cardLine'), note = $('#cardNote');
  document.querySelectorAll<HTMLButtonElement>('[data-card-ink]').forEach((b) => b.addEventListener('click', () => {
    inkI = +b.dataset.cardInk!;
    document.querySelectorAll('[data-card-ink]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    play();
  }));
  to.addEventListener('input', () => { $('#cardToOut').textContent = 'For ' + (to.value.trim() || 'you'); });
  $('#cardToOut').textContent = 'For ' + (to.value.trim() || 'you');
  let vis = false, last = 0, running = false, token = 0;
  const queue: { t: number; x: number; amt: number }[] = [];
  let clock = 0, gatherAt = Infinity;
  const play = () => {
    const text = line.value.trim() || 'Write me a line';
    const letters: Letter[] = [...text].map((ch) => ({ ch, ink: inkI }));
    token++;
    fluid.clear(); g.reset();
    const lay = g.build(letters);
    if (RM) { fluid.clear(); fluid.stampMask(2.6); fluid.renderDish({ vig: 0.25 }); return; }
    queue.length = 0; clock = 0;
    let k = 0;
    letters.forEach((l, i) => { if (!l.ch.trim()) return; const gl = lay.glyphs[i]; queue.push({ t: 0.25 + k * 0.075, x: (gl.x + gl.w / 2) / lay.W, amt: 1 }); k++; });
    gatherAt = 0.25 + k * 0.075 + 1.9;
    running = true;
  };
  $('#cardOpen').addEventListener('click', play);
  line.addEventListener('change', play);
  $('#compose').addEventListener('submit', (e) => {
    e.preventDefault();
    note.textContent = 'Concept page, so nothing was sent. This is exactly what the other person would see.';
    const seal = $('.seal'); seal.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.35) rotate(-8deg)' }, { transform: 'scale(1)' }], { duration: 520, easing: 'cubic-bezier(.33,0,.2,1)' });
    play();
  });
  let played = false;
  onVisible($('#card'), (v) => { vis = v; if (v && !played) { played = true; play(); } });
  const loop = (ts: number) => {
    requestAnimationFrame(loop);
    if (!vis || document.hidden || RM) { last = ts; return; }
    const dt = Math.min(0.05, (ts - last) / 1000 || 0.016); last = ts;
    if (running) {
      clock += dt;
      while (queue.length && queue[0].t <= clock) { const q = queue.shift()!; fluid.drop(q.x, inkI, q.amt, 1.1, 0.985); }
      if (clock >= gatherAt) { gatherAt = Infinity; g.phase = 'in'; g.t = 0; }
    }
    g.update(dt); fluid.step(dt); fluid.renderDish({ vig: 0.25 });
  };
  requestAnimationFrame(loop);
}

/* ------------------------------------------------------------------ page chrome */
function drips() {
  const svg = $('#drips'), path = svg.querySelector('path')!;
  let s = 7, rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const pts: [number, number][] = [];
  for (let x = 0; x <= 1440; x += 36) pts.push([x, 30 + Math.sin(x * 0.011) * 16 + rnd() * 20 + (rnd() > 0.82 ? 30 + rnd() * 34 : 0)]);
  let d = `M0 0H1440V${pts[pts.length - 1][1]}`;
  for (let i = pts.length - 2; i >= 0; i--) { const [x, y] = pts[i], [px, py] = pts[i + 1]; d += `C${px - 14} ${py},${x + 14} ${y},${x} ${y}`; }
  path.setAttribute('d', d + 'Z');
}

function reveal() {
  gsap.registerPlugin(ScrollTrigger, SplitText);
  document.querySelectorAll<HTMLElement>('.rv').forEach((el) => el.classList.add('in'));
  if (RM) return;
  // headings rise line by line, once
  document.querySelectorAll<HTMLElement>('h2').forEach((h) => {
    SplitText.create(h, {
      type: 'lines', mask: 'lines', autoSplit: true, aria: 'auto',
      onSplit: (self) => gsap.from(self.lines, { yPercent: 105, duration: 1, ease: 'power3.out', stagger: 0.1, scrollTrigger: { trigger: h, start: 'top 88%', once: true } }),
    });
  });
  const fadeUp = (sel: string, stagger = 0.1) => {
    gsap.utils.toArray<HTMLElement>(sel).forEach((el) => gsap.from(el.children.length && stagger ? el.children : el, { opacity: 0, y: 26, duration: 0.9, ease: 'power3.out', stagger, scrollTrigger: { trigger: el, start: 'top 86%', once: true } }));
  };
  gsap.utils.toArray<HTMLElement>('.eyebrow, .lede, .laws li, .spec > div, .compose, .prices li, .gal-head .lede').forEach((el) => gsap.from(el, { opacity: 0, y: 22, duration: 0.9, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 90%', once: true } }));
  void fadeUp;
  gsap.utils.toArray<HTMLElement>('.plate').forEach((el, i) => gsap.from(el, { opacity: 0, y: 40, duration: 1.1, ease: 'power3.out', delay: (i % 3) * 0.08, scrollTrigger: { trigger: el, start: 'top 92%', once: true } }));
  gsap.from('.card', { opacity: 0, y: 50, rotate: 5, duration: 1.2, ease: 'power3.out', scrollTrigger: { trigger: '.card', start: 'top 88%', once: true } });
  // a little parallax on the plates, small and varied
  if (!COARSE) gsap.utils.toArray<HTMLElement>('.plate .img').forEach((el, i) => gsap.to(el, { y: (i % 2 ? -1 : 1) * 22, ease: 'none', scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: 0.6 } }));
}

function intro() {
  if (RM) return;
  const h1 = $('.copy h1');
  SplitText.create(h1, {
    type: 'chars', mask: 'chars', aria: 'auto',
    onSplit: (self) => gsap.from(self.chars, { yPercent: 110, duration: 1, ease: 'power3.out', stagger: 0.035, delay: 0.1 }),
  });
  gsap.from('.copy p', { opacity: 0, y: 14, duration: 0.9, ease: 'power3.out', delay: 0.7 });
  gsap.from('.writer > *', { opacity: 0, y: 16, duration: 0.9, ease: 'power3.out', stagger: 0.08, delay: 0.55 });
  gsap.from('.nav > *', { opacity: 0, y: -10, duration: 0.8, ease: 'power3.out', stagger: 0.08, delay: 0.2 });
}

function magnetic() {
  if (RM || !matchMedia('(hover:hover) and (pointer:fine)').matches) return;
  document.querySelectorAll<HTMLElement>('#cardOpen, #cardSend').forEach((b) => {
    const qx = gsap.quickTo(b, 'x', { duration: 0.5, ease: 'power3.out' }), qy = gsap.quickTo(b, 'y', { duration: 0.5, ease: 'power3.out' });
    b.addEventListener('pointermove', (e) => { const r = b.getBoundingClientRect(); qx((e.clientX - (r.left + r.width / 2)) * 0.28); qy((e.clientY - (r.top + r.height / 2)) * 0.34); });
    b.addEventListener('pointerleave', () => { qx(0); qy(0); });
  });
}

export function initStory(hero: HeroApi) {
  drips();
  const safe = (f: () => void) => { try { f(); } catch (e) { console.error(e); } };
  safe(() => { initGallery(); });
  reveal();
  intro();
  magnetic();
  safe(initLab);
  safe(initCards);
  // live numbers for the "under the hood" strip
  const sim = $('#specSim'), dye = $('#specDye'), fps = $('#specFps');
  const tick = () => {
    const s = hero.stats() as any;
    if (!s.sim) { sim.textContent = dye.textContent = fps.textContent = 'still image mode'; return; }
    sim.textContent = `${s.sim[0]} x ${s.sim[1]} cells`;
    dye.textContent = `${s.dye[0]} x ${s.dye[1]} px`;
    fps.textContent = `${Math.round(s.fps)} fps, quality ${4 - s.tier} of 4`;
  };
  setInterval(tick, 1000); tick();
}
