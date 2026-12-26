// Race: simulation loop + canvas render + camera (owner: A).
// The camera during the race is js/director.js (scoring, look-ahead, damping, replay/toast/arrows);
// eliminate() pans and focusWinner() stay here and take over the camera while they run.
import { World, STEP, ACTIVE, FINISHED, GONE, FROZEN, RESPAWN, EV_FINISH, EV_FALL, EV_RESPAWN, EV_RESPAWNED, HIT_BUMPER, HIT_MARBLE } from './physics.js';
import { drawTrack } from './tracks.js';
import { Juice } from './juice.js';
import { sfx } from './fx.js';
import * as FX from './fx.js';
import { MARBLE_RADIUS, WORLD_WIDTH, SEG_RADIUS } from './config.js';
import { Director, EVK_FINISH, EVK_FALL, EVK_RESPAWN } from './director.js';

const TIMEOUT = 60;          // sim seconds before the race is called
const FALL_TIME = 0.7;       // sim seconds of shrink/fade before the pop
const DONE_DELAY = 0.9;      // sim seconds between the last marble resolving and 'done'
const MAX_STEPS_PER_FRAME = 10;
const GATE_OPEN_TIME = 0.32;  // seconds for the gate halves to swing away
const GATE_BAR = 24;          // drawn bar height (world units); its top face is the collision surface
const PRESETTLE_STEPS = 50;   // physics steps run in the constructor so marbles already rest on the gate
const GATE_INK = '#1d2b53', GATE_YELLOW = '#ffd23f';
// red = respawn
const ZAP_RED = '#ff2a2a';
const TAG_LIFE = 1.0;         // real s the "RESPAWN!" tag floats next to a respawned marble
const BLINK_HZ = 10;          // invulnerable blink (alpha flicker), in sim time

const noop = () => {};

// Collision sounds (js/hits.js, owner H), loaded on the side: if it fails, impacts fall back to the old
// throttled sfx 'bounce'.
let HITS = null;
import('./hits.js').then((m) => { HITS = m.hits || null; }).catch((err) => { console.warn('[race] hits.js unavailable, using bounce sfx', err); });

// Flags (js/flags.js, owner E) for the winner-focus label; without it the label shows the emoji label.
let FLAGS = null;
import('./flags.js').then((m) => { FLAGS = m; }).catch(() => { /* optional */ });

// ---------- winner focus (see focusWinner) ----------
const FOCUS_INK = '#1d2b53', FOCUS_GOLD = '#ffd23f', SPOT_RGB = '10,14,38', SPOT_FILL = 'rgb(10,14,38)';
const SPOT_CLEAR = 0.42;       // fraction of the spotlight sprite's half-size that stays fully clear
const prefersReduced = () => {
  try { return !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
};
const easeInOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const easeOutBack = (p) => { const c = 1.9, q = p - 1; return 1 + (c + 1) * q * q * q + c * q * q; };
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
// ---------- 1st-place beat: a smooth SPEED RAMP when the first marble crosses the finish ----------
// Real-time curve (any fps): ease 1.0x -> BEAT_LOW over BEAT_DOWN (ease-in-out), hold BEAT_HOLD while the
// marble crosses, ramp back to 1.0x over BEAT_UP (ease-out). Camera zoom and the music low-pass follow it.
const BEAT_DOWN = 0.6;       // s: ramp down (ease-in-out, no snap)
const BEAT_HOLD = 1.4;       // s: hold the slowest speed while the marble crosses the line
const BEAT_UP = 1.5;          // s: ramp back up (ease-out: gently picks up speed)
const BEAT_LOW = 0.25;       // slowest sim speed
const BEAT_ZOOM = 1.6;       // camera zoom at the slowest point
const BEAT_LEAD = 0.32;      // s (sim) before the leader reaches the line to start the ramp, so the low point lands on the crossing
const BEAT_TOTAL = BEAT_DOWN + BEAT_HOLD + BEAT_UP;
const BEAT_WAIT_MAX = 1.2;   // s: if the leader hasn't crossed by mid-hold, stay slow up to this much longer for it
/** 0..1 slow-mo amount for beat time t (0 = normal speed, 1 = BEAT_LOW). */
const beatK = (t) => {
  if (t <= 0) return 0;
  if (t < BEAT_DOWN) return easeInOut(t / BEAT_DOWN);
  if (t < BEAT_DOWN + BEAT_HOLD) return 1;
  const p = (t - BEAT_DOWN - BEAT_HOLD) / BEAT_UP;
  if (p >= 1) return 0;
  const u = 1 - (1 - p) * (1 - p);            // ease-out
  return 1 - u;
};
let AUDIO = null;
import('./audio.js').then((m) => { AUDIO = m.audio || null; }).catch(() => { /* audio optional */ });
const warp = (k) => { if (AUDIO && AUDIO.setTimeWarp) { try { AUDIO.setTimeWarp(k); } catch (e) { /* ignore */ } } };
let SPOT = null;               // radial "hole" sprite: clear centre, solid dark edges (built once)
function spotSprite() {
  if (SPOT || typeof document === 'undefined') return SPOT;
  const c = document.createElement('canvas');
  const z = 256, hz = z / 2;
  c.width = c.height = z;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(hz, hz, 0, hz, hz, hz);
  gr.addColorStop(0, `rgba(${SPOT_RGB},0)`);
  gr.addColorStop(SPOT_CLEAR, `rgba(${SPOT_RGB},0)`);
  gr.addColorStop(0.55, `rgba(${SPOT_RGB},0.35)`);
  gr.addColorStop(0.75, `rgba(${SPOT_RGB},0.8)`);
  gr.addColorStop(0.97, `rgba(${SPOT_RGB},1)`);
  gr.addColorStop(1, `rgba(${SPOT_RGB},1)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, z, z);
  SPOT = c;
  return c;
}

export class Race {
  constructor({ canvas, track, theme, marbles, highlight, onEvent }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.track = track;
    this.theme = theme;
    this.infos = marbles || [];
    this.onEvent = onEvent || noop;
    const n = (this.n = this.infos.length);

    this.world = new World(track, Math.max(1, n), (Math.random() * 0xffffffff) >>> 0 || 7);
    this.idx = new Map();
    this.hl = new Uint8Array(n);
    this.vis = new Uint8Array(n);           // 0 normal, 1 falling, 2 popped/hidden
    this.fallT = new Float32Array(n);
    this.fx = new Float32Array(n); this.fy = new Float32Array(n);
    this.fvx = new Float32Array(n); this.fvy = new Float32Array(n);
    this.lastImpact = new Float32Array(n).fill(-1);
    this.tagT = new Float32Array(n).fill(-1);      // "RESPAWN!" tag age (real s), -1 = none
    this._prog = new Float32Array(Math.max(1, n)); // standings scratch: progress (y) per marble
    this._tag = null;                              // RESPAWN! sprite (built lazily per dpr)

    const hlt = highlight || { marbleId: null, teams: [] };
    const teams = hlt.teams || [];
    this.hlIdx = -1;
    for (let i = 0; i < n; i++) {
      const m = this.infos[i];
      this.idx.set(m.id, i);
      const isHl = (hlt.marbleId != null && m.id === hlt.marbleId) || (m.team != null && teams.indexOf(m.team) >= 0);
      this.hl[i] = isHl ? 1 : 0;
      if (hlt.marbleId != null && m.id === hlt.marbleId) this.hlIdx = i;
    }
    this._paused = false;
    this._unfinished = [];
    this.gateAnim = -1;                     // -1: closed (or no gate); 0..1 while opening; >1 gone
    this._stand = [];                       // reused by standings()
    this._standIdx = new Int32Array(n);
    this._spawn();

    this.juice = new Juice();
    this.speed = 1;
    this.timeScale = 1;
    this.running = false;
    this.destroyed = false;
    this.acc = 0;
    this.startT = 0;
    this.order = [];
    this.fallen = [];
    this.resolved = 0;
    this.doneAt = -1;
    this.doneEmitted = false;
    this.lastBounceSfx = -1;
    this.lastFinishSfx = -1;
    this._trackErr = false;
    this._elim = null;
    this._focus = null;                     // winner focus state (focusWinner)
    this._beat = null;                      // 1st-place beat state (see BEAT_*)
    this._hitsOn = false;                   // hits.begin() done for this race
    this._invVisW = 1 / (track.width || WORLD_WIDTH);
    this.viewLeft = 0;
    this._hitsBegin();

    // camera
    this.W = 0; this.H = 0; this.dpr = 1; this.base = 1;
    this.zoom = 1; this.camX = (track.width || WORLD_WIDTH) / 2; this.camY = 0;
    this.viewTop = 0; this.viewBottom = 0;
    this._s = { x: 0, y: 0, r: MARBLE_RADIUS, vx: 0, vy: 0, rot: 0, highlighted: false, alpha: 1, scale: 1 };
    this._slowmo = false; this._photo = false;
    this.director = new Director(this);

    this._onResize = () => { this._resize(); if (this._paused && !this.destroyed && this.W && this.H) this._render(); };
    window.addEventListener('resize', this._onResize);
    window.addEventListener('orientationchange', this._onResize);
    this._limits();
    this._resize();
    this._initCamera();
    this._last = 0;
    this._frame = this._frame.bind(this);
    if (this.W && this.H) this._render();
    this._raf = requestAnimationFrame(this._frame);
  }

  // ---------- public API ----------
  start() {
    if (this.running || this.destroyed) return;
    this.running = true;
    const w = this.world;
    // drop the gate: collision goes away now, the drawing swings away over GATE_OPEN_TIME
    if (w.gateOn) {
      w.openGate();
      this.gateAnim = 0;
      for (let i = 0; i < w.n; i++) { w.vx[i] += (w.rand() - 0.5) * 50; w.vy[i] += 20 + w.rand() * 30; }
      try { sfx.play('bounce'); } catch (e) { /* ignore */ }
    }
    this.startT = w.t;
    this.acc = 0;
    this._last = 0;
  }

  /** Freeze the sim, effects and camera (stops the rAF; the frozen frame stays on the canvas). */
  pause() {
    if (this._paused || this.destroyed) return;
    this._paused = true;
    if (this._hitsOn) { try { HITS.stop(); } catch (e) { /* ignore */ } }
    cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  resume() {
    if (!this._paused || this.destroyed) return;
    this._paused = false;
    this._last = 0;
    this._raf = requestAnimationFrame(this._frame);
  }

  get paused() { return this._paused; }

  /**
   * Live ranking: ids of finished marbles in finish order, then still-racing (or timed-out) marbles by
   * progress (furthest down first), then fallen marbles (the most recent fall first).
   * Returns ONE shared array that is overwritten on every call: copy it if you need to keep it.
   */
  standings() {
    const out = this._stand, w = this.world, n = this.n, idx = this._standIdx, y = w.y;
    let k = 0;
    const order = this.order;
    for (let j = 0; j < order.length; j++) out[k++] = order[j];
    if (this.doneEmitted) {
      // race called: the ranking is fixed (unfinished in the order 'done' reported)
      const u = this._unfinished;
      for (let j = 0; j < u.length; j++) out[k++] = u[j];
    } else {
      // unfinished: insertion sort by y (furthest down first) into the scratch index array
      // (a marble waiting to respawn ranks by where it will reappear, so it doesn't jump around twice)
      let m = 0;
      const prog = this._prog;
      for (let i = 0; i < n; i++) {
        const st = w.state[i];
        if ((st !== ACTIVE && st !== FROZEN && st !== RESPAWN) || this.vis[i] !== 0) continue;
        const yi = st === RESPAWN ? w.respawnY(i) : y[i];
        prog[i] = yi;
        let p = m++;
        while (p > 0 && prog[idx[p - 1]] < yi) { idx[p] = idx[p - 1]; p--; }
        idx[p] = i;
      }
      for (let j = 0; j < m; j++) out[k++] = this.infos[idx[j]].id;
    }
    const fallen = this.fallen;
    for (let j = fallen.length - 1; j >= 0; j--) out[k++] = fallen[j];
    out.length = k;
    return out;
  }

  /** Optional: re-measure the canvas now (also done automatically every frame). */
  resize() { this.W = -1; this._resize(); if (this.W > 0 && this.H > 0) this._render(); }

  setSpeed(mult) { this.speed = mult === 2 ? 2 : 1; }

  eliminate(ids) {
    return new Promise((resolve) => {
      if (this.destroyed) { resolve(); return; }
      const list = [];
      for (const id of ids || []) {
        const i = this.idx.get(id);
        if (i === undefined || this.vis[i] !== 0 || this.world.state[i] === GONE) continue; // fallen: already popped
        list.push(i);
      }
      if (!list.length) { resolve(); return; }
      const many = list.length >= 6;
      if (this._elim) this._elim.resolve();
      this._elim = { list, k: 0, phase: 0, t: 0, pan: 0, resolve, fast: many ? 0.6 : 1 };
      this._elimBegin();
    });
  }

  /**
   * Winner focus: ease the camera onto marble `id` (~0.6 s), zoom in, keep it centred while it rolls,
   * slight slow-mo, spotlight + pulsing ring + a flag/name label beside it. Resolves after `hold`
   * seconds on it; the camera then stays there until the race is destroyed. Waits while paused
   * (the clock only runs in rendered frames); destroy() resolves it at once.
   */
  focusWinner(id, opts) {
    return new Promise((resolve) => {
      if (this.destroyed) { resolve(); return; }
      const i = this.idx.get(id);
      if (i === undefined || this.vis[i] !== 0 || this.world.state[i] === GONE || this.world.state[i] === RESPAWN) { resolve(); return; }
      const o = opts || {};
      const big = !!o.big, rm = prefersReduced();
      let zoom = o.zoom != null && isFinite(o.zoom) ? +o.zoom : 2.2;
      if (big) zoom = Math.max(zoom, 3);
      if (rm) zoom = Math.min(zoom, big ? 1.7 : 1.5);
      const prev = this._focus;
      if (prev && prev.resolve) prev.resolve();   // superseded
      const f = this._focus = {
        i, t: 0, ease: rm ? 0.3 : 0.6, hold: o.hold != null && isFinite(o.hold) ? Math.max(0, +o.hold) : 1.7,
        zoom, slowmo: rm ? 1 : Math.max(0.1, Math.min(1, o.slowmo != null && isFinite(o.slowmo) ? +o.slowmo : 0.6)),
        label: o.label !== false, big, rm, resolve,
        fromX: this.camX, fromY: this.camY, fromZ: this.zoom,
        img: (prev && prev.img) || null, imgW: 0, imgH: 0, imgDpr: 0,
      };
      if (f.label) this._focusLabel(f);
    });
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.running = false;
    cancelAnimationFrame(this._raf);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('orientationchange', this._onResize);
    if (this._elim) { const r = this._elim.resolve; this._elim = null; r(); }
    if (this._focus) { const r = this._focus.resolve; this._focus = null; if (r) r(); }
    if (this._beat) { this._beat = null; warp(0); }
    try { this.director.destroy(); } catch (e) { /* ignore */ }
    if (this._hitsOn) { this._hitsOn = false; try { HITS.stop(); } catch (e) { /* ignore */ } }
    try { this.juice.clear(); } catch (e) { /* ignore */ }
    const c = this.canvas;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, c.width, c.height);
    this.onEvent = noop;
  }

  // ---------- setup ----------
  _spawn() {
    const w = this.world, sp = this.track.spawn, n = this.n;
    const R = MARBLE_RADIUS;
    // gate: a horizontal bar just under the spawn rect, spanning the inner faces of the side walls
    const gy = sp.y1 + SEG_RADIUS + 2;
    const span = this._gateSpan(gy);
    this.gate = { y: gy, x0: span[0], x1: span[1] };
    w.setGate(gy, span[0] - SEG_RADIUS - 4, span[1] + SEG_RADIUS + 4);

    // neat rows resting on the bar: one evenly spread row if they fit, else tightly packed rows
    // where each upper row sits centred in the grooves of the row below
    const px = new Float64Array(n), py = new Float64Array(n);
    const x0 = span[0] + R + 3, x1 = span[1] - R - 3, usable = Math.max(0, x1 - x0); // centre range
    const tight = R * 2 + 1;
    const cap = Math.max(1, Math.floor(usable / tight) + 1);
    const touch = R * 2 + 0.3;               // upper marbles sit exactly in the grooves
    const rowH = Math.sqrt(touch * touch - tight * tight / 4);
    const yBase = gy - SEG_RADIUS - R - 0.5;
    let k = 0, row = 0, count = Math.min(n, cap), gap;
    let left;
    if (n < cap) { gap = n > 1 ? Math.min(usable / (n - 1), R * 2 * 1.75) : 0; left = (x0 + x1) / 2 - gap * (n - 1) / 2; }
    else { gap = tight; left = (x0 + x1) / 2 - gap * (count - 1) / 2; }
    while (k < n) {
      for (let c = 0; c < count && k < n; c++, k++) { px[k] = left + c * gap; py[k] = yBase - row * rowH; }
      const next = Math.min(n - k, Math.max(1, count - 1));
      const skip = Math.floor((count - 1 - next) / 2);
      left = left + gap / 2 + Math.max(0, skip) * gap;
      count = next; row++;
    }
    // random seat for every marble
    const seat = new Array(n);
    for (let j = 0; j < n; j++) seat[j] = j;
    for (let j = n - 1; j > 0; j--) { const r = Math.floor(w.rand() * (j + 1)); const t = seat[j]; seat[j] = seat[r]; seat[r] = t; }
    for (let i = 0; i < n; i++) w.addMarble(px[seat[i]], py[seat[i]], R);
    // settle briefly so they sit snugly, then hold them still until start() (spinners keep turning)
    for (let s = 0; s < PRESETTLE_STEPS; s++) { w.step(); w.evCount = 0; }
    for (let i = 0; i < n; i++) { w.hit[i] = 0; w.vx[i] = 0; w.vy[i] = 0; }
    w.hold = true;
    this._interpInit();
  }

  /** Inner faces of the side walls at height y (falls back to the spawn rect). */
  _gateSpan(y) {
    const tr = this.track, tw = tr.width || WORLD_WIDTH, mid = tw / 2;
    let l = -1e9, r = 1e9;
    for (const s of tr.segments || []) {
      if (Math.min(s.y1, s.y2) > y || Math.max(s.y1, s.y2) < y) continue;
      const dy = s.y2 - s.y1;
      const x = Math.abs(dy) < 1e-6 ? null : s.x1 + (s.x2 - s.x1) * (y - s.y1) / dy;
      if (x === null) continue;
      if (x < mid && x + SEG_RADIUS > l) l = x + SEG_RADIUS;
      else if (x >= mid && x - SEG_RADIUS < r) r = x - SEG_RADIUS;
    }
    const sp = tr.spawn;
    if (l < 0 || l > sp.x0) l = Math.max(0, sp.x0 - 45);
    if (r > tw || r < sp.x1) r = Math.min(tw, sp.x1 + 45);
    return [l, r];
  }

  _resize() {
    const c = this.canvas;
    const W = c.clientWidth, H = c.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (W === this.W && H === this.H && dpr === this.dpr) return;
    this.W = W; this.H = H; this.dpr = dpr;
    if (!W || !H) return;
    const pw = Math.round(W * dpr), ph = Math.round(H * dpr);
    if (c.width !== pw) c.width = pw;
    if (c.height !== ph) c.height = ph;
    const tw = this.track.width || WORLD_WIDTH;
    // Portrait: fit course width. Landscape: centred column, a bit zoomed in.
    this.base = W > H ? Math.min(W / tw, H / 900) : W / tw;
    this._clampCam();
    if (this.director) this.director.resize();
  }

  _initCamera() {
    this.zoom = 1;
    this.camX = (this.track.width || WORLD_WIDTH) / 2;
    this.camY = -1e9; // clamp puts the spawn at the top
    this._clampCam();
    this.director.snap();
  }

  _limits() {
    const tr = this.track;
    this.limTop = Math.min(tr.spawn.y0 - 90, 0);
    this.limBottom = Math.max(tr.height || 0, tr.basin ? tr.basin.y1 : 0) + 30;
  }

  _clampCam() {
    if (!this.W || this._focus) return;   // winner focus: centre on the marble even at the course edges
    const s = this.base * this.zoom;
    const visW = this.W / s, visH = this.H / s;
    const tw = this.track.width || WORLD_WIDTH;
    const top = this.limTop, bottom = this.limBottom;
    if (bottom - top <= visH) this.camY = (top + bottom) / 2;
    else this.camY = Math.max(top + visH / 2, Math.min(bottom - visH / 2, this.camY));
    if (visW >= tw) this.camX = tw / 2;
    else this.camX = Math.max(visW / 2, Math.min(tw - visW / 2, this.camX));
  }

  // ---------- render interpolation ----------
  // Physics runs on a fixed step (STEP). Rendering draws every marble at lerp(previous, current, alpha) with
  // alpha = acc / STEP, so slow-mo (where most frames get 0 steps and some get 1) and 120 Hz screens stay
  // smooth instead of hold-then-jump. During the camera + draw phase world.x/y/rot point at the interpolated
  // arrays; the physics arrays are swapped back in before the next step.
  _interpInit() {
    const w = this.world, cap = w.x.length;
    this._phX = w.x; this._phY = w.y; this._phR = w.rot;
    this._pvX = new Float32Array(cap); this._pvY = new Float32Array(cap); this._pvR = new Float32Array(cap);
    this._rX = new Float32Array(cap); this._rY = new Float32Array(cap); this._rR = new Float32Array(cap);
    this._pvX.set(w.x); this._pvY.set(w.y); this._pvR.set(w.rot);
    this._alpha = 1; this._swapped = false;
  }
  _interpRestore() {
    if (!this._swapped) return;
    const w = this.world;
    w.x = this._phX; w.y = this._phY; w.rot = this._phR;
    this._swapped = false;
  }
  _interpSave() {      // before each physics step: remember the state we're stepping from
    this._pvX.set(this._phX); this._pvY.set(this._phY); this._pvR.set(this._phR);
  }
  _interpApply(alpha) {
    const w = this.world, n = this.n, a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha, b = 1 - a;
    const cx = this._phX, cy = this._phY, cr = this._phR, px = this._pvX, py = this._pvY, pr = this._pvR;
    const rx = this._rX, ry = this._rY, rr = this._rR;
    for (let i = 0; i < n; i++) {
      const dx = cx[i] - px[i], dy = cy[i] - py[i];
      if (dx * dx + dy * dy > 3600) { rx[i] = cx[i]; ry[i] = cy[i]; rr[i] = cr[i]; continue; } // teleport: no smear
      rx[i] = px[i] * b + cx[i] * a; ry[i] = py[i] * b + cy[i] * a; rr[i] = pr[i] * b + cr[i] * a;
    }
    this._alpha = a;
    w.x = rx; w.y = ry; w.rot = rr;
    this._swapped = true;
  }

  // ---------- loop ----------
  _frame(now) {
    if (this.destroyed || this._paused) return;
    this._raf = requestAnimationFrame(this._frame);
    let dt = this._last ? (now - this._last) / 1000 : 1 / 60;
    this._last = now;
    if (dt > 0.1) dt = 0.1; else if (dt < 0) dt = 0;
    if (this.canvas.clientWidth !== this.W || this.canvas.clientHeight !== this.H) this._resize();

    if (this._beat && !this._beat.rm) this.timeScale = 1 - (1 - BEAT_LOW) * beatK(this._beat.t);   // exact ramp, any fps
    else this.timeScale += (this._targetTimeScale() - this.timeScale) * Math.min(1, dt * 5);
    // before start() the sim keeps ticking at 1x so spinners turn and the marbles rest on the gate
    this._interpRestore();
    const simOn = this.running || this.world.gateOn;
    const sdt = simOn ? dt * (this.running ? this.speed * this.timeScale : 1) : 0;
    if (simOn) {
      this.acc += sdt;
      let steps = 0;
      while (this.acc >= STEP && steps < MAX_STEPS_PER_FRAME) {
        this._interpSave();
        this.world.step();
        this.acc -= STEP;
        steps++;
        this._afterStep();
        if (this.destroyed || this._paused) break;
      }
      if (steps === MAX_STEPS_PER_FRAME) this.acc = 0;
      if (this.destroyed) return;
      // the holes "filled up" (track.pitCap reached): drawTrack slides green lids over them
      if (this.world.pitsClosed && this.track.closedT == null) {
        this.track.closedT = this.track.pitCap === 0 ? -10 : this.world.t;
        if (this.track.pitCap !== 0 && this.track.pits && this.track.pits.length) { try { sfx.play('pop'); } catch (e) { /* audio optional */ } }
      }
      if (this.running) this.director.record();
    }
    if (!this.destroyed) this._interpApply(simOn ? this.acc / STEP : 1);
    if (this.gateAnim >= 0 && this.gateAnim <= 1) this.gateAnim += (dt * this.speed) / GATE_OPEN_TIME;
    if (this._hitsOn || this._hitsBegin()) {
      try { HITS.frame(this.running && !this.doneEmitted); } catch (e) { this._hitsFail(e); }
    }
    this._updateFalls(sdt);
    this._updateTags(dt);
    this.juice.update(dt * this.timeScale * (this.speed > 1 ? 1.3 : 1));
    this._updateElim(dt * this.speed);
    if (this._focus) this._updateFocus(dt);
    if (this._beat && !this._beat.finished && this.world.state[this._beat.i] === RESPAWN) {
      // the leader touched red on its way to the line: drop the beat (the speed eases back) and let the next leader have it
      this._beat = null; this._beatUsed = false; warp(0);
    }
    if (this._beat) {
      const b = this._beat, mid = BEAT_DOWN + BEAT_HOLD * 0.5;
      // stay at the slowest point until the marble actually crosses (so the crossing is in slow-mo)
      if (!b.finished && b.t + dt > mid && b.wait < BEAT_WAIT_MAX) { b.wait += dt; b.t = mid; } else b.t += dt;
      if (this._beat.t >= BEAT_TOTAL || this._focus || this._elim || this.destroyed) { this._beat = null; warp(0); }
      else warp(this._beat.rm ? 0 : beatK(this._beat.t) * 0.9);
    } else if (!this._beatUsed && this.running && !this.doneEmitted && this.order.length === 0) this._beatLookAhead();
    this._updateCamera(dt);
    this.director.tick(dt);
    if (this.W && this.H) this._render();
  }

  _hitsBegin() {
    if (!HITS || this._hitsOn) return this._hitsOn;
    try { HITS.begin(this.n); this._hitsOn = true; } catch (e) { this._hitsFail(e); }
    return this._hitsOn;
  }

  _hitsFail(e) {
    console.warn('[race] hits.js failed, using bounce sfx', e);
    HITS = null; this._hitsOn = false;
  }

  _emit(e) {
    try { this.onEvent(e); } catch (err) { console.error('[race] onEvent error', err); }
  }

  _afterStep() {
    const w = this.world;
    const t = w.t;
    // events
    for (let e = 0; e < w.evCount; e++) {
      const i = w.evId[e];
      const info = this.infos[i];
      if (w.evType[e] === EV_FINISH) {
        if (!this.doneEmitted) {
          this.order.push(info.id);
          this.resolved++;
          const place = this.order.length;
          if (place === 1) this.juice.impact(w.x[i], this.track.finishY, 1.6, '#ffd23f');
          if (place <= 3 || t - this.lastFinishSfx > 0.12) { sfx.play('finish'); this.lastFinishSfx = t; }
          if (!(place === 1 && this._beatFinish(i))) this.director.onEvent(EVK_FINISH, i, place);
          this._emit({ type: 'finish', id: info.id, place });
        }
      } else if (w.evType[e] === EV_FALL) {
        this.vis[i] = 1; this.fallT[i] = 0;
        this.fx[i] = w.x[i]; this.fy[i] = w.y[i]; this.fvx[i] = w.vx[i]; this.fvy[i] = w.vy[i];
        sfx.play('fall');
        if (!this.doneEmitted) {
          this.fallen.push(info.id);
          this.resolved++;
          this.director.onEvent(EVK_FALL, i, 0);
          this._emit({ type: 'fall', id: info.id });
        }
      } else if (w.evType[e] === EV_RESPAWN) {
        // touched red: small red flash pop + zap, the marble hides until it reappears
        this.tagT[i] = -1;
        this._zapFx(w.x[i], w.y[i]);
        try { sfx.play('zap'); } catch (err) { /* audio optional */ }
      } else if (w.evType[e] === EV_RESPAWNED) {
        // teleported: no interpolation smear from the old spot, then blink + "RESPAWN!" tag
        this._pvX[i] = w.x[i]; this._pvY[i] = w.y[i]; this._pvR[i] = w.rot[i];
        this.tagT[i] = 0;
        if (!this.doneEmitted) this.director.onEvent(EVK_RESPAWN, i, 0);
      }
      if (this.destroyed) return;
    }
    w.evCount = 0;

    // impacts -> sparks + collision sounds (hits.js; else a throttled bounce). Silent while waiting on the gate.
    const n = this.n;
    if (!this.running) { for (let i = 0; i < n; i++) w.hit[i] = 0; return; }
    const hs = this._hitsOn ? HITS : null;
    const vl = this.viewLeft, ivw = this._invVisW;
    for (let i = 0; i < n; i++) {
      const h = w.hit[i];
      if (h <= 0) continue;
      w.hit[i] = 0;
      const kind = w.hitKind[i];
      const bumper = kind === HIT_BUMPER;
      const hy = w.hitY[i];
      const onScreen = hy > this.viewTop - 40 && hy < this.viewBottom + 40;
      if (hs) hs.hit(i, kind, h, (w.hitX[i] - vl) * ivw, onScreen, this.hl[i] === 1, kind === HIT_MARBLE ? w.hitOther[i] : -1, w.vx[i] * w.vx[i] + w.vy[i] * w.vy[i]);
      if ((h > 300 || bumper) && t - this.lastImpact[i] > 0.12 && onScreen) {
        this.lastImpact[i] = t;
        let s = h / 800; if (s < 0.25) s = 0.25; else if (s > 1.5) s = 1.5;
        const col = bumper && this.theme && this.theme.bumper ? this.theme.bumper : this.infos[i].color;
        this.juice.impact(w.hitX[i], hy, s, col);
        if (!hs && t - this.lastBounceSfx > (bumper ? 0.05 : 0.08) && (h > 380 || bumper)) {
          this.lastBounceSfx = t;
          sfx.play('bounce');
        }
      }
    }

    // race end
    if (!this.doneEmitted && this.running) {
      if (this.resolved >= n && this.doneAt < 0) this.doneAt = t + DONE_DELAY;
      if ((this.doneAt >= 0 && t >= this.doneAt) || t - this.startT >= TIMEOUT) this._done();
    }
  }

  _done() {
    const w = this.world;
    this.doneEmitted = true;
    const left = [];
    // still racing = ACTIVE, or waiting to respawn (ranked by its respawn point's progress)
    for (let i = 0; i < this.n; i++) if (w.state[i] === ACTIVE || w.state[i] === RESPAWN) left.push(i);
    const prog = (i) => (w.state[i] === RESPAWN ? w.respawnY(i) : w.y[i]);
    left.sort((a, b) => prog(b) - prog(a));
    const unfinished = left.map((i) => {
      w.freeze(i);   // a respawning marble is put at its respawn point
      this._pvX[i] = w.x[i]; this._pvY[i] = w.y[i]; this._pvR[i] = w.rot[i];
      this.tagT[i] = -1;
      return this.infos[i].id;
    });
    this._unfinished = unfinished;
    this._emit({ type: 'done', order: this.order.slice(), fallen: this.fallen.slice(), unfinished: unfinished.slice() });
  }

  _updateFalls(sdt) {
    if (sdt <= 0) return;
    for (let i = 0; i < this.n; i++) {
      if (this.vis[i] !== 1) continue;
      this.fallT[i] += sdt;
      const damp = Math.exp(-sdt * 4);
      this.fvx[i] *= damp;
      this.fvy[i] = this.fvy[i] * damp + 260 * sdt;
      this.fx[i] += this.fvx[i] * sdt;
      this.fy[i] += this.fvy[i] * sdt;
      if (this.fallT[i] >= FALL_TIME) {
        this.vis[i] = 2;
        this.juice.pop(this.fx[i], this.fy[i], this.infos[i].color);
        sfx.play('pop');
      }
    }
  }

  // ---------- red = respawn ----------
  /** Small red flash pop where a marble touched red (smaller than the elimination pop when juice allows). */
  _zapFx(x, y) {
    const j = this.juice;
    try {
      if (typeof j._flash === 'function' && typeof j._ring === 'function' && typeof j._glow === 'function') {
        j.impact(x, y, 0.95, ZAP_RED);                 // sparks + red chips + white flash
        j._flash(x, y, 70, 0.28, j._glow(ZAP_RED));     // red bloom
        j._ring(x, y, 8, 64, 0.32, 6, ZAP_RED);         // small red shockwave
        j._ring(x, y, 6, 40, 0.24, 4, '#ffffff', 0.04);
      } else j.pop(x, y, ZAP_RED);
    } catch (e) { try { j.pop(x, y, ZAP_RED); } catch (e2) { /* ignore */ } }
  }

  _updateTags(dt) {
    const tg = this.tagT;
    for (let i = 0; i < this.n; i++) {
      if (tg[i] < 0) continue;
      tg[i] += dt;
      if (tg[i] >= TAG_LIFE || this.world.state[i] !== ACTIVE) tg[i] = -1;
    }
  }

  /** The "RESPAWN!" pill (Lilita One, red with an ink outline), pre-rendered once per dpr. */
  _tagSprite() {
    const dpr = this.dpr || 1;
    if (this._tag && this._tag.dpr === dpr) return this._tag;
    if (typeof document === 'undefined') return null;
    const fs = Math.round(15 * dpr);
    const font = `${fs}px 'Lilita One', 'Arial Rounded MT Bold', system-ui, sans-serif`;
    try {   // Lilita One not in yet: draw with the fallback now, rebuild once it has loaded
      const fonts = document.fonts;
      if (fonts && fonts.check && !fonts.check(font) && !this._tagWait) {
        this._tagWait = true;
        fonts.load(font).then(() => { this._tag = null; }, () => {});
      }
    } catch (e) { /* ignore */ }
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    g.font = font;
    const tw = Math.ceil(g.measureText('RESPAWN!').width || fs * 5);
    const bw = Math.max(2, Math.round(2.5 * dpr)), padX = Math.round(fs * 0.55), sh = Math.round(3 * dpr);
    const h = Math.round(fs * 1.45), W = tw + padX * 2 + bw * 2, H = h + bw * 2 + sh;
    c.width = W; c.height = H;
    g.clearRect(0, 0, W, H);
    const rr = (x, y, w2, h2, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w2, y, x + w2, y + h2, r); g.arcTo(x + w2, y + h2, x, y + h2, r); g.arcTo(x, y + h2, x, y, r); g.arcTo(x, y, x + w2, y, r); g.closePath(); };
    const rad = h / 2;
    g.fillStyle = '#8a0d0d'; rr(bw, bw + sh, W - bw * 2, h, rad); g.fill();          // bevel
    g.fillStyle = ZAP_RED; rr(bw, bw, W - bw * 2, h, rad); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.28)'; rr(bw + h * 0.25, bw + h * 0.12, W - bw * 2 - h * 0.5, h * 0.3, h * 0.15); g.fill();
    g.lineWidth = bw; g.strokeStyle = GATE_INK; rr(bw, bw, W - bw * 2, h + sh, rad); g.stroke();
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const tx = W / 2, ty = bw + h / 2 + fs * 0.06;
    g.lineWidth = Math.max(3, fs * 0.22); g.strokeStyle = GATE_INK; g.strokeText('RESPAWN!', tx, ty);
    g.fillStyle = '#ffffff'; g.fillText('RESPAWN!', tx, ty);
    this._tag = { img: c, w: W, h: H, dpr };
    return this._tag;
  }

  _drawTags(ctx, S, ox, oy) {
    const tg = this.tagT, w = this.world;
    let any = false;
    for (let i = 0; i < this.n; i++) if (tg[i] >= 0) { any = true; break; }
    if (!any) return;
    const t = this._tagSprite();
    if (!t) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const dpr = this.dpr || 1, cw = this.canvas.width;
    for (let i = 0; i < this.n; i++) {
      const a = tg[i];
      if (a < 0 || w.state[i] !== ACTIVE) continue;
      const y = w.y[i];
      if (y < this.viewTop - 60 || y > this.viewBottom + 60) continue;
      const px = w.x[i] * S + ox, py = y * S + oy, pr = w.r[i] * S;
      const pin = clamp01(a / 0.18), pout = clamp01((TAG_LIFE - a) / 0.25);
      const sc = 0.6 + 0.4 * easeOutBack(pin);
      const tw = t.w * sc, th = t.h * sc;
      let lx = px - tw / 2;
      if (lx < 6 * dpr) lx = 6 * dpr; else if (lx + tw > cw - 6 * dpr) lx = cw - 6 * dpr - tw;
      const ly = py - pr - 8 * dpr - th - a * 14 * dpr;   // floats up a little
      ctx.globalAlpha = Math.min(pin * 2, pout);
      ctx.drawImage(t.img, lx, ly, tw, th);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- eliminations ----------
  _elimBegin() {
    const e = this._elim;
    const i = e.list[e.k];
    const w = this.world;
    const dist = Math.abs(w.y[i] - this.camY) + Math.abs(w.x[i] - this.camX);
    e.pan = Math.max(0.3, Math.min(0.95, 0.3 + dist / 1800)) * e.fast;
    e.phase = 0; e.t = 0;
  }

  _updateElim(dt) {
    const e = this._elim;
    if (!e) return;
    e.t += dt;
    const i = e.list[e.k];
    const w = this.world;
    if (e.phase === 0 && e.t >= e.pan) {
      const x = w.x[i], y = w.y[i];
      w.remove(i);
      this.vis[i] = 2;
      this.juice.pop(x, y, this.infos[i].color);
      sfx.play('pop');
      e.phase = 1; e.t = 0;
    } else if (e.phase === 1 && e.t >= 0.28 * e.fast) {
      e.k++;
      if (e.k >= e.list.length) {
        this._elim = null;
        e.resolve();
      } else this._elimBegin();
    }
  }

  // ---------- camera ----------
  _targetTimeScale() {
    if (this._focus) return this._focus.slowmo;
    if (!this.running || this.doneEmitted) return 1;
    return this._slowmo ? 0.4 : this._photo ? 0.6 : 1;
  }

  _updateCamera(dt) {
    if (!this.W) return;
    if (this._focus && !this._elim) {
      this._slowmo = false; this._photo = false;
      this._focusCamera(dt);
      this.director.snap();
    } else if (this._beat && !this._elim) {
      // the director keeps running its own camera underneath; the beat blends toward the marble by the curve
      const b = this._beat;
      this.camX = b.dirX; this.camY = b.dirY; this.zoom = b.dirZ;
      this.director.update(dt);
      b.dirX = this.camX; b.dirY = this.camY; b.dirZ = this.zoom;
      this._slowmo = false; this._photo = false;
      this._beatCamera(dt);
    } else if (this._elim) {
      // eliminate(): pan to each marble in turn, then it pops
      this._slowmo = false; this._photo = false;
      const w = this.world, i = this._elim.list[this._elim.k];
      const a = 1 - Math.exp(-dt * 5);
      this.zoom += (1.35 - this.zoom) * (1 - Math.exp(-dt * 2.5));
      this.camY += (w.y[i] - this.camY) * a;
      this.camX += (w.x[i] - this.camX) * a;
      this._clampCam();
      this.director.snap();
    } else {
      this.director.update(dt);   // race camera (see js/director.js)
    }
    this._updateView();
  }

  /** Visible world rect for the current camera (used by hits, the director and culling). */
  _updateView() {
    if (!this.W) return;
    const s = this.base * this.zoom;
    const visH = this.H / s, visW = this.W / s;
    this.viewTop = this.camY - visH / 2;
    this.viewBottom = this.camY + visH / 2;
    this.viewLeft = this.camX - visW / 2;
    this._invVisW = 1 / visW;
  }

  // ---------- 1st-place beat ----------
  /** Start the ramp on marble i. Returns false (and does nothing) when it would stack with another slow-mo. */
  _beatBegin(i) {
    if (!this.running || this.doneEmitted || this._focus || this._elim || this._beat || this._beatUsed) return false;
    if (this.n <= 2 || this._slowmo) return false;   // final two: their own slow-mo + the winner focus
    this._beatUsed = true;
    const b = this._beat = { i, t: 0, wait: 0, rm: prefersReduced(), big: false, finished: false, finT: 0, img: null, imgW: 0, imgH: 0, imgDpr: 0,
      dirX: this.camX, dirY: this.camY, dirZ: this.zoom };
    this._focusLabel(b);
    return true;
  }

  /** Each frame before anyone finishes: start the ramp when the leader is about to reach the line. */
  _beatLookAhead() {
    const w = this.world, fy = this.track.finishY;
    let best = -1, by = -1e9;
    for (let i = 0; i < this.n; i++) {
      if (w.state[i] !== ACTIVE || this.vis[i] !== 0) continue;
      if (w.y[i] > by) { by = w.y[i]; best = i; }
    }
    if (best < 0) return;
    // only once it's lined up with the finish chute (the funnel above it slows marbles a lot, so a plain
    // vy projection from higher up fires far too early)
    const ch = this.track.chute;
    const cx = ch && isFinite(ch.x0) && isFinite(ch.x1) ? (ch.x0 + ch.x1) / 2 : 500;
    const half = ch && isFinite(ch.x0) && isFinite(ch.x1) ? Math.abs(ch.x1 - ch.x0) / 2 + 10 : 130;
    if (Math.abs(w.x[best] - cx) > half) return;
    const vy = Math.max(60, w.vy[best]);
    if ((fy - by) / vy <= BEAT_LEAD) this._beatBegin(best);
  }

  /** The first marble crossed: pin the beat to it (retarget if another one got there first). */
  _beatFinish(i) {
    const b = this._beat;
    if (b) {
      if (b.i !== i) { b.i = i; b.img = null; this._focusLabel(b); }
      b.finished = true; b.finT = b.t;
      return true;
    }
    if (this._beatBegin(i)) { this._beat.finished = true; return true; }
    return false;
  }

  _beatCamera(dt) {
    const b = this._beat, w = this.world, i = b.i;
    const k = b.rm ? Math.min(0.5, beatK(b.t)) : beatK(b.t);
    const wp = Math.min(1, k * 1.5);                              // position locks on a bit faster than the zoom
    const tx = w.x[i], ty = Math.min(w.y[i], this.track.finishY + 60);
    const tz = Math.max(BEAT_ZOOM, b.dirZ);
    // camera = director's camera blended toward the marble by the curve (no compounding: same k -> same view)
    this.camX = b.dirX + (tx - b.dirX) * wp;
    this.camY = b.dirY + (ty - b.dirY) * wp;
    this.zoom = b.dirZ + (tz - b.dirZ) * k;
    this._clampCam();
  }

  _drawBeat(ctx, S, ox, oy) {
    const b = this._beat, w = this.world, i = b.i;
    const dpr = this.dpr, t = b.t;
    const px = w.x[i] * S + ox, py = w.y[i] * S + oy, pr = w.r[i] * S;
    const k = beatK(t);
    const out = t < BEAT_DOWN + BEAT_HOLD ? 1 : clamp01(1 - (t - BEAT_DOWN - BEAT_HOLD) / (BEAT_UP * 0.55));
    const ringIn = clamp01(k * 1.3);
    if (ringIn <= 0 || out <= 0) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = out * ringIn;
    // gold ring
    const ringR = pr * (1.5 + 0.1 * Math.sin(t * 7)) * (0.6 + 0.4 * ringIn);
    ctx.lineWidth = Math.max(3 * dpr, pr * 0.16) + 4 * dpr; ctx.strokeStyle = FOCUS_INK;
    ctx.beginPath(); ctx.arc(px, py, ringR, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = Math.max(3 * dpr, pr * 0.16); ctx.strokeStyle = FOCUS_GOLD;
    ctx.stroke();
    ctx.globalAlpha = out;
    if (!b.finished) { ctx.globalAlpha = 1; return; }
    // "1ST!" badge slams in the moment the marble crosses
    const pin = clamp01((t - b.finT) / 0.28);
    const pop = b.rm ? 1 : easeOutBack(pin);
    if (pin <= 0) { ctx.globalAlpha = 1; return; }
    const fs = Math.round(Math.max(34, Math.min(64, Math.min(this.W, this.H) * 0.075)) * dpr * (b.rm ? 1 : 0.6 + 0.4 * pop));
    ctx.font = `${fs}px 'Lilita One', 'Arial Rounded MT Bold', system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
    const tw = ctx.measureText('1ST!').width;
    const bw = tw + fs * 0.9, bh = fs * 1.22, br = bh / 2, bord = Math.max(3, fs * 0.09);
    const by = Math.max(8 * dpr, py - ringR - 14 * dpr - bh);
    const bx = Math.min(Math.max(8 * dpr, px - bw / 2), this.canvas.width - 8 * dpr - bw);
    const rr = (x, y, w2, h2) => { ctx.beginPath(); ctx.moveTo(x + br, y); ctx.arcTo(x + w2, y, x + w2, y + h2, br); ctx.arcTo(x + w2, y + h2, x, y + h2, br); ctx.arcTo(x, y + h2, x, y, br); ctx.arcTo(x, y, x + w2, y, br); ctx.closePath(); };
    ctx.fillStyle = '#c98a00'; rr(bx, by + bh * 0.12, bw, bh); ctx.fill();          // bevel
    ctx.fillStyle = FOCUS_GOLD; rr(bx, by, bw, bh); ctx.fill();
    ctx.lineWidth = bord; ctx.strokeStyle = FOCUS_INK; rr(bx, by, bw, bh + bh * 0.12); ctx.stroke();
    const txx = bx + bw / 2, tyy = by + bh * 0.5 + fs * 0.36;
    ctx.lineWidth = Math.max(4, fs * 0.17); ctx.strokeStyle = FOCUS_INK;
    ctx.strokeText('1ST!', txx, tyy);
    ctx.fillStyle = '#ffffff'; ctx.fillText('1ST!', txx, tyy);
    // flag + name label beside the marble (right, else left)
    if (b.img) {
      const lp = clamp01((t - b.finT - 0.08) / 0.3), sc = b.rm ? 1 : easeOutBack(lp);
      if (lp > 0) {
        const lw = b.imgW * sc, lh = b.imgH * sc, gap = 10 * dpr + pr * 0.4;
        let lx = px + ringR + gap;
        if (lx + lw > this.canvas.width - 8 * dpr) lx = px - ringR - gap - lw;
        ctx.globalAlpha = out * Math.min(1, lp * 2);
        ctx.drawImage(b.img, Math.round(lx), Math.round(py - lh / 2), Math.round(lw), Math.round(lh));
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---------- winner focus ----------
  _updateFocus(dt) {
    const f = this._focus;
    const t0 = f.t;
    f.t += dt;                                  // real time: neither slow-mo nor 2x stretch the hold
    if (f.big && t0 < f.ease && f.t >= f.ease) {
      try { if (typeof FX.confetti === 'function') FX.confetti(2400, 1.3); } catch (e) { /* optional */ }
    }
    if (f.resolve && f.t >= f.ease + f.hold) { const r = f.resolve; f.resolve = null; r(); }
    if (f.label && this.W && (!f.img || this.dpr !== f.imgDpr)) this._focusLabel(f);
  }

  _focusCamera(dt) {
    const f = this._focus, w = this.world, i = f.i;
    if (w.state[i] === RESPAWN) return;   // never chase a marble mid-respawn (hold the view)
    const tx = this.vis[i] === 1 ? this.fx[i] : w.x[i];
    const ty = this.vis[i] === 1 ? this.fy[i] : w.y[i];
    let tz = f.zoom;
    if (!f.rm && f.t > f.ease) tz *= 1 + (f.big ? 0.08 : 0.05) * clamp01((f.t - f.ease) / Math.max(0.6, f.hold)); // slow push-in
    const p = f.ease > 0 ? clamp01(f.t / f.ease) : 1;
    if (p < 1) {
      const e = easeInOut(p);
      this.camX = f.fromX + (tx - f.fromX) * e;
      this.camY = f.fromY + (ty - f.fromY) * e;
      this.zoom = f.fromZ + (tz - f.fromZ) * e;
    } else {
      const a = 1 - Math.exp(-dt * 12);
      this.camX += (tx - this.camX) * a;
      this.camY += (ty - this.camY) * a;
      this.zoom += (tz - this.zoom) * a;
    }
  }

  /** Pre-render the label (flag disc + outlined name) once; re-done when fonts arrive or the dpr changes. */
  _focusLabel(f) {
    if (typeof document === 'undefined' || !this.W) return;
    const info = this.infos[f.i];
    const dpr = this.dpr || 1;
    const base = Math.max(22, Math.min(40, Math.min(this.W, this.H) * 0.042)) * (f.big ? 1.3 : 1);
    const fs = Math.round(base * dpr);
    const font = `${fs}px 'Lilita One', 'Arial Rounded MT Bold', system-ui, sans-serif`;
    const c = f.img || document.createElement('canvas');
    const g = c.getContext('2d');
    const name = String(info.name || '').toUpperCase();
    g.font = font;
    const tw = Math.ceil(g.measureText(name).width);
    const sw = Math.max(3, Math.round(fs * 0.13));       // outline width (each side)
    const dd = Math.round(fs * 1.35), gap = Math.round(fs * 0.28), sh = Math.round(fs * 0.09);
    const W = sw * 2 + dd + gap + tw + sw * 2, H = Math.max(dd, Math.round(fs * 1.3)) + sw * 2 + sh;
    c.width = W; c.height = H;
    g.clearRect(0, 0, W, H);
    // flag (or emoji / colour) disc
    const cx = sw + dd / 2, cy = (H - sh) / 2, rr = dd / 2;
    g.fillStyle = 'rgba(29,43,83,0.45)';
    g.beginPath(); g.arc(cx, cy + sh, rr + sw * 0.5, 0, Math.PI * 2); g.fill();
    g.save();
    g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.clip();
    if (info.flag && FLAGS && typeof FLAGS.paintFlag === 'function') {
      try { FLAGS.paintFlag(g, info.flag, cx - rr, cy - rr, dd, dd); } catch (e) { g.fillStyle = info.color || '#fff'; g.fillRect(cx - rr, cy - rr, dd, dd); }
    } else {
      g.fillStyle = info.color || '#ffffff'; g.fillRect(cx - rr, cy - rr, dd, dd);
      if (info.label) {
        g.font = `${Math.round(dd * 0.62)}px 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', system-ui, sans-serif`;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(info.label, cx, cy + dd * 0.04);
      }
    }
    const gl = g.createRadialGradient(cx - rr * 0.35, cy - rr * 0.45, rr * 0.05, cx, cy, rr);
    gl.addColorStop(0, 'rgba(255,255,255,0.55)'); gl.addColorStop(0.35, 'rgba(255,255,255,0.06)');
    gl.addColorStop(0.8, 'rgba(0,0,0,0)'); gl.addColorStop(1, 'rgba(0,0,0,0.25)');
    g.fillStyle = gl; g.fillRect(cx - rr, cy - rr, dd, dd);
    g.restore();
    g.lineWidth = sw; g.strokeStyle = FOCUS_INK;
    g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.stroke();
    // name: drop shadow, thick ink outline, white (gold for the champion) fill
    g.font = font; g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.miterLimit = 2;
    const x = sw * 2 + dd + gap, y = cy + fs * 0.04;
    g.lineWidth = sw * 2; g.strokeStyle = FOCUS_INK; g.fillStyle = FOCUS_INK;
    g.strokeText(name, x, y + sh); g.fillText(name, x, y + sh);
    g.strokeText(name, x, y);
    g.fillStyle = f.big ? FOCUS_GOLD : '#ffffff';
    g.fillText(name, x, y);
    f.img = c; f.imgW = W; f.imgH = H; f.imgDpr = dpr;
    // Lilita One not in yet: draw now with the fallback, redo once it has loaded
    try {
      const fonts = document.fonts;
      if (fonts && fonts.check && !fonts.check(font) && !f.fontWait) {
        f.fontWait = true;
        fonts.load(font).then(() => { if ((this._focus === f || this._beat === f) && !this.destroyed) this._focusLabel(f); }, () => {});
      }
    } catch (e) { /* ignore */ }
  }

  _drawFocus(ctx, S, ox, oy) {
    const f = this._focus, w = this.world, i = f.i;
    const dpr = this.dpr, cw = this.canvas.width, ch = this.canvas.height;
    const fallen = this.vis[i] === 1;
    const x = fallen ? this.fx[i] : w.x[i], y = fallen ? this.fy[i] : w.y[i];
    const px = x * S + ox, py = y * S + oy, pr = w.r[i] * S;
    const t = f.t, ease = f.ease;
    const fade = easeInOut(clamp01(t / Math.max(0.15, ease)));
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // spotlight: dark everywhere except a soft hole around the marble (sprite + 4 solid rects, no allocations)
    const spot = spotSprite();
    const dark = (f.big ? 0.72 : 0.64) * fade;
    if (spot && dark > 0.004) {
      const half = Math.round(pr * 2.5 / SPOT_CLEAR * (1 + 1.4 * (1 - fade)));
      const sx = Math.round(px) - half, sy = Math.round(py) - half, sz = half * 2;
      ctx.globalAlpha = dark;
      ctx.drawImage(spot, sx, sy, sz, sz);
      ctx.fillStyle = SPOT_FILL;
      if (sy > 0) ctx.fillRect(0, 0, cw, sy);
      if (sy + sz < ch) ctx.fillRect(0, sy + sz, cw, ch - sy - sz);
      const y0 = sy < 0 ? 0 : sy, y1 = sy + sz > ch ? ch : sy + sz;
      if (y1 > y0) {
        if (sx > 0) ctx.fillRect(0, y0, sx, y1 - y0);
        if (sx + sz < cw) ctx.fillRect(sx + sz, y0, cw - sx - sz, y1 - y0);
      }
    }

    // pulsing glow ring (pops in as the camera arrives) + ripples
    const ap = clamp01((t - ease * 0.45) / 0.4);
    let ringR = pr * 1.6;
    if (ap > 0) {
      const pulse = f.rm ? 0 : Math.sin(t * 6.5);
      ringR = pr * (1.55 + 0.1 * pulse) * (0.55 + 0.45 * easeOutBack(ap));
      const lw = Math.max(3 * dpr, pr * 0.15);
      const a = Math.min(1, ap * 2.5);
      if (!f.rm) {
        for (let k = 0; k < 2; k++) {
          const ph = ((t + k * 0.55) % 1.1) / 1.1;
          ctx.globalAlpha = a * (1 - ph) * 0.75;
          ctx.lineWidth = lw * (1 - ph * 0.6);
          ctx.strokeStyle = FOCUS_GOLD;
          ctx.beginPath(); ctx.arc(px, py, ringR + pr * 1.5 * ph, 0, Math.PI * 2); ctx.stroke();
        }
      }
      ctx.globalAlpha = a * (0.35 + 0.15 * pulse);
      ctx.lineWidth = lw * 3.2; ctx.strokeStyle = FOCUS_GOLD;
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath(); ctx.arc(px, py, ringR, 0, Math.PI * 2); ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = a;
      ctx.lineWidth = lw + 4 * dpr; ctx.strokeStyle = FOCUS_INK;
      ctx.beginPath(); ctx.arc(px, py, ringR, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = lw; ctx.strokeStyle = FOCUS_GOLD;
      ctx.stroke();
      ctx.lineWidth = lw * 0.35; ctx.strokeStyle = '#fff8d0';
      ctx.beginPath(); ctx.arc(px, py, ringR - lw * 0.15, Math.PI * 1.1, Math.PI * 1.6); ctx.stroke();
    }

    // label beside the marble (right; else left; else above), popping in after the ring
    const lp = clamp01((t - ease * 0.7) / 0.38);
    if (f.label && f.img && lp > 0) {
      const sc = f.rm ? 1 : easeOutBack(lp);
      const lw = f.imgW * sc, lh = f.imgH * sc;
      const m = 10 * dpr, gap = 12 * dpr + pr * 0.25;
      let lx = px + ringR + gap, ly = py - lh / 2 + (f.rm ? 0 : Math.sin(t * 3) * 2.5 * dpr);
      if (lx + f.imgW > cw - m) {
        lx = px - ringR - gap - lw;
        if (lx < m) { lx = px - lw / 2; ly = py - ringR - gap - lh; if (lx < m) lx = m; if (lx + lw > cw - m) lx = cw - m - lw; }
      }
      if (ly < m) ly = m; else if (ly + lh > ch - m) ly = ch - m - lh;
      ctx.globalAlpha = Math.min(1, lp * 3);
      ctx.drawImage(f.img, lx, ly, lw, lh);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- render ----------
  _render() {
    const ctx = this.ctx, c = this.canvas, w = this.world;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    const S = this.base * this.zoom * this.dpr;
    const ox = this.dpr * this.W / 2 - this.camX * S, oy = this.dpr * this.H / 2 - this.camY * S;
    this._updateView();

    ctx.setTransform(S, 0, 0, S, ox, oy);
    try {
      drawTrack(ctx, this.track, this.theme, w.t - (1 - this._alpha) * STEP);
    } catch (err) {
      if (!this._trackErr) { this._trackErr = true; console.error('[race] drawTrack failed', err); }
    }
    ctx.setTransform(S, 0, 0, S, ox, oy);
    ctx.globalAlpha = 1;
    if (this.gate && this.gateAnim <= 1 && this.gate.y > this.viewTop - 80 && this.gate.y < this.viewBottom + 80) this._drawGate(ctx);

    const s = this._s;
    const top = this.viewTop - 60, bot = this.viewBottom + 60;
    const fi = this._focus ? this._focus.i : -1;   // the focused winner glows and draws on top
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.n; i++) {
        if ((this.hl[i] === 1 || i === fi ? 1 : 0) !== pass) continue;
        const v = this.vis[i];
        if (v === 2) continue;
        if (v === 1) {
          const p = Math.min(1, this.fallT[i] / FALL_TIME);
          s.x = this.fx[i]; s.y = this.fy[i]; s.vx = 0; s.vy = 0;
          s.scale = 1 - 0.7 * p; s.alpha = 1 - p * p;
        } else {
          const st = w.state[i];
          if (st === GONE || st === RESPAWN) continue;
          s.x = w.x[i]; s.y = w.y[i]; s.vx = w.vx[i]; s.vy = w.vy[i];
          s.scale = 1; s.alpha = 1;
          if (st === FROZEN) { s.vx = 0; s.vy = 0; }
          // just respawned: blink (alpha flicker) while invulnerable
          else if (st === ACTIVE && w.invuln[i] > 0 && ((w.invuln[i] * BLINK_HZ * 2) | 0) % 2 === 1) s.alpha = 0.28;
        }
        if (s.y < top || s.y > bot) continue;
        s.r = w.r[i]; s.rot = w.rot[i]; s.highlighted = pass === 1;
        this.juice.drawMarble(ctx, this.infos[i], s);
      }
    }
    ctx.globalAlpha = 1;
    this.juice.drawEffects(ctx);
    this._drawTags(ctx, S, ox, oy);
    if (this._focus) this._drawFocus(ctx, S, ox, oy);
    else if (this._beat) this._drawBeat(ctx, S, ox, oy);
    this.director.draw(ctx);
  }

  // ---------- start gate ----------
  _drawGate(ctx) {
    const g = this.gate;
    const top = g.y - SEG_RADIUS;           // collision surface: marbles rest here
    const p = this.gateAnim < 0 ? 0 : Math.min(1, this.gateAnim);
    // open: the bar splits in the middle and both halves swing down on hinges at the walls
    const mid = (g.x0 + g.x1) / 2;
    const a = p * p * 1.75;                  // ease-in, ~100 degrees
    const alpha = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(g.x0, top); ctx.rotate(a);
    this._gateHalf(ctx, 0, mid - g.x0 - 2, 0, 1);
    this._bolt(ctx, 12, GATE_BAR / 2);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(g.x1, top); ctx.rotate(-a);
    this._gateHalf(ctx, -(g.x1 - mid - 2), 0, 0, 1);
    this._bolt(ctx, -12, GATE_BAR / 2);
    ctx.restore();
  }

  /** One chunky striped bar from x0 to x1 whose top face is at y. */
  _gateHalf(ctx, x0, x1, y, k) {
    const h = GATE_BAR * k, rad = 7, w = x1 - x0;
    if (w <= 0) return;
    ctx.save();
    // soft drop shadow
    ctx.fillStyle = 'rgba(29,43,83,0.28)';
    this._rrect(ctx, x0 + 2, y + 5, w, h, rad); ctx.fill();
    // body: yellow with diagonal ink stripes
    this._rrect(ctx, x0, y, w, h, rad);
    ctx.fillStyle = GATE_YELLOW; ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = GATE_INK;
    ctx.beginPath();
    const sw = 22;
    for (let x = x0 - h; x < x1 + h; x += sw * 2) {
      ctx.moveTo(x, y + h); ctx.lineTo(x + h, y); ctx.lineTo(x + h + sw, y); ctx.lineTo(x + sw, y + h);
    }
    ctx.fill();
    // glossy top highlight + darker bottom lip
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(x0, y + 2, w, h * 0.2);
    ctx.fillStyle = 'rgba(29,43,83,0.25)';
    ctx.fillRect(x0, y + h * 0.78, w, h * 0.22);
    ctx.restore();
    ctx.lineWidth = 4; ctx.strokeStyle = GATE_INK; ctx.lineJoin = 'round';
    this._rrect(ctx, x0, y, w, h, rad); ctx.stroke();
    ctx.restore();
  }

  _bolt(ctx, x, y) {
    ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = GATE_INK; ctx.stroke();
  }

  _rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
