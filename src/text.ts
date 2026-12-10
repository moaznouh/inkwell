// Sentence layout and letter masks. The same layout decides where each bead falls and where
// the ink gathers, so a sentence that was dropped letter by letter re-forms in the same place.
export interface Letter { ch: string; ink: number }
export interface Glyph { ch: string; ink: number; x: number; w: number; base: number; line: number }
export interface Layout { size: number; glyphs: Glyph[]; W: number; H: number }

export const DISPLAY = 'Gambetta';
const meas = document.createElement('canvas').getContext('2d')!;
export const fontOf = (s: number) => `italic 400 ${s}px ${DISPLAY}, 'Iowan Old Style', Georgia, serif`;

/** Fit the letters inside box (fractions of W,H). Largest size that wraps to at most 3 lines. */
export function layoutLetters(letters: Letter[], W: number, H: number, box = { x: 0.05, y: 0.2, w: 0.9, h: 0.62 }, maxLines = 3): Layout {
  const text = letters.map((l) => l.ch).join('');
  const bw = W * box.w, bh = H * box.h;
  let size = Math.min(bh * 0.62, bw * 0.34);
  let lines: { s: number; e: number }[] = [];
  const wrap = (sz: number) => {
    meas.font = fontOf(sz);
    const out: { s: number; e: number }[] = [];
    const re = /\S+\s*/g;
    let m: RegExpExecArray | null;
    const words: { s: number; e: number }[] = [];
    while ((m = re.exec(text))) words.push({ s: m.index, e: m.index + m[0].length });
    if (!words.length) return { out: [{ s: 0, e: 0 }], ok: true };
    let lineStart = words[0].s, cur = lineStart, ok = true;
    for (const w of words) {
      const trial = text.slice(lineStart, w.e).trimEnd();
      if (meas.measureText(trial).width > bw && cur > lineStart) { out.push({ s: lineStart, e: cur }); lineStart = w.s; }
      cur = w.e;
      if (meas.measureText(text.slice(w.s, w.e).trimEnd()).width > bw) ok = false;
    }
    out.push({ s: lineStart, e: cur });
    return { out, ok };
  };
  for (let i = 0; i < 60; i++) {
    const r = wrap(size);
    lines = r.out;
    if (r.ok && r.out.length <= maxLines && r.out.length * size * 1.12 <= bh) break;
    size *= 0.93;
  }
  const lh = size * 1.12;
  const y0 = H * box.y + (bh - lines.length * lh) / 2;
  const glyphs: Glyph[] = new Array(letters.length);
  meas.font = fontOf(size);
  lines.forEach((ln, li) => {
    const str = text.slice(ln.s, ln.e).trimEnd();
    const lw = meas.measureText(str).width;
    const x0 = W * box.x + (bw - lw) / 2;
    for (let k = ln.s; k < ln.e; k++) {
      const a = meas.measureText(text.slice(ln.s, k)).width;
      const b = meas.measureText(text.slice(ln.s, k + 1)).width;
      glyphs[k] = { ch: letters[k].ch, ink: letters[k].ink, x: x0 + a, w: b - a, base: y0 + li * lh + size * 0.8, line: li };
    }
  });
  for (let k = 0; k < letters.length; k++) if (!glyphs[k]) glyphs[k] = { ch: letters[k].ch, ink: letters[k].ink, x: W * 0.5, w: 0, base: H * 0.5, line: 0 };
  return { size, glyphs, W, H };
}

const FILL = ['#f00', '#0f0', '#00f'];
export function drawMask(l: Layout, a: HTMLCanvasElement, b: HTMLCanvasElement) {
  for (const c of [a, b]) { c.width = l.W; c.height = l.H; }
  const ca = a.getContext('2d')!, cb = b.getContext('2d')!;
  for (const c of [ca, cb]) { c.globalCompositeOperation = 'source-over'; c.fillStyle = '#000'; c.fillRect(0, 0, l.W, l.H); c.globalCompositeOperation = 'lighter'; c.font = fontOf(l.size); c.textBaseline = 'alphabetic'; }
  for (const g of l.glyphs) {
    if (g.ch === ' ') continue;
    if (g.ink < 3) { ca.fillStyle = FILL[g.ink]; ca.fillText(g.ch, g.x, g.base); }
    else { cb.fillStyle = '#f00'; cb.fillText(g.ch, g.x, g.base); }
  }
}

export async function loadFonts() {
  try {
    await Promise.race([
      Promise.all([document.fonts.load(`italic 400 64px ${DISPLAY}`), document.fonts.load('400 16px Switzer'), document.fonts.load('500 16px Switzer')]),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
    await document.fonts.ready;
  } catch { /* fall back to system serif */ }
}
