import { gsap } from 'gsap';
import { Fluid, INKS } from './fluid';
import { Gatherer } from './gather';
import { Letter, loadFonts, DISPLAY } from './text';
import { audio } from './audio';
import { POEMS, paint } from './poems';

const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const COARSE = matchMedia('(pointer: coarse)').matches || innerWidth < 700;
// quality tiers: sim grid height, ink grid height, max device pixel ratio
const TIERS = [
  { sim: 150, dye: 620, dpr: 2, k: 1, rs: 1 },
  { sim: 124, dye: 520, dpr: 1.5, k: 0.8, rs: 1 },
  { sim: 100, dye: 400, dpr: 1.25, k: 0.62, rs: 0.75 },
  { sim: 76, dye: 300, dpr: 1, k: 0.46, rs: 0.55 },
];
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;

export interface HeroApi { stats(): Record<string, unknown>; keep(): void; fluid: Fluid | null }

export async function initHero(): Promise<HeroApi> {
  const hero = $('#write'), canvas = $<HTMLCanvasElement>('#water'), tankEl = $('#tank'), hit = $('#tankHit');
  const input = $<HTMLInputElement>('#sentence'), form = $<HTMLFormElement>('#writer');
  const live = $('#live'), poster = $('#poster');
  const api: HeroApi = { stats: () => ({}), keep: () => {}, fluid: null };
  await loadFonts();

  let tier = COARSE ? 1 : 0;
  const startTier = tier;
  let fluid: Fluid;
  const rect = { css: [1, 1] as [number, number], tank: [0, 0, 1, 1], water: [0, 0, 1, 1], wallT: 10, baseT: 22 };
  const measure = () => {
    const h = hero.getBoundingClientRect(), t = tankEl.getBoundingClientRect();
    rect.css = [h.width, h.height];
    rect.tank = [t.left - h.left, t.top - h.top, t.width, t.height];
    rect.wallT = Math.max(8, Math.min(13, t.width * 0.011)); rect.baseT = Math.max(14, Math.min(24, t.height * 0.04));
    const air = COARSE ? 0.17 : 0.2;
    rect.water = [rect.tank[0] + rect.wallT, rect.tank[1] + rect.tank[3] * air, rect.tank[0] + rect.tank[2] - rect.wallT, rect.tank[1] + rect.tank[3] - rect.baseT];
    return (rect.water[2] - rect.water[0]) / (rect.water[3] - rect.water[1]);
  };
  const aspect0 = measure();
  try {
    fluid = new Fluid(canvas, { aspect: aspect0, simH: TIERS[tier].sim, dyeH: TIERS[tier].dye });
  } catch (e) {
    console.warn('WebGL2 not available, showing the still', e);
    hero.classList.add('no-gl');
    return api;
  }
  api.fluid = fluid;
  const gatherer = new Gatherer(fluid);
  fluid.params.gravity = 0.42; fluid.params.dyeDecay = 0.028;

  let dpr = 1;
  const resize = () => {
    const a = measure();
    dpr = Math.min(devicePixelRatio || 1, TIERS[tier].dpr) * TIERS[tier].rs;
    const w = Math.round(rect.css[0] * dpr), h = Math.round(rect.css[1] * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    // keep the grid's cell size close to constant when the tank changes shape
    fluid.setAspect(a);
    const waterH = rect.water[3] - rect.water[1];
    fluid.setQuality(TIERS[tier].sim, Math.min(TIERS[tier].dye, Math.max(200, waterH * dpr)) * TIERS[tier].k);
  };

  // ---------- state ----------
  let ink = 0;
  let letters: Letter[] = [];
  let demo = true;       // letters on screen came from the idle demo, not from the visitor
  let prev = '';
  let touched = false;
  let lastInput = 0;
  type Bead = { x: number; y: number; vy: number; ink: number; amount: number; r: number; ch: string; x01: number };
  const beads: Bead[] = [];
  const queue: { at: number; x01: number; ink: number; amount: number; ch: string }[] = [];
  const GAP = 0.085;

  // ---------- surface waves ----------
  const N = 256;
  const wtmp = new Float32Array(N), wh = new Float32Array(N), wvv = new Float32Array(N), wout = new Float32Array(N);
  const kick = (x01: number, amp: number) => {
    const c = x01 * (N - 1);
    for (let i = Math.max(0, Math.floor(c - 16)); i <= Math.min(N - 1, Math.ceil(c + 16)); i++) wvv[i] -= amp * 0.55 * Math.exp(-((i - c) ** 2) / 38);
  };
  const stepWaves = (dt: number) => {
    const sub = 4, h = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < N; i++) {
        const l = wh[i > 0 ? i - 1 : 0], r = wh[i < N - 1 ? i + 1 : N - 1];
        wvv[i] += (16000 * (l + r - 2 * wh[i]) - 2.2 * wvv[i]) * h;
      }
      for (let i = 0; i < N; i++) wh[i] += wvv[i] * h;
      for (let i = 1; i < N - 1; i++) wtmp[i] = wh[i] + 0.22 * (wh[i - 1] + wh[i + 1] - 2 * wh[i]);
      for (let i = 1; i < N - 1; i++) wh[i] = wtmp[i];
    }
    for (let i = 0; i < N; i++) wout[i] = Math.max(-7, Math.min(7, wh[i]));
  };

  // Drop positions march left to right across the surface as you type, wrapping like lines of
  // handwriting. The gather later re-forms the sentence centred, so the ink has to travel.
  const mctx = document.createElement('canvas').getContext('2d')!;
  const dropXs = (list: Letter[]) => {
    mctx.font = `italic 400 100px ${DISPLAY}, Georgia, serif`;
    const em = 0.056, xs: number[] = [];
    let x = 0.07;
    for (const l of list) {
      const w = (mctx.measureText(l.ch).width / 100) * em;
      if (x + w > 0.95) x = 0.07;
      xs.push(x + w / 2); x += w;
    }
    return xs;
  };
  const enqueue = (from: number, gap: number, startAt: number) => {
    const xs = dropXs(letters);
    let k = 0;
    for (let i = from; i < letters.length; i++) {
      const l = letters[i];
      if (!l.ch.trim()) continue;
      const x01 = Math.min(0.97, Math.max(0.03, xs[i] + (Math.random() - 0.5) * 0.008));
      const amount = Math.max(0.85, Math.min(1.45, 0.75 + 1.6 * (mctx.measureText(l.ch).width / 100)));
      queue.push({ at: startAt + k * gap, x01, ink: l.ink, amount, ch: l.ch });
      k++;
    }
    return k;
  };
  const impact = (x01: number, inkI: number, amount: number, ch: string, quiet = false) => {
    fluid.drop(x01, inkI, amount);
    kick(x01, 70 * amount);
    if (!quiet) audio.plink(ch, 0.8 + 0.3 * amount);
  };

  /** Run the sim ahead without drawing so the first frame already has ink in the water. */
  const preroll = (list: Letter[], seconds: number, liveTail: number) => {
    const xs = dropXs(list);
    const n = list.length - liveTail;
    const times: { t: number; i: number }[] = [];
    let k = 0;
    list.forEach((l, i) => { if (l.ch.trim()) { times.push({ t: 0.05 + k * GAP, i }); k++; } });
    const steps = Math.round(seconds * 60);
    let ti = 0;
    for (let s = 0; s < steps; s++) {
      const t = s / 60;
      while (ti < times.length && times[ti].t <= t) {
        const i = times[ti].i; ti++;
        if (i >= n) continue;
        impact(xs[i], list[i].ink, 1.1, list[i].ch, true);
      }
      fluid.step(1 / 60);
      stepWaves(1 / 60);
    }
  };

  const setDemo = (idx: number) => {
    const p = POEMS[idx % POEMS.length];
    letters = paint(p.text, p.ink);
    demo = true;
  };

  // ---------- input ----------
  const setInk = (i: number) => {
    ink = i;
    document.documentElement.style.setProperty('--pen', INKS[i].css);
    document.querySelectorAll<HTMLButtonElement>('[data-ink]').forEach((b) => b.setAttribute('aria-checked', String(+b.dataset.ink! === i)));
    const nm = document.getElementById('inkName'); if (nm) nm.innerHTML = `<b>${INKS[i].name}</b> <span>${INKS[i].note}</span>`;
  };
  document.querySelectorAll<HTMLButtonElement>('[data-ink]').forEach((b) => {
    b.addEventListener('click', () => { setInk(+b.dataset.ink!); noteTouched(); input.focus({ preventScroll: true }); });
  });
  setInk(0);
  const noteTouched = () => { touched = true; lastInput = performance.now(); clearIdle(); };

  input.addEventListener('input', () => {
    noteTouched();
    if (demo) { letters = []; demo = false; prev = ''; }
    const val = input.value;
    let i = 0;
    while (i < prev.length && i < val.length && prev[i] === val[i]) i++;
    letters.length = Math.min(letters.length, i);
    for (const ch of val.slice(i)) letters.push({ ch, ink });
    gatherer.release();
    const first = letters.length - (val.length - i);
    if (RM) { scheduleStill(); } else { enqueue(first, GAP, performance.now() / 1000 + 0.02); }
    prev = val;
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); noteTouched(); doGather(); });

  const doGather = () => {
    if (!letters.some((l) => l.ch.trim())) {
      input.focus({ preventScroll: true });
      hero.classList.remove('nudge'); void hero.offsetWidth; hero.classList.add('nudge');
      return;
    }
    if (RM) { toggleStill(); return; }
    if (gatherer.start(letters)) {
      audio.gather();
      live.textContent = 'The ink gathers into your sentence: ' + letters.map((l) => l.ch).join('');
      hero.classList.add('gathering');
      setTimeout(() => hero.classList.remove('gathering'), (gatherer.tIn + gatherer.tHold) * 1000);
    }
  };
  $('#gatherBtn').addEventListener('click', () => { noteTouched(); doGather(); });
  $('#freshBtn').addEventListener('click', () => {
    noteTouched();
    fluid.clear(); queue.length = 0; beads.length = 0; gatherer.reset();
    letters = []; prev = ''; input.value = ''; demo = false;
    if (RM) renderOnce();
    input.focus({ preventScroll: true });
  });

  // ---------- pointer: stir, tap to gather ----------
  let down: { x: number; y: number; t: number; moved: number; px: number; py: number; pt: number } | null = null;
  const inWater = (x: number, y: number) => x > rect.water[0] - 8 && x < rect.water[2] + 8 && y > rect.water[1] - 30 && y < rect.water[3] + 8;
  const local = (e: PointerEvent) => { const h = hero.getBoundingClientRect(); return { x: e.clientX - h.left, y: e.clientY - h.top }; };
  const ignore = (e: Event) => !!(e.target as HTMLElement).closest('button, input, a, label, [data-ui]');
  hero.addEventListener('pointerdown', (e) => {
    if (ignore(e) || e.button > 0) return;
    const p = local(e);
    down = { x: p.x, y: p.y, t: performance.now(), moved: 0, px: p.x, py: p.y, pt: performance.now() };
    noteTouched();
  });
  hero.addEventListener('pointermove', (e) => {
    if (!down) return;
    const p = local(e), now = performance.now();
    down.moved += Math.hypot(p.x - down.px, p.y - down.py);
    const dtm = Math.max(8, now - down.pt) / 1000;
    if (!RM && inWater(p.x, p.y) && down.moved > 6) {
      const wH = rect.water[3] - rect.water[1], wW = rect.water[2] - rect.water[0];
      let vx = (p.x - down.px) / dtm / wH, vy = -(p.y - down.py) / dtm / wH;
      const m = Math.hypot(vx, vy), cap = 3.2;
      if (m > cap) { vx *= cap / m; vy *= cap / m; }
      const ux = (p.x - rect.water[0]) / wW, uy = 1 - (p.y - rect.water[1]) / wH;
      fluid.splatVel(Math.min(1, Math.max(0, ux)), Math.min(1, Math.max(0, uy)), 0.055, vx * 0.9, vy * 0.9);
      audio.stir(m / cap);
      if (p.y < rect.water[1] + wH * 0.25) kick(Math.min(1, Math.max(0, ux)), Math.min(30, m * 14));
    }
    down.px = p.x; down.py = p.y; down.pt = now;
  });
  const up = (e: PointerEvent) => {
    if (!down) return;
    const d = down; down = null;
    if (e.type === 'pointerup' && d.moved < 9 && performance.now() - d.t < 450) { doGather(); }
  };
  hero.addEventListener('pointerup', up);
  hero.addEventListener('pointercancel', () => { down = null; });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { gatherer.release(); }
  });

  // ---------- pointer ring (desktop only) ----------
  if (matchMedia('(hover:hover) and (pointer:fine)').matches && !RM) {
    const ring = document.createElement('div'); ring.className = 'ring'; ring.innerHTML = '<span>Click to gather</span>'; ring.setAttribute('aria-hidden', 'true');
    document.body.appendChild(ring);
    const lbl = ring.firstElementChild as HTMLElement;
    const rx = gsap.quickTo(ring, 'x', { duration: 0.28, ease: 'power3.out' }), ry = gsap.quickTo(ring, 'y', { duration: 0.28, ease: 'power3.out' });
    let placed = false;
    hit.addEventListener('pointermove', (e) => { if (!placed) { gsap.set(ring, { x: e.clientX, y: e.clientY }); placed = true; } rx(e.clientX); ry(e.clientY); });
    hit.addEventListener('pointerenter', () => ring.classList.add('on'));
    hit.addEventListener('pointerleave', () => { ring.classList.remove('on', 'down'); placed = false; });
    hit.addEventListener('pointerdown', () => { ring.classList.add('down'); lbl.textContent = 'Stirring'; });
    addEventListener('pointerup', () => { ring.classList.remove('down'); lbl.textContent = 'Click to gather'; });
  }

  // ---------- keep ----------
  const keep = () => {
    audio.paper();
    draw();
    const dp = canvas.width / rect.css[0];
    const mx = 36, top = 40;
    const sx = Math.max(0, (rect.tank[0] - mx) * dp), sy = Math.max(0, (rect.tank[1] - 10) * dp);
    const sw = Math.min(canvas.width - sx, (rect.tank[2] + mx * 2) * dp), sh = Math.min(canvas.height - sy, (rect.tank[3] + 50) * dp);
    const pad = 56 * dp, cap = 96 * dp;
    const out = document.createElement('canvas');
    out.width = Math.round(sw + pad * 2); out.height = Math.round(sh + pad + cap);
    const c = out.getContext('2d')!;
    c.fillStyle = '#f4f1ea'; c.fillRect(0, 0, out.width, out.height);
    c.drawImage(canvas, sx, sy, sw, sh, pad, pad, sw, sh);
    c.strokeStyle = 'rgba(20,22,30,.18)'; c.lineWidth = dp; c.strokeRect(pad - dp, pad - dp, sw + 2 * dp, sh + 2 * dp);
    const sentence = letters.map((l) => l.ch).join('').trim();
    c.fillStyle = '#16181f'; c.textBaseline = 'alphabetic';
    c.font = `italic 400 ${Math.round(30 * dp)}px ${DISPLAY}, Georgia, serif`;
    let s = sentence; while (c.measureText(s).width > sw * 0.78 && s.length > 4) s = s.slice(0, -2);
    if (s !== sentence) s += '...';
    c.fillText(s, pad, pad + sh + 52 * dp);
    c.font = `500 ${Math.round(13 * dp)}px Switzer, system-ui, sans-serif`; c.fillStyle = 'rgba(22,24,31,.6)';
    c.textAlign = 'right'; c.fillText('INKWELL', pad + sw, pad + sh + 52 * dp);
    out.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = 'inkwell-' + (sentence.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28) || 'still') + '.png';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, 'image/png');
    live.textContent = 'Saved a still of the water.';
    void top;
  };
  $('#keepBtn').addEventListener('click', keep);
  api.keep = keep;

  // ---------- drawing ----------
  const beadArr = new Float32Array(40);
  const draw = () => {
    for (let i = 0; i < 10; i++) {
      const b = beads[i];
      beadArr[i * 4] = b ? b.x : 0; beadArr[i * 4 + 1] = b ? b.y : 0; beadArr[i * 4 + 2] = b ? b.r : 1; beadArr[i * 4 + 3] = b ? b.ink : -1;
    }
    fluid.renderTank({ css: rect.css, dpr, tank: rect.tank, water: rect.water, wallT: rect.wallT, baseT: rect.baseT, beads: Array.from(beadArr), waves: wout, time: performance.now() / 1000 });
  };
  const renderOnce = () => { stepWaves(0.016); draw(); };

  // ---------- reduced motion: static stills ----------
  let stillTimer = 0, crisp = false;
  const bake = () => {
    fluid.clear(); gatherer.reset(); wh.fill(0); wvv.fill(0);
    crisp = false;
    if (letters.some((l) => l.ch.trim())) preroll(letters, 3.4, 0);
    wh.fill(0); wvv.fill(0); stepWaves(0.016);
    draw();
  };
  const scheduleStill = () => { clearTimeout(stillTimer); stillTimer = window.setTimeout(bake, 220); };
  const toggleStill = () => {
    crisp = !crisp;
    if (crisp) {
      gatherer.build(letters);
      fluid.clear(); fluid.stampMask(2.6);
      live.textContent = 'The sentence, gathered: ' + letters.map((l) => l.ch).join('');
    } else { fluid.clear(); preroll(letters, 3.4, 0); }
    draw();
  };

  // ---------- idle demo ----------
  let idleT: number[] = [];
  const clearIdle = () => { idleT.forEach(clearTimeout); idleT = []; };
  let demoIdx = 0;
  const runDemo = () => {
    if (touched || !visible) { if (!touched) idleT.push(window.setTimeout(runDemo, 4000)); return; }
    setDemo(demoIdx++);
    const n = enqueue(0, 0.14, performance.now() / 1000 + 0.2);
    const writeMs = n * 140 + 700;
    idleT.push(window.setTimeout(() => { if (!touched && visible) { gatherer.start(letters); audio.gather(); } }, writeMs + 4200));
    idleT.push(window.setTimeout(runDemo, writeMs + 4200 + 5600 + 7500));
  };

  // ---------- adaptive quality, fps telemetry ----------
  let visible = true, last = 0, acc = 0, frames = 0, low = 0, high = 0, fps = 60;
  const fpsHist: number[] = [];
  const changeTier = (t: number) => { tier = t; resize(); };
  const adapt = (f: number) => {
    fpsHist.push(f); if (fpsHist.length > 30) fpsHist.shift();
    if (f < 28) { low += 2; high = 0; } else if (f < 46) { low++; high = 0; } else if (f > 57) { high++; low = 0; } else { low = 0; high = 0; }
    if (low >= 2 && tier < TIERS.length - 1) { changeTier(tier + 1); low = 0; }
    else if (high >= 9 && tier > startTier) { changeTier(tier - 1); high = 0; }
  };
  const frame = (ts: number) => {
    requestAnimationFrame(frame);
    if (!visible || document.hidden || fluid.lost) { last = ts; return; }
    const dt = Math.min(0.05, (ts - last) / 1000 || 0.016); last = ts;
    const now = performance.now() / 1000;
    // spawn beads
    while (queue.length && queue[0].at <= now) {
      const q = queue.shift()!;
      beads.push({ x: rect.water[0] + q.x01 * (rect.water[2] - rect.water[0]), y: -16, vy: 60, ink: q.ink, amount: q.amount, r: 5.2 + 2.6 * q.amount, ch: q.ch, x01: q.x01 });
    }
    for (let i = beads.length - 1; i >= 0; i--) {
      const b = beads[i];
      b.vy += 2900 * dt; b.y += b.vy * dt;
      if (b.y + b.r * 0.9 >= rect.water[1]) { impact(b.x01, b.ink, b.amount, b.ch); beads.splice(i, 1); }
    }
    stepWaves(dt);
    gatherer.update(dt);
    fluid.step(dt);
    draw();
    frames++; acc += dt;
    if (acc >= 1) { fps = frames / acc; frames = 0; acc = 0; adapt(fps); }
  };

  // ---------- go ----------
  new ResizeObserver(() => { resize(); if (RM) renderOnce(); }).observe(hero);
  new IntersectionObserver((en) => { visible = en[0].isIntersecting; }, { threshold: 0.05 }).observe(hero);
  resize();
  api.stats = () => ({ fps: +fps.toFixed(1), tier, sim: [fluid.simW, fluid.simH], dye: [fluid.dyeW, fluid.dyeH], dpr, canvas: [canvas.width, canvas.height], aspect: +fluid.aspect.toFixed(2), history: fpsHist.slice(-8) });
  (window as any).__inkwell = { stats: () => api.stats(), fluid, gatherer, letters: () => letters, type: (s: string) => { input.focus(); input.value = ''; prev = ''; for (const ch of s) { input.value += ch; input.dispatchEvent(new Event('input')); } }, gather: () => doGather() };

  const first = POEMS[0];
  setDemo(0);
  demoIdx = 1;
  if (RM) {
    bake();
    hero.classList.add('ready');
    poster.classList.add('gone');
    $('#gatherBtn').setAttribute('data-rm', '1');
    return api;
  }
  void first;
  preroll(letters, 4.6, 4);
  // the last letters are still falling when the page opens
  {
    const xs = dropXs(letters);
    let k = 0;
    for (let i = letters.length - 4; i < letters.length; i++) {
      if (!letters[i].ch.trim()) continue;
      queue.push({ at: performance.now() / 1000 + 0.02 + k * 0.11, x01: xs[i], ink: letters[i].ink, amount: 1.1, ch: letters[i].ch });
      k++;
    }
  }
  requestAnimationFrame((t) => { last = t; frame(t); });
  hero.classList.add('ready');
  setTimeout(() => poster.classList.add('gone'), 120);
  idleT.push(window.setTimeout(() => { if (!touched) { gatherer.start(letters); audio.gather(); } }, 7200));
  idleT.push(window.setTimeout(runDemo, 7200 + 5600 + 7000));
  void lastInput;
  return api;
}
