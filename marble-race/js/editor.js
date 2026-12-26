// Track editor (owner: X). See CONTRACT.md "🛠 Create mode: track editor".
//
//   openEditor({ app, docId?, onExit(), onRace(doc) }) → Promise<{ close() }>
//
// Its own screen inside #app (the other screens are hidden while it is open). The course is drawn with the
// real drawTrack(compileCustom(doc)); while a piece is being dragged the course is compiled once WITHOUT it
// and the piece is drawn as a light overlay, so nothing recompiles per pointermove.
// Storage + compile come from js/custom.js (owner Y), imported dynamically. Dev pages may pass
// `custom` (a module with the same exports) to openEditor; editor.js itself has no fallback.

import { icon } from './icons.js';
import { h, ic, toast, hideScreens, measureCorner } from './ui.js';
import * as uisfx from './uisfx.js';
import * as TR from './tracks.js';
import { SEG_RADIUS, SPINNER_RADIUS } from './config.js';

// ---------------------------------------------------------------- rules (contract)
const GRID = 25;
const AREA_X0 = 25, AREA_X1 = 975, AREA_Y0 = 330;   // legal centres (x) and top of the build area
const EDGE_X0 = 11, EDGE_X1 = 989;                   // a piece's edge may tuck into the side walls (their centre line ± SEG_RADIUS)
const FINISH_MIN = 1400, FINISH_MAX = 5000, FINISH_GAP = TR.funnelDepth() + 10; // pieces stay above the finish funnel
const RANGE = {
  block: { w: [40, 400], h: [24, 200] },
  ramp: { len: [80, 700] },
  peg: { r: [10, 70] },
  bumper: { r: [18, 50] },
  spinner: { len: [80, 360] },
  funnel: { w: [200, 900], gap: [70, 200], depth: [80, 400] },
  hole: { w: [60, 300], h: [40, 160] },
  // 🟥 red = respawn (CONTRACT.md "Red = respawn"): touching red sends the marble back to the last checkpoint
  redbar: { len: [80, 700] },
  redpad: { w: [40, 300], h: [30, 160] },
  redspinner: { len: [80, 360] },
  checkpoint: {},                                     // y only: a full-width line
};
const DEFAULTS = {
  block: { w: 150, h: 40, rot: 0 },
  peg: { r: 20, rot: 0 },
  ramp: { len: 250, rot: 0.35 },
  spinner: { len: 200, speed: 2.4, rot: 0 },
  bumper: { r: 30, rot: 0 },
  hole: { w: 120, h: 70, rot: 0 },
  funnel: { w: 500, gap: 110, depth: 180, rot: 0 },
  redbar: { len: 220, rot: 0.35 },
  redpad: { w: 120, h: 50, rot: 0 },
  redspinner: { len: 200, speed: 2.4, rot: 0 },
  checkpoint: { rot: 0 },
};
const RED = '#ff3b30', RED_DARK = '#b3161b', CP_GREEN = '#2fd35a';
// palette groups: normal pieces | red pieces | markers (checkpoint + the finish tab)
const TYPES = [
  { id: 'block', label: 'Block', color: '#8a5cff' },
  { id: 'peg', label: 'Peg', color: '#ffd23f' },
  { id: 'ramp', label: 'Ramp', color: '#4fc3ff' },
  { id: 'spinner', label: 'Spinner', color: '#7ce35b' },
  { id: 'bumper', label: 'Bumper', color: '#ff4f9a' },
  { id: 'hole', label: 'Hole', color: '#3b4a7a' },
  { id: 'funnel', label: 'Funnel', color: '#ff9a1f' },
  { id: 'redbar', label: 'Red bar', color: RED, group: 'red' },
  { id: 'redpad', label: 'Red pad', color: RED, group: 'red' },
  { id: 'redspinner', label: 'Red spinner', color: RED, group: 'red' },
  { id: 'checkpoint', label: 'Check­point', name: 'Checkpoint', color: CP_GREEN, group: 'mark' },
];
const LABEL = Object.fromEntries(TYPES.map((t) => [t.id, t.name || t.label]));
const ROTATES = { block: 1, ramp: 1, spinner: 1, redbar: 1, redspinner: 1 };   // circles look the same turned; holes, pads, funnels ignore rot
const BAR = { ramp: 1, redbar: 1 };                        // one segment, len + rotate
const SPIN = { spinner: 1, redspinner: 1 };                // rotating bar, len + speed + rotate
const RECT = { hole: 1, redpad: 1 };                       // axis-aligned rect, w/h, no rotate
const CP_X = 500, CP_HALF = 6;                             // checkpoint: spans the course; half thickness for hits
const CP_TOP = AREA_Y0 + 90, CP_GAP = 80;                  // checkpoint y: below the start, and CP_GAP above the finish funnel
const SPEEDS = [1.3, 2.4, 3.6];                            // spinner speed steps (rad/s), sign = direction
const SPEED_NAMES = ['Slow', 'Fast', 'Turbo'];
const THEME_IDS = ['sky', 'space', 'candy', 'algodoo'];
const ZOOM_STEP = 1.35;
const HIST_MAX = 120;
const INK = '#1d2b53', SUN = '#ffd23f', PINK = '#ff4f9a', LIME = '#7ce35b';
const TAU = Math.PI * 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const copy = (o) => JSON.parse(JSON.stringify(o));
let idSeq = 0;
const newId = () => 'p' + Date.now().toString(36) + (idSeq++).toString(36);

// ---------------------------------------------------------------- css
let cssP = null;
function loadCss() {
  if (cssP) return cssP;
  if (document.querySelector('link[href*="editor.css"]')) return (cssP = Promise.resolve());
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../css/editor.css', import.meta.url).href;
  cssP = new Promise((res) => { link.onload = res; link.onerror = res; setTimeout(res, 2500); });
  document.head.append(link);
  return cssP;
}

// ---------------------------------------------------------------- icons on canvas (Phosphor paths)
const iconPaths = new Map();
function iconPath(name) {
  let list = iconPaths.get(name);
  if (!list) {
    list = [];
    try { for (const m of icon(name).matchAll(/ d="([^"]+)"/g)) list.push(new Path2D(m[1])); } catch (e) { /* no Path2D */ }
    iconPaths.set(name, list);
  }
  return list;
}
function drawIcon(g, name, x, y, size, color) {
  const list = iconPath(name);
  if (!list.length) return;
  g.save();
  g.translate(x - size / 2, y - size / 2);
  g.scale(size / 256, size / 256);
  g.fillStyle = color;
  for (const p of list) g.fill(p);
  g.restore();
}

// ---------------------------------------------------------------- piece geometry
function segsOf(p) {
  if (BAR[p.type] || SPIN[p.type]) {
    const c = Math.cos(p.rot || 0) * p.len / 2, s = Math.sin(p.rot || 0) * p.len / 2;
    return [[p.x - c, p.y - s, p.x + c, p.y + s]];
  }
  if (p.type === 'funnel') {
    const t = p.y - p.depth / 2, b = p.y + p.depth / 2;
    return [[p.x - p.w / 2, t, p.x - p.gap / 2, b], [p.x + p.w / 2, t, p.x + p.gap / 2, b]];
  }
  return [];
}
/** Half extents of the piece's axis-aligned box (spinners: their whole sweep). */
function extent(p) {
  switch (p.type) {
    case 'block': {
      const c = Math.abs(Math.cos(p.rot || 0)), s = Math.abs(Math.sin(p.rot || 0));
      return [c * p.w / 2 + s * p.h / 2, s * p.w / 2 + c * p.h / 2];
    }
    case 'ramp': case 'redbar': {
      const c = Math.abs(Math.cos(p.rot || 0)), s = Math.abs(Math.sin(p.rot || 0));
      return [c * p.len / 2 + SEG_RADIUS, s * p.len / 2 + SEG_RADIUS];
    }
    case 'spinner': case 'redspinner': return [p.len / 2 + SPINNER_RADIUS, p.len / 2 + SPINNER_RADIUS];
    case 'peg': case 'bumper': return [p.r, p.r];
    case 'funnel': return [p.w / 2 + SEG_RADIUS, p.depth / 2 + SEG_RADIUS];
    case 'hole': case 'redpad': return [p.w / 2, p.h / 2];
    case 'checkpoint': return [(AREA_X1 - AREA_X0) / 2, CP_HALF];
    default: return [20, 20];
  }
}
function ptSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1) : 0;
  return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
}
function toLocal(p, wx, wy) {
  const c = Math.cos(-(p.rot || 0)), s = Math.sin(-(p.rot || 0)), dx = wx - p.x, dy = wy - p.y;
  return [dx * c - dy * s, dx * s + dy * c];
}
function toWorld(p, lx, ly) {
  const c = Math.cos(p.rot || 0), s = Math.sin(p.rot || 0);
  return [p.x + lx * c - ly * s, p.y + lx * s + ly * c];
}
/** Distance (world units) from a point to the piece's solid shape (0 inside). */
function pieceDist(p, wx, wy) {
  switch (p.type) {
    case 'block': case 'hole': case 'redpad': {
      const [lx, ly] = p.type === 'block' ? toLocal(p, wx, wy) : [wx - p.x, wy - p.y];
      return Math.hypot(Math.max(Math.abs(lx) - p.w / 2, 0), Math.max(Math.abs(ly) - p.h / 2, 0));
    }
    case 'peg': case 'bumper': return Math.max(0, Math.hypot(wx - p.x, wy - p.y) - p.r);
    case 'spinner': case 'redspinner': return Math.max(0, Math.hypot(wx - p.x, wy - p.y) - p.len / 2 - SPINNER_RADIUS);
    case 'checkpoint': return wx < AREA_X0 - 10 || wx > AREA_X1 + 10 ? 1e9 : Math.max(0, Math.abs(wy - p.y) - CP_HALF);
    case 'ramp': case 'redbar': case 'funnel': {
      let d = 1e9;
      for (const s of segsOf(p)) d = Math.min(d, ptSeg(wx, wy, s[0], s[1], s[2], s[3]) - SEG_RADIUS);
      return Math.max(0, d);
    }
    default: return 1e9;
  }
}

/** Sizes into the contract ranges, rotation normalized, position inside the legal area. */
function clampPiece(p, finishY, snap) {
  const r = RANGE[p.type] || {};
  for (const k in r) {
    let v = Number(p[k]);
    if (!isFinite(v)) v = DEFAULTS[p.type][k];
    if (snap) v = Math.round(v / 5) * 5;
    p[k] = clamp(v, r[k][0], r[k][1]);
  }
  if (p.type === 'funnel' && p.gap > p.w - 60) p.gap = Math.max(RANGE.funnel.gap[0], p.w - 60);
  if (SPIN[p.type]) p.speed = clamp(Number(p.speed) || 2.4, -4, 4) || 2.4;
  p.rot = ROTATES[p.type] ? ((Number(p.rot) || 0) % TAU + TAU) % TAU : 0;
  if (p.rot > Math.PI) p.rot -= TAU;
  if (p.type === 'checkpoint') {
    // a full-width line: x is fixed, y stays between the start area and (well above) the finish
    const [y0, y1] = cpLimits(finishY);
    p.x = CP_X;
    p.y = Math.round(clamp(Number(p.y) || y0, y0, Math.max(y0, y1)) * 10) / 10;
    return p;
  }
  const [ex, ey] = extent(p);
  const x0 = Math.max(AREA_X0, EDGE_X0 + ex), x1 = Math.min(AREA_X1, EDGE_X1 - ex), y0 = AREA_Y0 + ey, y1 = finishY - FINISH_GAP - ey;
  p.x = x0 <= x1 ? clamp(p.x, x0, x1) : 500;
  p.y = y0 <= y1 ? clamp(p.y, y0, y1) : y0;
  p.x = Math.round(p.x * 10) / 10;
  p.y = Math.round(p.y * 10) / 10;
  return p;
}
function cpLimits(finishY) { return [CP_TOP, finishY - FINISH_GAP - CP_GAP]; }
function makePiece(type, x, y) {
  return { id: newId(), type, x, y, ...copy(DEFAULTS[type]) };
}

// ---------------------------------------------------------------- the editor
let current = null;   // only one editor at a time

export async function openEditor(opts = {}) {
  if (current) current.close(true);
  const app = opts.app || document.getElementById('app');
  const onExit = typeof opts.onExit === 'function' ? opts.onExit : () => {};
  const onRace = typeof opts.onRace === 'function' ? opts.onRace : () => {};
  await loadCss();
  let C = opts.custom || null;
  if (!C) {
    try { C = await import('./custom.js'); } catch (e) {
      console.error('[editor] js/custom.js is not available', e);
      toast('The track maker is not ready yet', 2400, 'create');
      onExit();
      return { close() {} };
    }
  }
  const ed = new Editor(app, C, { onExit, onRace });
  current = ed;
  await ed.boot(opts.docId || null);
  return { close: () => ed.close(true), get doc() { return ed.doc; }, _editor: ed };   // _editor: for dev pages
}

class Editor {
  constructor(app, C, cb) {
    this.app = app;
    this.C = C;
    this.cb = cb;
    this.doc = null;
    this.saved = false;           // doc exists in storage
    this.cleanKey = '';
    this.hist = [];
    this.fut = [];
    this.sel = null;              // selected piece id
    this.tool = null;             // palette type
    this.snap = true;
    this.track = null;            // what drawTrack draws (without the dragged piece while dragging)
    this.dragId = null;
    this.ptrs = new Map();
    this.g = null;                // current gesture
    this.V = { s: 1, cx: 500, cy: 500, W: 0, H: 0, dpr: 1, rel: 1 };
    this.handles = [];
    this.fx = [];
    this.raf = 0;
    this.dead = false;
    this.testing = null;
    this.modalEl = null;
    this.thumbCache = new Map();
    this._t0 = performance.now();
    this.build();
  }

  // ============================================================ DOM
  build() {
    const btnIcon = (name, label, act, extra = {}) => h('button', { class: 'btn-icon ed-tool', 'aria-label': label, title: label, 'data-act': act, ...extra }, ic(name));
    this.nameBtn = h('button', { class: 'ed-name', 'data-act': 'rename', 'aria-label': 'Rename track', 'data-sfx': 'secondary' },
      h('span', { class: 'ed-name-txt' }), ic('edit', 'ed-name-ic'));
    const head = h('div', { class: 'ed-head' },
      h('button', { class: 'btn-icon btn-exit ed-exit', 'data-act': 'exit', 'aria-label': 'Exit' }, ic('exit')),
      this.nameBtn);
    this.testBtn = h('button', { class: 'btn btn-sun btn-md ed-test', 'data-act': 'test', 'data-sfx': 'primary' }, ic('play'), h('span', { text: 'Test' }));
    this.raceBtn = h('button', { class: 'btn btn-lime btn-md ed-race', 'data-act': 'race', 'data-sfx': 'primary' }, ic('finish'), h('span', { text: 'Race it!' }));
    const go = h('div', { class: 'ed-go' }, this.testBtn, this.raceBtn);

    this.undoBtn = btnIcon('undo', 'Undo', 'undo');
    this.redoBtn = btnIcon('redo', 'Redo', 'redo');
    this.snapBtn = btnIcon('snap', 'Snap to grid on/off', 'snap', { 'aria-pressed': 'true', 'data-sfx': 'toggle' });
    this.themeBtn = btnIcon('sky', 'Where to play (theme)', 'theme');
    const tools = h('div', { class: 'ed-tools' },
      this.undoBtn, this.redoBtn, this.snapBtn,
      btnIcon('zoom-out', 'Zoom out', 'zoom-out'), btnIcon('zoom-in', 'Zoom in', 'zoom-in'),
      this.themeBtn, btnIcon('open', 'My tracks', 'open'), btnIcon('save', 'Save', 'save'),
      btnIcon('trash', 'Clear all', 'clear', { 'data-sfx': 'back' }));

    this.tiles = new Map();
    const pal = h('div', { class: 'ed-pal', role: 'toolbar', 'aria-label': 'Pieces' });
    const groups = { main: h('div', { class: 'ed-grp' }), red: h('div', { class: 'ed-grp ed-grp-red', role: 'group', 'aria-label': 'Red pieces: touching red sends a marble back' }), mark: h('div', { class: 'ed-grp ed-grp-mark' }) };
    for (const t of TYPES) {
      const cls = 'ed-tile' + (t.group === 'red' ? ' ed-tile-red' : t.group === 'mark' ? ' ed-tile-cp' : '');
      const b = h('button', { class: cls, 'data-type': t.id, 'data-sfx': 'select', 'aria-pressed': 'false', 'aria-label': LABEL[t.id], style: { '--tc': t.color } },
        ic(t.id, 'ed-tile-ic'), h('span', { class: 'ed-tile-lbl', text: t.label }));
      this.tiles.set(t.id, b);
      groups[t.group || 'main'].append(b);
    }
    groups.mark.append(h('button', { class: 'ed-tile ed-tile-finish', 'data-act': 'goto-finish', 'data-sfx': 'secondary', style: { '--tc': '#ffffff' } },
      ic('finish', 'ed-tile-ic'), h('span', { class: 'ed-tile-lbl', text: 'Finish' })));
    pal.append(groups.main, groups.red, groups.mark);

    this.canvas = h('canvas', { class: 'ed-canvas', 'aria-label': 'Course' });
    this.ctx = this.canvas.getContext('2d');
    this.testCanvas = h('canvas', { class: 'ed-test-canvas', hidden: true });
    this.hint = h('div', { class: 'ed-hint', hidden: true });
    this.mini = h('div', { class: 'ed-mini', hidden: true });
    this.thumb = h('div', { class: 'ed-thumb' });
    this.scroll = h('div', { class: 'ed-scroll', 'aria-hidden': 'true' }, this.thumb);
    this.testBar = h('div', { class: 'ed-testbar', hidden: true });
    this.stage = h('div', { class: 'ed-stage' }, this.canvas, this.testCanvas, this.scroll, this.hint, this.mini, this.testBar);

    this.el = h('section', { class: 'screen ed-screen', 'aria-label': 'Track maker' }, head, go, tools, this.stage, pal);
    this.el.addEventListener('click', (e) => this.onClick(e));
    // press-down look for our own tiles (ui.js only animates its own classes)
    this.el.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('.ed-tile, .ed-name, .ed-mini button, .ed-card-btn');
      if (b && !b.disabled) { b.classList.add('pressed'); this._pressed = b; }
    });
    this._unpress = () => { if (this._pressed) { const b = this._pressed; this._pressed = null; setTimeout(() => b.classList.remove('pressed'), 70); } };
    window.addEventListener('pointerup', this._unpress);
    window.addEventListener('pointercancel', this._unpress);

    // canvas input
    const cv = this.canvas;
    cv.addEventListener('pointerdown', (e) => this.down(e));
    cv.addEventListener('pointermove', (e) => this.move(e));
    cv.addEventListener('pointerup', (e) => this.up(e));
    cv.addEventListener('pointercancel', (e) => this.up(e, true));
    cv.addEventListener('lostpointercapture', (e) => { if (this.ptrs.has(e.pointerId)) this.up(e, true); });
    cv.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    const stop = (e) => e.preventDefault();
    this.stage.addEventListener('gesturestart', stop);
    this.stage.addEventListener('gesturechange', stop);
    this.stage.addEventListener('contextmenu', stop);
    this.bindScroll();

    this._onKey = (e) => this.key(e);
    window.addEventListener('keydown', this._onKey);
    this._onResize = () => { measureCorner(); this.hideMini(); };
    window.addEventListener('resize', this._onResize);
  }

  async boot(docId) {
    hideScreens();
    this.app.append(this.el);
    void this.el.offsetWidth;
    this.el.classList.add('active');
    requestAnimationFrame(() => measureCorner());
    this.sky = null;
    import('./sky.js').then((m) => { this.sky = m; this.applyMood(); }).catch(() => { /* optional */ });
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);

    this.probeCompile();
    let doc = null;
    if (docId) doc = this.safe(() => this.C.getCustom(docId));
    if (!doc) {
      const list = this.list();
      if (list.length) doc = list[0];
    }
    if (doc) this.load(doc, true);
    else {
      // never a blank page: start from the first template, and offer the template picker on top
      this.load(this.safe(() => this.C.newDoc(this.templates()[0] && this.templates()[0].id)) || this.blankDoc(), false);
      this.openTracks(true);
    }
  }

  /** Which of the newer piece types does compileCustom already turn into track data? The rest get an editor overlay. */
  probeCompile() {
    const base = { ...this.blankDoc(), id: 'c_probe' };
    const run = (pieces) => { try { return this.C.compileCustom({ ...base, pieces }) || null; } catch (e) { return null; } };
    const rel = (t) => { if (t && typeof TR.releaseTrackCache === 'function') { try { TR.releaseTrackCache(t); } catch (e) { /* ignore */ } } };
    const at = (type, extra) => [{ id: 'q', type, x: 500, y: 1000, rot: 0.3, ...copy(DEFAULTS[type]), ...extra }];
    const t0 = run([]);
    const n = (t, f) => (t ? f(t) : 0);
    const dangerSegs = (t) => (t.segments || []).filter((q) => q.danger).length;
    const dangerSpin = (t) => (t.spinners || []).filter((q) => q.danger).length;
    const zones = (t) => (t.zones || []).length, cps = (t) => (t.checkpoints || []).length;
    const tb = run(at('redbar')), tp = run(at('redpad')), ts = run(at('redspinner')), tc = run(at('checkpoint'));
    const nat = {
      redbar: n(tb, dangerSegs) > n(t0, dangerSegs),
      redpad: n(tp, zones) > n(t0, zones),
      redspinner: n(ts, dangerSpin) > n(t0, dangerSpin),
      checkpoint: n(tc, cps) > n(t0, cps),
    };
    for (const t of [t0, tb, tp, ts, tc]) rel(t);
    this.overlay = {};
    for (const k in nat) if (!nat[k]) this.overlay[k] = 1;
    this.native = nat;
  }

  safe(fn, fallback = null) {
    try { return fn(); } catch (e) { console.error('[editor]', e); return fallback; }
  }
  list() { return this.safe(() => this.C.listCustom() || [], []) || []; }
  templates() { return Array.isArray(this.C.TEMPLATES) ? this.C.TEMPLATES : []; }
  blankDoc() {
    return { v: 1, id: 'c_' + Date.now().toString(36), name: '', created: Date.now(), updated: Date.now(), themeId: 'sky', finishY: 2600, pieces: [] };
  }

  // ============================================================ doc + history
  load(src, saved) {
    const d = copy(src || this.blankDoc());
    d.v = d.v || 1;
    d.themeId = THEME_IDS.includes(d.themeId) ? d.themeId : 'sky';
    d.finishY = clamp(Number(d.finishY) || 2600, FINISH_MIN, FINISH_MAX);
    d.pieces = (Array.isArray(d.pieces) ? d.pieces : []).filter((p) => p && RANGE[p.type]).map((p) => {
      const q = { ...copy(DEFAULTS[p.type]), ...p };
      if (!q.id) q.id = newId();
      return clampPiece(q, d.finishY, false);
    });
    this.doc = d;
    this.saved = !!saved;
    this.hist.length = 0;
    this.fut.length = 0;
    this.sel = null;
    this.dragId = null;
    this.g = null;
    this.ptrs.clear();
    this.markClean();
    this.recompile();
    this.fitView(true);
    this.applyMood();
    this.refresh();
  }
  key2() { const d = this.doc; return JSON.stringify([d.themeId, d.finishY, d.pieces]); }
  markClean() { this.cleanKey = this.key2() + '|' + this.doc.name; }
  get dirty() { return this.key2() + '|' + this.doc.name !== this.cleanKey; }
  commit(before) {
    if (before == null || before === this.key2()) return false;
    this.hist.push(before);
    if (this.hist.length > HIST_MAX) this.hist.shift();
    this.fut.length = 0;
    this.refresh();
    return true;
  }
  restore(str) {
    const [themeId, finishY, pieces] = JSON.parse(str);
    const themeChanged = themeId !== this.doc.themeId;
    Object.assign(this.doc, { themeId, finishY, pieces });
    if (this.sel && !this.piece(this.sel)) this.sel = null;
    this.recompile();
    if (themeChanged) this.applyMood();
    this.refresh();
  }
  undo() {
    if (this.g || !this.hist.length) return;
    this.fut.push(this.key2());
    this.restore(this.hist.pop());
  }
  redo() {
    if (this.g || !this.fut.length) return;
    this.hist.push(this.key2());
    this.restore(this.fut.pop());
  }
  piece(id) { return id ? this.doc.pieces.find((p) => p.id === id) || null : null; }
  get theme() { return TR.THEMES[this.doc.themeId] || TR.THEMES.sky; }

  /** Compile (optionally without one piece) and swap the drawn track. */
  recompile(without = null) {
    const d = this.doc;
    const src = without ? { ...d, pieces: d.pieces.filter((p) => p.id !== without) } : d;
    let t = null;
    try { t = this.C.compileCustom(src); } catch (e) { console.error('[editor] compileCustom failed', e); }
    if (!t) return;
    const old = this.track;
    this.track = t;
    if (old && old !== t && typeof TR.releaseTrackCache === 'function') { try { TR.releaseTrackCache(old); } catch (e) { /* ignore */ } }
  }
  beginDrag(p) {
    if (this.dragId === p.id) return;
    this.dragId = p.id;
    this.recompile(p.id);
    this.hideMini();
  }
  endDrag() {
    if (!this.dragId) return;
    this.dragId = null;
    this.recompile();
  }

  refresh() {
    const d = this.doc;
    this.nameBtn.querySelector('.ed-name-txt').textContent = d.name || 'My track';
    this.undoBtn.disabled = !this.hist.length;
    this.redoBtn.disabled = !this.fut.length;
    this.snapBtn.classList.toggle('on', this.snap);
    this.snapBtn.setAttribute('aria-pressed', this.snap ? 'true' : 'false');
    const ti = this.themeBtn.querySelector('.ic');
    if (ti && ti.dataset.t !== d.themeId) { ti.dataset.t = d.themeId; ti.innerHTML = icon(d.themeId); }
    for (const [id, b] of this.tiles) {
      const on = this.tool === id;
      if (b.classList.contains('on') !== on) {
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }
    this.setHint(this.tool ? 'Tap the course to add a ' + LABEL[this.tool] + '!' : null);
    this.syncMini(true);
  }
  setHint(text) {
    if (!text) { this.hint.hidden = true; this._hintText = null; return; }
    if (this._hintText === text && !this.hint.hidden) return;
    this._hintText = text;
    this.hint.textContent = '';
    this.hint.append(ic('tap'), h('span', { text }));
    this.hint.hidden = false;
    this.hint.classList.remove('in'); void this.hint.offsetWidth; this.hint.classList.add('in');
  }
  applyMood() {
    if (this.sky && this.doc) { try { this.sky.setSkyMood(this.theme.skyMood || 'day', 0); } catch (e) { /* optional */ } }
  }

  // ============================================================ buttons
  onClick(e) {
    if (this.dead) return;
    const tile = e.target.closest('.ed-tile[data-type]');
    if (tile) {
      if (this.testing) return;
      const t = tile.dataset.type;
      this.tool = this.tool === t ? null : t;
      uisfx.toggle(!!this.tool);
      if (this.tool) this.sel = null;
      this.refresh();
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (this.testing && act !== 'back-edit' && act !== 'exit') return;
    switch (act) {
      case 'exit': this.exit(); break;
      case 'rename': this.rename(); break;
      case 'undo': this.undo(); break;
      case 'redo': this.redo(); break;
      case 'snap': this.snap = !this.snap; this.refresh(); break;
      case 'zoom-in': this.zoomBy(ZOOM_STEP); break;
      case 'zoom-out': this.zoomBy(1 / ZOOM_STEP); break;
      case 'theme': this.pickTheme(); break;
      case 'open': this.openTracks(false); break;
      case 'save': this.save(); break;
      case 'clear': this.clearAll(); break;
      case 'test': this.startTest(); break;
      case 'race': this.raceIt(); break;
      case 'goto-finish': this.gotoFinish(); break;
      case 'back-edit': this.endTest(); break;
      case 'dup': this.duplicate(); break;
      case 'del': this.deleteSel(); break;
      case 'spin-dir': this.spinDir(); break;
      case 'spin-speed': this.spinSpeed(); break;
      default: break;
    }
  }
  key(e) {
    if (this.dead || this.testing || this.modalEl) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); }
    else if (mod && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); this.redo(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel) { e.preventDefault(); this.deleteSel(); }
    else if (e.key === 'Escape') { this.sel = null; this.tool = null; this.refresh(); }
  }

  duplicate() {
    const p = this.piece(this.sel);
    if (!p) return;
    const before = this.key2();
    const d = p.type === 'checkpoint' ? 150 : 50;
    const q = { ...copy(p), id: newId(), x: p.x + 50, y: p.y + d };
    clampPiece(q, this.doc.finishY, false);
    if (Math.abs(q.x - p.x) < 1 && Math.abs(q.y - p.y) < 1) { q.x = p.x - 50; q.y = p.y - d; clampPiece(q, this.doc.finishY, false); }
    this.doc.pieces.push(q);
    this.sel = q.id;
    this.recompile();
    this.commit(before);
    this.burst(q.x, q.y, SUN);
    uisfx.select();
  }
  deleteSel() {
    const p = this.piece(this.sel);
    if (!p) return;
    const before = this.key2();
    this.doc.pieces = this.doc.pieces.filter((q) => q.id !== p.id);
    this.sel = null;
    this.recompile();
    this.commit(before);
    this.burst(p.x, p.y, PINK);
    toast(LABEL[p.type] + ' removed', 1200, 'trash');
  }
  spinDir() {
    const p = this.piece(this.sel);
    if (!p || !SPIN[p.type]) return;
    const before = this.key2();
    p.speed = -p.speed;
    this.recompile();
    this.commit(before);
    uisfx.toggle(p.speed > 0);
    this.syncMini(true);
  }
  spinSpeed() {
    const p = this.piece(this.sel);
    if (!p || !SPIN[p.type]) return;
    const before = this.key2();
    const k = this.speedIdx(p);
    p.speed = Math.sign(p.speed || 1) * SPEEDS[(k + 1) % SPEEDS.length];
    this.recompile();
    this.commit(before);
    uisfx.step(1, 2 + ((k + 1) % SPEEDS.length) * 2);
    this.syncMini(true);
  }
  speedIdx(p) {
    const a = Math.abs(p.speed || 0);
    let best = 0;
    for (let i = 1; i < SPEEDS.length; i++) if (Math.abs(SPEEDS[i] - a) < Math.abs(SPEEDS[best] - a)) best = i;
    return best;
  }

  async clearAll() {
    if (!this.doc.pieces.length) { toast('Nothing to clear yet!', 1400, 'sparkle'); return; }
    const r = await this.modal({
      title: 'Clear everything?', icon: 'trash',
      text: 'All pieces on this course will be removed.',
      buttons: [{ label: 'Keep', value: 'keep', cls: 'btn-white' }, { label: 'Clear all', value: 'clear', cls: 'btn-pink', icon: 'trash', sfx: 'back' }],
    });
    if (r !== 'clear') return;
    const before = this.key2();
    this.doc.pieces = [];
    this.sel = null;
    this.recompile();
    this.commit(before);
  }

  gotoFinish() {
    const V = this.V;
    V.cy = this.doc.finishY - V.H * 0.15 / V.s;
    this.clampView();
    this._finishPulse = performance.now();
    uisfx.whoosh(false);
  }

  // ============================================================ view
  bounds() {
    const t = this.track;
    const bottom = Math.max(this.doc.finishY + 380, t ? (t.height || 0) : 0, t && t.basin ? t.basin.y1 : 0) + 40;
    return { top: -70, bottom };
  }
  /** Default zoom: the course width fits; on a wide stage, show at least ~1150 units of height too. */
  fitS() { const V = this.V; return Math.min(V.W / 1080, Math.max(V.W / 1800, V.H / 1150)); }
  fitView(reset) {
    const V = this.V;
    this.measure();
    if (!V.W) { this._wantFit = true; return; }
    V.s = this.fitS();
    V.rel = 1;
    V.cx = 500;
    if (reset) V.cy = this.bounds().top + V.H / 2 / V.s;
    this.clampView();
  }
  measure() {
    const V = this.V, cv = this.canvas;
    const W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (W === V.W && H === V.H && dpr === V.dpr) return false;
    const first = !V.W;
    V.W = W; V.H = H; V.dpr = dpr;
    if (!W || !H) return true;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    if (first || this._wantFit) { this._wantFit = false; V.s = this.fitS(); V.rel = 1; V.cx = 500; V.cy = this.bounds().top + H / 2 / V.s; }
    else V.s = this.fitS() * V.rel;
    this.clampView();
    return true;
  }
  zoomLimits() {
    const { top, bottom } = this.bounds();
    const f = this.fitS();
    return [Math.min(f * 0.9, this.V.H / (bottom - top)), f * 3.5];
  }
  zoomAt(k, px, py) {
    const V = this.V;
    const wx = this.wx(px), wy = this.wy(py);
    const [lo, hi] = this.zoomLimits();
    V.s = clamp(V.s * k, lo, hi);
    V.rel = V.s / this.fitS();
    V.cx = wx - (px - V.W / 2) / V.s;
    V.cy = wy - (py - V.H / 2) / V.s;
    this.clampView();
  }
  zoomBy(k) {
    const p = this.piece(this.sel);
    if (p) { const px = this.sx(p.x), py = this.sy(p.y); if (px > 0 && px < this.V.W && py > 0 && py < this.V.H) { this.zoomAt(k, px, py); return; } }
    this.zoomAt(k, this.V.W / 2, this.V.H / 2);
  }
  clampView() {
    const V = this.V;
    if (!V.W || !V.H) return;
    const { top, bottom } = this.bounds();
    const hh = V.H / 2 / V.s, hw = V.W / 2 / V.s;
    V.cy = bottom - top <= 2 * hh ? (top + bottom) / 2 : clamp(V.cy, top + hh, bottom - hh);
    const L = -30, R = 1030;
    V.cx = R - L <= 2 * hw ? 500 : clamp(V.cx, L + hw, R - hw);
  }
  sx(wx) { const V = this.V; return (wx - V.cx) * V.s + V.W / 2; }
  sy(wy) { const V = this.V; return (wy - V.cy) * V.s + V.H / 2; }
  wx(px) { const V = this.V; return (px - V.W / 2) / V.s + V.cx; }
  wy(py) { const V = this.V; return (py - V.H / 2) / V.s + V.cy; }
  wheel(e) {
    e.preventDefault();
    if (this.testing) return;
    const r = this.canvas.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) this.zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
    else { this.V.cy += e.deltaY / this.V.s; this.V.cx += e.deltaX / this.V.s; this.clampView(); }
    this.hideMini();
  }

  bindScroll() {
    const sc = this.scroll;
    let drag = null;
    sc.addEventListener('pointerdown', (e) => {
      if (this.testing) return;
      e.preventDefault();
      sc.setPointerCapture(e.pointerId);
      const r = sc.getBoundingClientRect();
      const { top, bottom } = this.bounds();
      const total = bottom - top, visH = this.V.H / this.V.s;
      const onThumb = e.target === this.thumb;
      if (!onThumb) {   // jump: centre the thumb on the tap
        this.V.cy = top + ((e.clientY - r.top) / r.height) * total;
        this.clampView();
      }
      drag = { id: e.pointerId, y0: e.clientY, cy0: this.V.cy, k: total / Math.max(1, r.height), visH };
      this.hideMini();
      sc.classList.add('on');
    });
    sc.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      this.V.cy = drag.cy0 + (e.clientY - drag.y0) * drag.k;
      this.clampView();
    });
    const end = (e) => { if (drag && e.pointerId === drag.id) { drag = null; sc.classList.remove('on'); this.syncMini(true); } };
    sc.addEventListener('pointerup', end);
    sc.addEventListener('pointercancel', end);
  }
  syncScroll() {
    const V = this.V;
    const { top, bottom } = this.bounds();
    const total = bottom - top, visH = V.H / V.s;
    const frac = Math.min(1, visH / total);
    const pos = total > visH ? (V.cy - visH / 2 - top) / (total - visH) : 0;
    const key = Math.round(frac * 1000) + ':' + Math.round(pos * 1000);
    if (key === this._scrollKey) return;
    this._scrollKey = key;
    this.scroll.classList.toggle('full', frac >= 0.999);
    this.thumb.style.height = (frac * 100).toFixed(2) + '%';
    this.thumb.style.top = (pos * (1 - frac) * 100).toFixed(2) + '%';
  }

  // ============================================================ pointer input
  local(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  down(e) {
    if (this.dead || this.testing || this.modalEl) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    const pt = this.local(e);
    this.ptrs.set(e.pointerId, { x: pt.x, y: pt.y, x0: pt.x, y0: pt.y });
    if (this.ptrs.size === 1) this.startOne(pt);
    else if (this.ptrs.size === 2) this.startTwo();
  }
  startOne(pt) {
    const wx = this.wx(pt.x), wy = this.wy(pt.y), V = this.V;
    const sel = this.piece(this.sel);
    // 1) a handle of the selected piece
    if (sel) {
      let best = null, bd = 34;
      for (const hd of this.handles) { const d = Math.hypot(hd.x - pt.x, hd.y - pt.y); if (d < bd) { bd = d; best = hd; } }
      if (best) {
        const [lx, ly] = toLocal(sel, wx, wy);
        this.g = { kind: 'handle', which: best.which, piece: sel, base: copy(sel), before: this.key2(), lx0: lx, ly0: ly,
          d0: Math.hypot(wx - sel.x, wy - sel.y), a0: Math.atan2(wy - sel.y, wx - sel.x) };
        this.beginDrag(sel);
        return;
      }
    }
    // 2) the finish handle
    if (this.hitFinish(pt)) {
      this.g = { kind: 'finish', before: this.key2(), y0: this.doc.finishY, wy0: wy, lo: this.finishMin() };
      uisfx.press('secondary');
      this.hideMini();
      return;
    }
    // 3) a piece (generous finger area; tighter while a palette tool is active so pieces can sit close)
    const hit = this.hitPiece(wx, wy, (this.tool ? 6 : 24) / V.s);
    if (hit) {
      if (this.sel !== hit.id) { this.sel = hit.id; uisfx.blip(5); }
      this.g = { kind: 'move', piece: hit, offX: hit.x - wx, offY: hit.y - wy, before: this.key2(), moved: false, x0: pt.x, y0: pt.y };
      this.syncMini(true);
      return;
    }
    // 4) place a new piece (drag to position it, it lands on release)
    if (this.tool) {
      const before = this.key2();
      const p = makePiece(this.tool, this.snapV(wx), this.snapV(wy));
      clampPiece(p, this.doc.finishY, false);
      this.doc.pieces.push(p);
      this.sel = p.id;
      this.dragId = p.id;          // the drawn track has no such piece yet: no compile needed
      this.hideMini();
      this.g = { kind: 'place', piece: p, before, offX: 0, offY: 0 };
      return;
    }
    // 5) empty space: tap = deselect, long drag = pan
    this.g = { kind: 'empty', x0: pt.x, y0: pt.y, cx0: V.cx, cy0: V.cy, panning: false };
  }
  startTwo() {
    const g = this.g;
    const [a, b] = [...this.ptrs.values()];
    const d0 = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)), a0 = Math.atan2(b.y - a.y, b.x - a.x);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const p = g && (g.kind === 'move' || g.kind === 'handle' || g.kind === 'place') ? g.piece : null;
    if (p) {
      // pinch the selected piece: resize (+ twist to turn)
      this.beginDrag(p);
      if (g.kind === 'move' || g.kind === 'handle') Object.assign(p, g.kind === 'handle' ? g.base : {});
      this.g = { kind: 'pinch', piece: p, base: copy(p), before: g.before, d0, a0, isPlace: g.kind === 'place' };
      return;
    }
    if (g && g.kind === 'finish') { this.doc.finishY = g.y0; }
    // two fingers on empty space: pan (+ pinch zoom)
    const V = this.V;
    this.g = { kind: 'pan2', d0, mid0: mid, s0: V.s, wx0: this.wx(mid.x), wy0: this.wy(mid.y) };
    this.hideMini();
  }
  move(e) {
    const P = this.ptrs.get(e.pointerId);
    if (!P || !this.g) return;
    e.preventDefault();
    const pt = this.local(e);
    P.x = pt.x; P.y = pt.y;
    const g = this.g, V = this.V;
    const wx = this.wx(pt.x), wy = this.wy(pt.y);
    switch (g.kind) {
      case 'move': {
        if (!g.moved) {
          if (Math.hypot(pt.x - g.x0, pt.y - g.y0) < 7) return;
          g.moved = true;
          this.beginDrag(g.piece);
        }
        const p = g.piece;
        p.x = this.snapV(wx + g.offX);
        p.y = this.snapV(wy + g.offY);
        clampPiece(p, this.doc.finishY, false);
        break;
      }
      case 'place': {
        const p = g.piece;
        p.x = this.snapV(wx);
        p.y = this.snapV(wy);
        clampPiece(p, this.doc.finishY, false);
        break;
      }
      case 'handle': this.dragHandle(g, wx, wy); break;
      case 'finish': {
        let y = g.y0 + (wy - g.wy0);
        if (this.snap) y = Math.round(y / GRID) * GRID;
        this.doc.finishY = clamp(y, g.lo, FINISH_MAX);
        break;
      }
      case 'empty': {
        if (!g.panning && Math.hypot(pt.x - g.x0, pt.y - g.y0) > 10) { g.panning = true; this.hideMini(); }
        if (g.panning) {
          V.cx = g.cx0 - (pt.x - g.x0) / V.s;
          V.cy = g.cy0 - (pt.y - g.y0) / V.s;
          this.clampView();
        }
        break;
      }
      case 'pinch': {
        if (this.ptrs.size < 2) return;
        const [a, b] = [...this.ptrs.values()];
        const k = Math.hypot(b.x - a.x, b.y - a.y) / g.d0;
        const da = Math.atan2(b.y - a.y, b.x - a.x) - g.a0;
        const p = g.piece, base = g.base;
        for (const key in RANGE[p.type]) p[key] = base[key] * k;
        if (ROTATES[p.type]) p.rot = this.snapA(base.rot + da);
        clampPiece(p, this.doc.finishY, this.snap);
        break;
      }
      case 'pan2': {
        if (this.ptrs.size < 2) return;
        const [a, b] = [...this.ptrs.values()];
        const d = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const [lo, hi] = this.zoomLimits();
        V.s = clamp(g.s0 * d / g.d0, lo, hi);
        V.rel = V.s / this.fitS();
        V.cx = g.wx0 - (mid.x - V.W / 2) / V.s;
        V.cy = g.wy0 - (mid.y - V.H / 2) / V.s;
        this.clampView();
        break;
      }
      default: break;
    }
  }
  up(e, cancel = false) {
    if (!this.ptrs.has(e.pointerId)) return;
    this.ptrs.delete(e.pointerId);
    const g = this.g;
    if (!g) return;
    if (g.kind === 'pinch' || g.kind === 'pan2') {
      if (this.ptrs.size > 0) return;   // wait for every finger to lift (no jumps)
    }
    this.g = null;
    switch (g.kind) {
      case 'move':
        if (g.moved) { this.endDrag(); this.commit(g.before); }
        this.syncMini(true);
        break;
      case 'place': {
        this.endDrag();
        this.commit(g.before);
        this.burst(g.piece.x, g.piece.y, (TYPES.find((t) => t.id === g.piece.type) || {}).color || SUN);
        uisfx.select();
        this.syncMini(true);
        break;
      }
      case 'handle':
      case 'pinch':
        this.endDrag();
        if (this.commit(g.before) || g.isPlace) {
          if (g.isPlace) { this.burst(g.piece.x, g.piece.y, SUN); uisfx.select(); }
        }
        this.syncMini(true);
        break;
      case 'finish':
        this.recompile();
        this.commit(g.before);
        this.clampView();
        uisfx.release('secondary');
        break;
      case 'empty':
        if (!g.panning && !cancel) { if (this.sel) { this.sel = null; uisfx.toggle(false); } this.refresh(); }
        break;
      case 'pan2':
        this.syncMini(true);
        break;
      default: break;
    }
  }
  snapV(v) { return this.snap ? Math.round(v / GRID) * GRID : v; }
  snapA(a) { const st = Math.PI / 12; return this.snap ? Math.round(a / st) * st : a; }

  dragHandle(g, wx, wy) {
    const p = g.piece, b = g.base;
    const [lx, ly] = toLocal(b, wx, wy);
    const ratio = (v, v0) => Math.abs(v) / Math.max(4, Math.abs(v0));
    switch (g.which) {
      case 'resize':
        if (p.type === 'block' || RECT[p.type]) { p.w = b.w * ratio(lx, g.lx0); p.h = b.h * ratio(ly, g.ly0); }
        else if (p.type === 'peg' || p.type === 'bumper') p.r = b.r * Math.hypot(wx - b.x, wy - b.y) / Math.max(4, g.d0);
        else if (BAR[p.type] || SPIN[p.type]) p.len = b.len * Math.max(0.05, lx) / Math.max(4, g.lx0);
        else if (p.type === 'funnel') { p.w = b.w * ratio(lx, g.lx0); p.depth = b.depth * ratio(ly, g.ly0); }
        break;
      case 'gap': p.gap = b.gap * ratio(lx, g.lx0); break;
      case 'rotate': p.rot = this.snapA(b.rot + Math.atan2(wy - b.y, wx - b.x) - g.a0); break;
      default: break;
    }
    p.x = b.x; p.y = b.y;
    clampPiece(p, this.doc.finishY, this.snap);
  }

  hitPiece(wx, wy, tol) {
    // checkpoint lines span the whole course, so any real piece under the finger wins over them
    const sel = this.piece(this.sel);
    if (sel && sel.type !== 'checkpoint' && pieceDist(sel, wx, wy) <= tol) return sel;
    let best = null, bd = Infinity, line = null, ld = Infinity;
    const ps = this.doc.pieces;
    for (let i = ps.length - 1; i >= 0; i--) {
      const d = pieceDist(ps[i], wx, wy);
      if (d > tol) continue;
      if (ps[i].type === 'checkpoint') { if (d < ld - 0.01 || (ps[i] === sel && d <= ld + 0.01)) { ld = d; line = ps[i]; } }
      else if (d < bd - 0.01) { bd = d; best = ps[i]; }
    }
    return best || line;
  }
  finishMin() {
    let low = 0;
    for (const p of this.doc.pieces) low = Math.max(low, p.y + (p.type === 'checkpoint' ? CP_GAP : extent(p)[1]));
    return clamp(Math.ceil(low + FINISH_GAP), FINISH_MIN, FINISH_MAX);
  }
  finishTab() {
    const x = Math.min(this.sx(985), this.V.W - 8) - 78, y = this.sy(this.doc.finishY);
    return { x, y: y - 24, w: 78, h: 48 };
  }
  hitFinish(pt) {
    const r = this.finishTab();
    return pt.x > r.x - 14 && pt.x < r.x + r.w + 14 && pt.y > r.y - 14 && pt.y < r.y + r.h + 14;
  }

  // ============================================================ mini toolbar
  hideMini() { if (!this.mini.hidden) { this.mini.hidden = true; this._miniKey = ''; } }
  syncMini(rebuild) {
    const p = this.piece(this.sel);
    if (!p || this.g || this.testing || this.dragId) { this.hideMini(); return; }
    const key = p.id + ':' + (SPIN[p.type] ? p.speed : '');
    if (rebuild || key !== this._miniKey) {
      this._miniKey = key;
      const m = this.mini;
      m.textContent = '';
      const btn = (act, name, label, cls, sfx, txt) => h('button', { class: 'btn-icon ed-mini-btn ' + (cls || ''), 'data-act': act, 'aria-label': label, title: label, 'data-sfx': sfx || 'secondary' },
        ic(name), txt ? h('span', { class: 'ed-mini-txt', text: txt }) : null);
      m.append(btn('dup', 'duplicate', 'Duplicate', 'ed-blue', 'secondary'));
      if (SPIN[p.type]) {
        m.append(btn('spin-dir', p.speed >= 0 ? 'redo' : 'undo', p.speed >= 0 ? 'Spins clockwise (tap to flip)' : 'Spins the other way (tap to flip)', 'ed-sun', 'secondary'));
        m.append(btn('spin-speed', 'speed', 'Speed: ' + SPEED_NAMES[this.speedIdx(p)], 'ed-wide ed-lime', 'secondary', SPEED_NAMES[this.speedIdx(p)]));
      }
      m.append(btn('del', 'trash', 'Delete', 'ed-pink', 'back'));
      m.hidden = false;
      m.classList.remove('in'); void m.offsetWidth; m.classList.add('in');
      this._miniPos = '';
    }
    this.placeMini(p);
  }
  placeMini(p) {
    const m = this.mini;
    if (m.hidden) return;
    const ey = extent(p)[1];
    const V = this.V;
    const mw = m.offsetWidth || 180, mh = m.offsetHeight || 60;
    // keep clear of the piece AND its handles (they can stick out above or below it)
    let top = this.sy(p.y - ey), bot = this.sy(p.y + ey);
    if (this.handlesFor === p.id) for (const hd of this.handles) { top = Math.min(top, hd.y - 24); bot = Math.max(bot, hd.y + 24); }
    let x = this.sx(p.x) - mw / 2;
    let y = top - mh - 12;
    if (y < 8) y = bot + 12;
    if (y + mh > V.H - 8) y = Math.max(8, Math.min(V.H - mh - 8, this.sy(p.y) - mh / 2));
    x = clamp(x, 8, Math.max(8, V.W - mw - 30));
    const pos = Math.round(x) + ',' + Math.round(y);
    if (pos !== this._miniPos) { this._miniPos = pos; m.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`; }
  }

  // ============================================================ render
  loop(now) {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.loop);
    if (this.testing || !this.doc) return;
    if (this.measure()) this.hideMini();
    const V = this.V;
    if (!V.W || !V.H || !this.track) return;
    const g = this.ctx, dpr = V.dpr, t = (now - this._t0) / 1000;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const k = V.s * dpr;
    g.setTransform(k, 0, 0, k, (V.W / 2 - V.cx * V.s) * dpr, (V.H / 2 - V.cy * V.s) * dpr);
    try { TR.drawTrack(g, this.track, this.theme, t); } catch (e) { if (!this._drawErr) { this._drawErr = true; console.error('[editor] drawTrack', e); } }
    this.drawOverlay(g, this.doc.pieces, this.theme, t, this.dragId);
    const busy = this.g && (this.g.kind === 'move' || this.g.kind === 'place' || this.g.kind === 'handle' || this.g.kind === 'pinch' || this.g.kind === 'finish');
    if (busy && (this.g.kind !== 'move' || this.g.moved)) this.drawGuides(g);
    const drag = this.piece(this.dragId);
    if (drag) this.drawPiece(g, drag, this.theme, t);
    if (this.g && this.g.kind === 'finish') this.drawFinishLine(g);
    const sel = this.piece(this.sel);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawFinishTab(g, now);
    this.handles.length = 0;
    if (sel) this.drawSelection(g, sel, now);
    this.drawFx(g, now);
    this.syncScroll();
    if (sel && !this.mini.hidden) this.placeMini(sel);
    else if (sel && !this.g && !this.dragId && this.mini.hidden) this.syncMini(false);
  }

  /** Grid dots + the legal build area, while something is being placed or dragged. */
  drawGuides(g) {
    const V = this.V, s = V.s;
    const y0 = Math.max(AREA_Y0, this.wy(0)), y1 = Math.min(this.doc.finishY - FINISH_GAP, this.wy(V.H));
    g.save();
    g.lineWidth = 3 / s;
    g.setLineDash([12 / s, 9 / s]);
    g.strokeStyle = 'rgba(255,255,255,.95)';
    g.strokeRect(AREA_X0, AREA_Y0, AREA_X1 - AREA_X0, this.doc.finishY - FINISH_GAP - AREA_Y0);
    g.setLineDash([]);
    if (this.snap && y1 > y0) {
      const step = s * GRID >= 12 ? GRID : s * GRID * 2 >= 12 ? GRID * 2 : GRID * 4;
      const r = 1.8 / s;
      g.fillStyle = 'rgba(29,43,83,.32)';
      g.beginPath();
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
        for (let x = Math.ceil(AREA_X0 / step) * step; x <= AREA_X1; x += step) { g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); }
      }
      g.fill();
    }
    g.restore();
  }

  /** Pieces the compiled track doesn't contain yet (see probeCompile) are drawn by the editor itself. */
  drawOverlay(g, pieces, th, t, skipId) {
    const ov = this.overlay;
    if (!ov) return;
    let any = false;
    for (const k in ov) { any = true; break; }
    if (!any) return;
    for (const p of pieces) if (ov[p.type] && p.id !== skipId) this.drawPiece(g, p, th, t);
  }

  /** Light stand-in for a piece while it is dragged (the compiled track doesn't have it yet). */
  drawPiece(g, p, th, t) {
    const ink = th.ink || INK;
    g.save();
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.globalAlpha = 0.92;
    switch (p.type) {
      case 'block': {
        g.translate(p.x, p.y); g.rotate(p.rot || 0);
        rrect(g, -p.w / 2, -p.h / 2, p.w, p.h, Math.min(10, p.h / 3));
        g.fillStyle = th.flat ? (th.wall || '#7a7a7a') : (th.wallShade || th.wall || '#b9d7f7');
        g.fill();
        g.lineWidth = th.flat ? 2 : 5; g.strokeStyle = ink; g.stroke();
        break;
      }
      case 'peg': case 'bumper': {
        g.beginPath(); g.arc(p.x, p.y, p.r, 0, TAU);
        g.fillStyle = p.type === 'peg' ? th.peg : th.bumper; g.fill();
        g.lineWidth = th.flat ? 2 : 4; g.strokeStyle = ink; g.stroke();
        if (p.type === 'bumper') { g.beginPath(); g.arc(p.x, p.y, p.r * 0.55, 0, TAU); g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke(); }
        break;
      }
      case 'ramp': case 'funnel': {
        for (const s of segsOf(p)) {
          g.beginPath(); g.moveTo(s[0], s[1]); g.lineTo(s[2], s[3]);
          g.strokeStyle = ink; g.lineWidth = SEG_RADIUS * 2 + 5; g.stroke();
          g.strokeStyle = th.flat ? (th.wall || '#7a7a7a') : (th.wall || '#fff'); g.lineWidth = SEG_RADIUS * 2 - 3; g.stroke();
        }
        break;
      }
      case 'spinner': {
        const a = (p.rot || 0) + (p.speed || 0) * t;
        const c = Math.cos(a) * p.len / 2, s = Math.sin(a) * p.len / 2;
        g.beginPath(); g.moveTo(p.x - c, p.y - s); g.lineTo(p.x + c, p.y + s);
        g.strokeStyle = ink; g.lineWidth = SPINNER_RADIUS * 2 + 5; g.stroke();
        g.strokeStyle = th.spinner; g.lineWidth = SPINNER_RADIUS * 2 - 3; g.stroke();
        g.beginPath(); g.arc(p.x, p.y, 11, 0, TAU); g.fillStyle = th.hub || PINK; g.fill(); g.lineWidth = 3; g.strokeStyle = ink; g.stroke();
        break;
      }
      case 'hole': {
        rrect(g, p.x - p.w / 2, p.y - p.h / 2, p.w, p.h, 14);
        g.fillStyle = th.pit || '#24357a'; g.fill();
        g.lineWidth = 4; g.strokeStyle = ink; g.stroke();
        rrect(g, p.x - p.w / 2 + 8, p.y - p.h / 2 + 8, p.w - 16, p.h - 16, 10);
        g.fillStyle = th.pitDeep || '#0f1a4a'; g.fill();
        break;
      }
      // red pieces + checkpoints: the editor's own look (used while dragging, and until the compiled track draws them)
      case 'redbar': {
        const s = segsOf(p)[0];
        redBar(g, s[0], s[1], s[2], s[3], SEG_RADIUS, ink, t);
        break;
      }
      case 'redspinner': {
        const a = (p.rot || 0) + (p.speed || 0) * t;
        const c = Math.cos(a) * p.len / 2, s = Math.sin(a) * p.len / 2;
        redBar(g, p.x - c, p.y - s, p.x + c, p.y + s, SPINNER_RADIUS, ink, t);
        g.beginPath(); g.arc(p.x, p.y, 11, 0, TAU); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3; g.strokeStyle = ink; g.stroke();
        break;
      }
      case 'redpad': {
        const x = p.x - p.w / 2, y = p.y - p.h / 2, r = Math.min(12, p.h / 3);
        g.save();
        g.shadowColor = 'rgba(255,59,48,' + (0.45 + 0.3 * Math.sin(t * 5)) + ')'; g.shadowBlur = 16;
        rrect(g, x, y, p.w, p.h, r); g.fillStyle = RED; g.fill();
        g.restore();
        g.save();
        rrect(g, x, y, p.w, p.h, r); g.clip();
        g.strokeStyle = RED_DARK; g.lineWidth = 9; g.beginPath();
        for (let k = -p.h; k < p.w + p.h; k += 26) { g.moveTo(x + k, y + p.h); g.lineTo(x + k + p.h, y); }
        g.stroke();
        g.restore();
        rrect(g, x, y, p.w, p.h, r); g.lineWidth = th.flat ? 2 : 4; g.strokeStyle = ink; g.stroke();
        break;
      }
      case 'checkpoint': drawCheckpoint(g, p.y, ink); break;
      default: break;
    }
    g.restore();
  }

  drawFinishLine(g) {
    const y = this.doc.finishY, sq = 20;
    g.save();
    g.globalAlpha = 0.95;
    for (let x = AREA_X0 - 7, i = 0; x < AREA_X1 + 7; x += sq, i++) {
      g.fillStyle = i % 2 ? '#fff' : INK; g.fillRect(x, y - sq / 2, sq, sq / 2);
      g.fillStyle = i % 2 ? INK : '#fff'; g.fillRect(x, y, sq, sq / 2);
    }
    g.strokeStyle = SUN; g.lineWidth = 4 / this.V.s;
    g.strokeRect(AREA_X0 - 7, y - sq / 2, AREA_X1 - AREA_X0 + 14, sq);
    g.restore();
  }

  /** Checkered grab tab on the finish line (screen space). */
  drawFinishTab(g, now) {
    const r = this.finishTab();
    if (r.y > this.V.H + 10 || r.y + r.h < -10) return;
    const active = this.g && this.g.kind === 'finish';
    const pulse = this._finishPulse && now - this._finishPulse < 1600 ? 1 + 0.12 * Math.sin((now - this._finishPulse) / 90) : 1;
    g.save();
    g.translate(r.x + r.w / 2, r.y + r.h / 2);
    g.scale(pulse * (active ? 1.1 : 1), pulse * (active ? 1.1 : 1));
    const x = -r.w / 2, y = -r.h / 2;
    if (active) { g.shadowColor = SUN; g.shadowBlur = 18; }
    rrect(g, x, y + 5, r.w, r.h, 14); g.fillStyle = INK; g.fill();
    g.shadowBlur = 0;
    g.save();
    rrect(g, x, y, r.w, r.h, 14); g.clip();
    const sq = 12;
    for (let yy = y, j = 0; yy < y + r.h; yy += sq, j++) for (let xx = x, i = 0; xx < x + r.w; xx += sq, i++) {
      g.fillStyle = (i + j) % 2 ? '#fff' : '#3b4a7a'; g.fillRect(xx, yy, sq, sq);
    }
    g.restore();
    rrect(g, x, y, r.w, r.h, 14); g.lineWidth = 4; g.strokeStyle = INK; g.stroke();
    // arrows badge
    g.beginPath(); g.arc(0, 0, 15, 0, TAU); g.fillStyle = active ? SUN : '#fff'; g.fill(); g.lineWidth = 3; g.strokeStyle = INK; g.stroke();
    drawIcon(g, 'length', 0, 0, 20, INK);
    g.restore();
  }

  drawSelection(g, p, now) {
    const V = this.V, s = V.s;
    const pulse = reduced() ? 0.5 : 0.5 + 0.5 * Math.sin(now / 160);
    const k = V.dpr;
    // glow outline (world space path, screen-space widths)
    g.save();
    g.setTransform(s * k, 0, 0, s * k, (V.W / 2 - V.cx * s) * k, (V.H / 2 - V.cy * s) * k);
    g.lineJoin = 'round'; g.lineCap = 'round';
    const pad = 7 / s;
    const path = () => {
      g.beginPath();
      switch (p.type) {
        case 'block':
          g.save(); g.translate(p.x, p.y); g.rotate(p.rot || 0);
          rrectPath(g, -p.w / 2 - pad, -p.h / 2 - pad, p.w + 2 * pad, p.h + 2 * pad, Math.min(16, p.h / 2 + pad));
          g.restore(); break;
        case 'hole': case 'redpad': rrectPath(g, p.x - p.w / 2 - pad, p.y - p.h / 2 - pad, p.w + 2 * pad, p.h + 2 * pad, 16); break;
        case 'peg': case 'bumper': g.arc(p.x, p.y, p.r + pad, 0, TAU); break;
        case 'spinner': case 'redspinner': g.arc(p.x, p.y, p.len / 2 + SPINNER_RADIUS + pad, 0, TAU); break;
        case 'checkpoint': rrectPath(g, AREA_X0 - pad, p.y - CP_HALF - pad, AREA_X1 - AREA_X0 + 2 * pad, 2 * (CP_HALF + pad), CP_HALF + pad); break;
        case 'ramp': case 'redbar': case 'funnel':
          for (const q of segsOf(p)) capsulePath(g, q[0], q[1], q[2], q[3], SEG_RADIUS + pad);
          break;
        default: break;
      }
    };
    g.shadowColor = 'rgba(255,210,63,' + (0.7 + 0.3 * pulse) + ')';
    g.shadowBlur = (14 + 10 * pulse) * k;
    path();
    g.strokeStyle = SUN; g.lineWidth = (6 + 2 * pulse) / s; g.stroke();
    g.shadowBlur = 0;
    path();
    g.setLineDash([10 / s, 8 / s]); g.lineDashOffset = -now / 40 / s;
    g.strokeStyle = '#fff'; g.lineWidth = 2.5 / s; g.stroke(); g.setLineDash([]);
    if (SPIN[p.type]) {
      // the start angle (rot) as a dashed bar, plus a direction arrow
      const c = Math.cos(p.rot) * p.len / 2, sn = Math.sin(p.rot) * p.len / 2;
      g.beginPath(); g.moveTo(p.x - c, p.y - sn); g.lineTo(p.x + c, p.y + sn);
      g.setLineDash([12 / s, 8 / s]); g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 5 / s; g.stroke(); g.setLineDash([]);
      const R = p.len / 2 + SPINNER_RADIUS + 16 / s, dir = Math.sign(p.speed || 1);
      const a0 = p.rot + Math.PI * 0.15, a1 = a0 + dir * Math.PI * 0.5;
      g.beginPath(); g.arc(p.x, p.y, R, a0, a1, dir < 0);
      g.strokeStyle = SUN; g.lineWidth = 6 / s; g.stroke();
      const ax = p.x + Math.cos(a1) * R, ay = p.y + Math.sin(a1) * R, ta = a1 + dir * Math.PI / 2;
      g.beginPath();
      g.moveTo(ax + Math.cos(ta) * 14 / s, ay + Math.sin(ta) * 14 / s);
      g.lineTo(ax + Math.cos(ta + 2.3) * 12 / s, ay + Math.sin(ta + 2.3) * 12 / s);
      g.lineTo(ax + Math.cos(ta - 2.3) * 12 / s, ay + Math.sin(ta - 2.3) * 12 / s);
      g.closePath(); g.fillStyle = SUN; g.fill();
    }
    g.restore();

    // handles (screen space), pushed out so tiny pieces still have room for a finger
    if (this.dragId === p.id && this.g && this.g.kind === 'move') return;
    const cx = this.sx(p.x), cy = this.sy(p.y);
    const out = (wx, wy, min) => {
      let dx = this.sx(wx) - cx, dy = this.sy(wy) - cy;
      const d = Math.hypot(dx, dy) || 1;
      if (d < min) { dx *= min / d; dy *= min / d; }
      return [cx + dx, cy + dy];
    };
    const add = (which, xy, color, name) => { this.handles.push({ which, x: xy[0], y: xy[1], color, name }); };
    switch (p.type) {
      case 'block': {
        add('resize', out(...toWorld(p, p.w / 2, p.h / 2), 46), SUN, 'move');
        const top = toWorld(p, 0, -p.h / 2);
        const [tx, ty] = [this.sx(top[0]), this.sy(top[1])];
        const nx = Math.sin(p.rot), ny = -Math.cos(p.rot);
        add('rotate', [tx + nx * 44, ty + ny * 44], PINK, 'redo');
        break;
      }
      case 'hole': case 'redpad': add('resize', out(p.x + p.w / 2, p.y + p.h / 2, 46), SUN, 'move'); break;
      case 'peg': case 'bumper': add('resize', out(p.x + p.r * 0.7071, p.y + p.r * 0.7071, 46), SUN, 'move'); break;
      case 'ramp': case 'spinner': case 'redbar': case 'redspinner':
        add('resize', out(...toWorld(p, p.len / 2, 0), 46), SUN, 'move');
        add('rotate', out(...toWorld(p, -p.len / 2, 0), 46), PINK, 'redo');
        break;
      case 'funnel':
        add('resize', out(p.x + p.w / 2, p.y - p.depth / 2, 46), SUN, 'move');
        add('gap', out(p.x + p.gap / 2, p.y + p.depth / 2, 46), LIME, 'length');
        break;
      default: break;
    }
    this.handlesFor = p.id;
    for (const hd of this.handles) {
      // stalk from the piece's centre to the handle
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(hd.x, hd.y);
      g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 3; g.setLineDash([6, 5]); g.stroke(); g.setLineDash([]);
    }
    for (const hd of this.handles) {
      const active = this.g && this.g.kind === 'handle' && this.g.which === hd.which;
      const r = active ? 21 : 18;
      g.beginPath(); g.arc(hd.x, hd.y + 3, r, 0, TAU); g.fillStyle = INK; g.fill();
      g.beginPath(); g.arc(hd.x, hd.y, r, 0, TAU); g.fillStyle = hd.color; g.fill();
      g.lineWidth = 3.5; g.strokeStyle = INK; g.stroke();
      g.save();
      g.translate(hd.x, hd.y);
      if (hd.which === 'resize' && p.type !== 'funnel') g.rotate(0);
      drawIcon(g, hd.name, 0, 0, 20, INK);
      g.restore();
    }
    if (p.type === 'checkpoint') {
      const bx = clamp(cx, 40, V.W - 40);
      g.beginPath(); g.arc(bx, cy + 3, 17, 0, TAU); g.fillStyle = INK; g.fill();
      g.beginPath(); g.arc(bx, cy, 17, 0, TAU); g.fillStyle = CP_GREEN; g.fill();
      g.lineWidth = 3.5; g.strokeStyle = INK; g.stroke();
      drawIcon(g, 'length', bx, cy, 22, INK);
    }
  }

  burst(wx, wy, color) {
    if (reduced()) return;
    this.fx.push({ x: wx, y: wy, t0: performance.now(), color });
  }
  drawFx(g, now) {
    if (!this.fx.length) return;
    const keep = [];
    for (const f of this.fx) {
      const p = (now - f.t0) / 480;
      if (p >= 1) continue;
      keep.push(f);
      const x = this.sx(f.x), y = this.sy(f.y), e = 1 - Math.pow(1 - p, 3);
      g.save();
      g.globalAlpha = 1 - p;
      g.beginPath(); g.arc(x, y, 14 + 56 * e, 0, TAU);
      g.lineWidth = 7 * (1 - p) + 1; g.strokeStyle = f.color; g.stroke();
      g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
      for (let i = 0; i < 8; i++) {
        const a = i * TAU / 8 + 0.3, d = 20 + 62 * e;
        drawIcon(g, 'star', x + Math.cos(a) * d, y + Math.sin(a) * d, 16 * (1 - p * 0.6), i % 2 ? '#fff' : SUN);
      }
      g.restore();
    }
    this.fx = keep;
  }

  // ============================================================ thumbnails
  makeThumb(doc) {
    let tr = null;
    try { tr = this.C.compileCustom(doc); } catch (e) { return ''; }
    const TW = 96, TH = 160;
    const c = document.createElement('canvas');
    c.width = TW; c.height = TH;
    const g = c.getContext('2d');
    const th = TR.THEMES[doc.themeId] || TR.THEMES.sky;
    const sky = { day: ['#4fc3ff', '#bfe9ff'], night: ['#140a3a', '#3b1f86'], candy: ['#ff9ed2', '#ffe3f2'] }[th.skyMood] || ['#4fc3ff', '#bfe9ff'];
    const gr = g.createLinearGradient(0, 0, 0, TH);
    gr.addColorStop(0, sky[0]); gr.addColorStop(1, sky[1]);
    g.fillStyle = gr; g.fillRect(0, 0, TW, TH);
    const top = -60, bottom = Math.max(tr.height || 0, tr.basin ? tr.basin.y1 : 0, doc.finishY + 300) + 20;
    const s = Math.min(TW / 1060, TH / (bottom - top));
    g.setTransform(s, 0, 0, s, TW / 2 - 500 * s, (TH - (bottom - top) * s) / 2 - top * s);
    try { TR.drawTrack(g, tr, th, 0); } catch (e) { /* ignore */ }
    try { this.drawOverlay(g, Array.isArray(doc.pieces) ? doc.pieces : [], th, 0, null); } catch (e) { /* ignore */ }
    if (typeof TR.releaseTrackCache === 'function') { try { TR.releaseTrackCache(tr); } catch (e) { /* ignore */ } }
    try { return c.toDataURL('image/jpeg', 0.72); } catch (e) { return ''; }
  }
  templateThumb(t) {
    if (!this.thumbCache.has(t.id)) this.thumbCache.set(t.id, (t.doc && t.doc.thumb) || this.makeThumb({ ...this.blankDoc(), ...copy(t.doc || {}) }));
    return this.thumbCache.get(t.id);
  }

  // ============================================================ save / load / exit
  defaultName() {
    const names = new Set(this.list().map((d) => (d.name || '').toLowerCase()));
    for (let i = 1; i < 999; i++) { const n = "Liam's Track " + i; if (!names.has(n.toLowerCase())) return n; }
    return "Liam's Track";
  }
  async askName(title, value) {
    const input = h('input', { class: 'ed-name-input', type: 'text', maxlength: '24', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done', 'aria-label': 'Track name' });
    input.value = value || '';
    const r = await this.modal({
      title, icon: 'edit', body: input, focus: input,
      buttons: [{ label: 'Cancel', value: null, cls: 'btn-white' }, { label: 'OK', value: 'ok', cls: 'btn-lime', icon: 'check-fat', sfx: 'primary' }],
      enter: 'ok',
    });
    if (r !== 'ok') return null;
    const v = input.value.trim().slice(0, 24);
    return v || value || this.defaultName();
  }
  async rename() {
    const n = await this.askName('Name your track', this.doc.name || this.defaultName());
    if (!n) return;
    this.doc.name = n;
    this.refresh();
  }
  /** Saves (asks for a name the first time). Resolves true when saved. */
  async save({ quiet = false } = {}) {
    if (this.testing) return false;
    if (!this.saved || !this.doc.name) {
      const n = await this.askName('Name your track', this.saved && this.doc.name ? this.doc.name : this.defaultName());
      if (!n) return false;
      this.doc.name = n;
    }
    this.doc.thumb = this.makeThumb(this.doc) || this.doc.thumb;
    let res = null;
    try { res = this.C.saveCustom(this.doc); } catch (e) { console.error('[editor] saveCustom', e); }
    if (!res) { toast('Could not save the track', 2400, 'save'); return false; }
    if (res && typeof res === 'object' && res.updated) this.doc.updated = res.updated;
    this.saved = true;
    this.markClean();
    this.refresh();
    if (!quiet) {
      toast('Saved "' + this.doc.name + '"!', 1800, 'save');
      import('./fx.js').then((m) => { try { m.confetti(900, 0.35); } catch (e) { /* optional */ } }).catch(() => {});
    }
    uisfx.chime();
    return true;
  }
  async askSave(question) {
    if (!this.dirty) return true;
    const r = await this.modal({
      title: question || 'Save your track?', icon: 'save',
      buttons: [
        { label: "Don't save", value: 'drop', cls: 'btn-pink', sfx: 'back' },
        { label: 'Save', value: 'save', cls: 'btn-lime', icon: 'save', sfx: 'primary' },
      ],
      cancel: { label: 'Keep editing', value: 'keep' },
    });
    if (r === 'save') return this.save();
    return r === 'drop';
  }
  async exit() {
    if (this.testing) { this.endTest(); return; }
    if (!(await this.askSave('Save before you go?'))) return;
    this.close(false);
    this.cb.onExit();
  }
  async raceIt() {
    if (this.testing) return;
    if (!(await this.save({ quiet: true }))) return;
    const doc = copy(this.doc);
    this.close(false);
    this.cb.onRace(doc);
  }

  async pickTheme() {
    const body = h('div', { class: 'ed-themes' });
    let resolveIt;
    const done = new Promise((r) => { resolveIt = r; });
    for (const id of THEME_IDS) {
      const th = TR.THEMES[id];
      if (!th) continue;
      const b = h('button', { class: 'ed-theme' + (this.doc.themeId === id ? ' on' : ''), 'data-sfx': 'select', style: { '--a': th.wall, '--b': th.peg, '--c': th.bumper, '--d': th.spinner } },
        h('span', { class: 'ed-theme-ic' }, ic(id)), h('span', { class: 'ed-theme-name', text: th.name }),
        h('span', { class: 'ed-theme-dots' }, h('i'), h('i'), h('i'), h('i')));
      b.addEventListener('click', () => resolveIt(id));
      body.append(b);
    }
    const r = await this.modal({ title: 'Where to play?', icon: 'palette', body, wait: done, cancel: { label: 'Close', value: null }, wide: true });
    if (!r || r === this.doc.themeId) return;
    const before = this.key2();
    this.doc.themeId = r;
    this.recompile();
    this.commit(before);
    this.applyMood();
    uisfx.select();
    this.refresh();
  }

  /** My tracks + templates sheet. pick = start of a session with no tracks: choose a starter. */
  async openTracks(pick) {
    const body = h('div', { class: 'ed-sheet-body' });
    let resolveIt;
    const done = new Promise((r) => { resolveIt = r; });
    const render = () => {
      body.textContent = '';
      const mine = this.list();
      if (mine.length) {
        body.append(h('div', { class: 'ed-sec' }, ic('open'), h('span', { text: 'My tracks' })));
        const grid = h('div', { class: 'ed-grid' });
        for (const d of mine) {
          const isOpen = d.id === this.doc.id;
          grid.append(h('div', { class: 'ed-card-track' + (isOpen ? ' open' : '') },
            h('div', { class: 'ed-card-thumb' }, d.thumb ? h('img', { src: d.thumb, alt: '' }) : ic('finish')),
            h('div', { class: 'ed-card-name', text: d.name || 'My track' }),
            h('div', { class: 'ed-card-row' },
              h('button', { class: 'btn btn-lime ed-card-btn ed-load', 'data-sfx': 'primary', onclick: () => resolveIt({ load: d.id }) }, ic('play'), h('span', { text: isOpen ? 'Open' : 'Load' })),
              h('button', { class: 'btn-icon ed-card-del', 'data-sfx': 'back', 'aria-label': 'Delete ' + (d.name || 'track'), onclick: () => resolveIt({ del: d.id, name: d.name }) }, ic('trash')))));
        }
        body.append(grid);
      }
      body.append(h('div', { class: 'ed-sec' }, ic('template'), h('span', { text: pick ? 'Pick a starter course!' : 'New from template' })));
      const tg = h('div', { class: 'ed-grid' });
      for (const t of this.templates()) {
        const src = this.templateThumb(t);
        tg.append(h('button', { class: 'ed-card-track ed-card-tpl', 'data-sfx': 'select', onclick: () => resolveIt({ tpl: t.id }) },
          h('div', { class: 'ed-card-thumb' }, src ? h('img', { src, alt: '' }) : ic('template')),
          h('div', { class: 'ed-card-name', text: t.name })));
      }
      tg.append(h('button', { class: 'ed-card-track ed-card-tpl ed-card-blank', 'data-sfx': 'select', onclick: () => resolveIt({ blank: true }) },
        h('div', { class: 'ed-card-thumb' }, ic('plus')),
        h('div', { class: 'ed-card-name', text: 'Blank' })));
      body.append(tg);
    };
    render();
    for (;;) {
      const r = await this.modal({
        title: pick ? 'Make a track!' : 'My tracks', icon: pick ? 'create' : 'open', body, wait: done, sheet: true,
        cancel: pick ? { label: 'Edit this one', value: null } : { label: 'Close', value: null },
        keepOpen: true,
      });
      if (!r) { this.closeModal(); return; }
      if (r.del) {
        this.closeModal();
        const ok = await this.modal({
          title: 'Delete this track?', icon: 'trash', text: '"' + (r.name || 'My track') + '" will be gone for good.',
          buttons: [{ label: 'Keep it', value: null, cls: 'btn-white' }, { label: 'Delete', value: 'del', cls: 'btn-pink', icon: 'trash', sfx: 'back' }],
        });
        if (ok === 'del') {
          this.safe(() => this.C.deleteCustom(r.del));
          if (r.del === this.doc.id) { this.saved = false; this.cleanKey = ''; }
          toast('Track deleted', 1400, 'trash');
        }
        return this.openTracks(pick);
      }
      this.closeModal();
      if (!pick && !(await this.askSave('Save this track first?'))) return this.openTracks(pick);
      if (r.load) {
        const d = this.safe(() => this.C.getCustom(r.load));
        if (d) { this.load(d, true); uisfx.whoosh(false); }
      } else if (r.tpl || r.blank) {
        const d = this.safe(() => this.C.newDoc(r.blank ? undefined : r.tpl)) || this.blankDoc();
        if (r.blank) d.pieces = [];
        this.load(d, false);
        uisfx.whoosh(false);
      }
      return;
    }
  }

  // ============================================================ modal (editor-owned, above #fx, below the corner)
  modal({ title, icon: iconName, text, body, buttons = [], cancel = null, wait = null, focus = null, enter = null, sheet = false, wide = false, keepOpen = false }) {
    this.closeModal();
    return new Promise((resolve) => {
      let settled = false;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        if (!keepOpen || v === null || v === undefined) this.closeModal();
        resolve(v);
      };
      const btns = buttons.map((b) => h('button', { class: 'btn btn-md ' + (b.cls || 'btn-white'), 'data-sfx': b.sfx || (b.cls === 'btn-white' ? 'back' : 'secondary'), onclick: () => finish(b.value) },
        b.icon ? ic(b.icon) : null, h('span', { text: b.label })));
      const card = h('div', { class: 'modal-card ed-card' + (sheet ? ' ed-sheet' : '') + (wide ? ' ed-wide-card' : '') },
        cancel ? h('button', { class: 'btn-icon btn-exit ed-card-x', 'aria-label': cancel.label, onclick: () => finish(cancel.value) }, ic('close')) : null,
        h('div', { class: 'modal-title outlined' }, iconName ? ic(iconName) : null, h('span', { text: title })),
        text ? h('p', { class: 'ed-card-text', text }) : null,
        body || null,
        btns.length ? h('div', { class: 'modal-buttons' }, btns) : null);
      const el = h('div', { class: 'modal ed-modal' }, card);
      el.addEventListener('pointerdown', (e) => { if (e.target === el && cancel) el._bd = true; });
      el.addEventListener('click', (e) => { if (e.target === el && el._bd && cancel) finish(cancel.value); el._bd = false; });
      if (enter && focus) focus.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(enter); } });
      document.body.append(el);
      this.modalEl = el;
      this._modalFinish = finish;
      if (wait) wait.then(finish);
      if (focus) setTimeout(() => { try { focus.focus(); focus.select(); } catch (e) { /* ignore */ } }, 60);
    });
  }
  closeModal() {
    if (this.modalEl) { this.modalEl.remove(); this.modalEl = null; }
  }

  // ============================================================ Test
  async startTest() {
    if (this.testing || this.g) return;
    let RaceMod = null, looks = null;
    try { [RaceMod, looks] = await Promise.all([import('./race.js'), import('./looks.js')]); } catch (e) {
      console.error('[editor] race/looks failed to load', e); toast('Test is not available', 2000, 'play'); return;
    }
    if (this.dead || this.testing) return;
    let track = null;
    try { track = this.C.compileCustom(this.doc); } catch (e) { console.error(e); toast('This course has a problem', 2000, 'play'); return; }
    const marbles = looks.makeMarbles({ mode: 'solo', soloCount: 6, teamCount: 2, look: 'colors', theme: this.doc.themeId }).slice(0, 6);
    this.sel = null; this.tool = null; this.g = null; this.ptrs.clear();
    this.refresh();
    this.hideMini();
    this.setHint(null);
    const T = this.testing = { race: null, fin: 0, fell: 0, resp: 0, timer: 0, done: false, music: null, detach: null };
    this.el.classList.add('testing');
    this.canvas.hidden = true;
    this.testCanvas.hidden = false;
    this.testBar.textContent = '';
    this.testPill = h('div', { class: 'ed-pill' }, ic('timer'), h('span', { text: 'Testing…' }));
    this.testBar.append(this.testPill, h('button', { class: 'btn btn-white btn-md ed-back', 'data-act': 'back-edit', 'data-sfx': 'back' }, ic('edit'), h('span', { text: 'Back to editing' })));
    this.testBar.hidden = false;
    const onEvent = (e) => {
      if (this.testing !== T) return;
      if (e.type === 'finish') { T.fin++; this.testStatus(); }
      else if (e.type === 'fall') { T.fell++; this.testStatus(); }
      else if (e.type === 'respawn') { T.resp++; this.testStatus(); }   // only if Race reports respawns (optional)
      else if (e.type === 'done') {
        T.done = true;
        const n = marbles.length, stuck = n - T.fin - T.fell;
        this.testStatus(true, stuck);
        T.timer = setTimeout(() => this.endTest(), 2600);
      }
    };
    try {
      T.race = new RaceMod.Race({ canvas: this.testCanvas, track, theme: this.theme, marbles, highlight: { marbleId: null, teams: [] }, onEvent });
    } catch (e) {
      console.error('[editor] Race failed', e);
      this.endTest();
      toast('Test is not available', 2000, 'play');
      return;
    }
    // the corner's pause button drives the test race
    try {
      const P = window.__smrPause;
      if (P && typeof P.attach === 'function') {
        const r = T.race;
        const target = { pause: () => r.pause && r.pause(), resume: () => r.resume && r.resume(), exit: () => this.endTest() };
        T.detach = P.attach(target) || (() => P.detach(target));
        requestAnimationFrame(() => measureCorner());
      }
    } catch (e) { /* optional */ }
    import('./audio.js').then((m) => {
      const a = m.audio || m.default;
      if (!a || this.testing !== T) return;
      T.music = a.playing || 'menu';
      try { if (a.musicOn) a.playMusic('race'); } catch (e) { /* optional */ }
      T.audio = a;
    }).catch(() => {});
    T.timer = setTimeout(() => { if (this.testing === T && T.race) { T.race.start(); uisfx.chime(); } }, 650);
  }
  testStatus(done, stuck) {
    const T = this.testing;
    if (!T || !this.testPill) return;
    const parts = [];
    if (T.fin) parts.push(T.fin + ' finished');
    if (T.fell) parts.push(T.fell + ' in holes');
    if (T.resp) parts.push(T.resp + (T.resp === 1 ? ' respawn' : ' respawns'));
    if (done && stuck) parts.push(stuck + ' stuck');
    const txt = done ? (parts.join(' · ') || 'Done!') : parts.length ? parts.join(' · ') : 'Testing…';
    const span = this.testPill.querySelector('span:last-child');
    if (span) span.textContent = txt;
    this.testPill.classList.toggle('done', !!done);
    this.testPill.classList.remove('bump'); void this.testPill.offsetWidth; this.testPill.classList.add('bump');
  }
  endTest() {
    const T = this.testing;
    if (!T) return;
    this.testing = null;
    clearTimeout(T.timer);
    if (T.detach) { try { T.detach(); } catch (e) { /* ignore */ } requestAnimationFrame(() => measureCorner()); }
    if (T.race) { try { T.race.destroy(); } catch (e) { /* ignore */ } }
    if (T.audio && T.music) { try { if (T.audio.musicOn) T.audio.playMusic(T.music); } catch (e) { /* optional */ } }
    this.testCanvas.hidden = true;
    this.canvas.hidden = false;
    this.testBar.hidden = true;
    this.el.classList.remove('testing');
    this.refresh();
  }

  // ============================================================ teardown
  close(silent) {
    if (this.dead) return;
    if (this.testing) this.endTest();
    this.dead = true;
    if (current === this) current = null;
    cancelAnimationFrame(this.raf);
    this.closeModal();
    window.removeEventListener('keydown', this._onKey);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('pointerup', this._unpress);
    window.removeEventListener('pointercancel', this._unpress);
    if (this.track && typeof TR.releaseTrackCache === 'function') { try { TR.releaseTrackCache(this.track); } catch (e) { /* ignore */ } }
    this.track = null;
    const el = this.el;
    el.classList.remove('active');
    el.classList.add('leaving');
    if (!silent) uisfx.whoosh(true);
    setTimeout(() => el.remove(), 480);
  }
}

// ---------------------------------------------------------------- canvas helpers
function rrectPath(g, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function rrect(g, x, y, w, h, r) { g.beginPath(); rrectPath(g, x, y, w, h, r); }
/** A red (respawn) bar: ink outline, red core, white hazard dashes, soft pulsing glow. */
function redBar(g, x1, y1, x2, y2, R, ink, t) {
  g.save();
  g.lineCap = 'round';
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2);
  g.shadowColor = 'rgba(255,59,48,' + (0.45 + 0.3 * Math.sin(t * 5)) + ')'; g.shadowBlur = 16;
  g.strokeStyle = ink; g.lineWidth = R * 2 + 5; g.stroke();
  g.shadowBlur = 0;
  g.strokeStyle = RED; g.lineWidth = R * 2 - 3; g.stroke();
  g.lineCap = 'butt';
  g.setLineDash([12, 12]);
  g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = Math.max(2, R * 2 - 11); g.stroke();
  g.restore();
}
/** Checkpoint: a dashed green line across the course with a small flag at the left wall. */
function drawCheckpoint(g, y, ink) {
  g.save();
  g.lineCap = 'round';
  g.beginPath(); g.moveTo(AREA_X0 + 4, y); g.lineTo(AREA_X1 - 4, y);
  g.strokeStyle = 'rgba(29,43,83,.55)'; g.lineWidth = 11; g.stroke();
  g.setLineDash([26, 16]);
  g.strokeStyle = CP_GREEN; g.lineWidth = 7; g.stroke();
  g.setLineDash([]);
  const px = AREA_X0 + 22;
  g.beginPath(); g.moveTo(px, y); g.lineTo(px, y - 62);
  g.strokeStyle = ink; g.lineWidth = 6; g.stroke();
  g.beginPath(); g.moveTo(px + 2, y - 62); g.lineTo(px + 46, y - 49); g.lineTo(px + 2, y - 36); g.closePath();
  g.fillStyle = CP_GREEN; g.fill();
  g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = ink; g.stroke();
  g.beginPath(); g.arc(px, y, 7, 0, TAU); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3; g.stroke();
  g.restore();
}
function capsulePath(g, x1, y1, x2, y2, R) {
  const a = Math.atan2(y2 - y1, x2 - x1), q = Math.PI / 2;
  g.moveTo(x1 + Math.cos(a + q) * R, y1 + Math.sin(a + q) * R);
  g.arc(x1, y1, R, a + q, a + 3 * q);
  g.arc(x2, y2, R, a - q, a + q);
  g.closePath();
}

export default openEditor;
