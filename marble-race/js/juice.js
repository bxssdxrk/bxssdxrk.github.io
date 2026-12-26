// juice.js — world-space marble rendering + pooled particle effects (owner: D)
//
// const juice = new Juice();            // optional: new Juice({ spriteScale: 3 })
// juice.drawMarble(ctx, info, s)        // s = { x, y, r, vx, vy, rot, highlighted, alpha=1, scale=1 }
//   info.flag  -> the flag (flags.js paintFlag) fills the whole sphere; falls back to the flag emoji
//   info.trail -> long, thick, soft Algodoo-style trail in that color (else the short speed streak)
// juice.impact(x, y, strength, color)   // strength 0..1 (values > 2 are treated as a speed in units/s)
// juice.pop(x, y, color)
// juice.update(dt); juice.drawEffects(ctx); juice.clear();
//
// Assumptions: ctx already has the camera transform; vx/vy are world units per second.

const TAU = Math.PI * 2;
const INK = '#1d2b53';
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif';

const MAXP = 600;   // particles
const MAXR = 32;    // shockwave rings
const MAXF = 24;    // flashes
const TRAIL = 10;   // trail samples per marble (short speed streak, plain looks)
const ATN = 40;     // Algodoo trail samples per marble (info.trail)
const ATRAIL_TIME = 0.32;   // seconds of history in an Algodoo trail (so length grows with speed)
const ATRAIL_MAX = 20;      // max Algodoo trail length, in marble radii (= 10 marble lengths)

// flags.js (owner E) is optional: load it if present, else fall back to flag emoji.
let FLAGS = null;          // module once loaded
let FLAG_CODES = null;     // Set of known codes
let flagsGen = 0;          // bumps when flags.js arrives, so cached sprites rebuild
import('./flags.js').then((m) => {
  if (!m || typeof m.paintFlag !== 'function') return;
  FLAGS = m;
  if (Array.isArray(m.COUNTRIES)) FLAG_CODES = new Set(m.COUNTRIES.map((c) => String(c.code).toUpperCase()));
  flagsGen++;
}).catch(() => { /* flags.js missing: emoji fallback */ });

function canPaintFlag(code) {
  if (!FLAGS || !code) return false;
  if (typeof FLAGS.hasFlag === 'function') { try { if (FLAGS.hasFlag(code)) return true; } catch (_) { /* ignore */ } }
  return !FLAG_CODES || FLAG_CODES.has(String(code).toUpperCase());
}
function codeToEmoji(code) {
  const c = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return '';
  return String.fromCodePoint(0x1f1e6 + c.charCodeAt(0) - 65, 0x1f1e6 + c.charCodeAt(1) - 65);
}

function mk(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

function parseHex(hex) {
  let h = String(hex || '#888888').replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [136, 136, 136];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(rgb, target, t) {
  return [
    Math.round(rgb[0] + (target - rgb[0]) * t),
    Math.round(rgb[1] + (target - rgb[1]) * t),
    Math.round(rgb[2] + (target - rgb[2]) * t),
  ];
}
function css(rgb, a = 1) { return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`; }

function isFlag(label) {
  if (!label) return false;
  const cp = label.codePointAt(0);
  return (cp >= 0x1f1e6 && cp <= 0x1f1ff) || (cp === 0x1f3f4 && label.length > 2);
}

function hash(n) {
  let x = (n + 1) * 2654435761;
  x ^= x >>> 13;
  x = Math.imul(x, 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

// ---------- sprite builders (all in sprite pixels; S = sprite px per world unit) ----------

function buildBody(info, r, S, labelOverride) {
  const R = r * S;
  const D = Math.ceil(R * 2 + 4);
  const c = mk(D, D);
  const g = c.getContext('2d');
  const m = D / 2;
  const rgb = parseHex(info.color);
  const label = labelOverride != null ? labelOverride : (info.label || '');

  g.save();
  g.beginPath();
  g.arc(m, m, R, 0, TAU);
  g.clip();

  // rotation-invariant base: slightly brighter center, deeper edge
  const base = g.createRadialGradient(m, m, 0, m, m, R);
  base.addColorStop(0, css(mix(rgb, 255, 0.12)));
  base.addColorStop(0.7, css(rgb));
  base.addColorStop(1, css(mix(rgb, 0, 0.18)));
  g.fillStyle = base;
  g.fillRect(0, 0, D, D);

  if (!label) {
    // classic cat's-eye swirl so rolling is visible on plain colored marbles
    const k = hash(info.id);
    g.translate(m, m);
    g.rotate(k * TAU);
    g.fillStyle = css(mix(rgb, 255, 0.55), 0.75);
    g.beginPath();
    g.moveTo(-R, -R * 0.1);
    g.bezierCurveTo(-R * 0.4, -R * 0.75, R * 0.25, R * 0.45, R, -R * 0.05);
    g.bezierCurveTo(R * 0.3, R * 0.15, -R * 0.35, -R * 0.35, -R, R * 0.12);
    g.closePath();
    g.fill();
    g.fillStyle = css(mix(rgb, 0, 0.35), 0.55);
    g.beginPath();
    g.moveTo(-R * 0.1, -R);
    g.bezierCurveTo(R * 0.5, -R * 0.4, -R * 0.45, R * 0.3, R * 0.15, R);
    g.bezierCurveTo(-R * 0.25, R * 0.3, R * 0.25, -R * 0.4, -R * 0.35, -R);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    for (let i = 0; i < 4; i++) {
      const a = hash(info.id * 7 + i) * TAU, d = (0.3 + 0.5 * hash(info.id * 13 + i)) * R;
      g.beginPath();
      g.arc(Math.cos(a) * d, Math.sin(a) * d, R * 0.06, 0, TAU);
      g.fill();
    }
  } else {
    // emoji / flag printed on the sphere, sized from the glyph's real bounding box
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    const probe = 100;
    g.font = `${probe}px ${EMOJI_FONT}`;
    const mt = g.measureText(label);
    const bl = mt.actualBoundingBoxLeft || probe * 0.5;
    const br = mt.actualBoundingBoxRight || probe * 0.5;
    const ba = mt.actualBoundingBoxAscent || probe * 0.8;
    const bd = mt.actualBoundingBoxDescent || probe * 0.2;
    const bw = Math.max(1, bl + br), bh = Math.max(1, ba + bd);
    let fs;
    if (isFlag(label)) {
      // cover the whole ball with the flag
      fs = probe * Math.max((R * 2.25) / bh, (R * 2.1) / bw);
    } else {
      // emoji fills most of the face, with a soft white "print" backing
      fs = probe * (R * 1.42) / Math.max(bw, bh);
      const wg = g.createRadialGradient(m, m, 0, m, m, R);
      wg.addColorStop(0, 'rgba(255,255,255,0.55)');
      wg.addColorStop(0.65, 'rgba(255,255,255,0.18)');
      wg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = wg;
      g.fillRect(0, 0, D, D);
    }
    const k = fs / probe;
    g.font = `${fs}px ${EMOJI_FONT}`;
    // center the ink box on the ball
    const cx = m - ((br - bl) / 2) * k;
    const cy = m + ((ba - bd) / 2) * k;
    g.fillText(label, cx, cy);
  }
  g.restore();
  return c;
}

function buildFlagBody(info, r, S) {
  // Algodoo "Countries" look: the flag fills the WHOLE sphere (rotates with the body)
  const R = r * S;
  const D = Math.ceil(R * 2 + 4);
  const c = mk(D, D);
  const g = c.getContext('2d');
  const m = D / 2;
  g.save();
  g.beginPath();
  g.arc(m, m, R, 0, TAU);
  g.clip();
  g.fillStyle = info.color || '#888';
  g.fillRect(0, 0, D, D);
  // true 3:2 flag covering the circle; the flag's center sits on the ball's center
  const h = R * 2.08, w = h * 1.5;
  try {
    // we cache the result ourselves, so prefer the uncached vector painter when E exports it
    const paint = typeof FLAGS.drawFlagVector === 'function' ? FLAGS.drawFlagVector : FLAGS.paintFlag;
    paint(g, info.flag, m - w / 2, m - h / 2, w, h);
  } catch (e) {
    g.restore();
    return null;
  }
  g.restore();
  // thin ink outline baked in (round, so rotation does not matter)
  const lw = Math.max(1.5, R * 0.075);
  g.strokeStyle = INK;
  g.lineWidth = lw;
  g.beginPath();
  g.arc(m, m, R - lw / 2, 0, TAU);
  g.stroke();
  return c;
}

function buildFlagShade(r, S) {
  // light, fixed gloss for flag marbles: soft edge shading + one soft specular, no heavy tint
  const R = r * S;
  const D = Math.ceil(R * 2 + 4);
  const c = mk(D, D);
  const g = c.getContext('2d');
  const m = D / 2;
  g.save();
  g.beginPath();
  g.arc(m, m, R, 0, TAU);
  g.clip();
  const sh = g.createRadialGradient(m - R * 0.3, m - R * 0.35, R * 0.2, m, m, R * 1.05);
  sh.addColorStop(0, 'rgba(255,255,255,0.14)');
  sh.addColorStop(0.55, 'rgba(255,255,255,0)');
  sh.addColorStop(0.85, 'rgba(10,20,60,0.10)');
  sh.addColorStop(1, 'rgba(10,20,60,0.32)');
  g.fillStyle = sh;
  g.fillRect(0, 0, D, D);
  g.restore();
  g.save();
  g.translate(m - R * 0.38, m - R * 0.44);
  g.rotate(-0.6);
  g.scale(1, 0.6);
  const sp = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.38);
  sp.addColorStop(0, 'rgba(255,255,255,0.8)');
  sp.addColorStop(0.5, 'rgba(255,255,255,0.3)');
  sp.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sp;
  g.beginPath();
  g.arc(0, 0, R * 0.38, 0, TAU);
  g.fill();
  g.restore();
  // re-assert the outline on top of the shading
  const lw = Math.max(1.5, R * 0.075);
  g.strokeStyle = INK;
  g.lineWidth = lw;
  g.beginPath();
  g.arc(m, m, R - lw / 2, 0, TAU);
  g.stroke();
  return c;
}

function buildShade(r, S) {
  // static lighting overlay (does not rotate): shading, rim light, specular, outline
  const R = r * S;
  const D = Math.ceil(R * 2 + 4);
  const c = mk(D, D);
  const g = c.getContext('2d');
  const m = D / 2;
  g.save();
  g.beginPath();
  g.arc(m, m, R, 0, TAU);
  g.clip();
  const sh = g.createRadialGradient(m - R * 0.35, m - R * 0.4, R * 0.1, m - R * 0.1, m - R * 0.1, R * 1.35);
  sh.addColorStop(0, 'rgba(255,255,255,0.28)');
  sh.addColorStop(0.42, 'rgba(255,255,255,0)');
  sh.addColorStop(0.72, 'rgba(10,20,60,0.16)');
  sh.addColorStop(1, 'rgba(10,20,60,0.55)');
  g.fillStyle = sh;
  g.fillRect(0, 0, D, D);
  // rim light, bottom right
  g.strokeStyle = 'rgba(255,255,255,0.5)';
  g.lineWidth = R * 0.12;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(m, m, R * 0.82, 0.05 * Math.PI, 0.45 * Math.PI);
  g.stroke();
  g.restore();
  // specular highlight
  g.save();
  g.translate(m - R * 0.36, m - R * 0.42);
  g.rotate(-0.6);
  const sp = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.42);
  sp.addColorStop(0, 'rgba(255,255,255,0.95)');
  sp.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  sp.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sp;
  g.scale(1, 0.62);
  g.beginPath();
  g.arc(0, 0, R * 0.42, 0, TAU);
  g.fill();
  g.restore();
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(m - R * 0.4, m - R * 0.46, R * 0.1, 0, TAU);
  g.fill();
  // chunky ink outline
  const lw = Math.max(2, R * 0.11);
  g.strokeStyle = INK;
  g.lineWidth = lw;
  g.beginPath();
  g.arc(m, m, R - lw / 2, 0, TAU);
  g.stroke();
  return c;
}

function buildShadow(r, S) {
  const R = r * S * 1.35;
  const D = Math.ceil(R * 2 + 2);
  const c = mk(D, D);
  const g = c.getContext('2d');
  const m = D / 2;
  const rg = g.createRadialGradient(m, m, 0, m, m, R);
  rg.addColorStop(0, 'rgba(20,30,70,0.38)');
  rg.addColorStop(0.55, 'rgba(20,30,70,0.2)');
  rg.addColorStop(1, 'rgba(20,30,70,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, D, D);
  return c;
}

function buildGlowDot(color, size = 64) {
  // soft colored dot used for trails, flashes and particles
  const c = mk(size, size);
  const g = c.getContext('2d');
  const m = size / 2;
  const rgb = Array.isArray(color) ? color : parseHex(color);
  const rg = g.createRadialGradient(m, m, 0, m, m, m);
  rg.addColorStop(0, css(mix(rgb, 255, 0.55), 1));
  rg.addColorStop(0.35, css(rgb, 0.8));
  rg.addColorStop(1, css(rgb, 0));
  g.fillStyle = rg;
  g.fillRect(0, 0, size, size);
  return c;
}

function buildChip(color, size = 32) {
  // solid cartoon particle: colored circle with ink edge and a tiny shine
  const c = mk(size, size);
  const g = c.getContext('2d');
  const m = size / 2;
  const rgb = parseHex(color);
  g.fillStyle = INK;
  g.beginPath(); g.arc(m, m, m - 0.5, 0, TAU); g.fill();
  g.fillStyle = css(rgb);
  g.beginPath(); g.arc(m, m, m - 3.5, 0, TAU); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.7)';
  g.beginPath(); g.arc(m - m * 0.3, m - m * 0.3, m * 0.22, 0, TAU); g.fill();
  return c;
}

function buildStar(size = 64, color = '#fff') {
  const c = mk(size, size);
  const g = c.getContext('2d');
  const m = size / 2;
  const rg = g.createRadialGradient(m, m, 0, m, m, m);
  rg.addColorStop(0, 'rgba(255,255,255,0.9)');
  rg.addColorStop(0.3, 'rgba(255,240,180,0.3)');
  rg.addColorStop(1, 'rgba(255,240,180,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, size, size);
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(m, 1); g.quadraticCurveTo(m, m, size - 1, m); g.quadraticCurveTo(m, m, m, size - 1);
  g.quadraticCurveTo(m, m, 1, m); g.quadraticCurveTo(m, m, m, 1);
  g.fill();
  return c;
}

// shared, lazily-built sprites
let WHITE_GLOW = null, GOLD_GLOW = null, STAR = null, CHIP_WHITE = null;
function shared() {
  if (WHITE_GLOW) return;
  WHITE_GLOW = buildGlowDot([255, 255, 255], 128);
  GOLD_GLOW = buildGlowDot([255, 210, 63], 128);
  STAR = buildStar(64, '#fff');
  CHIP_WHITE = buildChip('#ffffff');
}

// particle kinds
const K_SPARK = 0, K_CHIP = 1, K_STAR = 2, K_GLOW = 3;

export class Juice {
  constructor(opts = {}) {
    this.S = opts.spriteScale || 4;      // sprite px per world unit (camera zoom x DPR headroom)
    this.t = 0;
    this.frame = 0;
    this.marbles = new Map();            // id -> entry
    this.shadeByR = new Map();
    this.flagShadeByR = new Map();
    this.trailGrads = new Map();         // trail color -> CanvasGradient (unit length along +x)
    this.shadowByR = new Map();
    this.chips = new Map();              // color -> chip sprite
    this.glows = new Map();              // color -> glow sprite

    // particles (structure of arrays)
    this.n = 0;
    this.px = new Float32Array(MAXP); this.py = new Float32Array(MAXP);
    this.vx = new Float32Array(MAXP); this.vy = new Float32Array(MAXP);
    this.life = new Float32Array(MAXP); this.max = new Float32Array(MAXP);
    this.size = new Float32Array(MAXP); this.grav = new Float32Array(MAXP);
    this.drag = new Float32Array(MAXP);
    this.kind = new Uint8Array(MAXP);
    this.spr = new Array(MAXP).fill(null);
    this.cursor = 0;
    this._hlNow = 0;   // highlighted marbles drawn this frame
    this._hlPrev = 0;  // ...and last frame (a whole team can be highlighted: then skip the arrows)
    this._tx = new Float32Array(TRAIL + 1);
    this._ty = new Float32Array(TRAIL + 1);
    this._ax = new Float32Array(ATN + 2);
    this._ay = new Float32Array(ATN + 2);
    this._al = new Float32Array(ATN + 2);

    // rings
    this.rn = 0;
    this.rx = new Float32Array(MAXR); this.ry = new Float32Array(MAXR);
    this.r0 = new Float32Array(MAXR); this.r1 = new Float32Array(MAXR);
    this.rlife = new Float32Array(MAXR); this.rmax = new Float32Array(MAXR);
    this.rw = new Float32Array(MAXR); this.rdelay = new Float32Array(MAXR);
    this.rcol = new Array(MAXR).fill('#fff');

    // flashes
    this.fn = 0;
    this.fx = new Float32Array(MAXF); this.fy = new Float32Array(MAXF);
    this.frad = new Float32Array(MAXF); this.flife = new Float32Array(MAXF);
    this.fmax = new Float32Array(MAXF);
    this.fspr = new Array(MAXF).fill(null);
  }

  _streak(ctx, PX, PY, m, w0) {
    // left edge forward, right edge back; width tapers to 0 at the tail
    ctx.beginPath();
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < m; k++) {
        const i = pass === 0 ? k : m - 1 - k;
        const a = i === 0 ? 0 : i - 1, b = i === 0 ? 1 : i;
        let dx = PX[b] - PX[a], dy = PY[b] - PY[a];
        const L = Math.sqrt(dx * dx + dy * dy) || 1;
        dx /= L; dy /= L;
        const w = w0 * (1 - i / (m - 1)) * (pass === 0 ? 1 : -1);
        const qx = PX[i] - dy * w, qy = PY[i] + dx * w;
        if (k === 0 && pass === 0) ctx.moveTo(qx, qy); else ctx.lineTo(qx, qy);
      }
    }
    ctx.closePath();
    ctx.fill();
  }

  // ---------- caches ----------
  _entry(info, r) {
    const id = info.id;
    const rk = Math.round(r * 2) / 2;
    const flag = info.flag || '';
    const fr = flag && FLAGS && FLAGS.flagsRev ? FLAGS.flagsRev() : 0;   // state flag images arriving
    const key = rk + '|' + (info.label || '') + '|' + info.color + '|' + flag + '|' + (flag ? flagsGen + '.' + fr : 0);
    let e = this.marbles.get(id);
    if (!e) {
      e = {
        key: '', body: null, glow: null, flagBody: false, trailColor: '#fff', trail: new Float32Array(TRAIL * 2), head: 0, count: 0, lastFrame: -9,
        at: null, ah: 0, ac: 0, // Algodoo trail ring buffer (x, y, t), allocated on first use
      };
      this.marbles.set(id, e);
    }
    if (e.key !== key) {
      e.key = key;
      e.body = null;
      e.flagBody = false;
      if (flag && canPaintFlag(flag)) {
        e.body = buildFlagBody(info, rk, this.S);
        e.flagBody = !!e.body;
      }
      if (!e.body) {
        // no flags.js / unknown code: flag emoji printed on the ball (old look)
        // (flags.js loaded but the code is unknown: no flag emoji either, so the label or a plain marble)
        const lbl = flag ? (info.label || (FLAGS ? '' : codeToEmoji(flag))) : null;
        e.body = buildBody(info, rk, this.S, lbl);
      }
      e.glow = this._glow(info.color);
      e.trailColor = css(mix(parseHex(info.color), 255, 0.25));
      e.count = 0;
      e.ac = 0;
    }
    return e;
  }
  _flagShade(r) {
    const rk = Math.round(r * 2) / 2;
    let c = this.flagShadeByR.get(rk);
    if (!c) { c = buildFlagShade(rk, this.S); this.flagShadeByR.set(rk, c); }
    return c;
  }
  _trailGrad(ctx, color) {
    let g = this.trailGrads.get(color);
    if (!g) {
      const rgb = parseHex(color);
      g = ctx.createLinearGradient(0, 0, 1, 0);
      g.addColorStop(0, css(rgb, 0.95));
      g.addColorStop(0.2, css(rgb, 0.8));
      g.addColorStop(0.55, css(rgb, 0.38));
      g.addColorStop(0.8, css(rgb, 0.12));
      g.addColorStop(1, css(rgb, 0));
      this.trailGrads.set(color, g);
    }
    return g;
  }

  // Algodoo trail: time-windowed ring buffer -> one tapered path, filled with a cached gradient
  _sampleAlgo(e, x, y, r, fresh) {
    if (!e.at) e.at = new Float32Array(ATN * 3);
    const a = e.at;
    if (fresh || e.ac === 0) {
      e.ah = 0; e.ac = 1; a[0] = x; a[1] = y; a[2] = this.t;
      return;
    }
    const i = e.ah * 3;
    const dx = x - a[i], dy = y - a[i + 1];
    const d2 = dx * dx + dy * dy;
    if (d2 > r * r * 100) { // teleport: start over
      e.ah = 0; e.ac = 1; a[0] = x; a[1] = y; a[2] = this.t;
    } else if (d2 > r * r * 0.5) {
      e.ah = (e.ah + 1) % ATN;
      const j = e.ah * 3;
      a[j] = x; a[j + 1] = y; a[j + 2] = this.t;
      if (e.ac < ATN) e.ac++;
    }
  }
  _algoTrail(ctx, e, color, x, y, r, alpha) {
    const a = e.at;
    if (!a || e.ac < 1) return;
    const PX = this._ax, PY = this._ay, PL = this._al;
    const tMin = this.t - ATRAIL_TIME;
    const maxLen = r * ATRAIL_MAX;
    PX[0] = x; PY[0] = y; PL[0] = 0;
    let m = 1, len = 0, px = x, py = y, pt = this.t;
    for (let k = 0; k < e.ac; k++) {
      const idx = (((e.ah - k) % ATN) + ATN) % ATN * 3;
      let sx = a[idx], sy = a[idx + 1];
      const st = a[idx + 2];
      let stop = false;
      if (st < tMin) { // the window ends between the previous point and this sample: cut smoothly
        const span = pt - st;
        const f = span > 1e-6 ? (pt - tMin) / span : 0;
        sx = px + (sx - px) * f; sy = py + (sy - py) * f;
        stop = true;
      }
      let dx = sx - px, dy = sy - py;
      let d = Math.sqrt(dx * dx + dy * dy);
      if (d < 0.75) { pt = st; if (stop) break; continue; }
      if (len + d >= maxLen) {
        const f = (maxLen - len) / d;
        sx = px + dx * f; sy = py + dy * f; d *= f;
        stop = true;
      }
      len += d;
      PX[m] = sx; PY[m] = sy; PL[m] = len; m++;
      px = sx; py = sy; pt = st;
      if (stop || m >= ATN + 2) break;
    }
    if (m < 2 || len < r * 1.2) return;
    const grow = Math.min(1, (len - r * 1.2) / (r * 3));
    // two in-place [1 2 1]/4 smoothing passes (ends fixed): rounds off the corners from bounces
    for (let it = 0; it < 2; it++) {
      let ax = PX[0], ay = PY[0];
      for (let i = 1; i < m - 1; i++) {
        const bx = PX[i], by = PY[i];
        PX[i] = (ax + 2 * bx + PX[i + 1]) * 0.25;
        PY[i] = (ay + 2 * by + PY[i + 1]) * 0.25;
        ax = bx; ay = by;
      }
    }
    // one tapered path: left edge head->tail, right edge tail->head
    const w0 = r * 1.0;
    ctx.beginPath();
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < m; k++) {
        const i = pass === 0 ? k : m - 1 - k;
        // averaged tangent over a wide window (2 samples each way) keeps bounces from making spikes
        const i0 = i - 2 < 0 ? 0 : i - 2, i1 = i + 2 > m - 1 ? m - 1 : i + 2;
        let dx = PX[i1] - PX[i0], dy = PY[i1] - PY[i0];
        const L = Math.sqrt(dx * dx + dy * dy) || 1;
        dx /= L; dy /= L;
        const u = PL[i] / len;
        const w = w0 * (1 - 0.85 * u) * (pass === 0 ? 1 : -1);
        const qx = PX[i] - dy * w, qy = PY[i] + dx * w;
        if (k === 0 && pass === 0) ctx.moveTo(qx, qy); else ctx.lineTo(qx, qy);
      }
    }
    ctx.closePath();
    // gradient runs along the head->tail chord: map unit x onto it
    let cx = PX[m - 1] - x, cy = PY[m - 1] - y;
    let chord = Math.sqrt(cx * cx + cy * cy);
    if (chord < r) { // curled up: fall back to the first segment direction, arc length long
      cx = PX[1] - x; cy = PY[1] - y;
      const l1 = Math.sqrt(cx * cx + cy * cy) || 1;
      cx = (cx / l1) * len; cy = (cy / l1) * len; chord = len;
    }
    ctx.save();
    ctx.transform(cx, cy, -cy, cx, x, y);
    const grad = this._trailGrad(ctx, color);
    ctx.fillStyle = grad;
    ctx.globalAlpha = alpha * 0.8 * grow;
    ctx.fill();
    ctx.restore();
  }
  _shade(r) {
    const rk = Math.round(r * 2) / 2;
    let c = this.shadeByR.get(rk);
    if (!c) { c = buildShade(rk, this.S); this.shadeByR.set(rk, c); }
    return c;
  }
  _shadow(r) {
    const rk = Math.round(r * 2) / 2;
    let c = this.shadowByR.get(rk);
    if (!c) { c = buildShadow(rk, this.S); this.shadowByR.set(rk, c); }
    return c;
  }
  _chip(color) {
    let c = this.chips.get(color);
    if (!c) { c = buildChip(color); this.chips.set(color, c); }
    return c;
  }
  _glow(color) {
    let c = this.glows.get(color);
    if (!c) { c = buildGlowDot(color, 64); this.glows.set(color, c); }
    return c;
  }

  // ---------- marbles ----------
  drawMarble(ctx, info, s) {
    shared();
    const baseR = s.r || 14;
    const e = this._entry(info, baseR);
    const scale = s.scale == null ? 1 : s.scale;
    const alpha = s.alpha == null ? 1 : s.alpha;
    if (alpha <= 0.001 || scale <= 0.001) return;
    const r = baseR * scale;
    const x = s.x, y = s.y;
    const S = this.S;

    // --- trail samples (spatially spaced, so it is frame-rate independent) ---
    const tr = e.trail;
    const stale = e.lastFrame < this.frame - 2;
    if (stale) e.count = 0;   // not drawn recently: start fresh
    e.lastFrame = this.frame;
    const algo = !!info.trail;
    if (algo) this._sampleAlgo(e, x, y, baseR, stale);
    if (e.count === 0) {
      tr[0] = x; tr[1] = y; e.head = 0; e.count = 1;
    } else {
      const hx = tr[e.head * 2], hy = tr[e.head * 2 + 1];
      const dx = x - hx, dy = y - hy;
      const d2 = dx * dx + dy * dy;
      if (d2 > baseR * baseR * 64) { // teleport: reset
        tr[0] = x; tr[1] = y; e.head = 0; e.count = 1;
      } else if (d2 > baseR * baseR * 0.3) {
        e.head = (e.head + 1) % TRAIL;
        tr[e.head * 2] = x; tr[e.head * 2 + 1] = y;
        if (e.count < TRAIL) e.count++;
      }
    }

    const ga = ctx.globalAlpha;
    const vx = s.vx || 0, vy = s.vy || 0;
    const speed = Math.sqrt(vx * vx + vy * vy);
    const fast = Math.min(1, Math.max(0, (speed - 320) / 650));

    // --- Algodoo trail (info.trail): long, thick, soft, in the flag's main color ---
    if (algo) {
      this._algoTrail(ctx, e, info.trail, x, y, r, ga * alpha);
      ctx.globalAlpha = ga;
    } else
    // --- trail: one tapered streak polygon (marble color) + a bright core ---
    if (fast > 0.02 && e.count > 1) {
      const n = e.count;
      const PX = this._tx, PY = this._ty;
      PX[0] = x; PY[0] = y;
      let m = 1;
      for (let i = 0; i < n && m < TRAIL + 1; i++) {
        const idx = ((e.head - i) % TRAIL + TRAIL) % TRAIL;
        const tx = tr[idx * 2], ty = tr[idx * 2 + 1];
        const ddx = tx - PX[m - 1], ddy = ty - PY[m - 1];
        if (ddx * ddx + ddy * ddy < 1) continue;
        PX[m] = tx; PY[m] = ty; m++;
      }
      if (m > 1) {
        ctx.fillStyle = e.trailColor;
        ctx.globalAlpha = ga * alpha * fast * 0.5;
        this._streak(ctx, PX, PY, m, r * 0.95);
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = ga * alpha * fast * 0.45;
        this._streak(ctx, PX, PY, m, r * 0.42);
      }
    }

    // --- highlight glow (behind) ---
    const hl = !!s.highlighted;
    let pulse = 0;
    if (hl) this._hlNow++;
    const few = this._hlPrev <= 3;
    if (hl) {
      pulse = 0.5 + 0.5 * Math.sin(this.t * 5);
      const gr = r * (2.6 + pulse * 0.5);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = ga * alpha * (0.55 + pulse * 0.35);
      ctx.drawImage(GOLD_GLOW, x - gr, y - gr, gr * 2, gr * 2);
      ctx.globalCompositeOperation = 'source-over';
    }

    // --- drop shadow ---
    const shadow = this._shadow(baseR);
    const sw = (shadow.width / S) * scale;
    ctx.globalAlpha = ga * alpha;
    ctx.drawImage(shadow, x + r * 0.18 - sw / 2, y + r * 0.42 - sw / 2, sw, sw);

    // --- body (rotates) ---
    const bw = (e.body.width / S) * scale;
    const rot = s.rot || 0;
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.drawImage(e.body, -bw / 2, -bw / 2, bw, bw);
    ctx.rotate(-rot);
    // --- lighting (fixed) ---
    const shade = e.flagBody ? this._flagShade(baseR) : this._shade(baseR);
    const shw = (shade.width / S) * scale;
    ctx.drawImage(shade, -shw / 2, -shw / 2, shw, shw);

    // --- highlight ring + marker (front) ---
    if (hl) {
      const rr = r * (1.38 + pulse * 0.12);
      ctx.lineWidth = r * 0.36;
      ctx.strokeStyle = INK;
      ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke();
      ctx.lineWidth = r * 0.2;
      ctx.strokeStyle = '#ffd23f';
      ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke();
      if (few) {
      // orbiting sparkles
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const a = this.t * 2.4 + (i * TAU) / 3;
        const ss = r * 0.9;
        ctx.drawImage(STAR, Math.cos(a) * rr - ss / 2, Math.sin(a) * rr - ss / 2, ss, ss);
      }
      ctx.globalCompositeOperation = 'source-over';
      // bobbing arrow above
      const ay = -r * (2.5 + 0.35 * Math.sin(this.t * 6));
      const aw = r * 0.75;
      ctx.beginPath();
      ctx.moveTo(-aw, ay - aw * 1.1);
      ctx.lineTo(aw, ay - aw * 1.1);
      ctx.lineTo(0, ay);
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.lineWidth = r * 0.22;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.fillStyle = '#ffd23f';
      ctx.fill();
      }
    }
    ctx.translate(-x, -y);
    ctx.globalAlpha = ga;
  }

  // ---------- particle emitters ----------
  _spawn(kind, x, y, vx, vy, life, size, grav, drag, spr) {
    let i;
    if (this.n < MAXP) i = this.n++;
    else { i = this.cursor; this.cursor = (this.cursor + 1) % MAXP; } // recycle oldest-ish
    this.kind[i] = kind;
    this.px[i] = x; this.py[i] = y; this.vx[i] = vx; this.vy[i] = vy;
    this.life[i] = life; this.max[i] = life; this.size[i] = size;
    this.grav[i] = grav; this.drag[i] = drag; this.spr[i] = spr;
  }
  _ring(x, y, r0, r1, life, w, color, delay = 0) {
    if (this.rn >= MAXR) return;
    const i = this.rn++;
    this.rx[i] = x; this.ry[i] = y; this.r0[i] = r0; this.r1[i] = r1;
    this.rlife[i] = life; this.rmax[i] = life; this.rw[i] = w; this.rcol[i] = color; this.rdelay[i] = delay;
  }
  _flash(x, y, rad, life, spr) {
    if (this.fn >= MAXF) return;
    const i = this.fn++;
    this.fx[i] = x; this.fy[i] = y; this.frad[i] = rad; this.flife[i] = life; this.fmax[i] = life; this.fspr[i] = spr;
  }

  impact(x, y, strength = 0.5, color = '#ffd23f') {
    shared();
    let k = +strength || 0;
    if (k > 2) k = k / 1000;            // looks like a speed
    k = Math.min(1, Math.max(0, k));
    if (k < 0.05) return;
    const n = 2 + Math.round(k * 7);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = (200 + Math.random() * 500) * (0.5 + k);
      this._spawn(K_SPARK, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.18 + Math.random() * 0.22, 2 + k * 2, 600, 4, null);
    }
    if (color && k > 0.6) {
      const chip = this._chip(color);
      for (let i = 0; i < 2; i++) {
        const a = Math.random() * TAU;
        const sp = 150 + Math.random() * 250;
        this._spawn(K_CHIP, x, y, Math.cos(a) * sp, Math.sin(a) * sp - 120, 0.4 + Math.random() * 0.3, 2.5 + Math.random() * 2.5, 900, 1.5, chip);
      }
    }
    this._flash(x, y, 14 + k * 26, 0.14, WHITE_GLOW);
  }

  pop(x, y, color = '#ff4f9a') {
    shared();
    const chip = this._chip(color);
    const glow = this._glow(color);
    // white flash + colored bloom
    this._flash(x, y, 95, 0.3, WHITE_GLOW);
    this._flash(x, y, 130, 0.5, glow);
    // shockwave rings
    this._ring(x, y, 12, 120, 0.45, 10, '#ffffff');
    this._ring(x, y, 8, 85, 0.6, 7, color, 0.06);
    // colored chunks
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * TAU;
      const sp = 220 + Math.random() * 480;
      const spr = i % 4 === 0 ? CHIP_WHITE : chip;
      this._spawn(K_CHIP, x, y, Math.cos(a) * sp, Math.sin(a) * sp - 160, 0.6 + Math.random() * 0.55, 4 + Math.random() * 6, 1100, 1.6, spr);
    }
    // glowing color embers
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * TAU;
      const sp = 120 + Math.random() * 260;
      this._spawn(K_GLOW, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.5 + Math.random() * 0.4, 10 + Math.random() * 10, 200, 2.5, glow);
    }
    // hot sparks
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * TAU;
      const sp = 500 + Math.random() * 700;
      this._spawn(K_SPARK, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.25 + Math.random() * 0.25, 3, 500, 3.5, null);
    }
    // twinkle stars floating up
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * TAU;
      const sp = 120 + Math.random() * 220;
      this._spawn(K_STAR, x, y, Math.cos(a) * sp, Math.sin(a) * sp - 80, 0.8 + Math.random() * 0.5, 10 + Math.random() * 8, -60, 2, STAR);
    }
  }

  // ---------- simulation ----------
  update(dt) {
    if (!(dt > 0)) return;
    if (dt > 0.05) dt = 0.05;
    this.t += dt;
    this.frame++;
    this._hlPrev = this._hlNow;
    this._hlNow = 0;
    const { px, py, vx, vy, life, grav, drag } = this;
    let n = this.n;
    for (let i = 0; i < n; i++) {
      life[i] -= dt;
      if (life[i] <= 0) {
        n--;
        if (i !== n) this._copyP(n, i);
        i--;
        continue;
      }
      const d = 1 - Math.min(0.9, drag[i] * dt);
      vx[i] *= d;
      vy[i] = vy[i] * d + grav[i] * dt;
      px[i] += vx[i] * dt;
      py[i] += vy[i] * dt;
    }
    this.n = n;
    if (this.cursor >= n) this.cursor = 0;

    let rn = this.rn;
    for (let i = 0; i < rn; i++) {
      if (this.rdelay[i] > 0) { this.rdelay[i] -= dt; continue; }
      this.rlife[i] -= dt;
      if (this.rlife[i] <= 0) {
        rn--;
        if (i !== rn) {
          this.rx[i] = this.rx[rn]; this.ry[i] = this.ry[rn]; this.r0[i] = this.r0[rn]; this.r1[i] = this.r1[rn];
          this.rlife[i] = this.rlife[rn]; this.rmax[i] = this.rmax[rn]; this.rw[i] = this.rw[rn];
          this.rcol[i] = this.rcol[rn]; this.rdelay[i] = this.rdelay[rn];
        }
        i--;
      }
    }
    this.rn = rn;

    let fn = this.fn;
    for (let i = 0; i < fn; i++) {
      this.flife[i] -= dt;
      if (this.flife[i] <= 0) {
        fn--;
        if (i !== fn) {
          this.fx[i] = this.fx[fn]; this.fy[i] = this.fy[fn]; this.frad[i] = this.frad[fn];
          this.flife[i] = this.flife[fn]; this.fmax[i] = this.fmax[fn]; this.fspr[i] = this.fspr[fn];
        }
        i--;
      }
    }
    this.fn = fn;
  }

  _copyP(from, to) {
    this.px[to] = this.px[from]; this.py[to] = this.py[from];
    this.vx[to] = this.vx[from]; this.vy[to] = this.vy[from];
    this.life[to] = this.life[from]; this.max[to] = this.max[from];
    this.size[to] = this.size[from]; this.grav[to] = this.grav[from];
    this.drag[to] = this.drag[from]; this.kind[to] = this.kind[from];
    this.spr[to] = this.spr[from];
    this.spr[from] = null;
  }

  drawEffects(ctx) {
    if (!this.n && !this.rn && !this.fn) return;
    const ga = ctx.globalAlpha;
    const { px, py, vx, vy, life, max, size, kind, spr } = this;
    const n = this.n;

    // flashes (additive)
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.fn; i++) {
      const a = this.flife[i] / this.fmax[i];
      const rad = this.frad[i] * (1.25 - 0.25 * a);
      ctx.globalAlpha = ga * a * a;
      ctx.drawImage(this.fspr[i], this.fx[i] - rad, this.fy[i] - rad, rad * 2, rad * 2);
    }
    // glows + stars (additive)
    for (let i = 0; i < n; i++) {
      const k = kind[i];
      if (k !== K_GLOW && k !== K_STAR) continue;
      const a = life[i] / max[i];
      const s = size[i] * (k === K_STAR ? 0.5 + 0.5 * Math.sin(a * 12) * a + a * 0.5 : a);
      ctx.globalAlpha = ga * Math.min(1, a * 1.6);
      ctx.drawImage(spr[i], px[i] - s, py[i] - s, s * 2, s * 2);
    }
    // sparks: batched streaks in 2 alpha buckets
    ctx.lineCap = 'round';
    for (let b = 0; b < 2; b++) {
      ctx.beginPath();
      let any = false;
      for (let i = 0; i < n; i++) {
        if (kind[i] !== K_SPARK) continue;
        const a = life[i] / max[i];
        if ((a > 0.5) !== (b === 0)) continue;
        any = true;
        ctx.moveTo(px[i], py[i]);
        ctx.lineTo(px[i] - vx[i] * 0.025, py[i] - vy[i] * 0.025);
      }
      if (!any) continue;
      ctx.globalAlpha = ga * (b === 0 ? 1 : 0.5);
      ctx.strokeStyle = '#ffcf4a';
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.strokeStyle = '#fffbe8';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';

    // rings
    for (let i = 0; i < this.rn; i++) {
      if (this.rdelay[i] > 0) continue;
      const a = this.rlife[i] / this.rmax[i];
      const p = 1 - a;
      const e = 1 - (1 - p) * (1 - p) * (1 - p);
      const rad = this.r0[i] + (this.r1[i] - this.r0[i]) * e;
      ctx.globalAlpha = ga * a;
      ctx.lineWidth = this.rw[i] * (0.3 + a * 0.7);
      ctx.strokeStyle = this.rcol[i];
      ctx.beginPath();
      ctx.arc(this.rx[i], this.ry[i], rad, 0, TAU);
      ctx.stroke();
    }

    // solid chips
    for (let i = 0; i < n; i++) {
      if (kind[i] !== K_CHIP) continue;
      const a = life[i] / max[i];
      const s = size[i] * Math.min(1, a * 2.5);
      ctx.globalAlpha = ga;
      ctx.drawImage(spr[i], px[i] - s, py[i] - s, s * 2, s * 2);
    }
    ctx.globalAlpha = ga;
  }

  clear() {
    this.n = 0; this.rn = 0; this.fn = 0; this.cursor = 0;
    for (const e of this.marbles.values()) { e.count = 0; e.ac = 0; }
  }
}

export default Juice;
