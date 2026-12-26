// Custom (editor-made) courses: compile to a Track, local storage, starter templates (owner: Y).
// Pure data + localStorage only (no DOM), so it also runs in node (see dev/Y-templates.mjs).
// See CONTRACT.md "Create mode: track editor".
import { buildFrame, FRAME, THEMES, funnelDepth, pitCapFor, respawnSpots } from './tracks.js';
import { SEG_RADIUS, SPINNER_RADIUS } from './config.js';
const FINISH_CLEAR = funnelDepth() + 10; // pieces stay above the finish funnel

const KEY = 'mr.customTracks';
const SR = SEG_RADIUS;
const [WL, WR] = FRAME.walls;          // side wall centre lines (18, 982)
const X_MIN = 25, X_MAX = 975;         // legal piece centres (inner faces of the side walls)
const Y_MIN = FRAME.courseTop;         // 330
const TOP_CLEAR = 285;                 // nothing may reach above this (start gate + resting marbles)
const FINISH_MIN = 1400, FINISH_MAX = 5000;
const MAX_PIECES = 400;

/** Size ranges per piece type (contract). */
export const PIECE_SIZES = {
  block: { w: [40, 400], h: [24, 200] },
  ramp: { len: [80, 700] },
  peg: { r: [10, 70] },
  bumper: { r: [18, 50] },
  spinner: { len: [80, 360], speed: [-4, 4] },
  funnel: { w: [200, 900], gap: [70, 200], depth: [80, 400] },
  hole: { w: [60, 300], h: [40, 160] },
  // 🟥 red = respawn (CONTRACT.md "Red = respawn"): touching red sends the marble back to the last checkpoint
  redbar: { len: [80, 700] },                   // -> a 'ramp' segment with danger: true
  redpad: { w: [40, 300], h: [30, 160] },       // -> a zone (axis-aligned rect, rotation ignored)
  redspinner: { len: [80, 360], speed: [-4, 4] }, // -> a spinner with danger: true
  checkpoint: {},                               // y only: a line across the course; xs come from the compiled geometry
};
const DEFAULT_SIZE = {
  block: { w: 160, h: 50 }, ramp: { len: 300 }, peg: { r: 14 }, bumper: { r: 26 },
  spinner: { len: 220, speed: 2 }, funnel: { w: 500, gap: 110, depth: 180 }, hole: { w: 110, h: 60 },
  redbar: { len: 220 }, redpad: { w: 100, h: 40 }, redspinner: { len: 200, speed: 2.4 }, checkpoint: {},
};

const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rd = (v) => Math.round(v * 10) / 10;

// ---------------------------------------------------------------------------------------------
// Compile

/** A clean copy of one piece: known type, finite numbers, sizes in range, centre in the legal area. */
function cleanPiece(p, finishY) {
  if (!p || typeof p !== 'object' || !PIECE_SIZES[p.type]) return null;
  const type = p.type, rng = PIECE_SIZES[type], def = DEFAULT_SIZE[type];
  const q = { type, x: num(p.x, 500), y: num(p.y, (Y_MIN + finishY) / 2), rot: num(p.rot, 0) };
  for (const k in rng) q[k] = clamp(num(p[k], def[k]), rng[k][0], rng[k][1]);
  q.x = clamp(q.x, X_MIN, X_MAX);
  q.y = clamp(q.y, Y_MIN, Math.max(Y_MIN, finishY - FINISH_CLEAR)); // keep pieces out of the finish funnel
  return q;
}

/** Highest point (smallest y) a piece reaches, relative to its centre. */
function topExtent(q) {
  const c = Math.abs(Math.cos(q.rot)), s = Math.abs(Math.sin(q.rot));
  switch (q.type) {
    case 'block': return (q.w * s + q.h * c) / 2;
    case 'ramp': case 'redbar': return (q.len / 2) * s + SR;
    case 'peg': case 'bumper': return q.r;
    case 'spinner': case 'redspinner': return q.len / 2 + SPINNER_RADIUS;
    case 'funnel': return q.depth / 2 + SR;
    case 'hole': case 'redpad': return q.h / 2;
    default: return 0;
  }
}

/** Clip segment to the band between the side wall centre lines; null if nothing is left. */
function clipX(x1, y1, x2, y2) {
  let t0 = 0, t1 = 1;
  const dx = x2 - x1;
  if (Math.abs(dx) < 1e-9) { if (x1 < WL || x1 > WR) return null; }
  else {
    let a = (WL - x1) / dx, b = (WR - x1) / dx;
    if (a > b) { const t = a; a = b; b = t; }
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t1 - t0 < 1e-6) return null;
  }
  const dy = y2 - y1;
  return [x1 + dx * t0, y1 + dy * t0, x1 + dx * t1, y1 + dy * t1];
}

/**
 * compileCustom(doc) -> Track (CONTRACT.md). A NEW plain-data Track every call: frame (side walls,
 * spawn, gate area, bunting, the generator's finish funnel + chute + basin at doc.finishY) plus the pieces.
 * Never throws on silly input: unknown pieces are skipped, numbers are clamped into the legal area.
 */
export function compileCustom(doc, opts = {}) {
  const d = doc && typeof doc === 'object' ? doc : {};
  const finishY = Math.round(clamp(num(d.finishY, 3000), FINISH_MIN, FINISH_MAX));
  const themeId = THEMES[d.themeId] ? d.themeId : 'sky';
  const tr = buildFrame(finishY, themeId);
  // in a game round: Liam's holes "fill up" like generated pits, so one clump can't wipe the field
  if (opts.aliveCount) tr.pitCap = pitCapFor((opts.seed >>> 0) || 1, opts.aliveCount);
  const segs = tr.segments;
  const seg = (x1, y1, x2, y2, kind, tag) => {
    const c = clipX(x1, y1, x2, y2);
    if (!c) return null;
    const s = { x1: rd(c[0]), y1: rd(c[1]), x2: rd(c[2]), y2: rd(c[3]), kind };
    if (tag) s.tag = tag;
    segs.push(s);
    return s;
  };
  const pieces = Array.isArray(d.pieces) ? d.pieces.slice(0, MAX_PIECES) : [];
  const cpYs = [];
  for (const raw of pieces) {
    const q = cleanPiece(raw, finishY);
    if (!q) continue;
    // keep clear of the start gate: push the piece down until its top is below TOP_CLEAR
    const top = q.y - topExtent(q);
    if (top < TOP_CLEAR) q.y += TOP_CLEAR - top;
    const { x, y, rot } = q;
    const c = Math.cos(rot), s = Math.sin(rot);
    switch (q.type) {
      case 'block': {
        // 4 wall capsules inset by SEG_RADIUS, so the collision surface is the drawn rectangle
        const hw = Math.max(1, q.w / 2 - SR), hh = Math.max(1, q.h / 2 - SR);
        const P = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]);
        for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4]; seg(a[0], a[1], b[0], b[1], 'ramp', 'block'); }
        tr.blocks.push({ x: rd(x), y: rd(y), w: rd(q.w), h: rd(q.h), rot: Math.round(rot * 1000) / 1000 });
        break;
      }
      case 'ramp': case 'redbar': {
        const h = q.len / 2;
        const sg = seg(x - c * h, y - s * h, x + c * h, y + s * h, 'ramp');
        if (sg && q.type === 'redbar') sg.danger = true;
        break;
      }
      case 'peg': case 'bumper':
        tr.pegs.push({ x: rd(x), y: rd(y), r: rd(q.r), kind: q.type, hitT: -1 });
        break;
      case 'spinner': case 'redspinner': {
        const sp = { x: rd(x), y: rd(y), len: rd(q.len), speed: Math.round(q.speed * 100) / 100, angle0: Math.round(rot * 1000) / 1000 };
        if (q.type === 'redspinner') sp.danger = true;
        tr.spinners.push(sp);
        break;
      }
      case 'funnel': {
        // a V: top corners w apart, bottom opening gap apart (centre lines), depth tall; rotation ignored
        const t = y - q.depth / 2, b = y + q.depth / 2;
        seg(x - q.w / 2, t, x - q.gap / 2, b, 'funnel');
        seg(x + q.w / 2, t, x + q.gap / 2, b, 'funnel');
        break;
      }
      case 'hole': {
        const x0 = clamp(x - q.w / 2, FRAME.inner[0], FRAME.inner[1]), x1 = clamp(x + q.w / 2, FRAME.inner[0], FRAME.inner[1]);
        if (x1 - x0 >= 20) tr.pits.push({ x: rd(x0), y: rd(y - q.h / 2), w: rd(x1 - x0), h: rd(q.h) });
        break;
      }
      case 'redpad': {
        const x0 = clamp(x - q.w / 2, FRAME.inner[0], FRAME.inner[1]), x1 = clamp(x + q.w / 2, FRAME.inner[0], FRAME.inner[1]);
        if (x1 - x0 >= 20) tr.zones.push({ x: rd(x0), y: rd(y - q.h / 2), w: rd(x1 - x0), h: rd(q.h) });
        break;
      }
      case 'checkpoint':
        cpYs.push(y);
        break;
    }
  }
  tr.checkpoints = compileCheckpoints(tr, cpYs, finishY);
  tr.signature = 'custom:' + String(d.id || 'draft') + ':' + num(d.updated, 0);
  tr.customId = typeof d.id === 'string' ? d.id : null;
  tr.name = typeof d.name === 'string' ? d.name : '';
  return tr;
}

/**
 * Checkpoints {y, xs} from Liam's checkpoint lines, sorted top to bottom (lines closer than 60 merge).
 * xs = clear drop spots just below the line, from the compiled geometry (tracks.js respawnSpots).
 * A crowded line slides down a little (up to 120) to find room; with no room at all it is left out.
 */
function compileCheckpoints(tr, ys, finishY) {
  const out = [];
  const yMax = finishY - FINISH_CLEAR;
  for (const y0 of ys.slice().sort((a, b) => a - b)) {
    if (out.length && y0 - out[out.length - 1].y < 60) continue;
    let best = null;
    for (let dy = 0; dy <= 120 && y0 + dy <= yMax; dy += 10) {
      const xs = respawnSpots(tr, y0 + dy);
      if (xs.length >= 3) { best = { y: rd(y0 + dy), xs }; break; }
      if (!best && xs.length) best = { y: rd(y0 + dy), xs };
    }
    if (!best) { const xs = respawnSpots(tr, y0, { gap: MARBLE_GAP_TIGHT }); if (xs.length) best = { y: rd(y0), xs }; }
    if (best) out.push(best);
  }
  return out;
}
const MARBLE_GAP_TIGHT = 8;

// ---------------------------------------------------------------------------------------------
// Storage (localStorage 'mr.customTracks': an array of CustomDoc). Every call is guarded.

function storage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
}
function readAll() {
  const ls = storage();
  if (!ls) return [];
  try {
    const v = JSON.parse(ls.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && typeof x.id === 'string') : [];
  } catch (e) { return []; }
}
function writeAll(list) {
  const ls = storage();
  if (!ls) return false;
  try { ls.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
}
function warn(text) {
  console.warn('[custom]', text);
  if (typeof document === 'undefined') return;
  import('./ui.js').then((ui) => { try { ui.toast(text, 3000, 'save'); } catch (e) { /* no toast here */ } }).catch(() => {});
}

/** Every saved course, newest first. */
export function listCustom() {
  return readAll().sort((a, b) => num(b.updated, 0) - num(a.updated, 0));
}
/** A saved course, or null. */
export function getCustom(id) {
  if (typeof id !== 'string') return null;
  return readAll().find((x) => x.id === id) || null;
}
/** Saves (insert or replace by id), sets `updated` (and id/created if missing). Returns the doc. */
export function saveCustom(doc) {
  if (!doc || typeof doc !== 'object') return doc;
  const list = readAll();
  const i = list.findIndex((x) => x.id === doc.id);
  const now = Date.now();
  if (typeof doc.id !== 'string' || !doc.id) doc.id = newId();
  doc.v = 1;
  if (!num(doc.created, 0)) doc.created = now;
  // strictly newer than the last save, so the track signature always changes
  doc.updated = Math.max(now, i >= 0 ? num(list[i].updated, 0) + 1 : 0);
  if (i >= 0) list[i] = doc; else list.push(doc);
  if (writeAll(list)) return doc;
  // out of room: try once more without this course's thumbnail
  if (doc.thumb) {
    const lite = { ...doc };
    delete lite.thumb;
    list[i >= 0 ? i : list.length - 1] = lite;
    if (writeAll(list)) { warn('Saved (no room for the picture).'); return doc; }
  }
  warn('Could not save: no room left. Delete an old track!');
  return doc;
}
/** Removes a saved course. True if something was deleted. */
export function deleteCustom(id) {
  const list = readAll();
  const next = list.filter((x) => x.id !== id);
  if (next.length === list.length) return false;
  if (!writeAll(next)) { warn('Could not delete the track.'); return false; }
  return true;
}

function newId() {
  return 'c_' + Date.now().toString(36) + Math.floor(Math.random() * 1679616).toString(36).padStart(4, '0');
}

/** A fresh, unsaved doc: empty, or a copy of a template (new ids). */
export function newDoc(templateId) {
  const now = Date.now();
  const t = TEMPLATES.find((x) => x.id === templateId);
  const src = t ? t.doc : null;
  return {
    v: 1,
    id: newId(),
    name: src ? src.name : 'My track',
    created: now,
    updated: now,
    themeId: src ? src.themeId : 'sky',
    finishY: src ? src.finishY : 2600,
    pieces: src ? src.pieces.map((p, i) => ({ ...p, id: 'p' + i.toString(36) })) : [],
  };
}

// ---------------------------------------------------------------------------------------------
// Starter templates (verified with the headless physics in dev/Y-templates.mjs: 20 marbles finish,
// no timeouts; Danger Holes eats a few). Danger Holes and Spinner Storm also show the red = respawn rule.

function tpl(id, name, themeId, finishY, pieces) {
  return {
    id, name,
    doc: { v: 1, id: 'tpl_' + id, name, created: 0, updated: 0, themeId, finishY, pieces: pieces.map((p, i) => ({ id: 'p' + i.toString(36), rot: 0, ...p })) },
  };
}
const P = (x, y, r = 14) => ({ type: 'peg', x, y, r });
const B = (x, y, r = 26) => ({ type: 'bumper', x, y, r });

function pegParty() {
  const out = [];
  const rows = (y0, n, big) => {
    for (let i = 0; i < n; i++) {
      const y = y0 + i * 105, odd = i % 2 === 1;
      const xs = odd ? [200, 350, 500, 650, 800] : [125, 275, 425, 575, 725, 875];
      xs.forEach((x, k) => {
        if (big && (i + k) % 5 === 2) out.push(B(x, y, 24));
        else out.push(P(x, y, big && (i + k) % 3 === 0 ? 20 : 14));
      });
    }
  };
  rows(420, 9, false);
  out.push({ type: 'funnel', x: 500, y: 1450, w: 900, gap: 150, depth: 220 });
  out.push(B(500, 1700, 30));
  rows(1820, 7, true);
  // two holes near the bottom keep big games moving (they "fill up" after a few marbles)
  out.push({ type: 'hole', x: 250, y: 2600, w: 70, h: 60 });
  out.push({ type: 'hole', x: 750, y: 2600, w: 70, h: 60 });
  return out;
}

function zigZag() {
  const out = [];
  const L = 700, a = 0.26, hx = (L / 2) * Math.cos(a);
  for (let i = 0; i < 6; i++) {
    const y = 480 + i * 420, left = i % 2 === 0;
    // the high end tucks into the side wall so nothing can wedge there
    out.push({ type: 'ramp', x: Math.round(left ? 18 + hx : 982 - hx), y, len: L, rot: left ? a : -a });
    // something to hit where the marbles drop off the open end: a bumper or a diamond block
    if (i < 5) {
      if (i % 2) out.push({ type: 'block', x: 210, y: y + 240, w: 70, h: 70, rot: Math.PI / 4 });
      else out.push(B(800, y + 230, 22));
    }
  }
  // holes where the last ramp drops the marbles off (they "fill up" after a few)
  out.push({ type: 'hole', x: 140, y: 2800, w: 60, h: 60 });
  out.push({ type: 'hole', x: 560, y: 2800, w: 60, h: 60 });
  return out;
}

function spinnerStorm() {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const y = 520 + i * 330, dir = i % 2 ? -1 : 1;
    if (i % 2 === 0) {
      // one small red spinner (row 3, left): touch it and you go back to the start (red = respawn)
      if (i === 2) out.push({ type: 'redspinner', x: 230, y, len: 130, speed: 2.2 * dir, rot: 0.4 });
      else out.push({ type: 'spinner', x: 280, y, len: 300, speed: 2.2 * dir, rot: 0.4 });
      out.push({ type: 'spinner', x: 720, y, len: 300, speed: -2.2 * dir, rot: 1.9 });
      out.push(P(500, y - 60, 14));
    } else {
      out.push({ type: 'spinner', x: 500, y, len: 320, speed: 2.6 * dir, rot: 0 });
      out.push(B(110, y + 20, 24));
      out.push(B(890, y + 20, 24));
    }
  }
  out.push({ type: 'hole', x: 260, y: 2800, w: 70, h: 60 });
  out.push({ type: 'hole', x: 740, y: 2800, w: 70, h: 60 });
  return out;
}

function dangerHoles() {
  const out = [];
  // spread the pack with pegs
  for (let i = 0; i < 4; i++) {
    const y = 420 + i * 100, xs = i % 2 ? [200, 350, 500, 650, 800] : [125, 275, 425, 575, 725, 875];
    for (const x of xs) out.push(P(x, y, 13));
  }
  // first row of holes, with gray slabs that steer marbles past them
  out.push({ type: 'hole', x: 300, y: 900, w: 60, h: 60 });
  out.push({ type: 'hole', x: 700, y: 900, w: 60, h: 60 });
  out.push({ type: 'block', x: 500, y: 1080, w: 60, h: 60, rot: Math.PI / 4 });
  out.push({ type: 'block', x: 145, y: 1180, w: 260, h: 36, rot: 0.42 });
  out.push({ type: 'block', x: 855, y: 1180, w: 260, h: 36, rot: -0.42 });
  // checkpoint: a marble that touches red after this line comes back here, not at the start
  out.push({ type: 'checkpoint', x: 500, y: 1290 });
  // bumper field
  for (const [x, y] of [[330, 1420], [670, 1420], [500, 1560], [200, 1640], [800, 1640]]) out.push(B(x, y, 26));
  // a gray diamond splits the stream onto the slabs
  out.push({ type: 'block', x: 500, y: 1820, w: 70, h: 70, rot: Math.PI / 4 });
  out.push({ type: 'block', x: 165, y: 2000, w: 300, h: 40, rot: 0.38 });
  out.push({ type: 'block', x: 835, y: 2000, w: 300, h: 40, rot: -0.38 });
  out.push({ type: 'checkpoint', x: 500, y: 2100 });
  // a pair of red pads in the last peg field: touch red = back to the checkpoint above
  out.push({ type: 'redpad', x: 350, y: 2290, w: 60, h: 30 });
  out.push({ type: 'redpad', x: 650, y: 2290, w: 60, h: 30 });
  // pegs, then the last holes by the walls
  for (let i = 0; i < 3; i++) {
    const y = 2230 + i * 100, xs = i % 2 ? [275, 425, 575, 725] : [200, 350, 500, 650, 800];
    for (const x of xs) out.push(P(x, y, 13));
  }
  out.push({ type: 'hole', x: 150, y: 2600, w: 60, h: 60 });
  out.push({ type: 'hole', x: 850, y: 2600, w: 60, h: 60 });
  return out;
}

export const TEMPLATES = [
  tpl('pegparty', 'Peg Party', 'candy', 2900, pegParty()),
  tpl('zigzag', 'Zig Zag', 'sky', 3000, zigZag()),
  tpl('spinners', 'Spinner Storm', 'space', 3200, spinnerStorm()),
  tpl('holes', 'Danger Holes', 'algodoo', 3100, dangerHoles()),
];

