// Fragment shaders for the ink-in-water simulation (WebGL2, GLSL ES 3.00).
// Techniques: Jos Stam "Stable Fluids" (1999), GPU Gems ch. 38 (Harris, "Fast Fluid Dynamics
// Simulation on the GPU"), vorticity confinement (Fedkiw et al. 2001), MacCormack advection
// with a limiter (Selle et al. 2008). All code here is written from those descriptions.

export const VERT = `#version 300 es
out vec2 vUv;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 o;
`;

// Semi-Lagrangian advection. Velocity is stored in grid cells per second, so a back-trace is
// uv - dt * v * texel. Used for the velocity field itself.
export const ADVECT_VEL = HEAD + `
uniform sampler2D uVel;
uniform vec2 uTexel;
uniform float uDt, uDecay;
void main(){
  vec2 v = texture(uVel, vUv).xy;
  vec2 c = vUv - uDt * v * uTexel;
  o = texture(uVel, c) / (1.0 + uDecay * uDt);
}`;

// Dye pass 1: plain semi-Lagrangian step (the predictor of MacCormack).
export const ADVECT_DYE = HEAD + `
uniform sampler2D uVel, uDye;
uniform vec2 uTexel;
uniform float uDt, uOn;
void main(){
  vec2 v = texture(uVel, vUv).xy * uOn;
  o = texture(uDye, vUv - uDt * v * uTexel);
}`;

// Dye pass 2: advect the prediction backwards, correct the error, clamp to the local range of
// the original field so no new extremes appear. This keeps filaments sharp.
export const ADVECT_DYE_FIX = HEAD + `
uniform sampler2D uVel, uDye, uPred;
uniform vec2 uTexel, uDyeTexel;
uniform float uDt, uOn;
void main(){
  vec2 v = texture(uVel, vUv).xy * uOn;
  vec2 back = v * uTexel * uDt;
  vec4 pred = texture(uPred, vUv);
  vec4 again = texture(uPred, vUv + back);
  vec4 orig = texture(uDye, vUv);
  vec4 res = pred + 0.5 * (orig - again);
  vec2 p0 = vUv - back;
  vec4 a = texture(uDye, p0 + vec2( uDyeTexel.x, 0.0));
  vec4 b = texture(uDye, p0 + vec2(-uDyeTexel.x, 0.0));
  vec4 c = texture(uDye, p0 + vec2(0.0,  uDyeTexel.y));
  vec4 d = texture(uDye, p0 + vec2(0.0, -uDyeTexel.y));
  vec4 e = texture(uDye, p0);
  vec4 lo = min(min(min(a, b), min(c, d)), e);
  vec4 hi = max(max(max(a, b), max(c, d)), e);
  o = clamp(res, lo, hi);
}`;

export const CURL = HEAD + `
uniform sampler2D uVel;
uniform vec2 uTexel;
void main(){
  float L = texture(uVel, vUv - vec2(uTexel.x, 0.0)).y;
  float R = texture(uVel, vUv + vec2(uTexel.x, 0.0)).y;
  float T = texture(uVel, vUv + vec2(0.0, uTexel.y)).x;
  float B = texture(uVel, vUv - vec2(0.0, uTexel.y)).x;
  o = vec4(0.5 * ((R - L) - (T - B)), 0.0, 0.0, 1.0);
}`;

// All body forces in one pass: vorticity confinement, buoyancy (ink is denser than water, so it
// sinks), gather pull toward the letter mask, a gentle wobble when the letters let go, damping.
export const FORCES = HEAD + `
uniform sampler2D uVel, uCurl, uDye, uMaskA, uMaskB;
uniform vec2 uTexel;
uniform float uDt, uVort, uGravity, uDamp, uGatherF, uWobble, uTime;
float M(vec2 uv, float lod){
  vec4 a = textureLod(uMaskA, uv, lod);
  vec4 b = textureLod(uMaskB, uv, lod);
  return a.r + a.g + a.b + b.r;
}
vec2 grad(vec2 uv, float lod, float off){
  float dx = M(uv + vec2(off, 0.0), lod) - M(uv - vec2(off, 0.0), lod);
  float dy = M(uv + vec2(0.0, off), lod) - M(uv - vec2(0.0, off), lod);
  return vec2(dx, dy) / (2.0 * off);
}
void main(){
  vec2 v = texture(uVel, vUv).xy;
  float cL = texture(uCurl, vUv - vec2(uTexel.x, 0.0)).x;
  float cR = texture(uCurl, vUv + vec2(uTexel.x, 0.0)).x;
  float cT = texture(uCurl, vUv + vec2(0.0, uTexel.y)).x;
  float cB = texture(uCurl, vUv - vec2(0.0, uTexel.y)).x;
  float c = texture(uCurl, vUv).x;
  vec2 N = 0.5 * vec2(abs(cR) - abs(cL), abs(cT) - abs(cB));
  N /= length(N) + 1e-4;
  v += vec2(N.y, -N.x) * c * uVort * uDt;
  vec4 d = texture(uDye, vUv);
  float rho = d.x + d.y + d.z + d.w;
  v.y -= uGravity * rho * uDt;
  if (uWobble > 0.0) {
    vec2 q = vUv * vec2(9.0, 6.0);
    vec2 w = vec2(sin(q.y * 2.3 + uTime * 3.1 + sin(q.x * 1.7)), cos(q.x * 2.1 - uTime * 2.7 + sin(q.y * 1.3)));
    v += w * uWobble * min(rho, 1.0) * uDt;
  }
  if (uGatherF > 0.0) {
    vec2 g = grad(vUv, 4.0, 0.004) * 0.35 + grad(vUv, 6.0, 0.012) * 1.1 + grad(vUv, 8.0, 0.05) * 2.2;
    float pres = smoothstep(0.01, 0.25, rho);
    v += g * uGatherF * pres * uDt;
  }
  v /= (1.0 + uDamp * uDt);
  o = vec4(v, 0.0, 1.0);
}`;

export const DIVERGENCE = HEAD + `
uniform sampler2D uVel;
uniform vec2 uTexel;
void main(){
  vec2 vL = vUv - vec2(uTexel.x, 0.0);
  vec2 vR = vUv + vec2(uTexel.x, 0.0);
  vec2 vT = vUv + vec2(0.0, uTexel.y);
  vec2 vB = vUv - vec2(0.0, uTexel.y);
  vec2 C = texture(uVel, vUv).xy;
  float L = texture(uVel, vL).x;
  float R = texture(uVel, vR).x;
  float T = texture(uVel, vT).y;
  float B = texture(uVel, vB).y;
  if (vL.x < 0.0) L = -C.x;
  if (vR.x > 1.0) R = -C.x;
  if (vT.y > 1.0) T = -C.y;
  if (vB.y < 0.0) B = -C.y;
  o = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
}`;

export const PRESSURE = HEAD + `
uniform sampler2D uP, uDiv;
uniform vec2 uTexel;
void main(){
  float L = texture(uP, vUv - vec2(uTexel.x, 0.0)).x;
  float R = texture(uP, vUv + vec2(uTexel.x, 0.0)).x;
  float T = texture(uP, vUv + vec2(0.0, uTexel.y)).x;
  float B = texture(uP, vUv - vec2(0.0, uTexel.y)).x;
  float d = texture(uDiv, vUv).x;
  o = vec4((L + R + B + T - d) * 0.25, 0.0, 0.0, 1.0);
}`;

export const GRADSUB = HEAD + `
uniform sampler2D uP, uVel;
uniform vec2 uTexel;
void main(){
  float L = texture(uP, vUv - vec2(uTexel.x, 0.0)).x;
  float R = texture(uP, vUv + vec2(uTexel.x, 0.0)).x;
  float T = texture(uP, vUv + vec2(0.0, uTexel.y)).x;
  float B = texture(uP, vUv - vec2(0.0, uTexel.y)).x;
  vec2 v = texture(uVel, vUv).xy - 0.5 * vec2(R - L, T - B);
  o = vec4(v, 0.0, 1.0);
}`;

export const CLEAR_SCALE = HEAD + `
uniform sampler2D uTex;
uniform float uK;
void main(){ o = texture(uTex, vUv) * uK; }`;

export const COPY = HEAD + `
uniform sampler2D uTex;
void main(){ o = texture(uTex, vUv); }`;

export const SPLAT = HEAD + `
uniform sampler2D uTex;
uniform vec2 uPoint;
uniform vec4 uColor;
uniform float uAspect, uRadius;
void main(){
  vec2 p = vUv - uPoint;
  p.x *= uAspect;
  float s = exp(-dot(p, p) / (uRadius * uRadius));
  o = texture(uTex, vUv) + uColor * s;
}`;

// Diffusion, slow fade, and the gather blend toward the crisp letter mask.
export const DYE_POST = HEAD + `
uniform sampler2D uDye, uMaskA, uMaskB;
uniform vec2 uTexel;
uniform float uDt, uDiff, uDecay, uGather, uTarget, uR0, uR1;
void main(){
  vec4 c = texture(uDye, vUv);
  vec4 l = texture(uDye, vUv - vec2(uTexel.x, 0.0));
  vec4 r = texture(uDye, vUv + vec2(uTexel.x, 0.0));
  vec4 t = texture(uDye, vUv + vec2(0.0, uTexel.y));
  vec4 b = texture(uDye, vUv - vec2(0.0, uTexel.y));
  vec4 d = c + uDiff * (l + r + t + b - 4.0 * c);
  d *= (1.0 - uDecay * uDt);
  if (uGather > 0.0) {
    vec4 m = vec4(textureLod(uMaskA, vUv, 0.0).rgb, textureLod(uMaskB, vUv, 0.0).r);
    float mm = min(m.x + m.y + m.z + m.w, 1.0);
    float k = 1.0 - exp(-uDt * (uR0 + uR1 * mm) * uGather);
    d = mix(d, m * uTarget, k);
  }
  o = max(d, vec4(0.0));
}`;

export const STAMP = HEAD + `
uniform sampler2D uDye, uMaskA, uMaskB;
uniform float uAmt;
void main(){
  vec4 m = vec4(textureLod(uMaskA, vUv, 0.0).rgb, textureLod(uMaskB, vUv, 0.0).r);
  o = texture(uDye, vUv) + m * uAmt;
}`;

const NOISE = `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}
`;

// The hero: a glass tank seen from the side, on a table, lit from a window at upper left.
export const TANK = HEAD + NOISE + `
uniform vec2 uCss;
uniform float uDpr, uTime, uWallT, uBaseT;
uniform vec4 uTank;   // x, y, w, h in css px, y down
uniform vec4 uWater;  // x0, y(surface), x1, y1(bottom)
uniform sampler2D uDye, uWave;
uniform vec3 uAbs[4];
uniform vec4 uBeads[10]; // x, y, r, ink (ink < 0 = off)
uniform vec3 uBeadCol[4];

float sdBox(vec2 p, vec2 b, vec4 r){
  r.xy = (p.x > 0.0) ? r.xy : r.zw;
  r.x = (p.y > 0.0) ? r.y : r.x;
  vec2 q = abs(p) - b + r.x;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r.x;
}
float horizonY(){ return uTank.y + uTank.w * 0.86; }
vec3 bg(vec2 p){
  float hz = horizonY();
  vec3 wall = vec3(0.957, 0.945, 0.918);
  float s = (p.x * 0.82 + p.y * 0.57) / max(uCss.x, 600.0);
  float band = smoothstep(0.26, 0.5, s) * smoothstep(0.95, 0.6, s);
  wall = mix(wall, vec3(0.99, 0.982, 0.955), band * 0.9);
  float t = smoothstep(hz - 1.5, hz + 1.5, p.y);
  float fade = smoothstep(hz, uCss.y, p.y);
  vec3 table = mix(vec3(0.918, 0.892, 0.84), vec3(0.957, 0.945, 0.918), pow(fade, 0.8));
  vec3 c = mix(wall, table, t);
  c *= 1.0 - 0.05 * exp(-abs(p.y - hz) / 1.4);
  return c;
}
void main(){
  vec2 p = vec2(gl_FragCoord.x, uCss.y * uDpr - gl_FragCoord.y) / uDpr;
  vec3 col = bg(p);
  float bottomY = uTank.y + uTank.w;
  float cx = uTank.x + uTank.z * 0.5;

  // contact shadow and a light patch cast by the water onto the table
  float onTable = smoothstep(bottomY - 6.0, bottomY + 3.0, p.y);
  vec2 sq = (p - vec2(cx + uTank.z * 0.05, bottomY + 9.0)) / vec2(uTank.z * 0.60, 20.0);
  float sh = exp(-dot(sq, sq) * 1.7);
  col *= 1.0 - 0.20 * sh * onTable;
  vec2 cq = (p - vec2(cx + uTank.z * 0.26, bottomY + 24.0)) / vec2(uTank.z * 0.26, 16.0);
  float cmask = exp(-dot(cq, cq) * 1.6) * onTable;
  vec3 tau = vec3(0.0);
  for (int i = 0; i < 6; i++){
    vec2 cuv = vec2(0.62 + 0.08 * float(i - 3) * 0.3, 0.12 + 0.15 * float(i));
    vec4 dd = texture(uDye, cuv);
    tau += uAbs[0] * dd.x + uAbs[1] * dd.y + uAbs[2] * dd.z + uAbs[3] * dd.w;
  }
  vec3 ltint = exp(-tau * 0.22);
  float cn = vnoise(p * vec2(0.03, 0.09) + vec2(uTime * 0.05, 0.0));
  col += mix(vec3(0.06), ltint, 0.6) * 0.10 * cmask * (0.7 + 0.5 * cn);

  // tank geometry
  vec2 c = p - vec2(cx, uTank.y + uTank.w * 0.5);
  float dOuter = sdBox(c, uTank.zw * 0.5, vec4(2.0, 18.0, 2.0, 18.0));
  float innerTop = uTank.y - 60.0;
  float innerBottom = bottomY - uBaseT;
  vec2 ic = p - vec2(cx, (innerTop + innerBottom) * 0.5);
  float dInner = sdBox(ic, vec2(uTank.z * 0.5 - uWallT, (innerBottom - innerTop) * 0.5), vec4(0.0, 8.0, 0.0, 8.0));

  // water
  float wu = clamp((p.x - uWater.x) / (uWater.z - uWater.x), 0.0, 1.0);
  float wv = texture(uWave, vec2(wu, 0.5)).r;
  float edge = min(p.x - uWater.x, uWater.z - p.x);
  float sy = uWater.y - wv - 5.0 * exp(-max(edge, 0.0) / 3.5);
  vec2 suv = vec2(wu, clamp(1.0 - (p.y - uWater.y) / (uWater.w - uWater.y), 0.0, 1.0));
  float depth = clamp((p.y - uWater.y) / (uWater.w - uWater.y), 0.0, 1.0);

  vec2 px = vec2(2.0 / (uWater.z - uWater.x), 2.0 / (uWater.w - uWater.y));
  vec4 d0 = texture(uDye, suv);
  vec4 dx = texture(uDye, suv + vec2(px.x, 0.0));
  vec4 dy = texture(uDye, suv + vec2(0.0, px.y));
  float s0 = d0.x + d0.y + d0.z + d0.w;
  vec2 refr = vec2((dx.x + dx.y + dx.z + dx.w) - s0, -((dy.x + dy.y + dy.z + dy.w) - s0)) * 9.0;
  vec3 tauW = uAbs[0] * d0.x + uAbs[1] * d0.y + uAbs[2] * d0.z + uAbs[3] * d0.w;
  vec3 T = exp(-tauW);

  vec3 behind = bg(p + refr + vec2(0.0, -7.0));
  vec3 wt = mix(vec3(0.935, 0.965, 0.975), vec3(0.835, 0.90, 0.935), pow(depth, 0.75));
  vec3 water = behind * wt;
  water += vec3(0.020, 0.030, 0.034) * (1.0 - depth) * 0.6;
  // window light slanting through the water, and a faint caustic web on the floor
  float q = p.x * 0.88 - p.y * 0.48;
  float shaft = pow(vnoise(vec2(q * 0.010, uTime * 0.035)), 2.2) * (1.0 - depth * 0.7);
  water += vec3(0.95, 0.99, 1.0) * shaft * 0.085;
  float rn = vnoise(p * 0.045 + vec2(uTime * 0.07, -uTime * 0.05)) + 0.5 * vnoise(p * 0.11 - vec2(uTime * 0.06, 0.0));
  float web = pow(1.0 - abs(rn - 0.78), 4.0) * smoothstep(0.7, 1.0, depth);
  water += vec3(0.9, 0.97, 1.0) * web * 0.045;
  // glass tints the water near the walls
  float wdist = min(p.x - uWater.x, uWater.z - p.x);
  water *= 1.0 - 0.07 * smoothstep(34.0, 0.0, wdist) * vec3(1.0, 0.7, 0.8);
  water *= T;
  // scattering: thin ink also lifts a little milky light, which keeps plumes soft
  water += (1.0 - T) * vec3(0.012, 0.014, 0.018) * (1.0 - depth * 0.5);
  float d1 = p.y - sy;
  float surf = smoothstep(6.0, 0.0, d1);
  water = mix(water, vec3(0.975, 0.985, 0.99), 0.40 * surf * smoothstep(-1.0, 0.5, d1));
  water *= 1.0 - 0.10 * exp(-abs(d1 - 1.0) / 1.2);
  // the box has depth: back edges of the glass, and the water's top face seen from slightly above
  float bx0 = uWater.x + 14.0, bx1 = uWater.z - 14.0, bTop = sy - 11.0, bBot = uWater.w - 13.0;
  float inBack = step(bx0, p.x) * step(p.x, bx1);
  float vline = (exp(-pow((p.x - bx0) / 1.1, 2.0)) + exp(-pow((p.x - bx1) / 1.1, 2.0))) * step(bTop, p.y) * step(p.y, bBot);
  water = mix(water, water * 0.93 + vec3(0.04), vline * 0.8);
  float hline = exp(-pow((p.y - bBot) / 1.1, 2.0)) * inBack;
  water = mix(water, water * 0.94 + vec3(0.05), hline * 0.8);
  vec3 air = col * vec3(0.992, 0.996, 0.998);
  float inWater = (1.0 - smoothstep(-0.6, 0.6, dInner)) * smoothstep(-0.8, 0.8, d1);
  vec3 inside = mix(air, water, inWater);
  float tf = smoothstep(bTop - 0.6, bTop + 0.6, p.y) * (1.0 - smoothstep(sy - 0.4, sy + 0.4, p.y)) * inBack;
  vec3 topCol = mix(vec3(0.905, 0.955, 0.972), vec3(0.965, 0.985, 0.99), smoothstep(bTop, sy, p.y));
  inside = mix(inside, topCol, tf * 0.92);
  inside += exp(-pow((p.y - bTop) / 1.0, 2.0)) * inBack * vec3(0.10);

  // glass front reflection (window streaks)
  float rx = (p.x - uTank.x) / uTank.z;
  float streak = exp(-pow((rx - 0.16) / 0.018, 2.0)) * 0.9 + exp(-pow((rx - 0.215) / 0.006, 2.0)) * 0.7 + exp(-pow((rx - 0.86) / 0.008, 2.0)) * 0.45;
  float ry = clamp((p.y - uTank.y) / uTank.w, 0.0, 1.0);
  inside += streak * 0.05 * smoothstep(0.0, 0.2, ry) * smoothstep(1.0, 0.6, ry);

  // walls and base
  float wallM = (1.0 - smoothstep(-0.5, 0.5, dOuter)) * smoothstep(-0.5, 0.5, dInner);
  float side = sign(c.x);
  vec3 g = bg(p - vec2(side * 6.0, 0.0)) * vec3(0.80, 0.885, 0.915);
  float isBase = smoothstep(innerBottom - 1.0, innerBottom + 1.0, p.y);
  g = mix(g, bg(p + vec2(0.0, -10.0)) * vec3(0.70, 0.82, 0.84), isBase);
  float eo = exp(-pow(dOuter + 0.8, 2.0) / 1.2);
  float ei = exp(-pow(dInner - 0.8, 2.0) / 1.0);
  g += vec3(0.62, 0.68, 0.70) * eo * 0.55;
  g += vec3(0.5) * ei * 0.28;
  g += vec3(0.5, 0.58, 0.6) * smoothstep(0.3, 0.0, abs(rx - 0.012)) * 0.25;
  g -= vec3(0.05, 0.03, 0.02) * smoothstep(0.0, 8.0, -dOuter) * 0.0;
  // rim highlight where the walls end at the top
  float rim = exp(-pow((p.y - uTank.y) / 1.6, 2.0));
  g += vec3(0.6) * rim * 0.6;
  col = mix(col, inside, 1.0 - smoothstep(-0.5, 0.5, dOuter));
  col = mix(col, g, wallM);

  // ink beads
  for (int i = 0; i < 10; i++){
    vec4 b = uBeads[i];
    if (b.w < 0.0) continue;
    vec2 q = (p - b.xy) / vec2(b.z, b.z * 1.18);
    float dd = length(q);
    float m = 1.0 - smoothstep(0.92, 1.0, dd);
    vec3 base = uBeadCol[int(b.w + 0.5)];
    float lit = 0.5 + 0.5 * dot(normalize(vec3(q, sqrt(max(1.0 - dd * dd, 0.0)))), normalize(vec3(-0.5, -0.7, 0.6)));
    vec3 bc = base * (0.7 + 0.5 * lit);
    bc += vec3(0.9) * smoothstep(0.34, 0.0, length(q - vec2(-0.38, -0.42))) * 0.7;
    col = mix(col, bc, m);
  }

  // paper grain and vignette
  col += (hash(floor(p * 1.0) + 7.0) - 0.5) * 0.020;
  vec2 vv = (p / uCss - 0.5);
  col *= 1.0 - 0.10 * dot(vv, vv);
  o = vec4(col, 1.0);
}`;

// Flat view from above: ink on wet paper. Used by the mini sim, the gallery stills and the card.
export const DISH = HEAD + NOISE + `
uniform sampler2D uDye;
uniform vec3 uAbs[4];
uniform vec3 uPaper;
uniform vec2 uRes;
uniform float uVig, uRefr;
void main(){
  vec2 uv = vUv;
  vec4 d0 = texture(uDye, uv);
  vec2 px = 1.5 / uRes;
  vec4 dx = texture(uDye, uv + vec2(px.x, 0.0));
  vec4 dy = texture(uDye, uv + vec2(0.0, px.y));
  float s0 = dot(d0, vec4(1.0));
  vec2 g = vec2(dot(dx, vec4(1.0)) - s0, dot(dy, vec4(1.0)) - s0);
  vec4 d = texture(uDye, uv - g * uRefr * px * 6.0);
  vec3 tau = uAbs[0] * d.x + uAbs[1] * d.y + uAbs[2] * d.z + uAbs[3] * d.w;
  vec3 T = exp(-tau);
  float n = vnoise(uv * uRes * 0.5) * 0.5 + vnoise(uv * uRes * 0.09) * 0.5;
  vec3 paper = uPaper * (0.985 + 0.03 * n);
  vec3 col = paper * T;
  col += (1.0 - T) * vec3(0.012, 0.014, 0.018);
  col += (hash(gl_FragCoord.xy) - 0.5) * 0.02;
  vec2 vv = uv - 0.5;
  col *= 1.0 - uVig * dot(vv, vv);
  o = vec4(col, 1.0);
}`;
