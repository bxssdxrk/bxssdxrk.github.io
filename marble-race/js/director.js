// Camera director for Race (owner: A; camera rework C3).
// Every frame it scores what is interesting (the leader near the finish, marbles about to fall into a pit,
// marbles about to finish, the last-place fight, the player's marbles, the pack), frames the top focus
// and, when it can, zooms out (never below a readable marble size) to also fit the other things.
// Look-ahead: anything within ~1.5 s of the finish line or of a pit (simple ballistic projection) is
// "urgent" and gets the camera BEFORE it happens (quick whip-pan, a cut only when it is very far away).
// Damping: hysteresis (a new focus must beat the current one by a margin), a minimum hold, and
// critically damped springs on position and zoom with velocity feed-forward (no lag, no jitter).
// Fallbacks drawn in screen space on the race canvas: a "FINISHED!" / "OUT!" toast and a short
// picture-in-picture instant replay (from a ring buffer of positions) for anything that still happened
// off-camera, and edge arrows to the leader (gold) and to the player's highlighted marbles.
// No per-frame allocations: typed arrays + a few lazily built sprite canvases.
import { ACTIVE, FINISHED, GONE, RESPAWN } from './physics.js';
import { drawTrack } from './tracks.js';
import { Juice } from './juice.js';
import { MARBLE_RADIUS, WORLD_WIDTH } from './config.js';

let FLAGS = null;
import('./flags.js').then((m) => { FLAGS = m; }).catch(() => { /* optional */ });

// ---- director tuning ----
const HORIZON = 1.5;          // real seconds of look-ahead (finish line / pits)
const PIT_URGENT = 1.0;       // pit predictions closer than this (real s) are urgent
const HOLD = 1.2;             // min seconds on a focus before a normal switch
const URGENT_HOLD = 0.5;      // min seconds on a live focus (pit / finish) before an urgent switch away
const URGENT_HOLD_CALM = 0.3; // ...on a calm one (pack, leader far from the finish, ...)
const LINGER = 0.35;          // a pit/finish prediction that evaporated: hold the view this long
const BEAT_MUL = 1.2, BEAT_ADD = 0.25;   // hysteresis: new score must beat cur * MUL + ADD
const URGENT_BEAT = 1.12;
const ST_POS = 0.5, ST_ZOOM = 0.8;       // spring smooth times (s)
const ST_POS_RM = 0.75, ST_ZOOM_RM = 1.1; // prefers-reduced-motion: gentler
const ST_WHIP = 0.16, ST_WHIP_Z = 0.3, WHIP_TIME = 0.5;
const CUT_SCREENS = 2.6, CUT_SCREENS_RM = 1.0;  // pan distance (in screen heights) above which we cut
const A_EFF = 420;            // projection: effective downward acceleration (rolling on slopes, not free fall)
const MIN_R_PX = 8;           // smallest on-screen marble radius (CSS px) when zooming out
const ZMIN_ABS = 0.5;
const PAD = 110;              // world units of room around a framed marble
const FIN_ABOVE = 520, FIN_BELOW = 170;   // finish framing: the chute above the line and the basin below
const SPOT_TIME = 0.55;       // linger on a finish/fall the camera just showed

const K_LEADER = 0, K_FINISH = 1, K_PIT = 2, K_LAST = 3, K_HL = 4, K_PACK = 5, K_SPOT = 6, K_ZONE = 7, K_RSP = 8, NK = 9;
export const EVK_FINISH = 1, EVK_FALL = 2, EVK_RESPAWN = 3;
// red = respawn: a marble that just reappeared is (mildly) interesting; the player's marble much more
const RSP_WIN = 1.3;          // real s a respawn stays a candidate
const RSP_BASE = 1.0, RSP_HL = 2.4, RSP_FRESH = 0.7;

// ---- history + replay ----
const HIST_HZ = 30, HN = 64;  // ~2.1 s of positions for every marble
const RP_BEFORE = 1.3, RP_AFTER = 0.3;   // sim seconds of replay around the event
const RP_PLAY = 1.75, RP_TAIL = 0.45, RP_IN = 0.22;  // real seconds: playback, hold+fade, pop in
const NRB = 2;                // replay snapshot buffers (one playing + one queued)
const NPEND = 4;
const PIP_WORLD = 360;        // world units across the PiP

// ---- toasts / arrows ----
const NTOAST = 4, TOAST_LIFE = 2.6, TOAST_IN = 0.28, TOAST_OUT = 0.3;
const MAX_ARROWS = 5;
const INK = '#1d2b53', GOLD = '#ffd23f', PINK = '#ff4f9a', RED = '#ff2a2a';
const DISPLAY = "'Lilita One', 'Arial Rounded MT Bold', ui-rounded, system-ui, sans-serif";
const UI = "'Nunito', ui-rounded, 'Arial Rounded MT Bold', system-ui, sans-serif";
const SKY = { day: ['#4fc3ff', '#bfe9ff'], night: ['#0d1238', '#34306e'], candy: ['#ff9fd2', '#ffe3f3'] };

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const easeOutBack = (p) => { const c = 1.7, q = p - 1; return 1 + (c + 1) * q * q * q + c * q * q; };
const prefersReduced = () => {
  try { return !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
};
const mkCanvas = (w, h) => {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
};

/** Do segments p1-p2 and p3-p4 cross? */
function segX(x1, y1, x2, y2, x3, y3, x4, y4) {
  const d1x = x2 - x1, d1y = y2 - y1, d2x = x4 - x3, d2y = y4 - y3;
  const den = d1x * d2y - d1y * d2x;
  if (den > -1e-9 && den < 1e-9) return false;
  const sx = x3 - x1, sy = y3 - y1;
  const a = (sx * d2y - sy * d2x) / den, b = (sx * d1y - sy * d1x) / den;
  return a >= 0 && a <= 1 && b >= 0 && b <= 1;
}
/** Squared distance from point p to segment a-b. */
function segD2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let u = l2 > 1e-9 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const ex = ax + dx * u - px, ey = ay + dy * u - py;
  return ex * ex + ey * ey;
}

export class Director {
  constructor(race) {
    this.race = race;
    const n = (this.n = race.n);
    this.rm = prefersReduced();
    this.clock = 0;
    this.lookAhead = true;         // dev switch (C3 harness): off = the old "stay on the pack" behaviour for testing fallbacks

    // per-marble scratch
    this.ord = new Int32Array(Math.max(1, n));      // racing marbles, furthest down first
    this.tfR = new Float32Array(Math.max(1, n));    // real seconds to the finish line (projection)
    this.tpR = new Float32Array(Math.max(1, n));    // real seconds to a pit (99 = none)
    this.pitOf = new Int16Array(Math.max(1, n));
    this.nr = 0; this.fin = 0; this.finN = 0;
    this.hlPick = -1;
    const np = (race.track.pits || []).length;
    this.zoneT = new Float32Array(Math.max(1, np));  // per pit: soonest real time a marble reaches its row
    this.zoneN = new Uint8Array(Math.max(1, np));    // ...and how many will within the horizon
    this.zoneI = new Int32Array(Math.max(1, np));    // ...and which marble gets there first

    // candidates
    this.cScore = new Float32Array(NK);
    this.cIdx = new Int32Array(NK);
    this.cur = -1; this.curIdx = -1; this.since = -1e9;
    this.spotX = 0; this.spotY = 0; this.spotUntil = -1; this.spotFin = false; this.spotH = 0;
    this.rspI = -1; this.rspT = -1e9; this.rspHl = false;   // latest respawn (marble, clock, highlighted?)

    // framing box + target view (for "is it already framed?")
    this.bx0 = 0; this.by0 = 0; this.bx1 = 0; this.by1 = 0; this.bpx = 0; this.bpy = 0;
    this.tvTop = 0; this.tvBot = 0; this.tvL = 0; this.tvR = 0;
    this.inPrev = 0; this.inNow = 0;   // bitmask of the extras framed last frame / this frame

    // springs
    this.vX = 0; this.vY = 0; this.vZ = 0;
    this.st = ST_POS; this.stz = ST_ZOOM; this.whipUntil = -1;
    this.lastTy = NaN; this.vT = 0; this._prevCamY = NaN;
    this._o = 0; // scratch out-velocity of _damp

    // screen layout (CSS px)
    this.insetTop = 66; this.sal = 0; this.sab = 0; this.sar = 0; this.zMin = 1;

    // ---- history ring ----
    this.ht = new Float64Array(HN);
    this.hx = new Float32Array(HN * n); this.hy = new Float32Array(HN * n);
    this.hr = new Float32Array(HN * n); this.hs = new Uint8Array(HN * n);
    this.hHead = -1; this.hCount = 0; this.hLast = -1e9;

    // ---- replay snapshot buffers ----
    this.rb = [];
    for (let b = 0; b < NRB; b++) {
      this.rb.push({ st: 0 /*0 free, 1 queued, 2 playing*/, ht: new Float64Array(HN), hx: new Float32Array(HN * n), hy: new Float32Array(HN * n),
        hr: new Float32Array(HN * n), hs: new Uint8Array(HN * n), head: 0, count: 0, i: 0, kind: 0, place: 0, tEv: 0, prio: 0, t: 0,
        fxDone: false, camX: 0, camY: 0, camSet: false, seq: 0 });
    }
    this.pend = [];
    for (let k = 0; k < NPEND; k++) this.pend.push({ on: false, i: 0, kind: 0, place: 0, tEv: 0, prio: 0 });
    this.playing = null;
    this.seq = 0;
    this.pip = null; this.pipG = null; this.pipW = 0; this.pipH = 0; this.pipDpr = 0; this.pipGrad = null;
    this.pipLabel = null;
    this.rjuice = null;           // separate Juice for the replay (own trails/particles)
    this.cjuice = null;           // Juice used only to paint marble chips
    this._s = { x: 0, y: 0, r: MARBLE_RADIUS, vx: 0, vy: 0, rot: 0, highlighted: false, alpha: 1, scale: 1 };

    // ---- toasts ----
    this.toasts = [];
    for (let k = 0; k < NTOAST; k++) this.toasts.push({ on: false, t: 0, img: null, w: 0, h: 0, seq: 0 });

    // ---- arrows ----
    this.arrowSpr = new Map();    // color -> canvas
    this.chipSpr = new Map();     // marble id -> canvas
    this.sprDpr = 0;
    this.placed = new Float32Array(MAX_ARROWS * 2);
    this.arrowCount = 0;

    this.stats = { rsp: 0, rspToast: 0, finOn: 0, finOff: 0, fallOn: 0, fallOff: 0, replays: 0, replayDrop: 0, whips: 0, cuts: 0, switches: 0, p1On: 0, p1Off: 0, travel: 0 };
  }

  destroy() {
    if (this.pip) { this.pip.width = 0; this.pip.height = 0; this.pip = null; this.pipG = null; }
    for (const t of this.toasts) if (t.img) { t.img.width = 0; t.img.height = 0; t.img = null; }
    try { if (this.rjuice) this.rjuice.clear(); } catch (e) { /* ignore */ }
    this.arrowSpr.clear(); this.chipSpr.clear();
  }

  // ---------- layout ----------
  resize() {
    const r = this.race;
    if (!r.W) return;
    // readable marbles: never zoom out past MIN_R_PX on screen
    this.zMin = Math.min(1, Math.max(ZMIN_ABS, MIN_R_PX / (MARBLE_RADIUS * r.base)));
    // the race HUD covers the top of a full-screen race canvas (not when the canvas starts lower)
    let top = 0;
    try { top = r.canvas.getBoundingClientRect ? r.canvas.getBoundingClientRect().top : 0; } catch (e) { top = 0; }
    this.insetTop = top < 40 ? 66 : 10;
    try {
      const cs = getComputedStyle(document.documentElement);
      this.sal = parseFloat(cs.getPropertyValue('--sal')) || 0;
      this.sab = parseFloat(cs.getPropertyValue('--sab')) || 0;
      this.sar = parseFloat(cs.getPropertyValue('--sar')) || 0;
    } catch (e) { /* no DOM */ }
  }

  /** Camera took a hard reset (init) or another controller drove it: restart the springs from rest. */
  snap() { this.vX = 0; this.vY = 0; this.vZ = 0; this.lastTy = NaN; this.vT = 0; }

  // ---------- per-frame scan ----------
  _scan() {
    const r = this.race, w = r.world, n = r.n, vis = r.vis, st = w.state, y = w.y, ord = this.ord;
    let m = 0, fin = 0;
    for (let i = 0; i < n; i++) {
      const s = st[i];
      if (s === FINISHED) { fin++; continue; }
      if (s !== ACTIVE || vis[i] !== 0) continue;
      const yi = y[i];
      let p = m++;
      while (p > 0 && y[ord[p - 1]] < yi) { ord[p] = ord[p - 1]; p--; }
      ord[p] = i;
    }
    this.nr = m; this.fin = fin;
  }

  /** Time-to-finish and time-to-pit for every racing marble (real seconds). */
  _project() {
    const r = this.race, w = r.world, tr = r.track, ord = this.ord, nr = this.nr;
    const rate = Math.max(0.2, (r.speed || 1) * (r.timeScale || 1));   // sim seconds per real second
    const Hs = Math.min(3.2, HORIZON * rate);                           // projection horizon (sim s)
    const fy = tr.finishY, pits = tr.pits || [], np = pits.length;
    const A = A_EFF, tw = tr.width || WORLD_WIDTH;
    for (let q = 0; q < np; q++) { this.zoneT[q] = 99; this.zoneN[q] = 0; }
    for (let k = 0; k < nr; k++) {
      const i = ord[k];
      const x = w.x[i], y = w.y[i], vx = w.vx[i], vy = w.vy[i];
      const d = fy - y;
      const tf = d <= 0 ? 0 : (-vy + Math.sqrt(vy * vy + 2 * A * d)) / A;
      this.tfR[i] = tf / rate;
      // pits: when does the projected path cross the pit's rows, and is x inside the pit then?
      // y(t) = y + vy t + A t²/2 (x linear), so it is exact for that model and cheap.
      let tp = 99, pk = -1;
      for (let q = 0; q < np; q++) {
        const p = pits[q];
        const pyB = p.y + p.h;
        if (y > pyB + 4) continue;                                    // already below this pit
        const tA = y >= p.y - 4 ? 0 : this._tY(y, vy, p.y - 4);
        if (tA > Hs) continue;
        // pit zone: this marble reaches the pit's row soon (wherever it is across): eliminations happen here
        const tz = tA / rate;
        if (tz < this.zoneT[q]) { this.zoneT[q] = tz; this.zoneI[q] = i; }
        if (this.zoneN[q] < 255) this.zoneN[q]++;
        if (tA >= tp) continue;
        const tB = Math.min(Hs, this._tY(y, vy, pyB + 4));
        let xa = x + vx * tA, xb = x + vx * tB;
        if (xa < 0) xa = 0; else if (xa > tw) xa = tw;
        if (xb < 0) xb = 0; else if (xb > tw) xb = tw;
        const lo = p.x - 4, hi = p.x + p.w + 4;
        if ((xa < lo && xb < lo) || (xa > hi && xb > hi)) continue;
        let t = tA;
        if (xa < lo || xa > hi) { const dx = xb - xa; t = tA + (tB - tA) * ((xa < lo ? lo : hi) - xa) / (dx || 1); }
        if (t < tp && !this._blocked(x, y, vx, vy, t)) { tp = t; pk = q; }
      }
      this.tpR[i] = tp >= 99 ? 99 : tp / rate;
      this.pitOf[i] = pk;
    }
  }

  /**
   * Is the projected path (two straight pieces of the parabola, to time t) blocked by a ramp/wall
   * segment or a peg? The surface the marble is rolling on right now does not count.
   */
  _blocked(x, y, vx, vy, t) {
    const w = this.race.world, S = w.seg, ns = w.nSeg | 0, P = w.peg, A = A_EFF;
    if (!S) return false;
    const th = t / 2;
    const x1 = x + vx * th, y1 = y + vy * th + 0.5 * A * th * th;
    const x2 = x + vx * t, y2 = y + vy * t + 0.5 * A * t * t;
    const yMin = y - 20, yMax = Math.max(y1, y2) + 20;
    const near = MARBLE_RADIUS + 7 + 8;     // radius + SEG_RADIUS + slack: the surface it rolls on
    for (let k = 0; k < ns; k++) {
      const o = k * 10;
      const ax = S[o], ay = S[o + 1], bx = S[o + 2], by = S[o + 3];
      if ((ay < yMin && by < yMin) || (ay > yMax && by > yMax)) continue;
      // skip what it is touching now
      const ux = S[o + 4], uy = S[o + 5], len = S[o + 6];
      let u = (x - ax) * ux + (y - ay) * uy; u = u < 0 ? 0 : u > len ? len : u;
      const ex = ax + ux * u - x, ey = ay + uy * u - y;
      if (ex * ex + ey * ey < near * near) continue;
      if (segX(x, y, x1, y1, ax, ay, bx, by) || segX(x1, y1, x2, y2, ax, ay, bx, by)) return true;
    }
    const np = P ? P.length / 4 : 0;
    for (let k = 0; k < np; k++) {
      const px = P[k * 4], py = P[k * 4 + 1], pr = P[k * 4 + 2] + MARBLE_RADIUS * 0.5;
      if (py + pr < yMin || py - pr > yMax) continue;
      const dx = px - x, dy = py - y;
      if (dx * dx + dy * dy < (pr + MARBLE_RADIUS) * (pr + MARBLE_RADIUS)) continue;   // touching it now
      if (segD2(px, py, x, y, x1, y1) < pr * pr || segD2(px, py, x1, y1, x2, y2) < pr * pr) return true;
    }
    return false;
  }

  /** Sim time until the projected y reaches Y (y(t) = y + vy t + A t²/2). */
  _tY(y, vy, Y) {
    const d = Y - y;
    if (d <= 0) return 0;
    return (-vy + Math.sqrt(vy * vy + 2 * A_EFF * d)) / A_EFF;
  }

  _isRacing(i) { const r = this.race; return i >= 0 && r.world.state[i] === ACTIVE && r.vis[i] === 0; }
  _hb(i) { return this.race.hl[i] === 1 ? 1.5 : 0; }

  /** Score of candidate kind k (marble i for FINISH / PIT); -1 when it does not apply. */
  _score(k, i) {
    const r = this.race, w = r.world, nr = this.nr, ord = this.ord;
    switch (k) {
      case K_LEADER: {
        if (nr === 0) return -1;
        const j = ord[0];
        // the race for 1st is the big one; after that, finishes are covered by K_FINISH
        return 1.0 + (this.fin === 0 ? 0.2 : 0) + (this.fin === 0 ? 5 : 2) * clamp01(1 - this.tfR[j] / 3) + this._hb(j);
      }
      case K_FINISH: {
        if (!this._isRacing(i)) return -1;
        const t = this.tfR[i];
        // + a bonus when a stream of marbles is about to finish (keeps the camera parked on the line)
        return t < HORIZON ? 2.2 + 2.3 * (1 - t / HORIZON) + Math.min(0.8, (this.finN - 1) * 0.12) + this._hb(i) : -1;
      }
      case K_PIT: {
        if (!this._isRacing(i)) return -1;
        const t = this.tpR[i];
        // far-off pit predictions are often wrong (bounces), so confidence grows quickly as it gets close
        if (t >= HORIZON) return -1;
        const u = 1 - t / HORIZON;
        return 2.6 + 3.6 * u * u + this._hb(i);
      }
      case K_LAST: {
        if (nr < 2) return -1;
        const k3 = Math.min(3, nr);
        const f = this.fin / (this.fin + nr);
        const spread = w.y[ord[nr - k3]] - w.y[ord[nr - 1]];
        let s = 0.9 + 2.4 * f + (spread < 160 ? 0.4 : 0);
        for (let q = nr - k3; q < nr; q++) if (r.hl[ord[q]] === 1) { s += 1.5; break; }
        return s;
      }
      case K_HL: return this.hlPick >= 0 ? (r.hlIdx >= 0 ? 1.5 : 1.2) : -1;
      case K_PACK: return nr >= 4 ? 1.1 + (this.fin === 0 ? 0.4 : 0) : -1;
      case K_SPOT: return this.clock < this.spotUntil ? 2.3 : -1;
      case K_RSP: {
        if (!this._isRacing(i)) return -1;
        const age = this.clock - this.rspT;
        if (age > RSP_WIN) return -1;
        return (r.hl[i] === 1 ? RSP_HL : RSP_BASE) + RSP_FRESH * (1 - age / RSP_WIN);
      }
      case K_ZONE: {
        if (i < 0) return -1;
        const t = this.zoneT[i];
        return t < HORIZON ? 1.7 + 1.3 * (1 - t / HORIZON) + Math.min(0.6, this.zoneN[i] * 0.12) : -1;
      }
    }
    return -1;
  }

  _candidates() {
    const r = this.race, w = r.world, nr = this.nr, ord = this.ord, cs = this.cScore, ci = this.cIdx;
    // soonest finisher (other than the leader) / soonest pit
    let fi = -1, ft = 99, pi = -1, pt = 99, fn = 0;
    for (let k = 0; k < nr; k++) {
      const i = ord[k];
      if (this.tfR[i] < HORIZON) fn++;
      if ((k > 0 || this.fin > 0) && this.tfR[i] < ft) { ft = this.tfR[i]; fi = i; }   // 1st place: the leader candidate
      if (this.tpR[i] < pt) { pt = this.tpR[i]; pi = i; }
    }
    // the player's marble: solo = that marble; teams = the highlighted marble nearest the camera
    let hp = -1;
    if (r.hlIdx >= 0) { if (this._isRacing(r.hlIdx)) hp = r.hlIdx; }
    else {
      let bd = 1e18;
      for (let k = 0; k < nr; k++) { const i = ord[k]; if (r.hl[i] !== 1) continue; const d = Math.abs(w.y[i] - r.camY); if (d < bd) { bd = d; hp = i; } }
    }
    this.hlPick = hp;
    this.finN = fn;
    ci[K_LEADER] = nr ? ord[0] : -1; ci[K_FINISH] = fi; ci[K_PIT] = pi; ci[K_LAST] = nr ? ord[nr - 1] : -1;
    ci[K_HL] = hp; ci[K_PACK] = nr ? ord[nr >> 1] : -1; ci[K_SPOT] = -1;
    let zq = -1, zt = 99;
    const np = (r.track.pits || []).length;
    for (let q = 0; q < np; q++) if (this.zoneT[q] < zt) { zt = this.zoneT[q]; zq = q; }
    ci[K_ZONE] = zq;
    ci[K_RSP] = this.clock - this.rspT <= RSP_WIN ? this.rspI : -1;
    for (let k = 0; k < NK; k++) cs[k] = this._score(k, ci[k]);
  }

  _urgent(k, i) {
    if (k === K_PIT) return this._isRacing(i) && this.tpR[i] < PIT_URGENT;
    if (k === K_FINISH) return this._isRacing(i) && this.tfR[i] < HORIZON;
    if (k === K_LEADER) return this.nr > 0 && this.tfR[this.ord[0]] < HORIZON;
    return false;
  }

  /** Real seconds until candidate (k, i)'s event (finish / pit). */
  _eventTime(k, i) {
    if (k === K_PIT) return this.tpR[i];
    if (k === K_LEADER) return this.nr ? this.tfR[this.ord[0]] : 99;
    return this.tfR[i];
  }

  /** Real seconds the camera needs to bring candidate (k, i) into frame (spring settle grows slowly with distance). */
  _reachTime(k, i) {
    const r = this.race;
    if (k === K_LEADER) i = this.ord[0];
    const y = k === K_FINISH || k === K_LEADER ? Math.max(r.world.y[i], r.track.finishY - FIN_ABOVE * 0.5) : r.world.y[i];
    const d = Math.abs(y - r.camY) / (r.H / (r.base * r.zoom));
    if (d < 0.35) return 0;
    return (this.rm ? 0.5 : 0.12) + 0.03 * Math.min(d, 6);
  }

  /** Is candidate (k, i)'s event already inside the current target framing? */
  _covered(k, i) {
    const r = this.race, w = r.world, tr = r.track;
    if (k === K_LEADER) i = this.ord[0];
    if (i < 0) return true;
    const m = 30;
    const x = w.x[i], y = w.y[i];
    if (y < this.tvTop + m || y > this.tvBot - m || x < this.tvL + m || x > this.tvR - m) return false;
    if (k === K_PIT) {
      const p = tr.pits[this.pitOf[i]];
      if (p) { const cy = p.y + p.h / 2; if (cy < this.tvTop + m || cy > this.tvBot - m) return false; }
    } else if (tr.finishY < this.tvTop + m || tr.finishY > this.tvBot - m) return false;
    return true;
  }

  // ---------- framing box ----------
  _box0() { this.bx0 = 1e9; this.by0 = 1e9; this.bx1 = -1e9; this.by1 = -1e9; this.bpx = NaN; }
  _pt(x, y) {
    if (this.bpx !== this.bpx) { this.bpx = x; this.bpy = y; }
    if (x < this.bx0) this.bx0 = x; if (x > this.bx1) this.bx1 = x;
    if (y < this.by0) this.by0 = y; if (y > this.by1) this.by1 = y;
  }
  _marble(i, lead) {
    const w = this.race.world, x = w.x[i], y = w.y[i];
    this._pt(x - 80, y - PAD);
    this._pt(x + 80, y + (lead ? PAD + 60 + clamp(w.vy[i], 0, 900) * 0.3 : PAD));
  }
  _addKind(k, i) {
    const r = this.race, w = r.world, tr = r.track, fy = tr.finishY, ord = this.ord, nr = this.nr;
    switch (k) {
      case K_LEADER: { const j = ord[0]; this._marble(j, true); if (this.tfR[j] < 3) this._pt(w.x[j], fy + 70); break; }
      case K_FINISH:   // parked on the finish area (steady while finishers stream in), plus the marble
        this._marble(i, false); this._pt(w.x[i], fy - FIN_ABOVE); this._pt(w.x[i], fy + FIN_BELOW); break;
      case K_PIT: {
        this._marble(i, false);
        const p = tr.pits[this.pitOf[i]];
        if (p) { this._pt(p.x + p.w / 2, p.y - 20); this._pt(p.x + p.w / 2, p.y + p.h + 40); }
        break;
      }
      case K_LAST: { const k3 = Math.min(3, nr); for (let q = nr - 1; q >= nr - k3; q--) this._marble(ord[q], false); break; }
      case K_HL: case K_RSP: this._marble(i, true); break;
      case K_PACK: {
        const a = ord[Math.floor(nr * 0.3)], b = ord[Math.min(nr - 1, Math.floor(nr * 0.7))];
        this._pt(w.x[b], w.y[b] - 60); this._pt(w.x[a], w.y[a] + 60); break;
      }
      case K_SPOT:
        if (this.spotH > 0) { this._pt(this.spotX, this.spotY - this.spotH / 2); this._pt(this.spotX, this.spotY + this.spotH / 2); }
        else if (this.spotFin) { this._pt(this.spotX, fy - FIN_ABOVE); this._pt(this.spotX, fy + FIN_BELOW); }
        else { this._pt(this.spotX - 80, this.spotY - 160); this._pt(this.spotX + 80, this.spotY + 140); }
        break;
      case K_ZONE: {   // the pit row (both pits of a pair) and some room above it where marbles come from
        const p0 = tr.pits[i];
        for (let q = 0; q < tr.pits.length; q++) {
          const p = tr.pits[q];
          if (Math.abs(p.y - p0.y) > 40) continue;
          this._pt(p.x, p.y - 260); this._pt(p.x + p.w, p.y + p.h + 50);
        }
        const j = this.zoneI[i];
        if (this._isRacing(j)) this._marble(j, false);   // the first marble on its way there
        break;
      }
    }
  }
  /**
   * Add (k, i) only if the box still fits the most zoomed-out view. Hysteresis: something that was
   * framed last frame stays until it clearly no longer fits (no flip-flopping at the limit).
   */
  _tryAdd(k, i, maxH) {
    if (this.cScore[k] < 0 && !(k === K_FINISH || k === K_PIT)) return;
    const x0 = this.bx0, y0 = this.by0, x1 = this.bx1, y1 = this.by1;
    this._addKind(k, i);
    const bit = 1 << k, was = (this.inPrev & bit) !== 0;
    if (this.by1 - this.by0 > maxH * (was ? 1.0 : 0.85)) { this.bx0 = x0; this.by0 = y0; this.bx1 = x1; this.by1 = y1; }
    else this.inNow |= bit;
  }

  // ---------- camera ----------
  /** Spring (critically damped, SmoothDamp-style). Velocity in/out through `vel` and this._o. */
  _damp(cur, target, vel, T, dt) {
    const om = 2 / T, x = om * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const ch = cur - target, tmp = (vel + om * ch) * dt;
    this._o = (vel - om * tmp) * e;
    return target + (ch + tmp) * e;
  }

  update(dt) {
    const r = this.race;
    this.clock += dt;
    r._slowmo = false; r._photo = false;
    if (!r.W) return;
    const w = r.world, tr = r.track, tw = tr.width || WORLD_WIDTH;
    const visH0 = r.H / r.base;
    this._scan();
    const nr = this.nr, ord = this.ord;
    let tx = tw / 2, ty = r.camY, tz = 1;
    let urgentSwitch = false, switched = false;

    if (!r.running) {
      // waiting on the gate: the pack (the clamp keeps the spawn at the top)
      if (nr) ty = w.y[ord[nr >> 1]];
      this.cur = -1;
    } else if (r.doneEmitted || nr === 0) {
      if (this.fin > 0 && tr.basin) ty = (tr.finishY + tr.basin.y1) / 2;
      this.cur = -1;
    } else {
      this._project();
      this._candidates();
      const cs = this.cScore, ci = this.cIdx;
      // best candidate
      let best = -1, bs = -1;
      for (let k = 0; k < NK; k++) {
        if (!this.lookAhead && (k === K_FINISH || k === K_PIT || k === K_ZONE)) continue;
        if (cs[k] > bs) { bs = cs[k]; best = k; }
      }
      if (!this.lookAhead && best === K_LEADER) { best = K_PACK; bs = cs[K_PACK]; if (bs < 0) { best = K_LEADER; bs = cs[K_LEADER]; } }
      const own = this.cur === K_FINISH || this.cur === K_PIT || this.cur === K_ZONE;   // focus bound to a marble / pit
      const curS = this.cur >= 0 ? this._score(this.cur, own ? this.curIdx : this.cIdx[this.cur]) : -1;
      const curLive = this.cur === K_PIT || this.cur === K_FINISH || (this.cur === K_LEADER && this._urgent(K_LEADER, -1));
      const held = this.clock - this.since;
      if (best >= 0 && !(best === this.cur && (ci[best] === this.curIdx || (best !== K_FINISH && best !== K_PIT && best !== K_ZONE)))) {
        const urgent = this.lookAhead && this._urgent(best, ci[best]);
        // look-ahead only pays off if the camera can get there before it happens (else: toast + replay)
        const reach = urgent && this._eventTime(best, ci[best]) >= this._reachTime(best, ci[best]);
        if (curS < 0) {
          if (!reach && own && this._isRacing(this.curIdx)) {
            // the prediction evaporated (no fall / no finish): hold the view briefly instead of whipping back
            this.cur = K_SPOT; this.curIdx = -1; this.spotX = r.camX; this.spotY = r.camY; this.spotFin = false;
            this.spotH = r.H / (r.base * r.zoom) * 0.9; this.spotUntil = this.clock + LINGER; this.since = this.clock;
          } else switched = true;
        } else if (reach && !this._covered(best, ci[best]) && held >= (curLive ? URGENT_HOLD : URGENT_HOLD_CALM) && bs > curS * URGENT_BEAT) { switched = true; urgentSwitch = true; }
        else if (held >= HOLD && bs > curS * BEAT_MUL + BEAT_ADD) switched = true;
        if (switched) {
          urgentSwitch = urgentSwitch || reach;
          this.cur = best; this.curIdx = ci[best]; this.since = this.clock; this.stats.switches++;
        }
      }
      if (this.cur < 0) { this.cur = K_PACK; this.curIdx = ci[K_PACK]; this.since = this.clock; }
      if (this.cur !== K_FINISH && this.cur !== K_PIT && this.cur !== K_ZONE) this.curIdx = ci[this.cur];

      // frame the focus, then add what else fits (urgent first, then the player, leader, pack)
      const maxH = (visH0 / this.zMin) * 0.94;
      this.inPrev = switched ? 0 : this.inNow; this.inNow = 0;
      this._box0();
      this._addKind(this.cur, this.curIdx);
      const fb0 = this.by0, fb1 = this.by1;   // the focus itself
      if (this.lookAhead) {
        if (this.cur !== K_PIT && ci[K_PIT] >= 0 && cs[K_PIT] >= 0) this._tryAdd(K_PIT, ci[K_PIT], maxH);
        if (this.cur !== K_FINISH && ci[K_FINISH] >= 0 && cs[K_FINISH] >= 0) this._tryAdd(K_FINISH, ci[K_FINISH], maxH);
        if (this.cur !== K_LEADER && this._urgent(K_LEADER, -1)) this._tryAdd(K_LEADER, -1, maxH);
        if (this.cur !== K_ZONE && ci[K_ZONE] >= 0 && cs[K_ZONE] >= 0) this._tryAdd(K_ZONE, ci[K_ZONE], maxH);
      }
      if (this.cur !== K_HL && ci[K_HL] >= 0) this._tryAdd(K_HL, ci[K_HL], maxH);
      if (this.cur !== K_RSP && ci[K_RSP] >= 0 && cs[K_RSP] >= 0 && r.hl[ci[K_RSP]] === 1) this._tryAdd(K_RSP, ci[K_RSP], maxH);
      if (this.cur !== K_LEADER && this.lookAhead) this._tryAdd(K_LEADER, -1, maxH);
      if (this.cur !== K_PACK && cs[K_PACK] >= 0) this._tryAdd(K_PACK, ci[K_PACK], maxH);
      let bh = this.by1 - this.by0;
      let cy = (this.by0 + this.by1) / 2;
      if (bh > maxH) {   // the focus alone is too tall (spread-out last-place fight): keep its primary point in view
        const lim = maxH / 2 - PAD;
        cy = clamp(cy, this.bpy - lim, this.bpy + lim);
        bh = maxH;
      }
      const topIn0 = this.insetTop / r.base;            // HUD strip at the top (world units at zoom 1)
      tz = clamp((visH0 - topIn0) / Math.max(1, bh), this.zMin, 1);
      ty = cy - this.insetTop / (r.base * tz) / 2; tx = (this.bx0 + this.bx1) / 2;
      // while the zoom catches up, keep the focus itself inside the CURRENT view
      const zc = Math.min(r.zoom, tz), half = r.H / (r.base * zc) / 2, topIn = this.insetTop / (r.base * zc);
      const lo = fb1 - half, hi = fb0 + half - topIn;
      ty = lo <= hi ? clamp(ty, lo, hi) : (fb0 + fb1) / 2 - topIn / 2;

      // dramatic moments (kept from the original camera): photo finish, last-place battle, final-two slow-mo
      const i1 = ord[0], i2 = nr > 1 ? ord[1] : -1, y1 = w.y[i1], y2 = i2 >= 0 ? w.y[i2] : -1e9, yLast = w.y[ord[nr - 1]];
      const nearFinish = tr.finishY - y1;
      if (nr >= 2 && (this.fin === 0 || nr <= 3) && nearFinish < 260 && nearFinish > -20 && y1 - y2 < 50) {
        r._photo = true;
        tz = 1.3; ty = (y1 + y2) / 2; tx = (w.x[i1] + w.x[i2]) / 2;
      } else if (nr <= 3 && (this.fin > 0 || r.n <= 3) && y1 - yLast < visH0 * 0.4) {
        let sx = 0, sy = 0;
        for (let k = 0; k < nr; k++) { sx += w.x[ord[k]]; sy += w.y[ord[k]]; }
        tz = 1.15; ty = sy / nr; tx = sx / nr;
      }
      if (nr === 2 && nearFinish < 450 && y1 - yLast < 400) {
        r._slowmo = true;
        if (tz < 1.22) { tz = 1.22; ty = (y1 + y2) / 2; tx = (w.x[i1] + w.x[i2]) / 2; }
      }
    }

    // velocity feed-forward (a spring chasing a moving target lags by v * T)
    const jump = this.lastTy !== this.lastTy || Math.abs(ty - this.lastTy) > 250 || switched;
    const raw = jump || dt <= 0 ? 0 : (ty - this.lastTy) / dt;
    this.lastTy = ty;
    if (jump) this.vT = 0;
    else this.vT += (clamp(raw, -1100, 1100) - this.vT) * (1 - Math.exp(-dt / 0.2));

    const stPos = this.rm ? ST_POS_RM : ST_POS, stZ = this.rm ? ST_ZOOM_RM : ST_ZOOM;
    const visHt = r.H / (r.base * tz);
    // look-ahead switch: whip-pan (or cut when far); reduced motion: gentle pan, or a cut instead of a long pan
    if (urgentSwitch && r.running) {
      const dist = Math.abs(ty - r.camY) / (r.H / (r.base * r.zoom));
      if (dist > (this.rm ? CUT_SCREENS_RM : CUT_SCREENS)) {
        this._clampTarget(tx, ty, tz);
        r.camX = this._tx; r.camY = this._ty; r.zoom = tz; this.vX = 0; this.vY = 0; this.vZ = 0;
        this.stats.cuts++;
      } else if (!this.rm) {
        this.whipUntil = this.clock + WHIP_TIME;
        if (dist > 0.3) this.stats.whips++;
      }
    }
    let T = stPos, Tz = stZ;
    if (this.clock < this.whipUntil) { T = ST_WHIP; Tz = ST_WHIP_Z; }
    else if (this.st < stPos) { T = this.st + (stPos - this.st) * (1 - Math.exp(-dt / 0.35)); }
    this.st = T;
    ty += clamp(this.vT * T, -visHt * 0.35, visHt * 0.35);
    this._clampTarget(tx, ty, tz);
    tx = this._tx; ty = this._ty;
    // remember the target view for "already framed?"
    const vh = visHt / 2, vw = r.W / (r.base * tz) / 2;
    this.tvTop = ty - vh + this.insetTop / (r.base * tz); this.tvBot = ty + vh; this.tvL = tx - vw; this.tvR = tx + vw;

    if (dt > 0) {
      r.camX = this._damp(r.camX, tx, this.vX, T, dt); this.vX = this._o;
      r.camY = this._damp(r.camY, ty, this.vY, T, dt); this.vY = this._o;
      const lz = this._damp(Math.log(r.zoom), Math.log(tz), this.vZ, tz < r.zoom ? Math.min(Tz, this.rm ? 0.6 : 0.35) : Tz, dt); this.vZ = this._o;
      r.zoom = Math.exp(lz);
    }
    const bx = r.camX, by = r.camY;
    r._clampCam();
    if (this._prevCamY === this._prevCamY) this.stats.travel += Math.abs(r.camY - this._prevCamY) / (r.H / (r.base * r.zoom));
    this._prevCamY = r.camY;
    if (r.camX !== bx) this.vX = 0;
    if (r.camY !== by) this.vY = 0;
  }

  _clampTarget(x, y, z) {
    const r = this.race, s = r.base * z, visW = r.W / s, visH = r.H / s, tw = r.track.width || WORLD_WIDTH;
    if (r.limBottom - r.limTop <= visH) y = (r.limTop + r.limBottom) / 2;
    else y = clamp(y, r.limTop + visH / 2, r.limBottom - visH / 2);
    if (visW >= tw) x = tw / 2; else x = clamp(x, visW / 2, tw - visW / 2);
    this._tx = x; this._ty = y;
  }

  // ---------- events ----------
  /** A marble finished (kind EVK_FINISH, place) or fell into a pit (EVK_FALL), called from the sim step. */
  onEvent(kind, i, place) {
    const r = this.race, w = r.world;
    if (kind === EVK_RESPAWN) { this._onRespawn(i); return; }
    if (!r.W) return;
    const x = w.x[i], y = kind === EVK_FINISH ? r.track.finishY : w.y[i];
    const z = r.base * r.zoom, R = MARBLE_RADIUS * 0.5;
    const visW = r.W / z;
    const on = x > r.viewLeft + R && x < r.viewLeft + visW - R && y > r.viewTop + this.insetTop / z && y < r.viewBottom - R;
    if (kind === EVK_FINISH) { if (on) this.stats.finOn++; else this.stats.finOff++; if (place === 1) { if (on) this.stats.p1On++; else this.stats.p1Off++; } }
    else if (on) this.stats.fallOn++; else this.stats.fallOff++;
    if (on) {
      // linger a moment on what we just showed (unless something urgent needs the camera)
      if ((this.cur === K_FINISH || this.cur === K_PIT || this.cur === K_LEADER) && this.curIdx === i) {
        this.cur = K_SPOT; this.curIdx = -1; this.spotX = x; this.spotY = y; this.spotFin = kind === EVK_FINISH; this.spotH = 0;
        this.spotUntil = this.clock + SPOT_TIME; this.since = this.clock;
      }
      return;
    }
    this._toast(kind, i, place);
    // replay: snapshot a moment after the event so it includes the crossing / the drop
    const prio = (kind === EVK_FINISH && place === 1 ? 5 : 0) + (r.hl[i] === 1 ? 4 : 0) + (kind === EVK_FALL ? 3 : place <= 3 ? 2 : 1);
    const pend = this.pend;
    let slot = null;
    for (let k = 0; k < NPEND; k++) if (!pend[k].on) { slot = pend[k]; break; }
    if (!slot) {   // all waiting: bump the least important one, or drop this one
      for (let k = 0; k < NPEND; k++) if (!slot || pend[k].prio < slot.prio) slot = pend[k];
      this.stats.replayDrop++;
      if (slot.prio >= prio) return;
    }
    slot.on = true; slot.i = i; slot.kind = kind; slot.place = place; slot.tEv = w.t; slot.prio = prio;
  }

  /**
   * Marble i just reappeared at its respawn point: a camera candidate for a moment (the player's marble
   * outranks the others'). Never a replay; the player's marble respawning off-screen gets a toast.
   */
  _onRespawn(i) {
    const r = this.race, w = r.world, hl = r.hl[i] === 1;
    this.stats.rsp++;
    if (hl || !this.rspHl || this.clock - this.rspT > RSP_WIN) { this.rspI = i; this.rspT = this.clock; this.rspHl = hl; }
    if (!hl || !r.W) return;
    const x = w.x[i], y = w.y[i];
    const z = r.base * r.zoom, R = MARBLE_RADIUS * 0.5, visW = r.W / z;
    const on = x > r.viewLeft + R && x < r.viewLeft + visW - R && y > r.viewTop + this.insetTop / z && y < r.viewBottom - R;
    if (!on) { this.stats.rspToast++; this._toast(EVK_RESPAWN, i, 0); }
  }

  // ---------- history ----------
  /** Sample every marble at ~30 Hz of SIM time (call after the sim steps). */
  record() {
    const r = this.race, w = r.world, n = this.n;
    if (!n || w.t - this.hLast < 1 / HIST_HZ - 1e-6) { this._pending(); return; }
    this.hLast = w.t;
    const h = this.hHead = (this.hHead + 1) % HN;
    if (this.hCount < HN) this.hCount++;
    this.ht[h] = w.t;
    const o = h * n, vis = r.vis, st = w.state, FT = 0.7;
    for (let i = 0; i < n; i++) {
      const v = vis[i];
      if (v === 1) {
        this.hx[o + i] = r.fx[i]; this.hy[o + i] = r.fy[i];
        this.hs[o + i] = 2 + Math.round(clamp01(r.fallT[i] / FT) * 253);
      } else {
        this.hx[o + i] = w.x[i]; this.hy[o + i] = w.y[i];
        this.hs[o + i] = v === 2 || st[i] === GONE || st[i] === RESPAWN ? 0 : 1;
      }
      this.hr[o + i] = w.rot[i];
    }
    this._pending();
  }

  _pending() {
    const t = this.race.world.t, pend = this.pend, rb = this.rb;
    for (let k = 0; k < NPEND; k++) {
      const p = pend[k];
      if (!p.on || t < p.tEv + RP_AFTER) continue;
      p.on = false;
      // a free buffer, else replace a queued one with lower priority
      let b = null;
      for (let q = 0; q < NRB; q++) if (rb[q].st === 0) { b = rb[q]; break; }
      if (!b) for (let q = 0; q < NRB; q++) { const x = rb[q]; if (x.st === 1 && x.prio < p.prio && (!b || x.prio < b.prio)) b = x; }
      if (!b) { this.stats.replayDrop++; continue; }
      if (b.st === 1) this.stats.replayDrop++;
      b.ht.set(this.ht); b.hx.set(this.hx); b.hy.set(this.hy); b.hr.set(this.hr); b.hs.set(this.hs);
      b.head = this.hHead; b.count = this.hCount;
      b.i = p.i; b.kind = p.kind; b.place = p.place; b.tEv = p.tEv; b.prio = p.prio; b.st = 1; b.t = 0; b.seq = ++this.seq;
    }
  }

  // ---------- overlay clocks ----------
  /** Advance toasts and the replay (real seconds). */
  tick(dt) {
    for (let k = 0; k < NTOAST; k++) { const t = this.toasts[k]; if (t.on) { t.t += dt; if (t.t >= TOAST_LIFE) t.on = false; } }
    const r = this.race;
    const hide = r._elim || r._focus;
    let p = this.playing;
    if (p) {
      p.t += hide ? dt * 4 : dt;
      if (p.t >= RP_PLAY + RP_TAIL) { p.st = 0; p = this.playing = null; }
    }
    if (!p && !hide) {
      let b = null;
      for (let q = 0; q < NRB; q++) { const x = this.rb[q]; if (x.st === 1 && (!b || x.prio > b.prio || (x.prio === b.prio && x.seq < b.seq))) b = x; }
      if (b) {
        b.st = 2; b.t = 0; b.fxDone = false; b.camSet = false; this.playing = p = b; this.stats.replays++;
        if (!this.rjuice) { try { this.rjuice = new Juice(); } catch (e) { this.rjuice = null; } }
        else this.rjuice.clear();
      }
    }
    if (p && this.rjuice) this.rjuice.update(dt * this._rpRate(p));
  }

  _rpRate(p) {
    const t1 = p.ht[p.head], t0 = p.ht[(p.head - p.count + 1 + HN) % HN];
    const a = Math.max(t0, p.tEv - RP_BEFORE), b = Math.min(t1, p.tEv + RP_AFTER);
    return Math.max(0.05, (b - a) / RP_PLAY);
  }

  // ---------- toasts ----------
  _toast(kind, i, place) {
    let t = null;
    for (let k = 0; k < NTOAST; k++) if (!this.toasts[k].on) { t = this.toasts[k]; break; }
    if (!t) for (let k = 0; k < NTOAST; k++) { const x = this.toasts[k]; if (!t || x.t > t.t) t = x; }   // recycle the oldest
    t.on = true; t.t = 0; t.seq = ++this.seq;
    this._toastImg(t, kind, i, place);
  }

  _toastImg(t, kind, i, place) {
    const r = this.race, info = r.infos[i], dpr = r.dpr || 1;
    const fs = Math.round(Math.max(17, Math.min(24, r.W * 0.028)) * dpr);    // headline size
    const ns = Math.round(fs * 0.72);
    const head = kind === EVK_FINISH ? 'FINISHED!' : kind === EVK_RESPAWN ? 'RESPAWN!' : 'OUT!';
    const tag = kind === EVK_FINISH ? '#' + place : '';
    const name = String(info.name || '').toUpperCase();
    const dd = Math.round(fs * 2.0), pad = Math.round(fs * 0.4), bw = Math.max(2, Math.round(3 * dpr));
    let c = t.img;
    if (!c) { c = t.img = mkCanvas(8, 8); if (!c) return; }
    const g = c.getContext('2d');
    g.font = `${fs}px ${DISPLAY}`;
    const hw = g.measureText(head + (tag ? ' ' + tag : '')).width;
    g.font = `900 ${ns}px ${UI}`;
    const nw = Math.min(g.measureText(name).width, fs * 9);
    const W = Math.ceil(pad + dd + pad + Math.max(hw, nw) + pad * 2 + bw * 2), H = Math.ceil(dd + pad * 1.2 + bw * 2);
    c.width = W; c.height = H;
    g.clearRect(0, 0, W, H);
    // pill
    const rad = H / 2;
    g.fillStyle = 'rgba(29,43,83,0.35)';
    this._rr(g, bw, bw + 3 * dpr, W - bw * 2, H - bw * 2 - 3 * dpr, rad - bw); g.fill();
    g.fillStyle = '#ffffff';
    this._rr(g, bw, bw, W - bw * 2, H - bw * 2 - 3 * dpr, rad - bw); g.fill();
    g.lineWidth = bw; g.strokeStyle = INK; g.stroke();
    // flag / marble chip
    const cx = bw + pad + dd / 2, cy = (H - 3 * dpr) / 2;
    this._paintChip(g, info, cx, cy, dd / 2 - bw, bw);
    // text
    const x = cx + dd / 2 + pad * 0.8;
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.font = `${fs}px ${DISPLAY}`;
    const hy = cy - ns * 0.48;
    g.lineWidth = Math.max(3, fs * 0.2); g.strokeStyle = INK;
    g.strokeText(head, x, hy);
    g.fillStyle = kind === EVK_FINISH ? GOLD : kind === EVK_RESPAWN ? RED : PINK;
    g.fillText(head, x, hy);
    if (tag) {
      const tx = x + g.measureText(head + ' ').width;
      g.strokeText(tag, tx, hy); g.fillStyle = '#ffffff'; g.fillText(tag, tx, hy);
    }
    g.font = `900 ${ns}px ${UI}`;
    g.fillStyle = INK;
    g.fillText(name, x, cy + fs * 0.55, nw);
    t.w = W / dpr; t.h = H / dpr;
  }

  _rr(g, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  /** Flag (paintFlag) or the marble sprite in a disc with an ink rim, centred at cx, cy (device px). */
  _paintChip(g, info, cx, cy, rr, bw) {
    g.save();
    g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.closePath();
    if (info.flag && FLAGS && typeof FLAGS.paintFlag === 'function') {
      g.save(); g.clip();
      try { FLAGS.paintFlag(g, info.flag, cx - rr, cy - rr, rr * 2, rr * 2); } catch (e) { g.fillStyle = info.color || '#fff'; g.fillRect(cx - rr, cy - rr, rr * 2, rr * 2); }
      const gl = g.createRadialGradient(cx - rr * 0.35, cy - rr * 0.45, rr * 0.05, cx, cy, rr);
      gl.addColorStop(0, 'rgba(255,255,255,0.5)'); gl.addColorStop(0.4, 'rgba(255,255,255,0.05)'); gl.addColorStop(1, 'rgba(0,0,0,0.22)');
      g.fillStyle = gl; g.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
      g.restore();
    } else {
      if (!this.cjuice) { try { this.cjuice = new Juice(); } catch (e) { this.cjuice = null; } }
      let ok = false;
      if (this.cjuice) {
        try {
          const s = this._s, k = rr / MARBLE_RADIUS;
          s.x = 0; s.y = 0; s.r = MARBLE_RADIUS; s.vx = 0; s.vy = 0; s.rot = 0; s.highlighted = false; s.alpha = 1; s.scale = 1;
          g.save(); g.translate(cx, cy); g.scale(k, k);
          this.cjuice.drawMarble(g, info, s);
          g.restore(); ok = true;
        } catch (e) { ok = false; }
      }
      if (!ok) { g.fillStyle = info.color || '#fff'; g.fill(); }
    }
    g.lineWidth = bw; g.strokeStyle = INK;
    g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.stroke();
    g.restore();
  }

  // ---------- drawing (screen space, after the world) ----------
  draw(ctx) {
    const r = this.race;
    if (!r.W) return;
    const dpr = r.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    const hidden = !!r._focus || !!r._beat;   // winner focus or the 1st-place beat own the moment
    if (!hidden && !r._elim && r.running && !r.doneEmitted) this._drawArrows(ctx);
    let pipTop = r.H - 14 - this.sab;
    if (!hidden && this.playing) pipTop = this._drawPip(ctx);
    if (!hidden) this._drawToasts(ctx, pipTop);
    ctx.globalAlpha = 1;
  }

  _drawToasts(ctx, bottom) {
    const r = this.race, ts = this.toasts;
    let y = bottom - 8, lastSeq = Infinity;
    // newest at the bottom (nearest the replay), older ones stack upward
    for (let pass = 0; pass < NTOAST; pass++) {
      let t = null;
      for (let k = 0; k < NTOAST; k++) { const x = ts[k]; if (x.on && x.img && x.seq < lastSeq && (!t || x.seq > t.seq)) t = x; }
      if (!t) break;
      lastSeq = t.seq;
      const pin = clamp01(t.t / TOAST_IN), pout = clamp01((TOAST_LIFE - t.t) / TOAST_OUT);
      const s = this.rm ? 1 : 0.6 + 0.4 * easeOutBack(pin);
      const a = Math.min(this.rm ? pin : 1, pout) * (r._elim ? 0.5 : 1);
      const w = t.w * s, h = t.h * s;
      const x = 12 + this.sal - (this.rm ? 0 : (1 - clamp01(pin * 1.3)) * 40);
      y -= h;
      ctx.globalAlpha = clamp01(a);
      ctx.drawImage(t.img, x, y, w, h);
      y -= 6;
    }
    ctx.globalAlpha = 1;
  }

  // ---------- replay PiP ----------
  _drawPip(ctx) {
    const r = this.race, p = this.playing, dpr = r.dpr, n = this.n;
    const pw = Math.round(clamp(Math.min(r.W, r.H) * 0.36, 150, 300)), ph = Math.round(pw * 1.1);
    const x0 = 12 + this.sal, y0 = r.H - ph - 14 - this.sab;
    // pop in / fade out
    const tin = clamp01(p.t / RP_IN), tout = clamp01((RP_PLAY + RP_TAIL - p.t) / 0.25);
    const sc = this.rm ? 1 : 0.7 + 0.3 * easeOutBack(tin);
    const alpha = Math.min(this.rm ? tin : 1, tout);
    if (alpha <= 0.01) return r.H - 14 - this.sab;
    if (!this._pipCanvas(pw, ph, dpr)) return y0;
    const g = this.pipG, cw = this.pip.width, ch = this.pip.height;

    // replay clock -> bracketing samples
    const t1 = p.ht[p.head], tOld = p.ht[(p.head - p.count + 1 + HN) % HN];
    const ta = Math.max(tOld, p.tEv - RP_BEFORE), tb = Math.min(t1, p.tEv + RP_AFTER);
    const tp = ta + (tb - ta) * clamp01(p.t / RP_PLAY);
    let s0 = p.head, s1 = p.head, f = 0;
    for (let k = 0; k < p.count - 1; k++) {
      const a = (p.head - k - 1 + HN) % HN, b = (p.head - k + HN) % HN;
      if (p.ht[a] <= tp) { s0 = a; s1 = b; const d = p.ht[b] - p.ht[a]; f = d > 1e-6 ? clamp01((tp - p.ht[a]) / d) : 0; break; }
    }
    const o0 = s0 * n, o1 = s1 * n, fi = p.i;
    // camera: on the replayed marble (holds its last spot once it has popped)
    if (p.hs[o0 + fi] !== 0) {
      const fx = p.hx[o0 + fi] + (p.hx[o1 + fi] - p.hx[o0 + fi]) * f;
      const fy = p.hy[o0 + fi] + (p.hy[o1 + fi] - p.hy[o0 + fi]) * f;
      if (!p.camSet) { p.camX = fx; p.camY = fy; p.camSet = true; }
      else { p.camX += (fx - p.camX) * 0.5; p.camY += (fy - p.camY) * 0.5; }
      if (!p.fxDone && this.rjuice) {
        if (p.kind === EVK_FINISH && fy > r.track.finishY) { p.fxDone = true; try { this.rjuice.impact(fx, r.track.finishY, 1.6, GOLD); } catch (e) { /* ignore */ } }
      }
    } else if (!p.fxDone && p.kind === EVK_FALL && this.rjuice) {
      p.fxDone = true;
      try { this.rjuice.pop(p.camX, p.camY, r.infos[fi].color); } catch (e) { /* ignore */ }
    }
    const tw = r.track.width || WORLD_WIDTH;
    const S = cw / PIP_WORLD;
    const vw = PIP_WORLD / 2, vh = ch / S / 2;
    const camX = clamp(p.camX, vw - 60, tw - vw + 60), camY = p.camY + vh * 0.15;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = this.pipGrad; g.fillRect(0, 0, cw, ch);
    g.setTransform(S, 0, 0, S, cw / 2 - camX * S, ch / 2 - camY * S);
    try { drawTrack(g, r.track, r.theme, tp); } catch (e) { /* drawn by the main view's error path */ }
    g.setTransform(S, 0, 0, S, cw / 2 - camX * S, ch / 2 - camY * S);
    const s = this._s, L = camX - vw - 40, R = camX + vw + 40, T = camY - vh - 40, B = camY + vh + 40;
    if (this.rjuice) {
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < n; i++) {
          if ((i === fi ? 1 : 0) !== pass) continue;
          const h0 = p.hs[o0 + i];
          if (h0 === 0) continue;
          const x = p.hx[o0 + i] + (p.hx[o1 + i] - p.hx[o0 + i]) * f;
          const y = p.hy[o0 + i] + (p.hy[o1 + i] - p.hy[o0 + i]) * f;
          if (x < L || x > R || y < T || y > B) continue;
          const dt = p.ht[s1] - p.ht[s0];
          s.x = x; s.y = y; s.r = MARBLE_RADIUS;
          s.vx = dt > 1e-6 ? (p.hx[o1 + i] - p.hx[o0 + i]) / dt : 0; s.vy = dt > 1e-6 ? (p.hy[o1 + i] - p.hy[o0 + i]) / dt : 0;
          s.rot = p.hr[o0 + i] + (p.hr[o1 + i] - p.hr[o0 + i]) * f;
          s.highlighted = r.hl[i] === 1;
          if (h0 >= 2) { const q = (h0 - 2) / 253; s.scale = 1 - 0.7 * q; s.alpha = 1 - q * q; s.vx = 0; s.vy = 0; } else { s.scale = 1; s.alpha = 1; }
          try { this.rjuice.drawMarble(g, r.infos[i], s); } catch (e) { /* ignore */ }
          if (i === fi && h0 === 1) {   // white ring on the replayed marble
            g.globalAlpha = 0.9; g.lineWidth = 3; g.strokeStyle = '#ffffff';
            g.beginPath(); g.arc(x, y, MARBLE_RADIUS * 1.55, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1;
          }
        }
      }
      g.globalAlpha = 1;
      try { this.rjuice.drawEffects(g); } catch (e) { /* ignore */ }
    }

    // composite: rounded inset with an outline + REPLAY label
    const w = pw * sc, h = ph * sc, x = x0, y = y0 + (ph - h);
    const rad = 16 * sc;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(29,43,83,0.35)';
    this._rr(ctx, x, y + 5, w, h, rad); ctx.fill();
    ctx.save();
    this._rr(ctx, x, y, w, h, rad); ctx.clip();
    ctx.drawImage(this.pip, x, y, w, h);
    ctx.restore();
    ctx.lineWidth = 4; ctx.strokeStyle = INK; this._rr(ctx, x, y, w, h, rad); ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; this._rr(ctx, x + 3, y + 3, w - 6, h - 6, rad - 3); ctx.stroke();
    const lab = this._pipLabelImg(dpr);
    if (lab) {
      const lw = lab.width / dpr * sc, lh = lab.height / dpr * sc;
      ctx.drawImage(lab, x + 8 * sc, y + 8 * sc, lw, lh);
      // blinking rec dot
      const on = this.rm || ((p.t * 2) % 1) < 0.6;
      if (on) { ctx.fillStyle = '#ff3b3b'; ctx.beginPath(); ctx.arc(x + 8 * sc + lh * 0.5, y + 8 * sc + lh / 2, lh * 0.2, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    return y;
  }

  _pipCanvas(pw, ph, dpr) {
    const cw = Math.round(pw * dpr), ch = Math.round(ph * dpr);
    if (!this.pip) { this.pip = mkCanvas(cw, ch); if (!this.pip) return false; this.pipG = this.pip.getContext('2d'); this.pipGrad = null; }
    if (this.pip.width !== cw || this.pip.height !== ch) { this.pip.width = cw; this.pip.height = ch; this.pipGrad = null; }
    if (!this.pipGrad) {
      const mood = (this.race.theme && this.race.theme.skyMood) || 'day';
      const c = SKY[mood] || SKY.day;
      const gr = this.pipG.createLinearGradient(0, 0, 0, ch);
      gr.addColorStop(0, c[0]); gr.addColorStop(1, c[1]);
      this.pipGrad = gr;
    }
    return true;
  }

  _pipLabelImg(dpr) {
    if (this.pipLabel && this.pipLabelDpr === dpr) return this.pipLabel;
    const fs = Math.round(15 * dpr), pad = Math.round(7 * dpr), dot = Math.round(fs * 0.9);
    const c = this.pipLabel || mkCanvas(8, 8);
    if (!c) return null;
    const g = c.getContext('2d');
    g.font = `${fs}px ${DISPLAY}`;
    const tw = Math.ceil(g.measureText('REPLAY').width);
    const W = pad + dot + Math.round(pad * 0.5) + tw + pad, H = Math.round(fs * 1.55);
    c.width = W; c.height = H;
    g.fillStyle = INK; this._rr(g, 0, 0, W, H, H / 2); g.fill();
    g.font = `${fs}px ${DISPLAY}`; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillStyle = '#ffffff'; g.fillText('REPLAY', pad + dot + Math.round(pad * 0.5), H / 2 + fs * 0.05);
    this.pipLabel = c; this.pipLabelDpr = dpr;
    return c;
  }

  // ---------- off-screen arrows ----------
  _drawArrows(ctx) {
    const r = this.race, w = r.world, n = r.n;
    if (r.dpr !== this.sprDpr) { this.arrowSpr.clear(); this.chipSpr.clear(); this.sprDpr = r.dpr; }
    const z = r.base * r.zoom, cx = r.W / 2, cy = r.H / 2;
    const top = this.insetTop + 6, bot = r.H - 10 - this.sab, left = 10 + this.sal, right = r.W - 10 - this.sar;
    let np = 0;
    this.arrowCount = 0;
    // leader first (gold), then the player's marbles in their colour
    const lead = this.nr > 0 ? this.ord[0] : -1;
    for (let pass = 0; pass < 2 && np < MAX_ARROWS; pass++) {
      for (let i = 0; i < n && np < MAX_ARROWS; i++) {
        if (pass === 0 ? i !== lead : (r.hl[i] !== 1 || i === lead)) continue;
        if (w.state[i] !== ACTIVE || r.vis[i] !== 0) continue;
        const sx = (w.x[i] - r.camX) * z + cx, sy = (w.y[i] - r.camY) * z + cy;
        const rad = MARBLE_RADIUS * z;
        if (sx > left - rad && sx < right + rad && sy > top - rad && sy < bot + rad) continue;   // visible
        // where the ray from the centre leaves the inset rect
        const m = 30;
        const dx = sx - cx, dy = sy - cy;
        let k = 1e9;
        if (dx > 0) k = Math.min(k, (right - m - cx) / dx); else if (dx < 0) k = Math.min(k, (left + m - cx) / dx);
        if (dy > 0) k = Math.min(k, (bot - m - cy) / dy); else if (dy < 0) k = Math.min(k, (top + m - cy) / dy);
        const ax = cx + dx * k, ay = cy + dy * k;
        let clash = false;
        for (let q = 0; q < np; q++) { const ex = this.placed[q * 2] - ax, ey = this.placed[q * 2 + 1] - ay; if (ex * ex + ey * ey < 44 * 44) { clash = true; break; } }
        if (clash) continue;
        this.placed[np * 2] = ax; this.placed[np * 2 + 1] = ay; np++;
        const ang = Math.atan2(dy, dx);
        const bob = this.rm ? 0 : Math.sin(this.clock * 6 + i) * 3;
        const isLead = pass === 0;
        const col = isLead ? GOLD : (r.infos[i].color || '#ffffff');
        const arrow = this._arrowSprite(col);
        const chip = this._chipSprite(r.infos[i], isLead);
        const ux = Math.cos(ang), uy = Math.sin(ang);
        if (arrow) {
          const aw = arrow.width / r.dpr, ah = arrow.height / r.dpr;
          ctx.save();
          ctx.translate(ax + ux * (20 + bob), ay + uy * (20 + bob));
          ctx.rotate(ang);
          ctx.drawImage(arrow, -aw / 2, -ah / 2, aw, ah);
          ctx.restore();
        }
        if (chip) {
          const s = chip.width / r.dpr;
          ctx.drawImage(chip, ax - ux * 8 + ux * bob - s / 2, ay - uy * 8 + uy * bob - s / 2, s, s);
        }
      }
    }
    this.arrowCount = np;
  }

  _arrowSprite(col) {
    let c = this.arrowSpr.get(col);
    if (c !== undefined) return c;
    const d = this.sprDpr || 1, S = Math.round(34 * d);
    c = mkCanvas(S, S);
    if (c) {
      const g = c.getContext('2d');
      g.translate(S / 2, S / 2);
      const a = S * 0.34;
      g.beginPath(); g.moveTo(a, 0); g.lineTo(-a * 0.7, -a * 0.85); g.lineTo(-a * 0.35, 0); g.lineTo(-a * 0.7, a * 0.85); g.closePath();
      g.lineJoin = "round"; g.lineWidth = 4 * d; g.strokeStyle = INK; g.stroke();
      g.fillStyle = col; g.fill();
    }
    this.arrowSpr.set(col, c);
    return c;
  }

  _chipSprite(info, gold) {
    const key = gold ? -1 - info.id : info.id;
    let c = this.chipSpr.get(key);
    if (c !== undefined) return c;
    const d = this.sprDpr || 1, S = Math.round(38 * d);
    c = mkCanvas(S, S);
    if (c) {
      const g = c.getContext('2d');
      const bw = Math.max(2, Math.round((gold ? 3 : 2.5) * d));
      this._paintChip(g, info, S / 2, S / 2, S / 2 - bw, bw);
      if (gold) { g.lineWidth = bw; g.strokeStyle = GOLD; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - bw * 1.6, 0, Math.PI * 2); g.stroke(); }
    }
    this.chipSpr.set(key, c);
    return c;
  }
}
