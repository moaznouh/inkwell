import * as S from './shaders';

type Fmt = { internal: number; format: number; type: number };
export interface FBO { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number; tx: number; ty: number }
export interface DFBO { read: FBO; write: FBO; swap(): void }

// Ink colors: optical absorption per RGB channel (Beer-Lambert), so thin ink is a tint and
// thick ink goes dark. Order: iron-gall, indigo, sepia, vermilion.
export const INKS = [
  { id: 'iron', name: 'Iron-gall', note: 'blue-black, deepens as it dries', abs: [1.05, 1.02, 0.86], bead: [0.07, 0.08, 0.12], css: '#16181f' },
  { id: 'indigo', name: 'Indigo', note: 'the old dye of sailors and scribes', abs: [1.55, 0.98, 0.30], bead: [0.12, 0.16, 0.42], css: '#243a8a' },
  { id: 'sepia', name: 'Sepia', note: 'warm brown, from cuttlefish ink', abs: [0.50, 0.95, 1.55], bead: [0.36, 0.20, 0.09], css: '#7a4a24' },
  { id: 'vermilion', name: 'Vermilion', note: 'the red of seals and marginalia', abs: [0.10, 1.12, 1.55], bead: [0.80, 0.20, 0.12], css: '#d8452c' },
] as const;

class Prog {
  p: WebGLProgram;
  private loc = new Map<string, WebGLUniformLocation | null>();
  constructor(private gl: WebGL2RenderingContext, frag: string) {
    const mk = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => i + 1 + ' ' + l).join('\n'));
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, mk(gl.VERTEX_SHADER, S.VERT));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, frag));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    this.p = p;
  }
  use() { this.gl.useProgram(this.p); return this; }
  private l(n: string) {
    if (!this.loc.has(n)) this.loc.set(n, this.gl.getUniformLocation(this.p, n));
    return this.loc.get(n)!;
  }
  f(n: string, ...v: number[]) {
    const g = this.gl, l = this.l(n);
    if (l === null) return this;
    if (v.length === 1) g.uniform1f(l, v[0]);
    else if (v.length === 2) g.uniform2f(l, v[0], v[1]);
    else if (v.length === 3) g.uniform3f(l, v[0], v[1], v[2]);
    else g.uniform4f(l, v[0], v[1], v[2], v[3]);
    return this;
  }
  fv(n: string, size: 3 | 4, a: number[]) {
    const l = this.l(n);
    if (l === null) return this;
    if (size === 3) this.gl.uniform3fv(l, a); else this.gl.uniform4fv(l, a);
    return this;
  }
  t(n: string, unit: number, tex: WebGLTexture) {
    const g = this.gl, l = this.l(n);
    g.activeTexture(g.TEXTURE0 + unit);
    g.bindTexture(g.TEXTURE_2D, tex);
    if (l !== null) g.uniform1i(l, unit);
    return this;
  }
}

export interface FluidParams {
  gravity: number;     // height units / s^2 per unit of ink
  vorticity: number;
  diffusion: number;   // fraction of the laplacian per step
  advect: number;      // 1 = water carries ink, 0 = ink stays put
  velDamp: number;
  dyeDecay: number;    // fraction per second
  jacobi: number;
  wobble: number;
}

export class Fluid {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  aspect: number;
  simW = 0; simH = 0; dyeW = 0; dyeH = 0;
  params: FluidParams = { gravity: 0.42, vorticity: 22, diffusion: 0.04, advect: 1, velDamp: 0.22, dyeDecay: 0.010, jacobi: 20, wobble: 0 };
  gather = { amount: 0, force: 0, target: 2.6 };
  time = 0;
  vel!: DFBO; dye!: DFBO; pred!: FBO; pressure!: DFBO; div!: FBO; curl!: FBO;
  private fR!: Fmt; private fRG!: Fmt; private fRGBA!: Fmt;
  private progs: Record<string, Prog> = {};
  private maskA: WebGLTexture; private maskB: WebGLTexture; private blackTex: WebGLTexture;
  private waveTex: WebGLTexture;
  hasMask = false;
  lost = false;

  constructor(canvas: HTMLCanvasElement, opts: { aspect: number; simH: number; dyeH: number; preserve?: boolean }) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserve }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('no float render targets');
    gl.getExtension('OES_texture_float_linear');
    gl.bindVertexArray(gl.createVertexArray());
    this.fRGBA = { internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT };
    this.fRG = this.testFmt({ internal: gl.RG16F, format: gl.RG, type: gl.HALF_FLOAT }) ? { internal: gl.RG16F, format: gl.RG, type: gl.HALF_FLOAT } : this.fRGBA;
    this.fR = this.testFmt({ internal: gl.R16F, format: gl.RED, type: gl.HALF_FLOAT }) ? { internal: gl.R16F, format: gl.RED, type: gl.HALF_FLOAT } : this.fRGBA;
    if (!this.testFmt(this.fRGBA)) throw new Error('rgba16f not renderable');
    const P = (k: string, f: string) => (this.progs[k] = new Prog(gl, f));
    P('advVel', S.ADVECT_VEL); P('advDye', S.ADVECT_DYE); P('advFix', S.ADVECT_DYE_FIX);
    P('curl', S.CURL); P('forces', S.FORCES); P('div', S.DIVERGENCE); P('press', S.PRESSURE);
    P('grad', S.GRADSUB); P('scale', S.CLEAR_SCALE); P('copy', S.COPY); P('splat', S.SPLAT);
    P('post', S.DYE_POST); P('stamp', S.STAMP); P('tank', S.TANK); P('dish', S.DISH);
    this.blackTex = this.makeTex1(new Uint8Array([0, 0, 0, 255]), 1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST);
    this.maskA = this.blackTex; this.maskB = this.blackTex;
    this.waveTex = this.makeTex1(new Float32Array(256), 256, 1, gl.R16F, gl.RED, gl.FLOAT, gl.LINEAR);
    this.aspect = opts.aspect;
    this.alloc(opts.simH, opts.dyeH, true);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
  }

  private makeTex1(data: ArrayBufferView, w: number, h: number, internal: number, format: number, type: number, filter: number) {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    return t;
  }

  private testFmt(f: Fmt) {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, f.internal, 4, 4, 0, f.format, f.type, null);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb); gl.deleteTexture(t);
    return ok;
  }

  private fbo(w: number, h: number, f: Fmt): FBO {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, f.internal, w, h, 0, f.format, f.type, null);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo: fb, w, h, tx: 1 / w, ty: 1 / h };
  }
  private dfbo(w: number, h: number, f: Fmt): DFBO {
    const d: DFBO = { read: this.fbo(w, h, f), write: this.fbo(w, h, f), swap() { const t = d.read; d.read = d.write; d.write = t; } };
    return d;
  }
  private free(f: FBO | DFBO | undefined) {
    if (!f) return;
    const gl = this.gl;
    for (const x of 'read' in f ? [f.read, f.write] : [f]) { gl.deleteTexture(x.tex); gl.deleteFramebuffer(x.fbo); }
  }

  private draw(target: FBO | null) {
    const gl = this.gl;
    if (target) { gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo); gl.viewport(0, 0, target.w, target.h); }
    else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvas.width, this.canvas.height); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** (Re)allocate all fields. Keeps the ink (stretched) when only the grid changes. */
  private alloc(simH: number, dyeH: number, fresh: boolean) {
    const a = this.aspect;
    const sH = Math.max(24, Math.round(simH)), sW = Math.max(24, Math.round(simH * a));
    const dH = Math.max(32, Math.round(dyeH)), dW = Math.max(32, Math.round(dyeH * a));
    const oldDye = fresh ? undefined : this.dye, oldVel = fresh ? undefined : this.vel;
    const oldSimH = this.simH;
    const newVel = this.dfbo(sW, sH, this.fRG);
    const newDye = this.dfbo(dW, dH, this.fRGBA);
    if (oldDye) { this.progs.copy.use().t('uTex', 0, oldDye.read.tex); this.draw(newDye.read); }
    if (oldVel) { this.progs.scale.use().t('uTex', 0, oldVel.read.tex).f('uK', sH / oldSimH); this.draw(newVel.read); }
    this.free(oldDye); this.free(oldVel); this.free(this.pred); this.free(this.pressure); this.free(this.div); this.free(this.curl);
    this.vel = newVel; this.dye = newDye;
    this.pred = this.fbo(dW, dH, this.fRGBA);
    this.pressure = this.dfbo(sW, sH, this.fR);
    this.div = this.fbo(sW, sH, this.fR);
    this.curl = this.fbo(sW, sH, this.fR);
    this.simW = sW; this.simH = sH; this.dyeW = dW; this.dyeH = dH;
  }
  setQuality(simH: number, dyeH: number) { if (Math.round(simH) !== this.simH || Math.round(dyeH) !== this.dyeH) this.alloc(simH, dyeH, false); }
  setAspect(a: number) { if (Math.abs(a - this.aspect) < 0.003) return; this.aspect = a; this.alloc(this.simH, this.dyeH, false); }

  clear() {
    const gl = this.gl;
    for (const f of [this.vel.read, this.vel.write, this.dye.read, this.dye.write, this.pressure.read, this.pressure.write]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.fbo); gl.viewport(0, 0, f.w, f.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }

  /** Upload letter masks. a: inks 0..2 as R,G,B. b: ink 3 as R. Both black background. */
  setMask(a: HTMLCanvasElement | null, b: HTMLCanvasElement | null) {
    const gl = this.gl;
    const up = (c: HTMLCanvasElement, old: WebGLTexture) => {
      const t = old === this.blackTex ? gl.createTexture()! : old;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    if (a && b) { this.maskA = up(a, this.maskA); this.maskB = up(b, this.maskB); this.hasMask = true; }
    else { this.hasMask = false; }
  }

  /** Add ink. x,y in 0..1 (y up), radius in height units. amount: 4 ink channels. */
  splatDye(x: number, y: number, radius: number, amount: number[]) {
    this.progs.splat.use().t('uTex', 0, this.dye.read.tex).f('uPoint', x, y).f('uColor', amount[0], amount[1], amount[2], amount[3]).f('uAspect', this.aspect).f('uRadius', radius);
    this.draw(this.dye.write); this.dye.swap();
  }
  /** Push the water. vx, vy in height units per second. */
  splatVel(x: number, y: number, radius: number, vx: number, vy: number) {
    const k = this.simH;
    this.progs.splat.use().t('uTex', 0, this.vel.read.tex).f('uPoint', x, y).f('uColor', vx * k, vy * k, 0, 0).f('uAspect', this.aspect).f('uRadius', radius);
    this.draw(this.vel.write); this.vel.swap();
  }
  stampMask(amount: number) {
    if (!this.hasMask) return;
    this.progs.stamp.use().t('uDye', 0, this.dye.read.tex).t('uMaskA', 1, this.maskA).t('uMaskB', 2, this.maskB).f('uAmt', amount);
    this.draw(this.dye.write); this.dye.swap();
  }

  step(dt: number) {
    const g = this.gl, P = this.progs, p = this.params;
    dt = Math.min(dt, 1 / 30);
    this.time += dt;
    g.disable(g.BLEND);
    const st = [this.vel.read.tx, this.vel.read.ty] as const;
    // forces
    P.curl.use().t('uVel', 0, this.vel.read.tex).f('uTexel', ...st); this.draw(this.curl);
    P.forces.use().t('uVel', 0, this.vel.read.tex).t('uCurl', 1, this.curl.tex).t('uDye', 2, this.dye.read.tex).t('uMaskA', 3, this.maskA).t('uMaskB', 4, this.maskB)
      .f('uTexel', ...st).f('uDt', dt).f('uVort', p.vorticity * (this.simH / 144)).f('uGravity', p.gravity * this.simH).f('uDamp', p.velDamp)
      .f('uGatherF', this.hasMask ? this.gather.force * this.simH * 0.9 : 0).f('uWobble', p.wobble * this.simH).f('uTime', this.time);
    this.draw(this.vel.write); this.vel.swap();
    // project
    P.div.use().t('uVel', 0, this.vel.read.tex).f('uTexel', ...st); this.draw(this.div);
    P.scale.use().t('uTex', 0, this.pressure.read.tex).f('uK', 0.8); this.draw(this.pressure.write); this.pressure.swap();
    P.press.use().t('uDiv', 1, this.div.tex).f('uTexel', ...st);
    for (let i = 0; i < p.jacobi; i++) { P.press.t('uP', 0, this.pressure.read.tex); this.draw(this.pressure.write); this.pressure.swap(); }
    P.grad.use().t('uP', 0, this.pressure.read.tex).t('uVel', 1, this.vel.read.tex).f('uTexel', ...st); this.draw(this.vel.write); this.vel.swap();
    // advect velocity
    P.advVel.use().t('uVel', 0, this.vel.read.tex).f('uTexel', ...st).f('uDt', dt).f('uDecay', 0); this.draw(this.vel.write); this.vel.swap();
    // advect dye (MacCormack)
    const dt2 = [this.dye.read.tx, this.dye.read.ty] as const;
    P.advDye.use().t('uVel', 0, this.vel.read.tex).t('uDye', 1, this.dye.read.tex).f('uTexel', ...st).f('uDt', dt).f('uOn', p.advect); this.draw(this.pred);
    P.advFix.use().t('uVel', 0, this.vel.read.tex).t('uDye', 1, this.dye.read.tex).t('uPred', 2, this.pred.tex).f('uTexel', ...st).f('uDyeTexel', ...dt2).f('uDt', dt).f('uOn', p.advect);
    this.draw(this.dye.write); this.dye.swap();
    // diffuse, fade, gather
    const ga = this.hasMask ? this.gather.amount : 0;
    P.post.use().t('uDye', 0, this.dye.read.tex).t('uMaskA', 1, this.maskA).t('uMaskB', 2, this.maskB).f('uTexel', ...dt2)
      .f('uDt', dt).f('uDiff', p.diffusion).f('uDecay', p.dyeDecay).f('uGather', ga).f('uTarget', this.gather.target).f('uR0', 6.5).f('uR1', 22);
    this.draw(this.dye.write); this.dye.swap();
  }

  private absArr() { return INKS.flatMap((i) => i.abs); }

  /** Draw the glass tank scene to the canvas. All rects in css pixels (y down). */
  renderTank(o: { css: [number, number]; dpr: number; tank: number[]; water: number[]; wallT: number; baseT: number; beads: number[]; waves: Float32Array | null; time: number }) {
    const gl = this.gl;
    if (o.waves) {
      gl.bindTexture(gl.TEXTURE_2D, this.waveTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RED, gl.FLOAT, o.waves);
    }
    const P = this.progs.tank.use();
    P.t('uDye', 0, this.dye.read.tex).t('uWave', 1, this.waveTex)
      .f('uCss', o.css[0], o.css[1]).f('uDpr', o.dpr).f('uTime', o.time).f('uWallT', o.wallT).f('uBaseT', o.baseT)
      .f('uTank', o.tank[0], o.tank[1], o.tank[2], o.tank[3]).f('uWater', o.water[0], o.water[1], o.water[2], o.water[3])
      .fv('uAbs', 3, this.absArr()).fv('uBeads', 4, o.beads).fv('uBeadCol', 3, INKS.flatMap((i) => i.bead));
    gl.disable(gl.BLEND);
    this.draw(null);
  }

  renderDish(o: { paper?: [number, number, number]; vig?: number; refr?: number } = {}) {
    const P = this.progs.dish.use();
    const pp = o.paper ?? [0.957, 0.945, 0.918];
    P.t('uDye', 0, this.dye.read.tex).fv('uAbs', 3, this.absArr()).f('uPaper', pp[0], pp[1], pp[2]).f('uRes', this.canvas.width, this.canvas.height).f('uVig', o.vig ?? 0.35).f('uRefr', o.refr ?? 1);
    this.draw(null);
  }

  /** Impact of one bead: ink blob, a short jet below it, and a push downward. x in 0..1, y near the top. */
  drop(x: number, ink: number, amount = 1, scale = 1, y = 0.992) {
    const a = [0, 0, 0, 0]; a[ink] = 3.0 * amount;
    this.splatDye(x, y, 0.017 * scale, a);
    const b = [0, 0, 0, 0]; b[ink] = 1.7 * amount;
    this.splatDye(x, y - 0.030 * scale, 0.011 * scale, b);
    this.splatVel(x, y - 0.012 * scale, 0.034 * scale, 0, -1.3 * Math.sqrt(amount));
  }
}
