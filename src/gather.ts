import { Fluid } from './fluid';
import { Letter, layoutLetters, drawMask, Layout } from './text';

const sm = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

/** The signature move: the ink re-gathers into the sentence, holds, then lets go. */
export class Gatherer {
  phase: 'idle' | 'in' | 'hold' | 'out' = 'idle';
  t = 0;
  tIn = 1.15; tHold = 2.6; tOut = 1.5;
  private a = document.createElement('canvas');
  private b = document.createElement('canvas');
  layout: Layout | null = null;
  box = { x: 0.05, y: 0.2, w: 0.9, h: 0.62 };
  private g0: number; private v0: number; private d0: number;
  constructor(public fluid: Fluid, private baseDamp = 0.22) { this.g0 = fluid.params.gravity; this.v0 = fluid.params.vorticity; this.d0 = fluid.params.diffusion; }
  private calm(k: number) { const p = this.fluid.params; p.gravity = this.g0 * (1 - 0.94 * k); p.vorticity = this.v0 * (1 - 0.9 * k); p.diffusion = this.d0 * (1 - k); p.advect = 1 - 0.9 * k * k; }

  maxLines = 3;
  build(letters: Letter[], maxW = 1400) {
    const f = this.fluid;
    const W = Math.round(Math.min(maxW, Math.max(f.dyeW, 640)));
    const H = Math.round(W / f.aspect);
    this.layout = layoutLetters(letters, W, H, this.box, this.maxLines);
    drawMask(this.layout, this.a, this.b);
    f.setMask(this.a, this.b);
    return this.layout;
  }
  start(letters: Letter[]) {
    if (!letters.some((l) => l.ch.trim())) return false;
    this.build(letters);
    this.phase = 'in'; this.t = 0;
    return true;
  }
  reset() { this.phase = 'idle'; const f = this.fluid; f.gather.amount = 0; f.gather.force = 0; f.params.wobble = 0; f.params.velDamp = this.baseDamp; this.calm(0); }
  release() { if (this.phase === 'in' || this.phase === 'hold') { this.phase = 'out'; this.t = 0; } }
  get active() { return this.phase !== 'idle'; }
  /** Hold a still frame of the gathered sentence (used for reduced motion). */
  setFinal() { this.phase = 'hold'; this.t = 0; this.fluid.gather.amount = 1; this.fluid.gather.force = 0; }

  update(dt: number) {
    const f = this.fluid, g = f.gather, p = f.params;
    if (this.phase === 'idle') return;
    this.t += dt;
    if (this.phase === 'in') {
      const k = sm(this.t / this.tIn);
      g.amount = k; g.force = k; p.wobble = 0; p.velDamp = this.baseDamp + 1.8 * k; this.calm(k);
      if (this.t >= this.tIn) { this.phase = 'hold'; this.t = 0; }
    } else if (this.phase === 'hold') {
      g.amount = 1; g.force = 0.55; p.wobble = 0; p.velDamp = this.baseDamp + 1.8; this.calm(1);
      if (this.t >= this.tHold) { this.phase = 'out'; this.t = 0; }
    } else {
      const k = 1 - sm(this.t / 0.35);
      g.amount = k; g.force = 0;
      p.wobble = 0.55 * Math.max(0, 1 - this.t / this.tOut);
      p.velDamp = this.baseDamp + 1.8 * k * 0.3; this.calm(k);
      if (this.t >= this.tOut) { this.phase = 'idle'; g.amount = 0; p.wobble = 0; p.velDamp = this.baseDamp; this.calm(0); }
    }
  }
}
