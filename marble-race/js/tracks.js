// Track generation + track drawing + themes (owner: C).
// Pure generation (no DOM) so it also runs in node; drawing uses canvas only when called.
import { MARBLE_RADIUS, WORLD_WIDTH, SEG_RADIUS, SPINNER_RADIUS } from './config.js';

// ---------------------------------------------------------------------------------------------
// Themes. Every theme still sits on the sky background (sky.js draws it, mood from skyMood).
// Contract fields: id, name, emoji, wall, wallEdge, peg, bumper, spinner, pit, finish, accent, skyMood.
// Extra fields (ink, wallShade, stripe, hub, pitDeep, pitCloud, decor, flat, red) are used by drawTrack only.
// flat: true = Algodoo style (flat fills, thin outlines, no gloss/stripes/decor).
export const THEMES = {
  sky: {
    id: 'sky', name: 'Sky', emoji: '☁️',
    wall: '#ffffff', wallEdge: '#1d2b53', wallShade: '#b9d7f7', stripe: '#ffd23f',
    peg: '#ffd23f', bumper: '#ff8a1f', spinner: '#ffc928', hub: '#ff4f9a',
    pit: '#24357a', pitDeep: '#0f1a4a', pitCloud: '#d8f1ff',
    finish: '#1d2b53', accent: '#4fc3ff', ink: '#1d2b53',
    decor: 'clouds', skyMood: 'day',
  },
  space: {
    id: 'space', name: 'Space', emoji: '🚀',
    wall: '#8a5cff', wallEdge: '#190d3f', wallShade: '#5a32c4', stripe: '#39ffd6',
    peg: '#39ffd6', bumper: '#ff3df2', spinner: '#c6ff3d', hub: '#ffd23f',
    pit: '#1b0f4a', pitDeep: '#06021a', pitCloud: '#b9a6ff',
    finish: '#190d3f', accent: '#39ffd6', ink: '#190d3f', glow: true,
    decor: 'stars', skyMood: 'night',
  },
  candy: {
    id: 'candy', name: 'Candy', emoji: '🍭',
    wall: '#ff8cc6', wallEdge: '#5e1742', wallShade: '#e2589c', stripe: '#ffffff',
    peg: '#5ef2c2', bumper: '#ff4f9a', spinner: '#ffe066', hub: '#5ef2c2',
    pit: '#7a2a7f', pitDeep: '#3d0f45', pitCloud: '#ffe3f2',
    finish: '#5e1742', accent: '#5ef2c2', ink: '#5e1742',
    decor: 'sprinkles', skyMood: 'candy',
  },
  // Algodoo physics-sandbox look (Liam's "56 Countries Marbles Tournament" videos): flat solid
  // gray blocks, a bright green and a red accent, thin darker outlines, no gloss, minimal decor.
  algodoo: {
    id: 'algodoo', name: 'Classic', emoji: '🧪',
    wall: '#7a7a7a', wallEdge: '#4a4a4a', wallShade: '#6c6c6c', stripe: '#19e619',
    peg: '#8c8c8c', bumper: '#ff2a2a', spinner: '#19e619', hub: '#4a4a4a',
    pit: '#141414', pitDeep: '#000000', pitCloud: '#2a2a2a',
    finish: '#ff2a2a', accent: '#19e619', ink: '#4a4a4a', red: '#ff2a2a',
    flat: true, decor: 'none', skyMood: 'day',
  },
};

// Tuning knobs (extra export, not in the contract). pitCatch: how much better/worse a pit catches
// than its width share suggests (measured with A's physics in dev/C-sim.mjs). Bigger = narrower pits.
export const TRACK_TUNING = {
  pitCatch: 0.55,
  minGap: 6 * MARBLE_RADIUS,      // 3 marble diameters
  safeGap: 6 * MARBLE_RADIUS + 12, // what the generator aims for
};

const DEG = Math.PI / 180;
const SAFE = TRACK_TUNING.safeGap;
const SR = SEG_RADIUS;
const WL = 18, WR = WORLD_WIDTH - 18;       // side wall centre lines
const IL = WL + SR, IR = WR - SR;           // inner faces
const USABLE = IR - IL;
const TOP = -400;                           // side walls start above the spawn
const MAX_H = 4960;                         // hard cap on the course height

// ---------------------------------------------------------------------------------------------
// Seeded random
function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers
function ptSegDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = x1 + dx * t - px, cy = y1 + dy * t - py;
  return Math.sqrt(cx * cx + cy * cy);
}
function segsCross(a, b) {
  const d = (b.y2 - b.y1) * (a.x2 - a.x1) - (b.x2 - b.x1) * (a.y2 - a.y1);
  if (Math.abs(d) < 1e-9) return false;
  const ua = ((b.x2 - b.x1) * (a.y1 - b.y1) - (b.y2 - b.y1) * (a.x1 - b.x1)) / d;
  const ub = ((a.x2 - a.x1) * (a.y1 - b.y1) - (a.y2 - a.y1) * (a.x1 - b.x1)) / d;
  return ua > 0 && ua < 1 && ub > 0 && ub < 1;
}
function segSegDist(a, b) {
  if (segsCross(a, b)) return 0;
  return Math.min(
    ptSegDist(a.x1, a.y1, b.x1, b.y1, b.x2, b.y2), ptSegDist(a.x2, a.y2, b.x1, b.y1, b.x2, b.y2),
    ptSegDist(b.x1, b.y1, a.x1, a.y1, a.x2, a.y2), ptSegDist(b.x2, b.y2, a.x1, a.y1, a.x2, a.y2));
}
/** Clearance (free space) between two shapes: {c:1,x,y,r} circle or {c:0,s,r} capsule. Exported for dev harnesses. */
export function shapeClearance(A, B) {
  let d;
  if (A.c && B.c) d = Math.hypot(A.x - B.x, A.y - B.y);
  else if (A.c) d = ptSegDist(A.x, A.y, B.s.x1, B.s.y1, B.s.x2, B.s.y2);
  else if (B.c) d = ptSegDist(B.x, B.y, A.s.x1, A.s.y1, A.s.x2, A.s.y2);
  else d = segSegDist(A.s, B.s);
  return d - A.r - B.r;
}

// ---------------------------------------------------------------------------------------------
// Builder
class Builder {
  constructor(rng) {
    this.rng = rng;
    this.segments = []; this.pegs = []; this.spinners = []; this.pits = []; this.decor = [];
    this.zones = []; this.checkpoints = []; // 🟥 red pads + respawn checkpoints (CONTRACT "Red = respawn")
    this.shapes = []; // obstacles for clearance tests (side walls handled separately)
    this.sig = [];
    this.sections = [];
  }
  r(a, b) { return a + (b - a) * this.rng(); }
  ri(a, b) { return Math.floor(a + (b - a + 1) * this.rng()); }
  pick(a) { return a[Math.floor(this.rng() * a.length)]; }
  seg(x1, y1, x2, y2, kind = 'ramp', tag) {
    const s = { x1: rd(x1), y1: rd(y1), x2: rd(x2), y2: rd(y2), kind };
    if (tag) s.tag = tag;
    this.segments.push(s);
    this.shapes.push({ c: 0, s, r: SR });
    return s;
  }
  peg(x, y, r, kind = 'peg') {
    const p = { x: rd(x), y: rd(y), r: rd(r), kind, hitT: -1 };
    this.pegs.push(p);
    this.shapes.push({ c: 1, x: p.x, y: p.y, r: p.r });
    return p;
  }
  spin(x, y, len, speed, angle0) {
    const s = { x: rd(x), y: rd(y), len: rd(len), speed: Math.round(speed * 100) / 100, angle0: Math.round(angle0 * 1000) / 1000 };
    this.spinners.push(s);
    this.shapes.push({ c: 1, x: s.x, y: s.y, r: s.len / 2 + SPINNER_RADIUS });
    return s;
  }
  /** Is a circle at (x,y,r) at least `gap` clear of everything (incl. side walls)? */
  clearCircle(x, y, r, gap = SAFE) {
    if (x - r - IL < gap || IR - x - r < gap) return false;
    const C = { c: 1, x, y, r };
    const sh = this.shapes;
    for (let i = sh.length - 1; i >= 0; i--) if (shapeClearance(C, sh[i]) < gap) return false;
    return true;
  }
  clearSeg(x1, y1, x2, y2, gap = SAFE) {
    const C = { c: 0, s: { x1, y1, x2, y2 }, r: SR };
    const sh = this.shapes;
    for (let i = sh.length - 1; i >= 0; i--) if (shapeClearance(C, sh[i]) < gap) return false;
    return true;
  }
  snapshot() { return [this.segments.length, this.pegs.length, this.spinners.length, this.pits.length, this.decor.length, this.shapes.length, this.sig.length]; }
  restore(m) {
    this.segments.length = m[0]; this.pegs.length = m[1]; this.spinners.length = m[2]; this.pits.length = m[3];
    this.decor.length = m[4]; this.shapes.length = m[5]; this.sig.length = m[6];
  }
  bottomSince(mark) {
    let b = -Infinity;
    for (let i = mark; i < this.shapes.length; i++) {
      const s = this.shapes[i];
      b = Math.max(b, s.c ? s.y + s.r : Math.max(s.s.y1, s.s.y2) + s.r);
    }
    return b;
  }
}
const rd = (v) => Math.round(v * 10) / 10;

// ---------------------------------------------------------------------------------------------
// Sections. Each gets the top y (nothing may poke above it) and returns the lowest y it used.

function secPegs(b, y) {
  const mark = b.shapes.length;
  const r = b.r(10, 15);
  const sx = b.r(132, 170);
  const need = SAFE + 2 * r + 2;
  const dy = Math.max(70, Math.sqrt(Math.max(0, need * need - (sx / 2) * (sx / 2))) + 2) + b.r(0, 16);
  const rows = b.ri(4, 7);
  const base = IL + b.r(0, sx);
  const jitter = b.rng() < 0.5 ? 0 : 9;
  const wave = b.rng() < 0.35 ? b.r(20, 45) : 0; // rows drift sideways like a wave
  const bumpChance = sx >= 140 ? 0.14 : 0;
  for (let i = 0; i < rows; i++) {
    const yy = y + 14 + r + i * dy;
    let x = base + (i % 2 ? sx / 2 : 0) + Math.sin(i * 1.3) * wave;
    while (x - sx >= IL) x -= sx;
    for (; x <= IR; x += sx) {
      const px = x + b.r(-jitter, jitter), py = yy + b.r(-jitter, jitter);
      if (b.rng() < bumpChance && b.clearCircle(px, py, 20)) { b.peg(px, py, 20, 'bumper'); continue; }
      if (b.clearCircle(px, py, r)) b.peg(px, py, r);
    }
  }
  b.sig.push(`P${rows}.${Math.round(sx)}.${Math.round(base)}`);
  return b.bottomSince(mark);
}

function secZig(b, y) {
  const mark = b.shapes.length;
  const n = b.rng() < 0.2 ? 4 : b.ri(2, 3);
  let side = b.rng() < 0.5 ? 0 : 1;
  const ang = b.r(13.5, 19) * DEG;
  const gap = b.r(140, 190);
  let ys = y + SR, prevStart = null;
  for (let i = 0; i < n; i++) {
    const xw = side === 0 ? WL : WR;
    const xe = side === 0 ? IR - SR - gap : IL + SR + gap;
    const drop = Math.abs(xe - xw) * Math.tan(ang);
    if (prevStart !== null) {
      ys = prevStart + 60;
      while (!b.clearSeg(xw, ys, xe, ys + drop)) ys += 4;
    }
    b.seg(xw, ys, xe, ys + drop, 'ramp');
    b.decor.push({ type: 'pennant', x: side === 0 ? IL + 4 : IR - 4, y: ys - 10, dir: side === 0 ? 1 : -1 });
    // chevrons painted along the ramp to show the flow direction
    b.decor.push({ type: 'chev', x: (xw + xe) / 2, y: ys + drop / 2 - 34, a: Math.atan2(drop, xe - xw) });
    prevStart = ys;
    side ^= 1;
  }
  b.sig.push(`Z${n}${side}.${Math.round(ang / DEG)}.${Math.round(gap)}`);
  return b.bottomSince(mark);
}

function secFunnel(b, y) {
  const mark = b.shapes.length;
  const h = b.r(84, 112);
  const cx = b.r(330, 670);
  const ang = b.r(26, 35) * DEG;
  const yy = y + SR;
  const runL = cx - h - WL, runR = WR - (cx + h);
  const drop = Math.max(runL, runR) * Math.tan(ang);
  b.seg(WL, yy, cx - h, yy + drop, 'funnel');
  b.seg(WR, yy, cx + h, yy + drop, 'funnel');
  // a few pegs sitting above the slopes (they keep the funnel lively)
  const np = b.ri(0, 3);
  for (let k = 0, tries = 0; k < np && tries < 40; tries++) {
    const pr = 10, px = b.r(IL + SAFE + pr, IR - SAFE - pr), py = b.r(yy + pr + 6, yy + drop);
    if (b.clearCircle(px, py, pr)) { b.peg(px, py, pr); k++; }
  }
  // splash bumper under the hole spreads the stream again
  if (b.rng() < 0.6) {
    const br = b.r(22, 30), bx = cx + b.r(-28, 28), by = yy + drop + b.r(110, 140);
    if (b.clearCircle(bx, by, br)) b.peg(bx, by, br, 'bumper');
  }
  b.sig.push(`F${Math.round(cx)}.${Math.round(h)}.${Math.round(ang / DEG)}`);
  return b.bottomSince(mark);
}

function secSpin(b, y) {
  const mark = b.shapes.length;
  const n = b.pick([1, 2, 2, 3, 3]);
  const Rmax = Math.min(n === 1 ? 180 : 999, (USABLE - (n + 1) * SAFE) / (2 * n));
  const R = b.r(Math.max(70, Rmax * 0.72), Rmax);
  const len = 2 * (R - SPINNER_RADIUS);
  const leftover = USABLE - n * 2 * R - (n + 1) * SAFE;
  const w = []; let ws = 0;
  for (let i = 0; i <= n; i++) { const v = 0.4 + b.rng(); w.push(v); ws += v; }
  const cy = y + R + 4;
  const dir = b.rng() < 0.5 ? -1 : 1;
  const crossy = b.rng() < 0.4;
  let x = IL;
  for (let i = 0; i < n; i++) {
    x += SAFE + leftover * (w[i] / ws);
    const cx = x + R;
    const sp = b.r(1.4, 2.5) * (i % 2 ? -dir : dir);
    const a0 = b.r(0, Math.PI);
    b.spin(cx, cy, len, sp, a0);
    if (crossy) b.spin(cx, cy, len, sp, a0 + Math.PI / 2); // a "+" spinner: two bars, same hub
    x += 2 * R;
  }
  // optional second row, offset between the first
  if (n <= 2 && b.rng() < 0.55) {
    const n2 = n === 1 ? 2 : 1;
    const R2 = Math.min(R, (USABLE - (n2 + 1) * SAFE) / (2 * n2) - 2, 140);
    const len2 = 2 * (R2 - SPINNER_RADIUS);
    let cy2 = cy + R + R2 + SAFE - 40;
    const xs = [];
    if (n2 === 1) xs.push(b.r(IL + SAFE + R2, IR - SAFE - R2));
    else { const g = (USABLE - 4 * R2) / 3; xs.push(IL + g + R2, IR - g - R2); }
    for (let guard = 0; guard < 200 && !xs.every((cx) => b.clearCircle(cx, cy2, R2)); guard++) cy2 += 5;
    xs.forEach((cx, i) => b.spin(cx, cy2, len2, b.r(1.5, 2.6) * (i % 2 ? dir : -dir), b.r(0, Math.PI)));
  }
  // a couple of side bumpers when there is room
  for (let k = 0, tries = 0; k < 2 && tries < 30; tries++) {
    const br = b.r(20, 26), bx = b.r(IL + SAFE + br, IR - SAFE - br), by = b.r(y + br + 4, cy + R);
    if (b.clearCircle(bx, by, br)) { b.peg(bx, by, br, 'bumper'); k++; }
  }
  b.sig.push(`S${n}${crossy ? 'x' : ''}.${Math.round(len)}.${Math.round(leftover * w[0] / ws)}`);
  return b.bottomSince(mark);
}

function secBumpers(b, y) {
  const mark = b.shapes.length;
  const H = b.r(300, 440);
  if (b.rng() < 0.4) {
    // pinball triangle
    const br = b.r(26, 32), d = b.r(2 * br + SAFE + 4, 2 * br + SAFE + 40);
    const cx = b.r(IL + SAFE + br + d, IR - SAFE - br - d);
    const pts = [[cx, y + br + 6], [cx - d, y + br + 6 + d * 0.85], [cx + d, y + br + 6 + d * 0.85], [cx, y + br + 6 + d * 1.7]];
    for (const [px, py] of pts) if (b.clearCircle(px, py, br)) b.peg(px, py, br, 'bumper');
  }
  const nb = b.ri(4, 7);
  for (let k = 0, tries = 0; k < nb && tries < 120; tries++) {
    const br = b.r(22, 36), bx = b.r(IL + SAFE + br, IR - SAFE - br), by = b.r(y + br + 4, y + H - br);
    if (b.clearCircle(bx, by, br)) { b.peg(bx, by, br, 'bumper'); k++; }
  }
  const np = b.ri(3, 8);
  for (let k = 0, tries = 0; k < np && tries < 120; tries++) {
    const pr = b.r(9, 12), px = b.r(IL + SAFE + pr, IR - SAFE - pr), py = b.r(y + pr + 4, y + H - pr);
    if (b.clearCircle(px, py, pr)) { b.peg(px, py, pr); k++; }
  }
  b.sig.push(`B${b.pegs.length}.${Math.round(H)}`);
  return Math.max(y + 60, b.bottomSince(mark));
}

function secSplit(b, y) {
  const mark = b.shapes.length;
  const a = b.r(150, 220), th = b.r(28, 38) * DEG;
  const lo = IL + SAFE + SR + a, hi = IR - SAFE - SR - a;
  const cx = b.r(lo, hi);
  const ay = y + SR, ly = ay + a * Math.tan(th);
  b.seg(cx, ay, cx - a, ly, 'ramp');
  b.seg(cx, ay, cx + a, ly, 'ramp');
  const dl = b.r(240, 380);
  b.seg(cx, ay, cx, ly + dl, 'wall');
  b.decor.push({ type: 'star', x: cx, y: ay - 26, s: 15 });
  // the two lanes get different obstacles: one peggy, one bumpy
  const peggyLeft = b.rng() < 0.5;
  for (const left of [true, false]) {
    const x0 = left ? IL : cx + SR, x1 = left ? cx - SR : IR;
    const peggy = left === peggyLeft;
    const want = peggy ? b.ri(3, 6) : b.ri(1, 3);
    for (let k = 0, tries = 0; k < want && tries < 60; tries++) {
      const r = peggy ? b.r(9, 12) : b.r(20, 28);
      const px = b.r(x0 + SAFE + r, x1 - SAFE - r), py = b.r(ly + 30 + r, ly + dl - r);
      if (px !== px || x1 - x0 < 2 * (SAFE + r)) break;
      if (b.clearCircle(px, py, r)) { b.peg(px, py, r, peggy ? 'peg' : 'bumper'); k++; }
    }
  }
  b.sig.push(`X${Math.round(cx)}.${Math.round(a)}.${Math.round(dl)}`);
  return b.bottomSince(mark);
}

/** A row of wells ("pits"): falling in = eliminated. p = wanted catch fraction for this row. */
function secPits(b, y, p) {
  let eff = p * USABLE / TRACK_TUNING.pitCatch; // summed effective catch width
  const minEff = 42;
  if (eff < minEff) {
    if (b.rng() > eff / minEff) return null; // too small to build: build a minimum pit sometimes
    eff = minEff;
  }
  // wells of <= 150 effective width, with safe lanes (>= SAFE) between them and the walls
  const maxEff = (c) => Math.min(c * 150, USABLE - c * 4 * SR - (c + 1) * SAFE);
  let count = Math.max(1, Math.ceil(eff / 105));
  while (count > 1 && maxEff(count) < Math.min(eff, count * 150)) count--;
  eff = Math.min(eff, maxEff(count));
  const w = eff / count + 2 * SR; // distance between the two pillar centre lines
  const free = Math.max(0, USABLE - count * (w + 2 * SR) - (count + 1) * SAFE);
  const ws = []; let sum = 0;
  for (let i = 0; i <= count; i++) { const v = 0.3 + b.rng(); ws.push(v); sum += v; }
  const rim = y + SR, H = 84;
  const mark = b.shapes.length;
  let x = IL;
  for (let i = 0; i < count; i++) {
    x += SAFE + free * (ws[i] / sum);
    const x0 = x + SR, x1 = x0 + w;
    b.seg(x0, rim, x0, rim + H, 'wall', 'pit');
    b.seg(x1, rim, x1, rim + H, 'wall', 'pit');
    b.pits.push({ x: rd(x0 + SR), y: rd(rim + 4), w: rd(w - 2 * SR), h: H });
    x = x1 + SR;
  }
  b.decor.push({ type: 'warn', x: IL + 2, y: rim + 30, dir: 1 });
  b.decor.push({ type: 'warn', x: IR - 2, y: rim + 30, dir: -1 });
  b.sig.push(`H${count}.${Math.round(w)}`);
  return b.bottomSince(mark);
}

// h (chute half-width) and ang (funnel slope) are random for generated tracks; buildFrame() passes fixed ones.
// (default params are evaluated in order, so the rng is consumed exactly as before: h, then ang)
function secFinal(b, y, h = b.r(108, 128), ang = b.r(27, 33) * DEG) {
  const cx = 500;
  const yy = y + SR;
  const drop = (cx - h - WL) * Math.tan(ang);
  const tipY = yy + drop;
  b.seg(WL, yy, cx - h, tipY, 'funnel');
  b.seg(WR, yy, cx + h, tipY, 'funnel');
  const chuteY = tipY + 90;
  b.seg(cx - h, tipY, cx - h, chuteY, 'wall');
  b.seg(cx + h, tipY, cx + h, chuteY, 'wall');
  const finishY = Math.round(tipY + 52);
  const floorY = Math.round(chuteY + 270);
  const peakY = floorY - 46;
  b.seg(WL, floorY, cx, peakY, 'wall', 'basin');
  b.seg(cx, peakY, WR, floorY, 'wall', 'basin');
  b.decor.push({ type: 'finishflag', x: cx - h - 4, y: tipY - 8, dir: -1 });
  b.decor.push({ type: 'finishflag', x: cx + h + 4, y: tipY - 8, dir: 1 });
  b.sig.push(`E${Math.round(h)}`);
  return {
    finishY, floorY, chute: { x0: cx - h + SR, x1: cx + h - SR, y0: tipY, y1: chuteY },
    basinPoly: [WL, yy, cx - h, tipY, cx - h, chuteY, cx + h, chuteY, cx + h, tipY, WR, yy, WR, floorY, cx, peakY, WL, floorY],
  };
}

const SECTIONS = { P: secPegs, Z: secZig, F: secFunnel, S: secSpin, B: secBumpers, X: secSplit };
const SPREAD = { P: 1, S: 1, B: 1, X: 1 }; // sections that leave the marbles spread out (pits may follow)
const WEIGHTS = [['P', 3], ['Z', 2.4], ['F', 1.6], ['S', 2.3], ['B', 2], ['X', 1.6]];
const MAX_OF = { P: 3, Z: 2, F: 2, S: 2, B: 2, X: 2 };

function pickType(b, prev, counts, first, room, wantSpread) {
  let tot = 0;
  let ok = WEIGHTS.filter(([t]) => t !== prev && (counts[t] || 0) < MAX_OF[t] && (!first || SPREAD[t]) && !(t === 'Z' && room < 900));
  if (wantSpread) ok = ok.map(([t, w]) => [t, SPREAD[t] ? w * 2.5 : w]);
  if (!ok.length) ok = [['P', 1]];
  for (const [, w] of ok) tot += w;
  let v = b.rng() * tot;
  for (const [t, w] of ok) { v -= w; if (v <= 0) return t; }
  return ok[ok.length - 1][0];
}

/**
 * Expected pit falls wanted this round, from how many marbles are alive. Last place is also out
 * every round, so the round total is about expected + 1. Many marbles -> more and wider pits
 * (DOUBLE/TRIPLE happen on their own); few -> fewer/smaller; 2-3 left -> none (clean 1v1 finale).
 * Tuned with full-game sims in dev/R-games.mjs.
 */
export const DANGER = {
  slope: 0.35, offset: 2, cap: 8, perStage: 0.04, maxStages: 5, fill: 1, capMax: 4, skew: 0.5, wild: 0.08, wildCap: 6,
  // 🟥 red = respawn pieces per course (redBudget): redBase + redSlope * alive, at most redMax;
  // 3 left -> redFew, 2 left -> none (clean 1v1). Red only costs time, so it mostly decides last places.
  redBase: 1, redSlope: 0.05, redMax: 4, redFew: 1,
  redPad: [44, 72], redPadH: [26, 34],     // red pad size (w, h): small, clearly avoidable
  redBar: [64, 110],                      // free-standing red bar length
  redSpin: 0.8,                           // chance a spinner section gets red arms (else a red pad) when a row allows it
  redSpinLen: 220,                        // only spinners up to this long get red arms (big sweepers catch too many)
  redWall: 120,                           // red pads stay this far from the side walls (marbles stream down the walls)
  redBarWall: 150,                        // red bars too (they'd block a wall stream)
};
export function pitBudget(aliveCount) {
  const alive = Math.max(1, aliveCount | 0);
  const E = alive <= 3 ? 0 : Math.min(DANGER.cap, Math.max(0, DANGER.slope * (alive - DANGER.offset)));
  return { expected: E, fraction: Math.min(0.4, E / alive) };
}

/**
 * How many pit falls before the holes "fill up" and close for the rest of this race. Keeps one
 * unlucky clump from wiping out half the field (MEGA should be rare), while wild rounds (no cap,
 * only with lots of marbles left) still allow the occasional MEGA ELIMINATION.
 */
export function pitCapFor(seedNum, aliveCount) {
  const E = pitBudget(aliveCount).expected;
  if (E <= 0) return 0;
  const rng = mulberry32((seedNum ^ 0x5bd1e995) >>> 0);
  if (aliveCount >= 12 && rng() < DANGER.wild) return DANGER.wildCap; // wild round: a MEGA is possible
  // a random fill level so rounds vary (sometimes 1-2 out, sometimes 4-5), never above capMax
  const top = Math.max(1, Math.min(DANGER.capMax, Math.ceil(E + DANGER.fill)));
  return Math.max(1, Math.ceil(top * Math.pow(rng(), DANGER.skew))); // skew < 1 leans toward the top
}

// ---------------------------------------------------------------------------------------------
// 🟥 Red = respawn (CONTRACT.md). Red pieces only cost time (the marble goes back to the last
// checkpoint), so they scale with marbles alive like pits, and every section keeps a non-red path.

const MR = MARBLE_RADIUS;
const RED_TOP = 900;         // no red above this: the start gate area and the first drop stay clean (spawn respawns are invulnerable down to ~here)
const CP_DROP = 30;          // respawned marbles are dropped at checkpoint.y + CP_DROP

/** How many red pieces a generated course gets with `aliveCount` marbles alive. */
export function redBudget(aliveCount) {
  const a = Math.max(1, aliveCount | 0);
  if (a <= 2) return 0;
  if (a <= 3) return DANGER.redFew;
  return Math.max(0, Math.min(DANGER.redMax, Math.round(DANGER.redBase + DANGER.redSlope * a)));
}

/** Distance from point to an axis-aligned rect {x,y,w,h} (0 inside). */
function ptRectDist(px, py, R) {
  const dx = Math.max(R.x - px, 0, px - (R.x + R.w)), dy = Math.max(R.y - py, 0, py - (R.y + R.h));
  return Math.hypot(dx, dy);
}
const rectGap = (A, B) => Math.hypot(Math.max(0, A.x - (B.x + B.w), B.x - (A.x + A.w)), Math.max(0, A.y - (B.y + B.h), B.y - (A.y + A.h)));

/** Is a red pad (centre x,y, size w x h) clear of every obstacle by `gap`, and of pits/zones? */
function padClear(b, x, y, w, h, gap = 2 * MR + 4) {
  if (x - w / 2 - IL < SAFE || IR - (x + w / 2) < SAFE) return false;
  const C = { c: 0, s: { x1: x - w / 2 + h / 2, y1: y, x2: x + w / 2 - h / 2, y2: y }, r: h / 2 };
  for (let i = b.shapes.length - 1; i >= 0; i--) if (shapeClearance(C, b.shapes[i]) < gap) return false;
  const R = { x: x - w / 2, y: y - h / 2, w, h };
  for (const p of b.pits) if (rectGap(R, p) < SAFE) return false;
  for (const z of b.zones) if (rectGap(R, z) < SAFE * 1.5) return false;
  return true;
}
function addRedPad(b, s) {
  for (let k = 0; k < 50; k++) {
    const w = b.r(DANGER.redPad[0], DANGER.redPad[1]), h = b.r(DANGER.redPadH[0], DANGER.redPadH[1]);
    const ylo = Math.max(s.y0, RED_TOP) + h / 2 + 6, yhi = s.y1 - h / 2 - 6;
    if (yhi <= ylo) return false;
    const x = b.r(IL + DANGER.redWall + w / 2, IR - DANGER.redWall - w / 2), y = b.r(ylo, yhi);
    if (!padClear(b, x, y, w, h)) continue;
    b.zones.push({ x: rd(x - w / 2), y: rd(y - h / 2), w: rd(w), h: rd(h) });
    return true;
  }
  return false;
}
function addRedBar(b, s) {
  for (let k = 0; k < 120; k++) {
    const len = b.r(DANGER.redBar[0], DANGER.redBar[1]);
    const a = b.r(22, 40) * DEG * (b.rng() < 0.5 ? 1 : -1);
    const hx = Math.abs(Math.cos(a)) * len / 2, hy = Math.sin(a) * len / 2, ay = Math.abs(hy);
    const ylo = Math.max(s.y0, RED_TOP) + ay + SR + 6, yhi = s.y1 - ay - SR - 6;
    if (yhi <= ylo) return false;
    const x = b.r(IL + DANGER.redBarWall + SR + hx, IR - DANGER.redBarWall - SR - hx), y = b.r(ylo, yhi);
    if (!b.clearSeg(x - hx, y - hy, x + hx, y + hy, TRACK_TUNING.minGap + 4)) continue; // >= 3 marble diameters all round
    const R = { x: x - hx - SR, y: y - ay - SR, w: 2 * (hx + SR), h: 2 * (ay + SR) };
    if (b.pits.some((p) => rectGap(R, p) < SAFE) || b.zones.some((z) => rectGap(R, z) < SAFE)) continue;
    b.seg(x - hx, y - hy, x + hx, y + hy, 'ramp').danger = true;
    return true;
  }
  return false;
}
/** Red arms on ONE spinner hub of a row that has 2+ hubs (never more than half of a row). */
function addRedSpinner(b, s) {
  const rows = new Map();
  for (const sp of b.spinners) {
    if (sp.y < s.y0 || sp.y > s.y1) continue;
    const key = Math.round(sp.y);
    if (!rows.has(key)) rows.set(key, new Map());
    const hubs = rows.get(key), hk = sp.x + ',' + sp.y;
    if (!hubs.has(hk)) hubs.set(hk, []);
    hubs.get(hk).push(sp);
  }
  const ok = [];
  for (const hubs of rows.values()) {
    const list = [...hubs.values()];
    const red = list.filter((h) => h[0].danger).length;
    if (red + 1 <= Math.floor(list.length / 2)) for (const h of list) if (!h[0].danger && h[0].len <= DANGER.redSpinLen && h[0].y - h[0].len / 2 > RED_TOP) ok.push(h);
  }
  if (!ok.length) return false;
  ok.sort((p, q) => p[0].len - q[0].len); // the smaller hubs first (a big red sweeper would catch too many)
  const hub = ok[Math.floor(b.rng() * Math.min(2, ok.length))];
  for (const sp of hub) sp.danger = true; // a "+" spinner is two bars on one hub: both red
  return true;
}

/**
 * Sprinkle `count` red pieces over the course: red pads and short red bars in peg fields, bumper
 * fields and split lanes; red arms on one hub of a spinner row. Never on zig-zag ramps (every marble
 * rides them), funnels, side walls, the finish, pit rows or the start area; at most one per split.
 */
function addRed(b, count) {
  if (count <= 0) return 0;
  const secs = b.sections.filter((s) => 'PBXS'.includes(s.type) && s.y1 > RED_TOP + 60);
  const used = new Map(), dead = new Set();
  let made = 0;
  for (let tries = 0; made < count && tries < count * 10; tries++) {
    const cap = (s) => (s.type === 'P' || s.type === 'B' ? 2 : 1);
    const fresh = secs.filter((s) => !dead.has(s) && !used.get(s));
    const pool = fresh.length ? fresh : secs.filter((s) => !dead.has(s) && (used.get(s) || 0) < cap(s));
    if (!pool.length) break;
    const s = b.pick(pool);
    let ok = false;
    if (s.type === 'S') ok = (b.rng() < DANGER.redSpin && addRedSpinner(b, s)) || addRedPad(b, s);
    else if (s.type === 'X') ok = b.rng() < 0.5 ? addRedPad(b, s) || addRedBar(b, s) : addRedBar(b, s) || addRedPad(b, s); // one lane only (1 per split)
    else ok = b.rng() < (s.type === 'B' ? 0.25 : 0.6) ? addRedPad(b, s) || addRedBar(b, s) : addRedBar(b, s) || addRedPad(b, s);
    if (ok) { used.set(s, (used.get(s) || 0) + 1); made++; } else dead.add(s);
  }
  return made;
}

/**
 * Clear drop spots for a checkpoint at line `y` (extra export, used by js/custom.js too): x positions
 * where a marble placed at (x, y + 30) is at least ~2 marble radii clear of every shape, pit and red
 * pad. Prefers spots with no red piece or pit right below them (so a respawn never drops straight
 * back onto red). Returns up to `max` x values spread across the course (may be fewer, even none).
 */
export function respawnSpots(tr, y, { gap = 2 * MR, max = 6 } = {}) {
  const yy = y + CP_DROP, reach = MR + gap + 1;
  const near = [], below = [];
  for (const s of tr.segments || []) {
    const lo = Math.min(s.y1, s.y2) - SR, hi = Math.max(s.y1, s.y2) + SR;
    if (hi > yy - reach && lo < yy + reach) near.push({ c: 0, s, r: SR });
    if (s.danger && hi > yy && lo < yy + 320) below.push([Math.min(s.x1, s.x2) - SR, Math.max(s.x1, s.x2) + SR]);
  }
  for (const p of tr.pegs || []) if (Math.abs(p.y - yy) < p.r + reach) near.push({ c: 1, x: p.x, y: p.y, r: p.r });
  for (const s of tr.spinners || []) {
    const R = s.len / 2 + SPINNER_RADIUS;
    if (Math.abs(s.y - yy) < R + reach) near.push({ c: 1, x: s.x, y: s.y, r: R });
    if (s.danger && s.y + R > yy && s.y - R < yy + 320) below.push([s.x - R, s.x + R]);
  }
  const rects = [...(tr.pits || []), ...(tr.zones || [])];
  for (const R of rects) if (R.y + R.h > yy && R.y < yy + 320) below.push([R.x, R.x + R.w]);
  const good = [], all = [];
  for (let x = IL + MR + gap; x <= IR - MR - gap; x += 10) {
    const C = { c: 1, x, y: yy, r: MR };
    if (near.some((sh) => shapeClearance(C, sh) < gap)) continue;
    if (rects.some((R) => ptRectDist(x, yy, R) < MR + gap)) continue;
    all.push(x);
    if (!below.some(([a, c]) => x > a - 26 && x < c + 26)) good.push(x);
  }
  const src = good.length >= 3 ? good : all;
  if (!src.length) return [];
  // spread: evenly spaced picks over the valid spots, at least 2 marble diameters apart
  const want = Math.min(max, src.length), out = [];
  for (let k = 0; k < want; k++) {
    const x = src[Math.round(want === 1 ? (src.length - 1) / 2 : (k * (src.length - 1)) / (want - 1))];
    if (!out.length || x - out[out.length - 1] >= 4 * MR + 4) out.push(Math.round(x));
  }
  return out;
}

/**
 * 1-3 checkpoints in the clear gaps between sections (gap >= 100), after roughly each third
 * (quarter on very long courses). Returns the indices of the gaps used (decor skips them).
 */
function addCheckpoints(b, top, bottom) {
  const L = bottom - top;
  const n = L < 1500 ? 0 : L < 2000 ? 1 : L < 3900 ? 2 : 3;
  const used = new Set();
  if (!n) return used;
  const tr = { segments: b.segments, pegs: b.pegs, spinners: b.spinners, pits: b.pits, zones: b.zones };
  const gaps = [];
  for (let i = 0; i < b.sections.length - 1; i++) {
    const s = b.sections[i], nx = b.sections[i + 1], g = nx.y0 - s.y1;
    if (g < 100) continue;
    const y = Math.round(Math.max(s.y1 + 14, (s.y1 + nx.y0) / 2 - CP_DROP));
    gaps.push({ i, y });
  }
  let last = -1e9;
  for (let j = 1; j <= n; j++) {
    const target = top + (L * j) / (n + 1);
    const cand = gaps.filter((g) => !used.has(g.i) && g.y - last >= 550 && Math.abs(g.y - target) < L / (n + 1) * 0.6)
      .sort((p, q) => Math.abs(p.y - target) - Math.abs(q.y - target));
    for (const g of cand) {
      const xs = respawnSpots(tr, g.y);
      if (xs.length < 3) continue;
      b.checkpoints.push({ y: g.y, xs });
      used.add(g.i); last = g.y;
      break;
    }
  }
  return used;
}

function build(seedNum, opts) {
  const rng = mulberry32(seedNum);
  const b = new Builder(rng);
  const { fraction } = pitBudget(opts.aliveCount ?? 20);
  // more, smaller pit rows (instead of a few big ones) = steadier falls per round, fewer huge blowouts
  const stages = fraction <= 0 ? 0 : Math.max(1, Math.min(DANGER.maxStages, Math.ceil(fraction / DANGER.perStage)));
  // big crowds shield each other from the pits (measured with A's physics): widen pits a bit for them
  const crowd = 1 + (Math.max(0, (opts.aliveCount ?? 20) - 20) / 80) * Math.max(0, 1 - 2 * fraction);
  const pStage = stages ? (1 - Math.pow(1 - fraction, 1 / stages)) * crowd : 0;
  const target = b.r(3700, 4650); // total height wanted
  const spawn = { x0: IL + 45, x1: IR - 45, y0: 30, y1: 250 };
  b.decor.push({ type: 'bunting', y: 300 });
  let y = 350;
  let prev = null, pitsLeft = stages, first = true;
  const counts = {};
  const FINAL_H = 620;
  while (y < target - FINAL_H || (pitsLeft > 0 && y < 3800)) {
    const t = pickType(b, prev, counts, first, target - FINAL_H - y, pitsLeft > 0);
    counts[t] = (counts[t] || 0) + 1;
    const sy = y, snap = b.snapshot();
    y = SECTIONS[t](b, y);
    if (!first && y + FINAL_H > MAX_H) { b.restore(snap); y = sy; break; } // keep the course under ~5000
    b.sections.push({ type: t, y0: sy, y1: y });
    first = false;
    prev = t;
    if (SPREAD[t] && pitsLeft > 0 && y > 700 && y + 240 + FINAL_H <= MAX_H) { // (a pit row adds ~230; stay under the height cap)
      const spreadLeft = Math.max(1, (target - FINAL_H - y) / 520);
      if (b.rng() < Math.max(0.6, pitsLeft / spreadLeft)) {
        const py0 = y + b.r(104, 130);
        // last chance for pits on this track: fold the remaining stages into this row
        const lastChance = y > Math.min(target - FINAL_H, 3800) - 650;
        const p = lastChance ? 1 - Math.pow(1 - pStage, pitsLeft) : pStage;
        const py = secPits(b, py0, Math.min(0.4, p));
        pitsLeft = lastChance ? 0 : pitsLeft - 1;
        if (py !== null) { b.sections.push({ type: 'H', y0: py0, y1: py }); y = py; prev = 'H'; }
      }
    }
    y += b.r(110, 160);
  }
  const fin = secFinal(b, y);
  b.sections.push({ type: 'E', y0: y, y1: fin.floorY });
  // side walls (added last so clearance tests above only saw the inner obstacles)
  b.seg(WL, TOP, WL, fin.floorY + 4, 'wall', 'side');
  b.seg(WR, TOP, WR, fin.floorY + 4, 'wall', 'side');
  // 🟥 red pieces + checkpoints, on their own random stream so pits/sections/decor stay as tuned
  const mainRng = b.rng;
  b.rng = mulberry32((seedNum ^ 0x7ed5afe) >>> 0);
  const redCount = addRed(b, redBudget(opts.aliveCount ?? 20));
  const cpGaps = addCheckpoints(b, 350, fin.basinPoly[1]);
  b.rng = mainRng;
  // light, non-colliding decorations in the margins between sections (not where a checkpoint sits)
  for (let i = 0; i < b.sections.length - 1; i++) {
    const s = b.sections[i], nx = b.sections[i + 1];
    const gy = (s.y1 + nx.y0) / 2;
    if (nx.y0 - s.y1 > 80) {
      const d = { type: 'bit', x: b.rng() < 0.5 ? b.r(60, 200) : b.r(800, 940), y: gy, s: b.r(0.7, 1.2), k: b.ri(0, 2) };
      if (!cpGaps.has(i)) b.decor.push(d);
    }
  }
  return {
    width: WORLD_WIDTH,
    height: fin.floorY + 30,
    spawn,
    finishY: fin.finishY,
    basin: { x0: IL, x1: IR, y0: fin.finishY, y1: fin.floorY },
    segments: b.segments,
    pegs: b.pegs,
    spinners: b.spinners,
    pits: b.pits,
    zones: b.zones,
    checkpoints: b.checkpoints,
    signature: b.sig.join('|'),
    // extras (not in the contract): for drawing and debugging
    seed: seedNum,
    themeId: opts.themeId,
    decor: b.decor,
    chute: fin.chute,
    basinPoly: fin.basinPoly,
    sections: b.sections,
    pitExpect: pitBudget(opts.aliveCount ?? 20).expected,
    pitCap: pitCapFor(seedNum, opts.aliveCount ?? 20),
    redCount,
  };
}

/**
 * generateTrack({ seed, round, themeId, aliveCount, prevSignature }) -> Track (see CONTRACT.md)
 * Same inputs -> same track. The section sequence always differs from prevSignature's.
 */
export function generateTrack(opts = {}) {
  const seed = typeof opts.seed === 'number' ? opts.seed >>> 0 : hashStr(String(opts.seed ?? Date.now()));
  const base = (seed ^ Math.imul((opts.round | 0) + 1, 0x9E3779B1)) >>> 0;
  const prev = opts.prevSignature || '';
  const prevSeq = seqOf(prev);
  let t = null;
  for (let attempt = 0; attempt < 24; attempt++) {
    t = build((base + Math.imul(attempt, 0x85EBCA6B)) >>> 0, opts);
    if (t.signature !== prev && seqOf(t.signature) !== prevSeq) return t;
  }
  if (t.signature === prev) t.signature += '~';
  return t;
}
const seqOf = (sig) => sig.split('|').map((p) => p[0]).join('');

// ---------------------------------------------------------------------------------------------
// Frame for custom (editor-made) courses (extra export, used by js/custom.js): side walls, spawn,
// gate area and bunting at the top, then the SAME finish funnel, chute and basin as generated tracks,
// placed so the finish line sits at exactly `finishY`. Returns a Track with no obstacles yet.
export const FRAME = {
  spawn: { x0: IL + 45, x1: IR - 45, y0: 30, y1: 250 },
  courseTop: 330,          // obstacles go below this (the start gate sits just under the spawn rect)
  chuteHalf: 118,          // half-width of the finish chute (middle of the generator's 108..128)
  funnelAngle: 30 * DEG,   // finish funnel slope (middle of the generator's 27..33 deg)
  inner: [IL, IR],         // inner faces of the side walls
  walls: [WL, WR],         // side wall centre lines
};
/** Height of the finish funnel above the finish line: obstacles below finishY - funnelDepth() sit inside the funnel. */
export function funnelDepth() {
  return Math.round(SR + (500 - FRAME.chuteHalf - WL) * Math.tan(FRAME.funnelAngle) + 52);
}
export function buildFrame(finishY, themeId = 'sky') {
  const b = new Builder(mulberry32(1));
  b.decor.push({ type: 'bunting', y: 300 });
  const top = finishY - funnelDepth();
  const fin = secFinal(b, top, FRAME.chuteHalf, FRAME.funnelAngle);
  b.seg(WL, TOP, WL, fin.floorY + 4, 'wall', 'side');
  b.seg(WR, TOP, WR, fin.floorY + 4, 'wall', 'side');
  return {
    width: WORLD_WIDTH,
    height: fin.floorY + 30,
    spawn: { ...FRAME.spawn },
    finishY: fin.finishY,
    basin: { x0: IL, x1: IR, y0: fin.finishY, y1: fin.floorY },
    segments: b.segments,
    pegs: [],
    spinners: [],
    pits: [],
    zones: [],
    checkpoints: [],
    blocks: [],
    signature: '',
    themeId,
    decor: b.decor,
    chute: fin.chute,
    basinPoly: fin.basinPoly,
  };
}

// ---------------------------------------------------------------------------------------------
// Save / load (for the future track editor). A Track is plain JSON data: numbers, strings, arrays
// and plain objects only (no functions, class instances, Infinity/NaN). Draw caches are keyed by the
// track object in a module-level Map, never stored on the track.

/** Track -> JSON string. Runtime-only state (pegs' hitT) is reset so saved courses start clean. */
export function serializeTrack(track) {
  return JSON.stringify(track, (k, v) => (k === 'hitT' ? -1 : k === 'closedT' ? undefined : v));
}

/** JSON string (or an already-parsed object) -> Track ready for physics and drawTrack. */
export function deserializeTrack(json) {
  const src = typeof json === 'string' ? JSON.parse(json) : JSON.parse(JSON.stringify(json));
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  const t = src && typeof src === 'object' ? src : {};
  t.width = num(t.width, WORLD_WIDTH);
  t.segments = Array.isArray(t.segments) ? t.segments : [];
  t.pegs = Array.isArray(t.pegs) ? t.pegs : [];
  t.spinners = Array.isArray(t.spinners) ? t.spinners : [];
  t.pits = Array.isArray(t.pits) ? t.pits : [];
  t.decor = Array.isArray(t.decor) ? t.decor : [];
  // 🟥 red = respawn: red pads (rects like pits) and checkpoints { y, xs }; older tracks have none
  const fin = (v) => typeof v === 'number' && isFinite(v);
  t.zones = Array.isArray(t.zones) ? t.zones.filter((z) => z && [z.x, z.y, z.w, z.h].every(fin) && z.w > 0 && z.h > 0) : [];
  t.checkpoints = Array.isArray(t.checkpoints)
    ? t.checkpoints.filter((c) => c && fin(c.y)).map((c) => ({ ...c, xs: Array.isArray(c.xs) ? c.xs.filter(fin) : [] })).sort((a, b) => a.y - b.y)
    : [];
  for (const s of [...t.segments, ...t.spinners]) if ('danger' in s && s.danger !== true) delete s.danger;
  for (const s of t.segments) if (!s.kind) s.kind = 'ramp';
  for (const p of t.pegs) { p.hitT = -1; if (!p.kind) p.kind = 'peg'; }
  for (const s of t.spinners) { s.speed = num(s.speed, 0); s.angle0 = num(s.angle0, 0); }
  // custom courses: filled blocks (draw-only; their 4 edges are 'block'-tagged segments)
  if (t.blocks !== undefined) {
    t.blocks = Array.isArray(t.blocks)
      ? t.blocks.filter((k) => k && [k.x, k.y, k.w, k.h].every((v) => typeof v === 'number' && isFinite(v))).map((k) => ({ ...k, rot: num(k.rot, 0) }))
      : [];
  }
  let low = 0;
  for (const s of t.segments) low = Math.max(low, s.y1, s.y2);
  for (const p of t.pegs) low = Math.max(low, p.y + p.r);
  t.height = num(t.height, low + 30);
  t.finishY = num(t.finishY, t.height - 300);
  if (!t.spawn) t.spawn = { x0: IL + 45, x1: IR - 45, y0: 30, y1: 250 };
  if (!t.basin) t.basin = { x0: IL, x1: IR, y0: t.finishY, y1: t.height - 30 };
  if (typeof t.signature !== 'string') t.signature = 'custom:' + hashStr(JSON.stringify([t.segments, t.pegs, t.spinners, t.pits])).toString(36);
  return t;
}

// ---------------------------------------------------------------------------------------------
// Drawing

const CHUNK = 512;           // world units per cached tile (vertical); small tiles = less memory wasted off-screen
const PAD = 2;               // tile overlap to hide seams
const XMIN = -90, XW = WORLD_WIDTH + 180;
const MAX_CACHES = 8;
// iOS Safari has a tight total canvas memory budget (it starts refusing/blanking canvases past it),
// so tiles stay under ~32 MB (8M px * 4 bytes). Least recently used tiles go first, and the tile
// resolution is capped so the visible tiles plus one prefetched tile always fit.
const PX_BUDGET = 8e6;
const caches = new Map();    // track -> { themeId, scale, chunks[], used[] }
const sprites = new Map();   // bumper/hub sprites
let stamp = 0, residentPx = 0;

function dropChunk(c, i) {
  const cv = c.chunks[i];
  if (!cv) return;
  residentPx -= cv.width * cv.height;
  cv.width = 0; cv.height = 0;
  c.chunks[i] = null;
}
function freeCache(c) { for (let i = 0; i < c.chunks.length; i++) dropChunk(c, i); }
function evict() {
  while (residentPx > PX_BUDGET) {
    let bc = null, bi = -1, bu = Infinity;
    for (const c of caches.values()) for (let i = 0; i < c.chunks.length; i++) {
      if (c.chunks[i] && c.used[i] < stamp && c.used[i] < bu) { bc = c; bi = i; bu = c.used[i]; }
    }
    if (!bc) return; // everything left is in use this frame
    dropChunk(bc, bi);
  }
}
function getCache(track, theme, want) {
  let c = caches.get(track);
  if (c && (c.themeId !== theme.id || want > c.scale * 1.6)) { freeCache(c); caches.delete(track); c = null; }
  if (c) { caches.delete(track); caches.set(track, c); return c; } // LRU touch
  if (caches.size >= MAX_CACHES) {
    const k = caches.keys().next().value;
    freeCache(caches.get(k)); caches.delete(k);
  }
  const n = Math.ceil((track.height - TOP + 40) / CHUNK);
  c = { themeId: theme.id, scale: want, chunks: new Array(n).fill(null), used: new Array(n).fill(0) };
  caches.set(track, c);
  return c;
}
/** Drop cached tiles (all, or for one track). Extra export: call when a track is gone for good. */
export function releaseTrackCache(track) {
  if (track) { const c = caches.get(track); if (c) { freeCache(c); caches.delete(track); } return; }
  for (const c of caches.values()) freeCache(c);
  caches.clear();
}

function makeCanvas(w, h) {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.ceil(w)); cv.height = Math.max(1, Math.ceil(h));
  return cv;
}

function renderChunk(c, track, theme, i) {
  const y0 = TOP + i * CHUNK;
  const s = c.scale;
  const cv = makeCanvas(XW * s, (CHUNK + PAD) * s);
  const g = cv.getContext('2d');
  g.setTransform(s, 0, 0, s, -XMIN * s, -y0 * s);
  drawStatic(g, track, theme, y0 - 60, y0 + CHUNK + PAD + 60);
  c.chunks[i] = cv;
  c.used[i] = stamp;
  residentPx += cv.width * cv.height;
  evict();
}

/**
 * drawTrack(ctx, track, theme, t): ctx already has the camera transform (world units).
 * Static geometry comes from cached tiles; spinners and bumpers are drawn live.
 */
export function drawTrack(ctx, track, theme, t = 0) {
  if (!track) return;
  theme = theme || THEMES[track.themeId] || THEMES.sky;
  const m = ctx.getTransform();
  const px = Math.hypot(m.a, m.b) || 1;
  const cv = ctx.canvas;
  let yTop = (0 - m.f) / m.d, yBot = (cv.height - m.f) / m.d;
  if (yTop > yBot) { const q = yTop; yTop = yBot; yBot = q; }
  if (!(yBot - yTop < 1e6)) { yTop = TOP; yBot = track.height; }
  // tile resolution: match the screen, but never so sharp that visible + 1 prefetch tiles bust the budget
  const tiles = Math.ceil(Math.min(yBot - yTop, track.height - TOP + 40) / CHUNK) + 2;
  const capS = Math.sqrt(PX_BUDGET / (tiles * XW * (CHUNK + PAD)));
  const want = Math.min(2, Math.max(0.25, Math.min(Math.ceil(px * 4) / 4, Math.floor(capS * 4) / 4)));
  stamp++;
  const c = getCache(track, theme, want);
  const n = c.chunks.length;
  const i0 = Math.max(0, Math.floor((yTop - TOP) / CHUNK)), i1 = Math.min(n - 1, Math.floor((yBot - TOP) / CHUNK));
  for (let i = i0; i <= i1; i++) c.used[i] = stamp;
  for (let i = i0; i <= i1; i++) {
    if (!c.chunks[i]) renderChunk(c, track, theme, i);
    ctx.drawImage(c.chunks[i], XMIN, TOP + i * CHUNK, XW, CHUNK + PAD);
  }
  // prefetch one neighbour tile per frame (camera mostly moves down)
  // (only while it fits the memory budget, so it never evicts and re-renders in a loop)
  const tilePx = Math.ceil(XW * c.scale) * Math.ceil((CHUNK + PAD) * c.scale);
  if (residentPx + tilePx <= PX_BUDGET) {
    if (i1 + 1 < n && !c.chunks[i1 + 1]) renderChunk(c, track, theme, i1 + 1);
    else if (i0 - 1 >= 0 && !c.chunks[i0 - 1]) renderChunk(c, track, theme, i0 - 1);
  }
  drawDynamic(ctx, track, theme, t, yTop - 60, yBot + 60);
}

// ---- static layer ----
function drawStatic(g, tr, th, y0, y1) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (th.flat) { drawStaticFlat(g, tr, th, y0, y1); return; }
  drawSideWalls(g, tr, th, y0, y1);
  drawBasin(g, tr, th, y0, y1);
  drawDecor(g, tr, th, y0, y1, true);
  drawPits(g, tr, th, y0, y1);
  drawSegments(g, tr, th, y0, y1);
  drawBlocks(g, tr, th, y0, y1);
  drawPitStripes(g, tr, th, y0, y1);
  drawDangerSegs(g, tr, th, y0, y1);
  drawZones(g, tr, th, y0, y1);
  drawPegs(g, tr, th, y0, y1);
  drawCheckpoints(g, tr, th, y0, y1);
  drawFinish(g, tr, th, y0, y1);
  drawDecor(g, tr, th, y0, y1, false);
}

// side walls are drawn as solid bands; block edges are drawn as filled blocks (drawBlocks)
// danger (red) segments are drawn by drawDangerSegs
const hidSeg = (s) => s.tag === 'side' || s.tag === 'block' || s.danger === true;
const segIn = (s, y0, y1) => Math.max(s.y1, s.y2) + 20 > y0 && Math.min(s.y1, s.y2) - 20 < y1;

function drawSideWalls(g, tr, th, y0, y1) {
  const top = Math.max(TOP, y0), bot = Math.min(tr.height, y1);
  if (bot <= top) return;
  for (const left of [true, false]) {
    const xa = left ? XMIN : IR, xb = left ? IL : XMIN + XW;
    g.fillStyle = th.wall;
    g.fillRect(xa, top, xb - xa, bot - top);
    // band texture
    g.save();
    g.beginPath(); g.rect(xa, top, xb - xa, bot - top); g.clip();
    const yStart = Math.floor(top / 60) * 60;
    if (th.id === 'candy') {
      g.fillStyle = th.stripe;
      for (let yy = yStart - 120; yy < bot + 60; yy += 60) {
        g.beginPath(); g.moveTo(xa, yy); g.lineTo(xb, yy - 40); g.lineTo(xb, yy - 16); g.lineTo(xa, yy + 24); g.closePath(); g.fill();
      }
    } else if (th.id === 'space') {
      g.fillStyle = th.wallShade;
      g.fillRect(left ? xb - 14 : xa, top, 14, bot - top);
      g.fillStyle = th.stripe;
      for (let yy = yStart; yy < bot + 60; yy += 120) {
        g.globalAlpha = 0.9; g.beginPath(); g.arc(left ? xb - 8 : xa + 8, yy + 30, 3.5, 0, 7); g.fill();
      }
      g.globalAlpha = 1;
    } else {
      g.fillStyle = th.wallShade;
      g.fillRect(left ? xa : xb - 10, top, 10, bot - top);
      // cloud scallops along the inner edge
      g.fillStyle = '#ffffff';
      for (let yy = yStart; yy < bot + 60; yy += 30) {
        g.beginPath(); g.arc(left ? xb - 6 : xa + 6, yy + ((yy / 30) % 2 ? 6 : 0), 11, 0, 7); g.fill();
      }
      g.fillStyle = th.stripe;
      for (let yy = yStart; yy < bot + 60; yy += 180) {
        g.beginPath(); g.arc(left ? xb - 20 : xa + 20, yy + 90, 4, 0, 7); g.fill();
      }
    }
    g.restore();
    // inner edge line
    g.strokeStyle = th.ink; g.lineWidth = 4;
    g.beginPath(); g.moveTo(left ? IL : IR, top); g.lineTo(left ? IL : IR, bot); g.stroke();
  }
  // floor under the basin
  if (tr.basin && tr.basin.y1 + 30 > y0 && tr.basin.y1 < y1) {
    g.fillStyle = th.wall;
    g.fillRect(XMIN, tr.basin.y1 + 4, XW, 60);
  }
}

function drawSegments(g, tr, th, y0, y1) {
  const segs = tr.segments;
  // 1) outline
  g.strokeStyle = th.ink; g.lineWidth = SR * 2 + 6;
  g.beginPath();
  for (const s of segs) if (!hidSeg(s) && segIn(s, y0, y1)) { g.moveTo(s.x1, s.y1); g.lineTo(s.x2, s.y2); }
  g.stroke();
  // 2) fill
  if (th.glow) { g.shadowColor = th.stripe; g.shadowBlur = 14; }
  g.strokeStyle = th.wall; g.lineWidth = SR * 2;
  g.stroke();
  g.shadowBlur = 0;
  // 3) underside shade + top highlight (offset along the segment normal)
  for (const pass of [1, -1]) {
    g.strokeStyle = pass === 1 ? th.wallShade : 'rgba(255,255,255,0.75)';
    g.lineWidth = pass === 1 ? 4 : 3;
    g.beginPath();
    for (const s of segs) {
      if (hidSeg(s) || !segIn(s, y0, y1)) continue;
      const dx = s.x2 - s.x1, dy = s.y2 - s.y1, L = Math.hypot(dx, dy) || 1;
      let nx = -dy / L, ny = dx / L; // a normal
      if (ny > 0 || (Math.abs(ny) < 1e-3 && nx * (500 - s.x1) < 0)) { nx = -nx; ny = -ny; } // point "up" (or toward the middle)
      const o = pass === 1 ? -3.6 : 3.4, ux = dx / L * 2, uy = dy / L * 2;
      g.moveTo(s.x1 + nx * o + ux, s.y1 + ny * o + uy); g.lineTo(s.x2 + nx * o - ux, s.y2 + ny * o - uy);
    }
    g.stroke();
  }
  // 4) theme stripe
  g.save();
  if (th.id === 'candy') {
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = SR * 2 - 2; g.lineCap = 'butt'; g.setLineDash([7, 9]);
  } else if (th.id === 'space') {
    g.strokeStyle = th.stripe; g.lineWidth = 2.5; g.shadowColor = th.stripe; g.shadowBlur = 8;
  } else {
    g.strokeStyle = th.stripe; g.lineWidth = 3; g.setLineDash([18, 14]);
  }
  g.beginPath();
  for (const s of segs) if (!hidSeg(s) && s.tag !== 'pit' && segIn(s, y0, y1)) { g.moveTo(s.x1, s.y1); g.lineTo(s.x2, s.y2); }
  g.stroke();
  g.restore();
}

// Filled blocks (custom courses). Each block is a rounded rectangle w x h centred at x,y, rotated by rot.
// Its collision is 4 'block'-tagged capsules inset by SEG_RADIUS, so the drawn edge matches the surface.
function blockPath(g, k, grow = 0) {
  const w = Math.max(1, k.w / 2 + grow), h = Math.max(1, k.h / 2 + grow), r = Math.max(0, Math.min(SR + grow, w, h));
  g.moveTo(-w + r, -h);
  g.arcTo(w, -h, w, h, r); g.arcTo(w, h, -w, h, r); g.arcTo(-w, h, -w, -h, r); g.arcTo(-w, -h, w, -h, r);
  g.closePath();
}
function drawBlocks(g, tr, th, y0, y1) {
  const bl = tr.blocks;
  if (!bl || !bl.length) return;
  for (const k of bl) {
    const ext = Math.hypot(k.w, k.h) / 2 + 12;
    if (k.y + ext < y0 || k.y - ext > y1) continue;
    g.save();
    g.translate(k.x, k.y); g.rotate(k.rot || 0);
    if (th.flat) {
      // Algodoo: solid gray slab, thin dark outline, no gloss
      g.beginPath(); blockPath(g, k);
      g.fillStyle = th.wall; g.fill();
      g.strokeStyle = th.ink; g.lineWidth = 2; g.stroke();
      g.restore();
      continue;
    }
    const w = k.w / 2, h = k.h / 2;
    // chunky dark outline
    g.beginPath(); blockPath(g, k, 3);
    g.fillStyle = th.ink;
    if (th.glow) { g.shadowColor = th.stripe; g.shadowBlur = 14; }
    g.fill();
    g.shadowBlur = 0;
    // body
    g.beginPath(); blockPath(g, k);
    g.fillStyle = th.wall; g.fill();
    g.save(); g.clip();
    // theme texture
    if (th.id === 'candy') {
      g.fillStyle = 'rgba(255,255,255,0.55)';
      for (let x = -w - k.h; x < w + k.h; x += 34) {
        g.beginPath(); g.moveTo(x, h); g.lineTo(x + 14, h); g.lineTo(x + 14 + k.h, -h); g.lineTo(x + k.h, -h); g.closePath(); g.fill();
      }
    } else if (th.id === 'space') {
      g.strokeStyle = th.stripe; g.lineWidth = 2.5; g.shadowColor = th.stripe; g.shadowBlur = 8;
      g.beginPath(); blockPath(g, k, -7); g.stroke();
      g.shadowBlur = 0;
    } else {
      // sky: a dashed sun-yellow stripe along the middle
      g.strokeStyle = th.stripe; g.lineWidth = 3; g.setLineDash([18, 14]);
      g.beginPath(); g.moveTo(-w + 12, 0); g.lineTo(w - 12, 0); g.stroke();
      g.setLineDash([]);
    }
    // underside shade + top gloss
    const sh = Math.min(10, h * 0.45);
    g.fillStyle = th.wallShade; g.fillRect(-w, h - sh, k.w, sh);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.beginPath(); g.moveTo(-w + 10, -h + 4); g.lineTo(w - 10, -h + 4); g.lineTo(w - 14, -h + 4 + Math.min(5, h * 0.3)); g.lineTo(-w + 14, -h + 4 + Math.min(5, h * 0.3)); g.closePath(); g.fill();
    g.restore();
    g.restore();
  }
}

function drawPegs(g, tr, th, y0, y1) {
  const pegs = tr.pegs;
  g.fillStyle = th.ink;
  g.beginPath();
  for (const p of pegs) if (p.kind !== 'bumper' && p.y + 30 > y0 && p.y - 30 < y1) { g.moveTo(p.x + p.r + 3, p.y); g.arc(p.x, p.y, p.r + 3, 0, Math.PI * 2); }
  g.fill();
  if (th.glow) { g.shadowColor = th.peg; g.shadowBlur = 12; }
  g.fillStyle = th.peg;
  g.beginPath();
  for (const p of pegs) if (p.kind !== 'bumper' && p.y + 30 > y0 && p.y - 30 < y1) { g.moveTo(p.x + p.r, p.y); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); }
  g.fill();
  g.shadowBlur = 0;
  g.fillStyle = 'rgba(0,0,0,0.16)';
  g.beginPath();
  for (const p of pegs) if (p.kind !== 'bumper' && p.y + 30 > y0 && p.y - 30 < y1) { g.moveTo(p.x + p.r, p.y); g.arc(p.x, p.y, p.r, 0.1 * Math.PI, 0.9 * Math.PI); }
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.beginPath();
  for (const p of pegs) if (p.kind !== 'bumper' && p.y + 30 > y0 && p.y - 30 < y1) {
    g.moveTo(p.x - p.r * 0.05, p.y - p.r * 0.42);
    g.ellipse(p.x - p.r * 0.32, p.y - p.r * 0.42, p.r * 0.3, p.r * 0.2, -0.5, 0, Math.PI * 2);
  }
  g.fill();
}

function drawPits(g, tr, th, y0, y1) {
  for (const p of tr.pits) {
    if (p.y + p.h + 40 < y0 || p.y - 40 > y1) continue;
    const x0 = p.x - SR, x1 = p.x + p.w + SR, top = p.y - 4, bot = p.y + p.h + 14;
    g.save();
    g.beginPath();
    g.moveTo(x0, top); g.lineTo(x1, top); g.lineTo(x1, bot - 16);
    g.quadraticCurveTo(x1, bot, (x0 + x1) / 2, bot + 4); g.quadraticCurveTo(x0, bot, x0, bot - 16);
    g.closePath();
    const gr = g.createLinearGradient(0, top, 0, bot);
    gr.addColorStop(0, th.pitDeep); gr.addColorStop(0.55, th.pit); gr.addColorStop(1, th.pitCloud);
    g.fillStyle = gr; g.fill();
    g.clip();
    // clouds far below
    g.fillStyle = 'rgba(255,255,255,0.85)';
    const cx = (x0 + x1) / 2, w = x1 - x0;
    g.beginPath();
    g.arc(cx - w * 0.28, bot - 2, w * 0.24, 0, 7); g.arc(cx + w * 0.05, bot + 4, w * 0.3, 0, 7); g.arc(cx + w * 0.34, bot - 4, w * 0.22, 0, 7);
    g.fill();
    // swirl arrows: "down you go"
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 4;
    for (let k = 0; k < 2; k++) {
      const yy = top + 22 + k * 22;
      g.beginPath(); g.moveTo(cx - 10, yy - 6); g.lineTo(cx, yy + 4); g.lineTo(cx + 10, yy - 6); g.stroke();
    }
    g.restore();
    // glowing danger mouth
    g.save();
    g.strokeStyle = '#ff3b3b'; g.lineWidth = 3; g.setLineDash([8, 6]);
    g.shadowColor = '#ff3b3b'; g.shadowBlur = 8;
    g.beginPath(); g.moveTo(x0 + 4, top + 1); g.lineTo(x1 - 4, top + 1); g.stroke();
    g.restore();
  }
}

function drawPitStripes(g, tr, th, y0, y1) {
  for (const s of tr.segments) {
    if (s.tag !== 'pit' || !segIn(s, y0, y1)) continue;
    const top = Math.min(s.y1, s.y2), bot = Math.max(s.y1, s.y2);
    g.save();
    g.beginPath(); g.rect(s.x1 - SR + 1, top - SR, SR * 2 - 2, bot - top + SR * 2); g.clip();
    g.fillStyle = '#ffd23f'; g.fillRect(s.x1 - SR, top - SR, SR * 2, bot - top + SR * 2);
    g.fillStyle = '#1d2b53';
    for (let yy = top - 20; yy < bot + 20; yy += 16) {
      g.beginPath(); g.moveTo(s.x1 - SR, yy); g.lineTo(s.x1 + SR, yy - 10); g.lineTo(s.x1 + SR, yy - 2); g.lineTo(s.x1 - SR, yy + 8); g.closePath(); g.fill();
    }
    g.restore();
  }
}

function drawFinish(g, tr, th, y0, y1) {
  const ch = tr.chute;
  if (!ch || tr.finishY + 30 < y0 || tr.finishY - 200 > y1) return;
  const fy = tr.finishY, sq = 10;
  const x0 = ch.x0, x1 = ch.x1;
  g.save();
  g.beginPath(); g.rect(x0, fy - sq, x1 - x0, sq * 2); g.clip();
  g.fillStyle = '#ffffff'; g.fillRect(x0, fy - sq, x1 - x0, sq * 2);
  g.fillStyle = '#1d2b53';
  for (let r = 0; r < 2; r++) for (let x = x0, k = r; x < x1; x += sq, k++) if (k % 2) g.fillRect(x, fy - sq + r * sq, sq, sq);
  g.restore();
  g.strokeStyle = th.ink; g.lineWidth = 2.5; g.strokeRect(x0, fy - sq, x1 - x0, sq * 2);
  // "FINISH" sign in the basin, under the chute
  const ty = ch.y1 + 70;
  g.font = '40px "Lilita One", "Arial Rounded MT Bold", system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 8; g.strokeStyle = th.ink; g.strokeText('FINISH', 500, ty);
  g.fillStyle = '#ffd23f'; g.fillText('FINISH', 500, ty);
}

function drawBasin(g, tr, th, y0, y1) {
  const P = tr.basinPoly;
  if (!P || tr.basin.y1 + 40 < y0 || P[1] - 40 > y1) return;
  g.save();
  g.beginPath(); g.moveTo(P[0], P[1]);
  for (let i = 2; i < P.length; i += 2) g.lineTo(P[i], P[i + 1]);
  g.closePath();
  const gr = g.createLinearGradient(0, tr.basin.y0, 0, tr.basin.y1);
  gr.addColorStop(0, 'rgba(255,255,255,0.15)'); gr.addColorStop(1, 'rgba(255,230,120,0.55)');
  g.fillStyle = gr; g.fill();
  g.clip();
  // sunburst rays behind the pile
  g.globalAlpha = 0.18; g.fillStyle = '#ffffff';
  const cx = 500, cy = tr.basin.y1;
  for (let k = 0; k < 14; k++) {
    const a = Math.PI + (k / 14) * Math.PI;
    g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, 700, a, a + Math.PI / 28); g.closePath(); g.fill();
  }
  g.restore();
}

// ---- 🟥 red = respawn pieces + checkpoints (static parts; the pulsing glow is in drawDynamic) ----
// Danger red is the same in every theme: a hot red with a dark maroon outline and light diagonal
// hazard stripes (bumpers, even the Classic red ones, never get stripes or the glow).
const RED = { fill: '#ff2a2a', edge: '#6b0014', shade: '#c4121f', stripe: 'rgba(255,236,236,0.78)' };
const cpGreen = (th) => (th.flat ? th.stripe : '#2fd35a');
const CP_DARK = '#137a2c';

/** Diagonal hazard stripes over the rect (x0..x0+w, -h/2..h/2) in the current (clipped) frame. */
function hazardStripes(g, x0, w, h, step = 13) {
  g.fillStyle = RED.stripe;
  g.beginPath();
  for (let u = x0 - h; u < x0 + w + h; u += step) {
    g.moveTo(u, h / 2); g.lineTo(u + step * 0.42, h / 2); g.lineTo(u + step * 0.42 + h, -h / 2); g.lineTo(u + h, -h / 2); g.closePath();
  }
  g.fill();
}
/** A red bar of length L along +x from the origin (current transform), thickness 2*rad. */
function redBar(g, L, rad, flat) {
  g.lineCap = 'round';
  g.strokeStyle = RED.edge; g.lineWidth = rad * 2 + (flat ? 3 : 6);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(L, 0); g.stroke();
  g.strokeStyle = RED.fill; g.lineWidth = rad * 2;
  g.stroke();
  g.save();
  g.beginPath(); g.moveTo(0, -rad); g.lineTo(L, -rad); g.arc(L, 0, rad, -Math.PI / 2, Math.PI / 2); g.lineTo(0, rad); g.arc(0, 0, rad, Math.PI / 2, Math.PI * 1.5); g.closePath();
  g.clip();
  hazardStripes(g, -rad, L + 2 * rad, rad * 2, 12);
  if (!flat) {
    g.fillStyle = 'rgba(120,0,20,0.35)'; g.fillRect(-rad, rad * 0.45, L + 2 * rad, rad);           // underside shade
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(2, -rad * 0.72, Math.max(0, L - 4), rad * 0.34); // top gloss
  }
  g.restore();
}
function drawDangerSegs(g, tr, th, y0, y1) {
  for (const s of tr.segments) {
    if (s.danger !== true || !segIn(s, y0, y1)) continue;
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    g.save();
    g.translate(s.x1, s.y1); g.rotate(Math.atan2(dy, dx));
    redBar(g, Math.hypot(dx, dy), SR, th.flat);
    g.restore();
  }
}
function zonePath(g, z, grow = 0) {
  const x = z.x - grow, y = z.y - grow, w = z.w + 2 * grow, h = z.h + 2 * grow, r = Math.max(0, Math.min(8 + grow, w / 2, h / 2));
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function drawZones(g, tr, th, y0, y1) {
  for (const z of tr.zones || []) {
    if (z.y + z.h + 30 < y0 || z.y - 30 > y1) continue;
    g.save();
    g.beginPath(); zonePath(g, z, th.flat ? 1.5 : 3); g.fillStyle = RED.edge; g.fill();
    g.beginPath(); zonePath(g, z); g.fillStyle = RED.fill; g.fill();
    g.clip();
    g.translate(0, z.y + z.h / 2);
    hazardStripes(g, z.x, z.w, z.h, 16);
    if (!th.flat) {
      g.fillStyle = 'rgba(120,0,20,0.35)'; g.fillRect(z.x, z.h / 2 - Math.min(8, z.h * 0.25), z.w, 8);
      g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(z.x + 8, -z.h / 2 + 4, z.w - 16, Math.min(5, z.h * 0.15));
    }
    g.restore();
  }
}
function drawCheckpoints(g, tr, th, y0, y1) {
  const cps = tr.checkpoints;
  if (!cps || !cps.length) return;
  const col = cpGreen(th);
  for (const c of cps) {
    if (c.y + 30 < y0 || c.y - 70 > y1) continue;
    g.save();
    g.lineCap = 'round';
    // dashed green line across the course (dark under-stroke so it reads on every theme)
    g.setLineDash([18, 12]);
    g.strokeStyle = th.flat ? 'rgba(0,0,0,0.45)' : CP_DARK; g.lineWidth = 8;
    g.beginPath(); g.moveTo(IL + 40, c.y); g.lineTo(IR - 8, c.y); g.stroke();
    g.strokeStyle = col; g.lineWidth = 4.5;
    g.stroke();
    g.setLineDash([]);
    // small green flag at the left side
    const fx = IL + 16;
    g.strokeStyle = th.flat ? '#2b2b2b' : th.ink; g.lineWidth = 3.5;
    g.beginPath(); g.moveTo(fx, c.y + 6); g.lineTo(fx, c.y - 46); g.stroke();
    g.beginPath(); g.moveTo(fx, c.y - 46); g.quadraticCurveTo(fx + 15, c.y - 52, fx + 30, c.y - 42); g.lineTo(fx + 30, c.y - 24); g.quadraticCurveTo(fx + 15, c.y - 34, fx, c.y - 28); g.closePath();
    g.fillStyle = col; g.fill();
    g.lineWidth = th.flat ? 1.5 : 2.5; g.stroke();
    if (!th.flat) { // a tiny tick on the flag
      g.strokeStyle = '#ffffff'; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(fx + 9, c.y - 37); g.lineTo(fx + 13, c.y - 32); g.lineTo(fx + 21, c.y - 42); g.stroke();
    }
    g.restore();
  }
}

// ---- flat (Algodoo) static layer: solid gray blocks, green + red accents, thin outlines ----
function flatSegColor(s, i, th) {
  // (pit pillars and the basin used to be red; red now means "respawn", so they stay neutral)
  if (s.tag === 'pit' || s.tag === 'basin') return th.wallEdge;
  if (s.kind === 'funnel') return th.stripe;
  // the odd green ramp, like the videos (keyed on the top y, so both arms of a split match)
  if (s.kind === 'ramp' && Math.round(Math.min(s.y1, s.y2) / 37) % 4 === 1) return th.stripe;
  return th.wall;
}
function drawStaticFlat(g, tr, th, y0, y1) {
  const top = Math.max(TOP, y0), bot = Math.min(tr.height, y1);
  // side walls: solid gray blocks with a green inner face
  if (bot > top) {
    g.fillStyle = th.wall;
    g.fillRect(XMIN, top, IL - XMIN, bot - top);
    g.fillRect(IR, top, XMIN + XW - IR, bot - top);
    g.fillStyle = th.stripe;
    g.fillRect(IL - 9, top, 9, bot - top);
    g.fillRect(IR, top, 9, bot - top);
    g.strokeStyle = th.ink; g.lineWidth = 2;
    g.beginPath();
    g.moveTo(IL - 9, top); g.lineTo(IL - 9, bot); g.moveTo(IL, top); g.lineTo(IL, bot);
    g.moveTo(IR, top); g.lineTo(IR, bot); g.moveTo(IR + 9, top); g.lineTo(IR + 9, bot);
    g.stroke();
  }
  if (tr.basin && tr.basin.y1 + 70 > y0 && tr.basin.y1 < y1) {
    g.fillStyle = th.wall;
    g.fillRect(XMIN, tr.basin.y1 + 4, XW, 60);
  }
  // pits: flat black holes with a red mouth
  for (const p of tr.pits) {
    if (p.y + p.h + 40 < y0 || p.y - 40 > y1) continue;
    const x0 = p.x - SR, x1 = p.x + p.w + SR, pt = p.y - 4, pb = p.y + p.h + 10;
    g.fillStyle = th.pitDeep; g.fillRect(x0, pt, x1 - x0, pb - pt);
    g.fillStyle = th.red; g.fillRect(x0, pt - 2, x1 - x0, 5);
  }
  // segments: outline pass for all, then flat fills grouped by color
  const segs = tr.segments;
  g.strokeStyle = th.ink; g.lineWidth = SR * 2 + 3;
  g.beginPath();
  for (const s of segs) if (!hidSeg(s) && segIn(s, y0, y1)) { g.moveTo(s.x1, s.y1); g.lineTo(s.x2, s.y2); }
  g.stroke();
  g.lineWidth = SR * 2;
  for (const col of [th.wall, th.stripe, th.wallEdge]) {
    g.strokeStyle = col;
    g.beginPath();
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (hidSeg(s) || !segIn(s, y0, y1) || flatSegColor(s, i, th) !== col) continue;
      g.moveTo(s.x1, s.y1); g.lineTo(s.x2, s.y2);
    }
    g.stroke();
  }
  drawBlocks(g, tr, th, y0, y1);
  drawDangerSegs(g, tr, th, y0, y1);
  drawZones(g, tr, th, y0, y1);
  // pegs: plain round circles
  const inY = (p) => p.kind !== 'bumper' && p.y + 30 > y0 && p.y - 30 < y1;
  g.fillStyle = th.ink;
  g.beginPath();
  for (const p of tr.pegs) if (inY(p)) { g.moveTo(p.x + p.r + 1.5, p.y); g.arc(p.x, p.y, p.r + 1.5, 0, Math.PI * 2); }
  g.fill();
  g.fillStyle = th.peg;
  g.beginPath();
  for (const p of tr.pegs) if (inY(p)) { g.moveTo(p.x + p.r, p.y); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); }
  g.fill();
  drawCheckpoints(g, tr, th, y0, y1);
  // finish: a solid red line across the chute
  const ch = tr.chute;
  if (ch && tr.finishY + 30 > y0 && tr.finishY - 200 < y1) {
    g.fillStyle = th.red; g.fillRect(ch.x0, tr.finishY - 5, ch.x1 - ch.x0, 10);
    g.strokeStyle = th.ink; g.lineWidth = 1.5; g.strokeRect(ch.x0, tr.finishY - 5, ch.x1 - ch.x0, 10);
    g.font = '40px "Lilita One", "Arial Rounded MT Bold", system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 6; g.strokeStyle = '#2b2b2b'; g.strokeText('FINISH', 500, ch.y1 + 70);
    g.fillStyle = '#ffffff'; g.fillText('FINISH', 500, ch.y1 + 70);
  }
}

// decorations: back = soft background bits; front = flags, warnings, bunting
function drawDecor(g, tr, th, y0, y1, back) {
  for (const d of tr.decor || []) {
    if (d.type !== 'bunting' && (d.y + 80 < y0 || d.y - 80 > y1)) continue;
    if (d.type === 'bunting' && (d.y + 60 < y0 || d.y - 60 > y1)) continue;
    const isBack = d.type === 'bit' || d.type === 'chev';
    if (isBack !== back) continue;
    DECOR[d.type] && DECOR[d.type](g, d, th);
  }
}
const STAR = (g, x, y, R, r, n = 5) => {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + i * Math.PI / n, rr = i % 2 ? r : R;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
};
const DECOR = {
  bit(g, d, th) {
    g.save(); g.translate(d.x, d.y); g.scale(d.s, d.s); g.globalAlpha = 0.75;
    if (th.decor === 'clouds') {
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(-22, 6, 16, 0, 7); g.arc(0, -4, 22, 0, 7); g.arc(24, 6, 15, 0, 7); g.rect(-22, 6, 46, 15); g.fill();
    } else if (th.decor === 'stars') {
      if (d.k === 0) { // little planet
        g.fillStyle = '#ffb84f'; g.beginPath(); g.arc(0, 0, 16, 0, 7); g.fill();
        g.strokeStyle = '#ffe3a8'; g.lineWidth = 4; g.beginPath(); g.ellipse(0, 0, 30, 8, -0.4, 0, 7); g.stroke();
      } else { g.fillStyle = d.k === 1 ? '#fff6a8' : '#9ffcff'; STAR(g, 0, 0, 14, 5, 4); g.fill(); }
    } else {
      const cols = ['#ff4f9a', '#5ef2c2', '#ffd23f', '#8a5cff'];
      g.lineWidth = 6; g.lineCap = 'round';
      for (let k = 0; k < 6; k++) {
        const a = k * 1.7 + d.k, x = Math.cos(k * 2.3) * 26, y = Math.sin(k * 1.9) * 18;
        g.strokeStyle = cols[k % 4]; g.beginPath(); g.moveTo(x - Math.cos(a) * 5, y - Math.sin(a) * 5); g.lineTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5); g.stroke();
      }
    }
    g.restore();
  },
  chev(g, d, th) {
    g.save(); g.translate(d.x, d.y); g.rotate(d.a); g.globalAlpha = 0.35;
    g.strokeStyle = th.id === 'sky' ? '#ffffff' : th.accent; g.lineWidth = 6;
    for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(k * 26 - 8, -10); g.lineTo(k * 26 + 4, 0); g.lineTo(k * 26 - 8, 10); g.stroke(); }
    g.restore();
  },
  pennant(g, d, th) {
    g.save(); g.translate(d.x, d.y);
    g.strokeStyle = th.ink; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -46); g.stroke();
    g.fillStyle = th.accent; g.strokeStyle = th.ink; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(0, -46); g.lineTo(d.dir * 30, -38); g.lineTo(0, -28); g.closePath(); g.fill(); g.stroke();
    g.restore();
  },
  star(g, d, th) {
    g.fillStyle = '#ffd23f'; g.strokeStyle = th.ink; g.lineWidth = 3;
    STAR(g, d.x, d.y, d.s, d.s * 0.45); g.fill(); g.stroke();
  },
  warn(g, d, th) {
    g.save(); g.translate(d.x + d.dir * 18, d.y);
    g.fillStyle = '#ffd23f'; g.strokeStyle = th.ink; g.lineWidth = 3; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(0, -17); g.lineTo(16, 12); g.lineTo(-16, 12); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = th.ink; g.fillRect(-2, -7, 4, 10); g.beginPath(); g.arc(0, 7, 2.4, 0, 7); g.fill();
    g.restore();
  },
  finishflag(g, d, th) {
    g.save(); g.translate(d.x, d.y);
    g.strokeStyle = th.ink; g.lineWidth = 4;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(d.dir * 8, -70); g.stroke();
    g.translate(d.dir * 8, -70);
    const w = 40 * d.dir, h = 26;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1d2b53';
    for (let r = 0; r < 2; r++) for (let k = 0; k < 4; k++) if ((r + k) % 2) g.fillRect(k * w / 4, r * h / 2, w / 4, h / 2);
    g.lineWidth = 2.5; g.strokeRect(0, 0, w, h);
    g.restore();
  },
  bunting(g, d, th) {
    const cols = th.id === 'space' ? ['#39ffd6', '#ff3df2', '#c6ff3d', '#ffd23f'] : th.id === 'candy' ? ['#ff4f9a', '#5ef2c2', '#ffe066', '#ffffff'] : ['#ff4f9a', '#ffd23f', '#4fc3ff', '#7ce35b'];
    g.strokeStyle = th.ink; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(IL, d.y - 20);
    g.quadraticCurveTo(500, d.y + 40, IR, d.y - 20); g.stroke();
    for (let k = 1; k < 18; k++) {
      const u = k / 18, x = IL + (IR - IL) * u;
      const yy = (1 - u) * (1 - u) * (d.y - 20) + 2 * u * (1 - u) * (d.y + 40) + u * u * (d.y - 20);
      g.fillStyle = cols[k % 4];
      g.beginPath(); g.moveTo(x - 13, yy); g.lineTo(x + 13, yy); g.lineTo(x, yy + 24); g.closePath(); g.fill(); g.stroke();
    }
  },
};

// ---- dynamic layer: spinners + bumpers ----
function spriteFor(key, size, draw) {
  let s = sprites.get(key);
  if (!s) {
    const k = 3; // sprite px per world unit
    const cv = makeCanvas(size * 2 * k, size * 2 * k);
    const g = cv.getContext('2d');
    g.setTransform(k, 0, 0, k, size * k, size * k);
    draw(g);
    s = { cv, size };
    sprites.set(key, s);
  }
  return s;
}
function bumperSprite(th, r, lit) {
  const rr = Math.round(r);
  if (th.flat) {
    return spriteFor(`b:${th.id}:${rr}:${lit ? 1 : 0}`, rr + 14, (g) => {
      g.fillStyle = th.ink; g.beginPath(); g.arc(0, 0, rr + 1.5, 0, 7); g.fill();
      g.fillStyle = lit ? '#ffc2c2' : th.bumper; g.beginPath(); g.arc(0, 0, rr, 0, 7); g.fill();
    });
  }
  return spriteFor(`b:${th.id}:${rr}:${lit ? 1 : 0}`, rr + 14, (g) => {
    const col = lit ? '#fff7b0' : th.bumper;
    if (lit) { g.shadowColor = th.bumper; g.shadowBlur = 14; }
    g.fillStyle = th.ink; g.beginPath(); g.arc(0, 0, rr + 3, 0, 7); g.fill();
    g.shadowBlur = 0;
    g.fillStyle = col; g.beginPath(); g.arc(0, 0, rr, 0, 7); g.fill();
    g.fillStyle = lit ? '#ffffff' : 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(0, 0, rr * 0.64, 0, 7); g.fill();
    g.strokeStyle = th.ink; g.lineWidth = 2; g.stroke();
    g.fillStyle = lit ? th.bumper : col; STAR(g, 0, 0, rr * 0.5, rr * 0.22); g.fill();
    g.strokeStyle = th.ink; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.beginPath(); g.ellipse(-rr * 0.45, -rr * 0.62, rr * 0.26, rr * 0.13, -0.6, 0, 7); g.fill();
  });
}
function hubSprite(th) {
  if (th.flat) {
    return spriteFor(`h:${th.id}`, 20, (g) => {
      g.fillStyle = th.ink; g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill();
      g.fillStyle = th.wall; g.beginPath(); g.arc(0, 0, 4, 0, 7); g.fill();
    });
  }
  return spriteFor(`h:${th.id}`, 20, (g) => {
    g.fillStyle = th.ink; g.beginPath(); g.arc(0, 0, 14, 0, 7); g.fill();
    g.fillStyle = th.hub; g.beginPath(); g.arc(0, 0, 11, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(-3.5, -3.5, 3.5, 0, 7); g.fill();
    g.fillStyle = th.ink; g.beginPath(); g.arc(0, 0, 3, 0, 7); g.fill();
  });
}

// red pieces of a track (cached per track object; tracks are immutable once built)
const dangerCache = new WeakMap();
function dangerOf(tr) {
  let d = dangerCache.get(tr);
  if (!d) {
    d = { segs: tr.segments.filter((s) => s.danger === true), spins: tr.spinners.filter((s) => s.danger === true), zones: tr.zones || [] };
    d.any = d.segs.length + d.spins.length + d.zones.length > 0;
    dangerCache.set(tr, d);
  }
  return d;
}
function redSpinnerSprite(th, len) {
  const L = Math.round(len), key = `rs:${th.flat ? 1 : 0}:${L}`;
  let s = sprites.get(key);
  if (!s) {
    const k = 3, pad = SPINNER_RADIUS + 5, w = L + 2 * pad, h = 2 * pad;
    const cv = makeCanvas(w * k, h * k);
    const g = cv.getContext('2d');
    g.setTransform(k, 0, 0, k, pad * k, pad * k);
    redBar(g, L, SPINNER_RADIUS, th.flat);
    s = { cv, w, h, pad };
    sprites.set(key, s);
  }
  return s;
}
// pulsing red glow around every visible red piece: a few low-alpha strokes, no shadowBlur (cheap on iPad)
function drawDangerGlow(ctx, D, t, y0, y1) {
  const pulse = 0.5 + 0.5 * Math.sin(t * 5.2);
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [wid, a] of [[24, 0.06 + 0.1 * pulse], [11, 0.12 + 0.18 * pulse]]) {
    const col = `rgba(255,42,42,${a.toFixed(3)})`;
    ctx.strokeStyle = col;
    ctx.beginPath();
    let n = 0;
    for (const s of D.segs) if (segIn(s, y0, y1)) { ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); n++; }
    for (const s of D.spins) {
      const h = s.len / 2;
      if (s.y + h < y0 || s.y - h > y1) continue;
      const an = s.angle0 + s.speed * t, c = Math.cos(an) * h, sn = Math.sin(an) * h;
      ctx.moveTo(s.x - c, s.y - sn); ctx.lineTo(s.x + c, s.y + sn); n++;
    }
    if (n) { ctx.lineWidth = SR * 2 + wid; ctx.stroke(); }
    ctx.beginPath();
    n = 0;
    for (const z of D.zones) if (z.y + z.h + 30 > y0 && z.y - 30 < y1) { zonePath(ctx, z, 3); n++; }
    if (n) { ctx.lineWidth = wid; ctx.stroke(); }
  }
  ctx.restore();
}

function drawDynamic(ctx, tr, th, t, y0, y1) {
  const sp = tr.spinners;
  const D = dangerOf(tr);
  if (sp.length) {
    ctx.lineCap = 'round';
    // batch strokes: outline, colour, highlight (red spinners are drawn below, from a sprite)
    for (let pass = 0; pass < (th.flat ? 2 : 3); pass++) {
      ctx.beginPath();
      for (let i = 0; i < sp.length; i++) {
        const s = sp[i], h = s.len / 2;
        if (s.danger === true || s.y + h < y0 || s.y - h > y1) continue;
        const a = s.angle0 + s.speed * t, c = Math.cos(a), sn = Math.sin(a);
        let ox = 0, oy = 0;
        if (pass === 2) { ox = sn * 3.5; oy = -c * 3.5; if (oy > 0) { ox = -ox; oy = -oy; } }
        const k = pass === 2 ? h - 4 : h;
        ctx.moveTo(s.x - c * k + ox, s.y - sn * k + oy); ctx.lineTo(s.x + c * k + ox, s.y + sn * k + oy);
      }
      if (pass === 0) { ctx.strokeStyle = th.ink; ctx.lineWidth = SPINNER_RADIUS * 2 + (th.flat ? 3 : 6); }
      else if (pass === 1) { ctx.strokeStyle = th.spinner; ctx.lineWidth = SPINNER_RADIUS * 2; }
      else { ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 3.5; }
      ctx.stroke();
    }
    if (D.any) drawDangerGlow(ctx, D, t, y0, y1);
    for (const s of D.spins) {
      if (s.y + s.len / 2 < y0 || s.y - s.len / 2 > y1) continue;
      const rs = redSpinnerSprite(th, s.len);
      ctx.save();
      ctx.translate(s.x, s.y); ctx.rotate(s.angle0 + s.speed * t);
      ctx.drawImage(rs.cv, -s.len / 2 - rs.pad, -rs.pad, rs.w, rs.h);
      ctx.restore();
    }
    const hub = hubSprite(th);
    for (let i = 0; i < sp.length; i++) {
      const s = sp[i];
      if (s.y + s.len / 2 < y0 || s.y - s.len / 2 > y1) continue;
      ctx.drawImage(hub.cv, s.x - hub.size, s.y - hub.size, hub.size * 2, hub.size * 2);
    }
  }
  else if (D.any) drawDangerGlow(ctx, D, t, y0, y1);
  const pegs = tr.pegs;
  for (let i = 0; i < pegs.length; i++) {
    const p = pegs[i];
    if (p.kind !== 'bumper' || p.y + p.r < y0 || p.y - p.r > y1) continue;
    const age = t - p.hitT;
    const base = bumperSprite(th, p.r, false);
    const S = base.size;
    if (p.hitT >= 0 && age >= 0 && age < 0.25) {
      const k = 1 - age / 0.25;               // 1 -> 0
      const wob = Math.sin(age * 60) * k;
      const sx = 1 + 0.2 * k + 0.05 * wob, sy = 1 - 0.14 * k - 0.05 * wob;
      const lit = bumperSprite(th, p.r, true);
      ctx.drawImage(base.cv, p.x - S * sx, p.y - S * sy, S * 2 * sx, S * 2 * sy);
      ctx.globalAlpha = k;
      ctx.drawImage(lit.cv, p.x - S * sx, p.y - S * sy, S * 2 * sx, S * 2 * sy);
      // shock ring
      ctx.strokeStyle = th.bumper; ctx.lineWidth = 4 * k;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1.15 + (1 - k) * 0.7), 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    } else {
      ctx.drawImage(base.cv, p.x - S, p.y - S, S * 2, S * 2);
    }
  }  // holes that have "filled up" this race (physics closed them): slide a safe green lid over each
  if (tr.closedT != null && tr.pits) {
    const k = Math.min(1, Math.max(0, (t - tr.closedT) / 0.35));
    const e = 1 - (1 - k) * (1 - k);
    for (let i = 0; i < tr.pits.length; i++) {
      const q = tr.pits[i];
      if (q.y + q.h < y0 || q.y > y1) continue;
      const w = q.w * e;
      ctx.fillStyle = 'rgba(90, 225, 130, 0.9)';
      ctx.fillRect(q.x, q.y, w, q.h);
      ctx.strokeStyle = th.ink || '#1d2b53'; ctx.lineWidth = 3;
      ctx.strokeRect(q.x, q.y, w, q.h);
    }
  }
}
