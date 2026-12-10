// Soft procedural sound: a pentatonic plink for each drop, a quiet water bed, a shimmer when
// the ink gathers. Muted by default; the switch is the user gesture that unlocks audio.
const KEY = 'inkwell.sound';
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

class InkAudio {
  ctx: AudioContext | null = null;
  master!: GainNode; send!: GainNode; bed!: GainNode;
  on = false;
  private last = 0;
  private voices = 0;
  get remembered() { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } }

  private init() {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 6;
    this.master.connect(comp); comp.connect(ctx.destination);
    // small feedback delay as a cheap room
    const dly = ctx.createDelay(1); dly.delayTime.value = 0.31;
    const fb = ctx.createGain(); fb.gain.value = 0.34;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    this.send = ctx.createGain(); this.send.gain.value = 0.5;
    this.send.connect(dly); dly.connect(lp); lp.connect(fb); fb.connect(dly); lp.connect(this.master);
    // water bed: filtered noise with a slow swell
    const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.12; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 0.6;
    this.bed = ctx.createGain(); this.bed.gain.value = 0.05;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11;
    const lg = ctx.createGain(); lg.gain.value = 0.025; lfo.connect(lg); lg.connect(this.bed.gain); lfo.start();
    src.connect(bp); bp.connect(this.bed); this.bed.connect(this.master); src.start();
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
      this.master.gain.cancelScheduledValues(this.ctx!.currentTime);
      this.master.gain.setTargetAtTime(0.75, this.ctx!.currentTime, 0.25);
    } else if (this.ctx) {
      this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
    }
  }

  private note(deg: number, oct = 0) { return 261.63 * Math.pow(2, (deg + oct * 12) / 12); }

  plink(ch: string, strength = 1) {
    const ctx = this.ctx;
    if (!this.on || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (now - this.last < 0.045 || this.voices > 7) return;
    this.last = now; this.voices++;
    const idx = (ch.toLowerCase().charCodeAt(0) * 7) % SCALE.length;
    const f = this.note(SCALE[idx] - 12 + 2);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f * 1.7, now); o.frequency.exponentialRampToValueAtTime(f, now + 0.06);
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.01;
    const g = ctx.createGain(), g2 = ctx.createGain();
    const peak = 0.17 * strength;
    g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(peak, now + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    g2.gain.setValueAtTime(0.0001, now); g2.gain.exponentialRampToValueAtTime(peak * 0.28, now + 0.004); g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    o.connect(g); o2.connect(g2); g.connect(lp); g2.connect(lp); lp.connect(this.master); lp.connect(this.send);
    o.start(now); o2.start(now); o.stop(now + 1); o2.stop(now + 0.3);
    o.onended = () => { this.voices--; o.disconnect(); o2.disconnect(); g.disconnect(); g2.disconnect(); lp.disconnect(); };
  }

  gather() {
    const ctx = this.ctx;
    if (!this.on || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    [0, 4, 7, 12, 16].forEach((deg, i) => {
      const t = now + i * 0.13;
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = this.note(deg, 1);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
      o.connect(g); g.connect(lp); lp.connect(this.master); lp.connect(this.send);
      o.start(t); o.stop(t + 1.7);
      o.onended = () => { o.disconnect(); g.disconnect(); lp.disconnect(); };
    });
  }
}
export const audio = new InkAudio();
