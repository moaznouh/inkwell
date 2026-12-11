// Inkwell sound: everything is synthesized with Web Audio. Muted by default; the switch is the user gesture
// that unlocks audio (a saved "on" is honored only after the first gesture).
// Chain: voices -> master -> highpass -> compressor -> soft clip -> out, with one shared glassy room reverb.
//   letters hit the water  -> pitched plink (per letter, a little different each time) + a tiny splash tick
//   ink blooming           -> soft underwater swell, rate limited so a fast typist gets one bloom, not mush
//   stirring               -> filtered water swish that follows drag speed
//   ink gathers            -> glassy chime run over a rising shimmer
//   keep a still           -> paper slide, crease and a soft snap
const KEY = 'inkwell.sound';
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface Tone { f: number; t: number; d: number; peak: number; a?: number; to?: number; type?: OscillatorType; send?: number; pan?: number; lp?: number; detune?: number }

class InkAudio {
  ctx: AudioContext | null = null;
  on = false;
  private master!: GainNode; private verbIn!: GainNode; private noise!: AudioBuffer;
  private bed!: GainNode; private bedLp!: BiquadFilterNode; private swishG!: GainNode; private swishBp!: BiquadFilterNode;
  private last = 0; private voices = 0; private lastBloom = 0; private lastPaper = 0;
  private stirLevel = 0; private stirT = 0; private raf = 0; private activity = 0;
  get remembered() { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } }

  private init() {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = 0;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 60; hp.Q.value = 0.5;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 8; comp.attack.value = 0.003; comp.release.value = 0.2;
    const clip = ctx.createWaveShaper(); const cv = new Float32Array(2049); for (let i = 0; i < cv.length; i++) cv[i] = 0.85 * Math.tanh((i / 1024 - 1) / 0.85); clip.curve = cv; clip.oversample = '2x';
    this.master.connect(hp); hp.connect(comp); comp.connect(clip); clip.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    { const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    // bright glassy room, 2.2 s
    const verb = ctx.createConvolver(); this.verbIn = ctx.createGain(); this.verbIn.gain.value = 0.9;
    const len = Math.floor(ctx.sampleRate * 2.2), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < len; i++) { lp += (Math.random() * 2 - 1 - lp) * (0.7 - 0.55 * (i / len)); d[i] = lp * Math.pow(1 - i / len, 2.5) * 1.4; } }
    verb.buffer = ir; this.verbIn.connect(verb); const vo = ctx.createGain(); vo.gain.value = 0.55; verb.connect(vo); vo.connect(this.master);

    const nsrc = (rate = 1) => { const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.playbackRate.value = rate; s.start(0, Math.random() * 2); return s; };
    // underwater bed: a quiet dark water hum with a slow swell, opens a little while things are happening
    this.bedLp = ctx.createBiquadFilter(); this.bedLp.type = 'lowpass'; this.bedLp.frequency.value = 520; this.bedLp.Q.value = 0.5;
    const bhp = ctx.createBiquadFilter(); bhp.type = 'highpass'; bhp.frequency.value = 110;
    this.bed = ctx.createGain(); this.bed.gain.value = 0.11;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11; const lg = ctx.createGain(); lg.gain.value = 0.045; lfo.connect(lg); lg.connect(this.bed.gain); lfo.start();
    nsrc(0.7).connect(bhp).connect(this.bedLp).connect(this.bed); this.bed.connect(this.master);
    // stirring swish
    this.swishBp = ctx.createBiquadFilter(); this.swishBp.type = 'bandpass'; this.swishBp.frequency.value = 500; this.swishBp.Q.value = 0.9;
    const shp = ctx.createBiquadFilter(); shp.type = 'highpass'; shp.frequency.value = 160; const slp = ctx.createBiquadFilter(); slp.type = 'lowpass'; slp.frequency.value = 3200;
    this.swishG = ctx.createGain(); this.swishG.gain.value = 0;
    nsrc(1.0).connect(shp).connect(this.swishBp).connect(slp).connect(this.swishG); this.swishG.connect(this.master);
    const sd = ctx.createGain(); sd.gain.value = 0.25; this.swishG.connect(sd); sd.connect(this.verbIn);

    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend(); else if (this.on) this.ctx.resume();
    });
  }

  async set(on: boolean) {
    this.on = on;
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* private mode */ }
    if (on) {
      if (!this.ctx) this.init();
      await this.ctx!.resume();
      const t = this.ctx!.currentTime;
      this.master.gain.cancelScheduledValues(t); this.master.gain.setTargetAtTime(1.55, t, 0.2);
      if (!this.raf) this.loop();
    } else if (this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime); this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    }
  }

  private ok() { return !!this.ctx && this.on && this.ctx.state === 'running'; }
  private note(deg: number, oct = 0) { return 261.63 * Math.pow(2, (deg + oct * 12) / 12); }
  private route(n: AudioNode, pan: number, send: number) {
    const c = this.ctx!, p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); n.connect(p); p.connect(this.master);
    if (send > 0) { const s = c.createGain(); s.gain.value = send; p.connect(s); s.connect(this.verbIn); }
    return p;
  }
  private tone(o: Tone) {
    const c = this.ctx!; if (this.voices > 24) return;
    const osc = c.createOscillator(), g = c.createGain(), a = o.a ?? 0.004;
    osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(o.f, o.t); if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, o.t + Math.min(o.d * 0.5, 0.12)); if (o.detune) osc.detune.value = o.detune;
    g.gain.setValueAtTime(0.0001, o.t); g.gain.exponentialRampToValueAtTime(o.peak, o.t + a); g.gain.exponentialRampToValueAtTime(0.0001, o.t + a + o.d);
    let n: AudioNode = osc; if (o.lp) { const l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = o.lp; osc.connect(l); n = l; }
    n.connect(g); const p = this.route(g, o.pan || 0, o.send ?? 0.3);
    osc.start(o.t); osc.stop(o.t + a + o.d + 0.05); this.voices++;
    osc.onended = () => { this.voices--; try { g.disconnect(); p.disconnect(); } catch { /* done */ } };
  }
  private burst(t: number, o: { type?: BiquadFilterType; f: number; fTo?: number; q?: number; d: number; peak: number; a?: number; pan?: number; send?: number }) {
    const c = this.ctx!; if (this.voices > 24) return;
    const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(), a = o.a ?? 0.002;
    s.buffer = this.noise; fl.type = o.type || 'bandpass'; fl.frequency.setValueAtTime(o.f, t); if (o.fTo) fl.frequency.exponentialRampToValueAtTime(o.fTo, t + a + o.d); fl.Q.value = o.q ?? 1;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + o.d);
    s.connect(fl).connect(g); const p = this.route(g, o.pan || 0, o.send ?? 0);
    s.start(t, Math.random() * 2, a + o.d + 0.05); this.voices++;
    s.onended = () => { this.voices--; try { g.disconnect(); p.disconnect(); } catch { /* done */ } };
  }

  /** a drop hits the water: pitched to the letter, a little different every time */
  plink(ch: string, strength = 1) {
    if (!this.ok()) return;
    const ctx = this.ctx!, now = ctx.currentTime;
    if (now - this.last < 0.045 || this.voices > 20) return;
    this.last = now; this.activity = Math.min(1, this.activity + 0.2);
    const idx = (ch.toLowerCase().charCodeAt(0) * 7) % SCALE.length;
    const f = this.note(SCALE[idx] - 12 + 2) * Math.pow(2, rnd(-9, 9) / 1200);
    const v = strength * rnd(0.82, 1.1), pan = rnd(-0.5, 0.5);
    // bubble-like body: pitch falls into the note, then a glassy overtone, then the splash tick
    this.tone({ f: f * 1.8, to: f, t: now, d: 0.85, peak: 0.36 * v, a: 0.004, pan, send: 0.45, lp: 3600 });
    this.tone({ f: f * 2.76, t: now, d: 0.16, peak: 0.08 * v, a: 0.003, pan, send: 0.3 });
    this.tone({ f: f * 4.1, t: now + 0.004, d: 0.07, peak: 0.014 * v, a: 0.002, pan });
    this.burst(now, { type: 'bandpass', f: rnd(3200, 4600), q: 1.6, d: 0.02, peak: 0.2 * v, pan });
    this.burst(now + 0.01, { type: 'lowpass', f: 900, d: 0.09, peak: 0.2 * v, pan });
    if (now - this.lastBloom > 0.42) this.bloom(strength);
  }
  /** soft underwater bloom swell as the ink opens up */
  bloom(amount = 1) {
    if (!this.ok()) return;
    const ctx = this.ctx!, t = ctx.currentTime; this.lastBloom = t;
    const f = rnd(120, 190), k = clamp(amount, 0.5, 1.4);
    this.tone({ f, to: f * 1.18, t, a: 0.22, d: 0.8, peak: 0.22 * k, pan: rnd(-0.3, 0.3), send: 0.55, lp: 700 });
    this.burst(t, { type: 'bandpass', f: 260, fTo: 780, q: 0.8, a: 0.2, d: 0.7, peak: 0.12 * k, send: 0.5, pan: rnd(-0.4, 0.4) });
  }
  /** stirring: call while dragging with a 0..1 speed; the swish follows it and fades when you stop */
  stir(speed: number) {
    if (!this.ctx || !this.on) return;
    this.stirLevel = Math.max(this.stirLevel, clamp(speed)); this.stirT = performance.now();
    if (!this.raf) this.loop();
  }
  private loop = () => {
    this.raf = 0;
    const ctx = this.ctx; if (!ctx || !this.on) return;
    const t = ctx.currentTime, idle = performance.now() - this.stirT;
    const lvl = idle > 90 ? this.stirLevel * Math.exp(-(idle - 90) / 220) : this.stirLevel;
    if (idle > 700) this.stirLevel = 0; else if (idle > 90) this.stirLevel = lvl;
    this.swishG.gain.setTargetAtTime(Math.min(0.34, lvl * lvl * 0.36 + lvl * 0.05), t, 0.07);
    this.swishBp.frequency.setTargetAtTime(280 + lvl * 1700, t, 0.08);
    this.swishBp.Q.setTargetAtTime(0.7 + lvl * 0.8, t, 0.1);
    this.activity *= 0.96;
    this.bedLp.frequency.setTargetAtTime(480 + this.activity * 900 + lvl * 500, t, 0.25);
    this.raf = requestAnimationFrame(this.loop);
  };

  /** the ink re-forms into the sentence: rising shimmer, then a run of glass chimes */
  gather() {
    if (!this.ok()) return;
    const ctx = this.ctx!, now = ctx.currentTime + 0.02;
    this.burst(now, { type: 'bandpass', f: 700, fTo: 5200, q: 1.3, a: 0.9, d: 0.7, peak: 0.1, send: 0.6, pan: -0.15 });
    [0, 4, 7, 12, 16, 19].forEach((deg, i) => {
      const t = now + 0.55 + i * 0.11, f = this.note(deg, 1), pan = (i - 2.5) * 0.18;
      this.tone({ f, t, a: 0.003, d: 2.0, peak: 0.1, send: 0.85, pan, lp: 5200 });
      this.tone({ f: f * 2.76, t, a: 0.002, d: 0.55, peak: 0.03, send: 0.7, pan });
      this.tone({ f: f * 5.4, t, a: 0.002, d: 0.14, peak: 0.012, pan });
    });
    this.tone({ f: this.note(0, 2), t: now + 1.35, a: 0.01, d: 3.0, peak: 0.05, send: 1, type: 'triangle', lp: 4200 });
  }
  /** a plate in the gallery turns from bled ink to the crisp line, or back */
  plate(on: boolean) {
    if (!this.ok()) return;
    const t = this.ctx!.currentTime + 0.01;
    const deg = on ? [0, 7, 12] : [12, 7, 0];
    this.burst(t, { type: 'bandpass', f: on ? 900 : 4200, fTo: on ? 4200 : 900, q: 1.2, a: 0.25, d: 0.4, peak: 0.1, send: 0.5, pan: 0.1 });
    deg.forEach((d, i) => this.tone({ f: this.note(d, 1), t: t + 0.12 + i * 0.09, a: 0.003, d: 1.4, peak: 0.12, send: 0.85, pan: (i - 1) * 0.25, lp: 4800 }));
  }
  /** keep a still: a sheet slides, creases, and is set down */
  paper() {
    if (!this.ok()) return;
    const t = this.ctx!.currentTime + 0.01; if (t - this.lastPaper < 0.3) return; this.lastPaper = t;
    this.burst(t, { type: 'highpass', f: 2600, a: 0.06, d: 0.34, peak: 0.14, pan: -0.2, send: 0.15 });
    this.burst(t, { type: 'bandpass', f: 1500, fTo: 900, q: 0.6, a: 0.05, d: 0.3, peak: 0.1, pan: -0.1 });
    for (let i = 0; i < 6; i++) this.burst(t + 0.18 + i * rnd(0.025, 0.05), { type: 'bandpass', f: rnd(3500, 7000), q: 2.2, d: rnd(0.012, 0.03), peak: rnd(0.07, 0.16), pan: rnd(-0.3, 0.3), a: 0.001 });
    this.burst(t + 0.5, { type: 'bandpass', f: 1800, q: 1.2, d: 0.05, peak: 0.2, send: 0.15 }); // set down
    this.tone({ f: 170, to: 90, t: t + 0.5, d: 0.1, peak: 0.22, send: 0.1 });
    this.burst(t + 0.52, { type: 'highpass', f: 4800, a: 0.01, d: 0.16, peak: 0.06, send: 0.2 });
  }
}
export const audio = new InkAudio();
