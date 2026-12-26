// Hand-rolled 2D marble physics (owner: A).
// Circles vs circles, capsule segments, static pegs/bumpers, rotating spinner bars.
// Fixed timestep with substeps, spatial hashes for statics and marbles, speed clamp +
// centre-line crossing guard so marbles never tunnel through walls.
// Red = respawn (CONTRACT): danger segments/spinners + zones send a marble to RESPAWN, then back at its last
// checkpoint (or the spawn area) with a short invulnerability (see dev/RP-respawn.test.mjs).
// Pure module: no DOM, runs in node too (see dev/A-physics.test.mjs).

import { SEG_RADIUS, SPINNER_RADIUS, MARBLE_RADIUS } from './config.js';

// Marble states
export const ACTIVE = 0;    // racing
export const FINISHED = 1;  // crossed the finish line, still physical (piles up in the basin)
export const GONE = 2;      // removed from the simulation (fell into a pit, popped)
export const FROZEN = 3;    // race over but never finished: drawn, not simulated
export const RESPAWN = 4;   // touched red: out of the sim (no collisions, not drawn) until it reappears at its respawn point

// Event types written into world.evType
export const EV_FINISH = 1;
export const EV_FALL = 2;
export const EV_RESPAWN = 3;    // touched red (segment/spinner with danger: true, or centre in a track.zones rect)
export const EV_RESPAWNED = 4;  // placed back at its respawn point (last checkpoint passed, else the spawn area)

// Red = respawn (CONTRACT.md "Red = respawn")
export const RESPAWN_DELAY = 0.6; // sim s between touching red and reappearing
export const INVULN_TIME = 1.2;   // sim s of ignoring red after reappearing
export const RESPAWN_CAP = 5;     // respawns per marble per race; after that it ignores red
export const CP_DROP = 30;        // respawned marbles are dropped at checkpoint.y + CP_DROP (where TR keeps xs clear)

// Hit kinds written into world.hitKind (the other body of the strongest impact this step)
export const HIT_STATIC = 1;   // ramp / funnel segment
export const HIT_BUMPER = 2;
export const HIT_MARBLE = 3;   // world.hitOther[i] = the other marble's index
export const HIT_SPINNER = 4;
export const HIT_WALL = 5;     // wall segment (and the start gate)
export const HIT_PEG = 6;      // plain peg

export const STEP = 1 / 120;      // fixed step (s)
const SUBSTEPS = 2;               // => 240 Hz integration
const GRAVITY = 1150;             // units / s^2
const MAX_SPEED = 1300;           // units / s  (1300/240 = 5.4 units per substep << SEG_RADIUS + r)
const AIR_DRAG = 0.12;            // per second
const SETTLE_DRAG = 2.2;          // per second, for finished marbles in the basin
const E_WALL = 0.38;
const E_PEG = 0.5;
const E_BUMPER = 0.85;
const BUMPER_KICK = 420;
const E_SPINNER = 0.45;
const E_MARBLE = 0.55;
const MU = 0.05;                  // Coulomb friction vs statics
const REST_SPEED = 45;            // below this normal speed: no bounce (stable rolling)
const STATIC_CELL = 80;
const STUCK_DIST = 26;
const STUCK_TIME = 1.4;
const GATE_DRAG = 7;              // per second, extra damping while marbles wait on the start gate

export class World {
  /**
   * @param {object} track  Track per CONTRACT.md
   * @param {number} capacity  max marbles
   * @param {number} seed
   */
  constructor(track, capacity = 48, seed = 12345) {
    this.track = track;
    this.t = 0;
    this.n = 0;
    this.cap = capacity;
    this._seed = (seed >>> 0) || 1;

    const F = Float64Array;
    this.x = new F(capacity); this.y = new F(capacity);
    this.vx = new F(capacity); this.vy = new F(capacity);
    this.px = new F(capacity); this.py = new F(capacity);
    this.rot = new F(capacity);
    this.r = new F(capacity);
    this.state = new Uint8Array(capacity);
    this.hit = new Float32Array(capacity);       // strongest normal impact speed this step
    this.hitX = new Float32Array(capacity);
    this.hitY = new Float32Array(capacity);
    this.hitKind = new Uint8Array(capacity);
    this.hitOther = new Int16Array(capacity);    // HIT_MARBLE: index of the other marble
    this.anchorX = new F(capacity); this.anchorY = new F(capacity);
    this.anchorT = new F(capacity);
    this.nudges = new Uint8Array(capacity);
    this.ghostUntil = new F(capacity);
    this.nudgeCount = 0;                          // stats
    // red = respawn
    this.invuln = new Float32Array(capacity);    // sim s left of ignoring red (> 0 right after a respawn)
    this.respawnAt = new F(capacity);            // RESPAWN state: sim time it reappears
    this.respawns = new Uint8Array(capacity);    // respawns this race (RESPAWN_CAP)
    this.cp = new Int16Array(capacity).fill(-1); // index into this.cps of the last checkpoint line crossed (-1 none)
    this.dHit = new Uint8Array(capacity);        // touched a danger segment/spinner this step
    this.respawnCount = 0;                       // stats
    // start gate: a horizontal capsule under the spawn area; marbles settle on it until openGate()
    this.gateOn = false;
    this.hold = false;            // true: time (spinners) advances but marbles are not simulated
    this.gateY = 0; this.gateX0 = 0; this.gateX1 = 0;
    this.gateSeg = new Float64Array(10);
    this.rescueCount = 0;

    this.evType = new Uint8Array(capacity * 2 + 4);
    this.evId = new Int32Array(capacity * 2 + 4);
    this.evCount = 0;
    // pits "fill up": after track.pitCap falls this race the holes close (marbles drop through safely)
    this.fallCount = 0;
    this.pitsClosed = track.pitCap === 0; // 0 = holes closed this race (e.g. the 1v1 finale)

    this._buildStatics(track);
    this._buildMarbleGrid(track);
    // checkpoints sorted by y (cp[i] indexes this list); zones = red rects
    this.cps = (Array.isArray(track.checkpoints) ? track.checkpoints : []).filter((c) => c && isFinite(c.y)).slice().sort((a, b) => a.y - b.y);
    this.zones = Array.isArray(track.zones) ? track.zones : [];
    this.hasRed = this.zones.length > 0 || this.segDangerN > 0 || this.spDangerN > 0;
  }

  rand() {
    // xorshift32
    let s = this._seed;
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    this._seed = s >>> 0;
    return this._seed / 4294967296;
  }

  addMarble(x, y, r = MARBLE_RADIUS) {
    const i = this.n++;
    this.x[i] = x; this.y[i] = y; this.px[i] = x; this.py[i] = y;
    this.vx[i] = 0; this.vy[i] = 0; this.rot[i] = this.rand() * Math.PI * 2;
    this.r[i] = r; this.state[i] = ACTIVE;
    this.anchorX[i] = x; this.anchorY[i] = y; this.anchorT[i] = 0;
    this.ghostUntil[i] = -1;
    this.invuln[i] = 0; this.respawns[i] = 0; this.cp[i] = -1; this.dHit[i] = 0;
    return i;
  }

  /** Close the start gate: a horizontal bar (capsule, half-thickness SEG_RADIUS) at y from x0 to x1. */
  setGate(y, x0, x1) {
    const G = this.gateSeg;
    G[0] = x0; G[1] = y; G[2] = x1; G[3] = y;
    G[4] = 1; G[5] = 0; G[6] = x1 - x0; G[7] = 0; G[8] = 1; G[9] = 1;
    this.gateY = y; this.gateX0 = x0; this.gateX1 = x1;
    this.gateOn = true;
  }

  /** Remove the start gate collision (instantly) and restart the stuck timers. */
  openGate() {
    this.hold = false;
    if (!this.gateOn) return;
    this.gateOn = false;
    for (let i = 0; i < this.n; i++) { this.anchorX[i] = this.x[i]; this.anchorY[i] = this.y[i]; this.anchorT[i] = this.t; this.nudges[i] = 0; }
  }

  remove(i) { this.state[i] = GONE; }
  /** Race over: an ACTIVE marble stops; one waiting to respawn is put at its respawn point first. */
  freeze(i) {
    if (this.state[i] === RESPAWN) { this._placeRespawn(i); this.state[i] = FROZEN; }
    else if (this.state[i] === ACTIVE) this.state[i] = FROZEN;
  }

  // ---------- red = respawn ----------
  /** y the marble reappears at (its progress while in RESPAWN): last checkpoint's drop line, else the spawn area. */
  respawnY(i) {
    const k = this.cp[i];
    if (k >= 0 && k < this.cps.length) return this.cps[k].y + CP_DROP;
    const sp = this.track.spawn;
    return sp ? sp.y1 - this.r[i] * 2 : 0;
  }

  /** Distance from (px, py) to the nearest other live marble (squared). */
  _nearest2(i, px, py) {
    const { x, y, state, n } = this;
    let best = 1e18;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const st = state[j];
      if (st === GONE || st === RESPAWN) continue;
      const dx = x[j] - px, dy = y[j] - py, d2 = dx * dx + dy * dy;
      if (d2 < best) best = d2;
    }
    return best;
  }

  /**
   * Put marble i at its respawn point (zero velocity). Spots: the last checkpoint's xs (in order), else
   * spread across the spawn rect (centre first). The first spot with no marble within 2 radii wins,
   * else the least crowded one. No allocations.
   */
  _placeRespawn(i) {
    const ri = this.r[i], clear2 = (ri * 2 + 2) * (ri * 2 + 2);
    const k = this.cp[i];
    const cp = k >= 0 && k < this.cps.length ? this.cps[k] : null;
    const xs = cp && Array.isArray(cp.xs) && cp.xs.length ? cp.xs : null;
    let bx = 0, by = 0, bd = -1;
    if (xs) {
      const yy = cp.y + CP_DROP;
      // start the search at a different spot each respawn (and per marble) so a marble doesn't fall the
      // exact same path back onto the same red piece over and over
      const s0 = (this.respawns[i] + i) % xs.length;
      for (let qq = 0; qq < xs.length; qq++) {
        const q = (s0 + qq) % xs.length;
        const xx = +xs[q];
        if (!(xx === xx)) continue;
        const d2 = this._nearest2(i, xx, yy);
        if (d2 > bd) { bd = d2; bx = xx; by = yy; }
        if (d2 >= clear2) break;
      }
    }
    if (bd < 0) {
      const sp = this.track.spawn || { x0: 100, x1: 900, y0: 30, y1: 250 };
      const yy = sp.y1 - ri * 2;
      const lo = sp.x0 + ri + 4, hi = sp.x1 - ri - 4, mid = (lo + hi) / 2;
      const SPOTS = 9, step = (hi - lo) / (SPOTS - 1);
      const s0 = (this.respawns[i] + i) % SPOTS;
      for (let qq = 0; qq < SPOTS; qq++) {   // centre, then alternating outward (rotated per respawn)
        const q = (s0 + qq) % SPOTS;
        const off = ((q + 1) >> 1) * (q & 1 ? -1 : 1);
        const xx = mid + off * step;
        const d2 = this._nearest2(i, xx, yy);
        if (d2 > bd) { bd = d2; bx = xx; by = yy; }
        if (d2 >= clear2) break;
      }
    }
    bx += (this.rand() - 0.5) * 16;          // small jitter: never the exact same fall twice
    this.x[i] = bx; this.y[i] = by; this.px[i] = bx; this.py[i] = by;
    this.vx[i] = 0; this.vy[i] = 0;
    this.anchorX[i] = bx; this.anchorY[i] = by; this.anchorT[i] = this.t; this.nudges[i] = 0;
    this.ghostUntil[i] = -1;
    this.dHit[i] = 0;
  }

  // ---------- static geometry ----------
  _buildStatics(track) {
    const segs = track.segments || [];
    const ns = segs.length;
    // per segment: ax ay bx by ux uy len nx ny isWall
    const S = this.seg = new Float64Array(ns * 10);
    for (let i = 0; i < ns; i++) {
      const s = segs[i];
      const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
      const len = Math.hypot(dx, dy);
      const ux = len > 1e-9 ? dx / len : 1, uy = len > 1e-9 ? dy / len : 0;
      const o = i * 10;
      S[o] = s.x1; S[o + 1] = s.y1; S[o + 2] = s.x2; S[o + 3] = s.y2;
      S[o + 4] = ux; S[o + 5] = uy; S[o + 6] = len;
      S[o + 7] = -uy; S[o + 8] = ux;
      S[o + 9] = s.kind === 'wall' ? 1 : 0;
    }
    this.nSeg = ns;
    // red pieces: per-segment / per-spinner danger flags (contacts mark dHit)
    const SD = this.segDanger = new Uint8Array(Math.max(1, ns));
    let nd = 0;
    for (let i = 0; i < ns; i++) if (segs[i].danger === true) { SD[i] = 1; nd++; }
    this.segDangerN = nd;
    this.pegs = track.pegs || [];
    this.spinners = track.spinners || [];
    const SPD = this.spDanger = new Uint8Array(Math.max(1, this.spinners.length));
    let nsd = 0;
    for (let k = 0; k < this.spinners.length; k++) if (this.spinners[k].danger === true) { SPD[k] = 1; nsd++; }
    this.spDangerN = nsd;
    const np = this.pegs.length;
    const P = this.peg = new Float64Array(np * 4);
    for (let i = 0; i < np; i++) {
      const p = this.pegs[i];
      P[i * 4] = p.x; P[i * 4 + 1] = p.y; P[i * 4 + 2] = p.r; P[i * 4 + 3] = p.kind === 'bumper' ? 1 : 0;
    }

    // static grid (CSR). Items are inflated by the max reach, so one cell lookup per marble suffices.
    const W = track.width || 1000;
    const H = track.height || 4000;
    const pad = 400;
    this.sOffY = pad;
    this.sCols = Math.ceil((W + 2 * pad) / STATIC_CELL);
    this.sOffX = pad;
    this.sRows = Math.ceil((H + 2 * pad) / STATIC_CELL);
    const nCells = this.sCols * this.sRows;
    const counts = new Int32Array(nCells + 1);
    const reach = MARBLE_RADIUS * 1.6 + 12;
    const visit = (minX, minY, maxX, maxY, fn) => {
      const c0 = Math.max(0, Math.floor((minX + this.sOffX) / STATIC_CELL));
      const c1 = Math.min(this.sCols - 1, Math.floor((maxX + this.sOffX) / STATIC_CELL));
      const r0 = Math.max(0, Math.floor((minY + this.sOffY) / STATIC_CELL));
      const r1 = Math.min(this.sRows - 1, Math.floor((maxY + this.sOffY) / STATIC_CELL));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * this.sCols + c);
    };
    const each = (fn) => {
      for (let i = 0; i < ns; i++) {
        const o = i * 10, R = SEG_RADIUS + reach;
        const ax = S[o], ay = S[o + 1], bx = S[o + 2], by = S[o + 3];
        // walk the segment in small steps so long diagonals don't fill their whole AABB
        const len = S[o + 6];
        const steps = Math.max(1, Math.ceil(len / (STATIC_CELL * 0.5)));
        let last = -1;
        const seen = new Set();
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
          visit(x - R - STATIC_CELL * 0.5, y - R - STATIC_CELL * 0.5, x + R + STATIC_CELL * 0.5, y + R + STATIC_CELL * 0.5, (c) => {
            if (c !== last && !seen.has(c)) { seen.add(c); fn(c, i); }
            last = c;
          });
        }
      }
      for (let j = 0; j < np; j++) {
        const R = P[j * 4 + 2] + reach;
        const x = P[j * 4], y = P[j * 4 + 1];
        visit(x - R, y - R, x + R, y + R, (c) => fn(c, -(j + 1)));
      }
    };
    each((c) => { counts[c + 1]++; });
    for (let c = 0; c < nCells; c++) counts[c + 1] += counts[c];
    const items = new Int32Array(counts[nCells]);
    const fill = counts.slice(0, nCells);
    each((c, item) => { items[fill[c]++] = item; });
    this.sStart = counts;
    this.sItems = items;
  }

  _buildMarbleGrid(track) {
    const cell = MARBLE_RADIUS * 2 + 4;
    this.mCell = cell;
    this.mOffY = 600;
    this.mCols = Math.ceil((track.width || 1000) / cell) + 2;
    this.mRows = Math.ceil(((track.height || 4000) + this.mOffY + 400) / cell) + 2;
    this.mHead = new Int32Array(this.mCols * this.mRows).fill(-1);
    this.mNext = new Int32Array(this.cap);
    this.mCellOf = new Int32Array(this.cap);
    this.mUsed = new Int32Array(this.cap);
    this.mUsedN = 0;
  }

  _cellOf(x, y) {
    let c = Math.floor(x / this.mCell) + 1;
    let r = Math.floor((y + this.mOffY) / this.mCell) + 1;
    if (c < 0) c = 0; else if (c >= this.mCols) c = this.mCols - 1;
    if (r < 0) r = 0; else if (r >= this.mRows) r = this.mRows - 1;
    return r * this.mCols + c;
  }

  // ---------- stepping ----------
  /** Advance one fixed STEP. Events (finish/fall) are appended to evType/evId; caller resets evCount. */
  step() {
    const h = STEP / SUBSTEPS;
    for (let s = 0; s < SUBSTEPS; s++) this._substep(h);
    this._afterStep();
  }

  _substep(h) {
    this.t += h;
    if (this.hold) return;
    const n = this.n;
    const { x, y, vx, vy, px, py, state, rot, r } = this;
    const air = 1 - (this.gateOn ? GATE_DRAG : AIR_DRAG) * h, settle = 1 - SETTLE_DRAG * h;
    const max2 = MAX_SPEED * MAX_SPEED;
    for (let i = 0; i < n; i++) {
      const st = state[i];
      if (st > FINISHED) continue;            // GONE / FROZEN / RESPAWN: out of the sim
      px[i] = x[i]; py[i] = y[i];
      vy[i] += GRAVITY * h;
      const d = st === FINISHED ? settle : air;
      vx[i] *= d; vy[i] *= d;
      const v2 = vx[i] * vx[i] + vy[i] * vy[i];
      if (v2 > max2) { const k = MAX_SPEED / Math.sqrt(v2); vx[i] *= k; vy[i] *= k; }
      x[i] += vx[i] * h; y[i] += vy[i] * h;
      rot[i] += (vx[i] / r[i]) * h;
    }
    this._marbleCollisions();
    for (let i = 0; i < n; i++) {
      const st = state[i];
      if (st > FINISHED) continue;
      this._spinnerCollisions(i);
      this._staticCollisions(i);
      if (this.gateOn) this._segment(i, 0, r[i], this.gateSeg);
      this._bounds(i);
    }
  }

  _marbleCollisions() {
    const { x, y, vx, vy, state, r, mHead, mNext, mCellOf, mUsed, mCols } = this;
    const n = this.n;
    // clear touched cells
    for (let k = 0; k < this.mUsedN; k++) mHead[mUsed[k]] = -1;
    this.mUsedN = 0;
    for (let i = 0; i < n; i++) {
      const st = state[i];
      if (st > FINISHED) { mCellOf[i] = -1; continue; }
      const c = this._cellOf(x[i], y[i]);
      mCellOf[i] = c;
      if (mHead[c] === -1) mUsed[this.mUsedN++] = c;
      mNext[i] = mHead[c];
      mHead[c] = i;
    }
    for (let i = 0; i < n; i++) {
      const c = mCellOf[i];
      if (c < 0) continue;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const cc = c + dr * mCols + dc;
          if (cc < 0 || cc >= mHead.length) continue;
          for (let j = mHead[cc]; j !== -1; j = mNext[j]) {
            if (j <= i) continue;
            const dx = x[j] - x[i], dy = y[j] - y[i];
            const R = r[i] + r[j];
            const d2 = dx * dx + dy * dy;
            if (d2 >= R * R) continue;
            let d = Math.sqrt(d2), nx, ny;
            if (d < 1e-6) { nx = this.rand() < 0.5 ? -1 : 1; ny = 0; d = 0; }
            else { nx = dx / d; ny = dy / d; }
            let push = (R - d) * 0.5;
            if (push > 5) push = 5;
            x[i] -= nx * push; y[i] -= ny * push;
            x[j] += nx * push; y[j] += ny * push;
            const vn = (vx[j] - vx[i]) * nx + (vy[j] - vy[i]) * ny;
            if (vn < 0) {
              const e = -vn > REST_SPEED ? E_MARBLE : 0;
              const imp = -(1 + e) * vn * 0.5;
              vx[i] -= imp * nx; vy[i] -= imp * ny;
              vx[j] += imp * nx; vy[j] += imp * ny;
              const sp = -vn;
              if (sp > this.hit[i]) { this.hit[i] = sp; this.hitX[i] = x[i] + nx * r[i]; this.hitY[i] = y[i] + ny * r[i]; this.hitKind[i] = HIT_MARBLE; this.hitOther[i] = j; }
              if (sp > this.hit[j]) { this.hit[j] = sp; this.hitX[j] = x[i] + nx * r[i]; this.hitY[j] = y[i] + ny * r[i]; this.hitKind[j] = HIT_MARBLE; this.hitOther[j] = i; }
            }
          }
        }
      }
    }
  }

  // Resolve velocity of marble i against a surface with normal (nx,ny) moving at (svx,svy).
  _resolve(i, nx, ny, svx, svy, e, mu, cx, cy, kind) {
    const vx = this.vx, vy = this.vy;
    let rvx = vx[i] - svx, rvy = vy[i] - svy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return 0;
    const sp = -vn;
    const ee = sp > REST_SPEED ? e : 0;
    const jn = (1 + ee) * sp;
    rvx += jn * nx; rvy += jn * ny;
    // Coulomb friction on the tangent
    const tx = -ny, ty = nx;
    const vt = rvx * tx + rvy * ty;
    const maxF = mu * jn;
    let dvt = -vt;
    if (dvt > maxF) dvt = maxF; else if (dvt < -maxF) dvt = -maxF;
    rvx += dvt * tx; rvy += dvt * ty;
    vx[i] = rvx + svx; vy[i] = rvy + svy;
    if (sp > this.hit[i]) { this.hit[i] = sp; this.hitX[i] = cx; this.hitY[i] = cy; this.hitKind[i] = kind; }
    return sp;
  }

  _spinnerCollisions(i) {
    const sp = this.spinners;
    if (!sp.length) return;
    const x = this.x, y = this.y, ri = this.r[i];
    const t = this.t;
    for (let k = 0; k < sp.length; k++) {
      const s = sp[k];
      const half = s.len * 0.5;
      const R = ri + SPINNER_RADIUS;
      const dx = x[i] - s.x, dy = y[i] - s.y;
      const reach = half + R;
      if (dx * dx + dy * dy >= reach * reach) continue;
      const a = s.angle0 + s.speed * t;
      const ux = Math.cos(a), uy = Math.sin(a);
      let tt = dx * ux + dy * uy;
      if (tt > half) tt = half; else if (tt < -half) tt = -half;
      const cx = s.x + ux * tt, cy = s.y + uy * tt;
      let ddx = x[i] - cx, ddy = y[i] - cy;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 >= R * R) continue;
      let d = Math.sqrt(d2), nx, ny;
      if (d < 1e-6) { nx = -uy; ny = ux; if (s.speed * tt < 0) { nx = -nx; ny = -ny; } d = 0; }
      else { nx = ddx / d; ny = ddy / d; }
      const pen = R - d;
      x[i] += nx * pen; y[i] += ny * pen;
      // surface velocity of the bar at the contact point: w x (c - centre)
      const svx = -s.speed * (cy - s.y), svy = s.speed * (cx - s.x);
      this._resolve(i, nx, ny, svx, svy, E_SPINNER, 0.12, cx + nx * SPINNER_RADIUS, cy + ny * SPINNER_RADIUS, HIT_SPINNER);
      if (this.spDanger[k] === 1) this.dHit[i] = 1;
    }
  }

  _staticCollisions(i) {
    const x = this.x, y = this.y;
    const ri = this.r[i];
    const col = Math.floor((x[i] + this.sOffX) / STATIC_CELL);
    const row = Math.floor((y[i] + this.sOffY) / STATIC_CELL);
    if (col < 0 || col >= this.sCols || row < 0 || row >= this.sRows) return;
    const c = row * this.sCols + col;
    const a0 = this.sStart[c], a1 = this.sStart[c + 1];
    const S = this.seg, P = this.peg, items = this.sItems, SD = this.segDanger;
    const ghost = this.ghostUntil[i] > this.t;
    // two passes so a marble wedged in a corner settles against both surfaces
    for (let pass = 0; pass < 2; pass++) {
      let touched = false;
      for (let k = a0; k < a1; k++) {
        const it = items[k];
        if (it >= 0) {
          const o = it * 10;
          if (ghost && S[o + 9] === 0) continue;
          if (this._segment(i, o, ri, S)) { touched = true; if (SD[it] === 1) this.dHit[i] = 1; }
        } else {
          if (ghost) continue;
          const j = -it - 1;
          if (this._peg(i, j, ri, P)) touched = true;
        }
      }
      if (!touched) break;
    }
  }

  _segment(i, o, ri, S) {
    const x = this.x, y = this.y;
    const ax = S[o], ay = S[o + 1], ux = S[o + 4], uy = S[o + 5], len = S[o + 6], nx0 = S[o + 7], ny0 = S[o + 8];
    const R = ri + SEG_RADIUS;
    const dx = x[i] - ax, dy = y[i] - ay;
    let t = dx * ux + dy * uy;
    // Tunnel guard: crossed the centre line this substep while over the segment's interior?
    if (t > 0 && t < len) {
      const sd = dx * nx0 + dy * ny0;
      if (sd > -R && sd < R) {
        const spd = (this.px[i] - ax) * nx0 + (this.py[i] - ay) * ny0;
        if (sd * spd < 0 && (spd > 0.5 || spd < -0.5)) {
          const side = spd > 0 ? 1 : -1;
          const nx = nx0 * side, ny = ny0 * side;
          const cx = ax + ux * t, cy = ay + uy * t;
          x[i] = cx + nx * R; y[i] = cy + ny * R;
          this._resolve(i, nx, ny, 0, 0, E_WALL, MU, cx + nx * SEG_RADIUS, cy + ny * SEG_RADIUS, S[o + 9] === 1 ? HIT_WALL : HIT_STATIC);
          return true;
        }
      }
    }
    if (t < 0) t = 0; else if (t > len) t = len;
    const cx = ax + ux * t, cy = ay + uy * t;
    const ddx = x[i] - cx, ddy = y[i] - cy;
    const d2 = ddx * ddx + ddy * ddy;
    if (d2 >= R * R) return false;
    let d = Math.sqrt(d2), nx, ny;
    if (d < 1e-6) {
      // exactly on the centre line: use previous position side
      const spd = (this.px[i] - ax) * nx0 + (this.py[i] - ay) * ny0;
      const side = spd >= 0 ? 1 : -1;
      nx = nx0 * side; ny = ny0 * side; d = 0;
    } else { nx = ddx / d; ny = ddy / d; }
    const pen = R - d;
    x[i] += nx * pen; y[i] += ny * pen;
    this._resolve(i, nx, ny, 0, 0, E_WALL, MU, cx + nx * SEG_RADIUS, cy + ny * SEG_RADIUS, S[o + 9] === 1 ? HIT_WALL : HIT_STATIC);
    return true;
  }

  _peg(i, j, ri, P) {
    const x = this.x, y = this.y;
    const o = j * 4;
    const cx = P[o], cy = P[o + 1], pr = P[o + 2];
    const R = ri + pr;
    const dx = x[i] - cx, dy = y[i] - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= R * R) return false;
    let d = Math.sqrt(d2), nx, ny;
    if (d < 1e-6) { nx = 0; ny = -1; d = 0; } else { nx = dx / d; ny = dy / d; }
    const pen = R - d;
    x[i] += nx * pen; y[i] += ny * pen;
    const bumper = P[o + 3] === 1;
    const sp = this._resolve(i, nx, ny, 0, 0, bumper ? E_BUMPER : E_PEG, MU, cx + nx * pr, cy + ny * pr, bumper ? HIT_BUMPER : HIT_PEG);
    if (bumper && sp > 0) {
      const peg = this.pegs[j];
      // kick, but don't re-kick a marble resting on it every substep
      if (this.t - (peg._kickT || -1) > 0.03 || sp > 60) {
        this.vx[i] += nx * BUMPER_KICK; this.vy[i] += ny * BUMPER_KICK;
        peg.hitT = this.t;
        peg._kickT = this.t;
        this.hitKind[i] = HIT_BUMPER;
        this.hit[i] = Math.max(this.hit[i], sp + BUMPER_KICK * 0.5);
      }
    }
    return true;
  }

  _bounds(i) {
    const x = this.x, y = this.y, vx = this.vx, vy = this.vy, ri = this.r[i];
    const W = this.track.width || 1000;
    if (x[i] < ri) { x[i] = ri; if (vx[i] < 0) vx[i] = -vx[i] * 0.4; }
    else if (x[i] > W - ri) { x[i] = W - ri; if (vx[i] > 0) vx[i] = -vx[i] * 0.4; }
    const b = this.track.basin;
    const floor = b ? b.y1 : (this.track.height || 4000);
    if (y[i] > floor - ri) { y[i] = floor - ri; if (vy[i] > 0) vy[i] = -vy[i] * 0.3; }
    if (x[i] !== x[i] || y[i] !== y[i]) { // NaN guard
      x[i] = this.px[i] === this.px[i] ? this.px[i] : W / 2; y[i] = this.py[i] === this.py[i] ? this.py[i] : 0;
      vx[i] = 0; vy[i] = 0;
    }
  }

  _afterStep() {
    const { x, y, vx, vy, state, n } = this;
    const tr = this.track;
    const pits = tr.pits || [];
    const finishY = tr.finishY;
    const t = this.t;
    const cps = this.cps, ncp = cps.length, zones = this.zones, nz = zones.length;
    const red = this.hasRed && !this.gateOn;
    const inv = this.invuln, dHit = this.dHit;
    for (let i = 0; i < n; i++) {
      const st = state[i];
      const touched = dHit[i];
      dHit[i] = 0;
      if (inv[i] > 0) { inv[i] -= STEP; if (inv[i] < 0) inv[i] = 0; }
      if (st === RESPAWN) {
        if (t >= this.respawnAt[i]) {
          this._placeRespawn(i);
          state[i] = ACTIVE;
          inv[i] = INVULN_TIME;
          this._event(EV_RESPAWNED, i);
        }
        continue;
      }
      if (st !== ACTIVE) continue;
      const xi = x[i], yi = y[i];
      if (yi > finishY) {
        state[i] = FINISHED;
        this._event(EV_FINISH, i);
        continue;
      }
      let fell = false;
      if (!this.pitsClosed) for (let k = 0; k < pits.length; k++) {
        const p = pits[k];
        if (xi >= p.x && xi <= p.x + p.w && yi >= p.y && yi <= p.y + p.h) { fell = true; break; }
      }
      if (fell) {
        state[i] = GONE;
        this._event(EV_FALL, i);
        this.fallCount++;
        if (typeof tr.pitCap === 'number' && this.fallCount >= tr.pitCap) this.pitsClosed = true;
        continue;
      }
      // checkpoints passed (sorted by y; only ever moves forward)
      if (ncp) {
        let c = this.cp[i];
        while (c + 1 < ncp && yi > cps[c + 1].y) c++;
        this.cp[i] = c;
      }
      // red: touched a danger segment/spinner this step, or the centre is inside a zone
      if (red && inv[i] <= 0 && this.respawns[i] < RESPAWN_CAP) {
        let hit = touched === 1;
        if (!hit) for (let k = 0; k < nz; k++) {
          const z = zones[k];
          if (xi >= z.x && xi <= z.x + z.w && yi >= z.y && yi <= z.y + z.h) { hit = true; break; }
        }
        if (hit) {
          state[i] = RESPAWN;          // stays where it is for the pop, out of the sim
          this.respawnAt[i] = t + RESPAWN_DELAY;
          this.respawns[i]++;
          this.respawnCount++;
          vx[i] = 0; vy[i] = 0;
          this._event(EV_RESPAWN, i);
          continue;
        }
      }
      // stuck detection (not while waiting on the start gate)
      if (this.gateOn) continue;
      const dx = xi - this.anchorX[i], dy = yi - this.anchorY[i];
      if (dx * dx + dy * dy > STUCK_DIST * STUCK_DIST) {
        this.anchorX[i] = xi; this.anchorY[i] = yi; this.anchorT[i] = t; this.nudges[i] = 0;
      } else if (t - this.anchorT[i] > STUCK_TIME) {
        const lvl = this.nudges[i]++;
        this.anchorT[i] = t;
        this.nudgeCount++;
        const dir = this.rand() < 0.5 ? -1 : 1;
        vx[i] += dir * (140 + 70 * lvl);
        vy[i] -= 160 + 50 * Math.min(lvl, 4);
        if (lvl >= 4) {
          // last resort: let it slip through ramps (side walls still hold) for a moment
          this.ghostUntil[i] = t + 0.35;
          vy[i] = Math.abs(vy[i]) + 120;
          this.rescueCount++;
        }
      }
    }
  }

  _event(type, i) {
    const k = this.evCount++;
    if (k < this.evType.length) { this.evType[k] = type; this.evId[k] = i; }
    else this.evCount--;
  }

  /** Current angle of spinner k at sim time. */
  spinnerAngle(s) { return s.angle0 + s.speed * this.t; }
}
