// BotBrain: IA de duelo 1v1, sem aimbot perfeito e sem wallhack.
// Contrato:
//  - move {x,z}: vetor NORMALIZADO no espaço do MUNDO (x=leste, z=sul no plano XZ).
//    Quem move o corpo multiplica pela velocidade; magnitude <1 só p/ parar.
//  - aimYaw: convenção Three.js (Object3D): frente = (-sin(yaw), -cos(yaw)).
//  - aimPitch: radianos, positivo = mirando p/ cima.
//  - fire: segurar o gatilho neste frame (semi = pulso de 1 frame por tiro).
//  - weaponId: arma que quer empunhar; buyId: compra pedida (só em buyPhase).
// O bot só conhece o inimigo por enemy.visible / lastSeen* / heard* (som de tiro
// dá a REGIÃO, não a posição exata). Sem ver/ouvir, patrulha waypoints.
// shortcut: grafo liga k vizinhos com LOS; mapa com corredores longos sem
// waypoint intermediário pode ficar sem aresta -> adicione waypoints nas curvas.
import { WEAPONS, weaponById } from './weapons.js';

const DIFF = {
  easy:      { reaction: 0.55, errDeg: 4.5, turn: 3.2, burst: 0.35, pause: 0.55, lead: 0.4, strafe: 0.5 },
  normal:    { reaction: 0.35, errDeg: 2.8, turn: 5.0, burst: 0.5,  pause: 0.4,  lead: 0.7, strafe: 0.8 },
  hard:      { reaction: 0.22, errDeg: 1.6, turn: 7.5, burst: 0.65, pause: 0.28, lead: 0.9, strafe: 1.0 },
  nightmare: { reaction: 0.12, errDeg: 0.8, turn: 11,  burst: 0.8,  pause: 0.18, lead: 1.0, strafe: 1.2 },
};
const ALIAS = { facil: 'easy', fácil: 'easy', normal: 'normal', dificil: 'hard', difícil: 'hard', pesadelo: 'nightmare', insano: 'nightmare' };
const IDEAL = { shotgun: 6, smg: 10, pistol: 12, rifle: 18, lmg: 20, sniper: 34 };
const D2R = Math.PI / 180;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
function angDiff(a, b) { let d = (a - b) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; }

// colisor aceito: {min,max} | {x,y,z,w,h,d} (centro+tamanho) | {center,size|halfExtents}
function boxOf(c) {
  if (!c) return null;
  // formato do world.js: {x1,y1,z1,x2,y2,z2,kind} — vidro/rampa não bloqueiam
  // visão nem rota; barril morto também não.
  if (c.x1 != null && c.x2 != null) {
    if (c.kind === 'glass' || c.kind === 'ramp' || c.dead || c.broken) return null;
    return { min: { x: c.x1, y: c.y1 ?? 0, z: c.z1 }, max: { x: c.x2, y: c.y2 ?? 3, z: c.z2 } };
  }
  if (c.min && c.max) return c;
  const ctr = c.center ?? c, size = c.size ?? (c.w != null ? { x: c.w, y: c.h, z: c.d } : null);
  const half = c.halfExtents ?? (size ? { x: size.x / 2, y: size.y / 2, z: size.z / 2 } : null);
  if (!half || ctr.x == null) return null;
  return { min: { x: ctr.x - half.x, y: (ctr.y ?? 0) - half.y, z: ctr.z - half.z },
           max: { x: ctr.x + half.x, y: (ctr.y ?? 0) + half.y, z: ctr.z + half.z } };
}
// segmento a->b cruza a caixa? (slab test)
function segHitsBox(a, b, box) {
  let t0 = 0, t1 = 1;
  for (const ax of ['x', 'y', 'z']) {
    const d = b[ax] - a[ax], o = a[ax];
    if (Math.abs(d) < 1e-9) { if (o < box.min[ax] || o > box.max[ax]) return false; continue; }
    let ta = (box.min[ax] - o) / d, tb = (box.max[ax] - o) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return t1 > 0.02 && t0 < 0.98; // ignora encostar nas pontas
}
const eye = p => ({ x: p.x, y: (p.y ?? 0) + 1.6, z: p.z });
function losClear(a, b, boxes) {
  if (!boxes?.length) return true;
  const ea = eye(a), eb = eye(b);
  return !boxes.some(box => segHitsBox(ea, eb, box));
}

export class BotBrain {
  constructor({ difficulty = 'normal', bhop = false, weapons = WEAPONS, seed = 1 } = {}) {
    this.diffName = DIFF[difficulty] ? difficulty : (ALIAS[String(difficulty).toLowerCase()] ?? 'normal');
    this.cfg = DIFF[this.diffName];
    this.bhop = !!bhop;
    this.weapons = weapons;
    this._seed = seed >>> 0 || 1;
    this.reset();
  }
  _rand() { // mulberry32: determinístico p/ teste/replay
    let t = (this._seed += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  reset(spawn) {
    this.state = 'search'; // search|chase|engage|cover|retreat|reload|buy
    this.yaw = spawn?.yaw ?? 0; this.pitch = 0;
    this.lastSeenPos = null; this.lastSeenAt = -Infinity; this.heardPos = null; this.heardAt = -Infinity;
    this.visibleSince = null; this.errYaw = 0; this.errPitch = 0; this.errAt = 0;
    this.path = []; this.pathGoal = null; this.repathAt = 0;
    this.patrolIdx = -1; this.strafeDir = 1; this.strafeUntil = 0;
    this.burstUntil = 0; this.pauseUntil = 0; this.nextShotAt = 0;
    this.bought = false; this.stuckAt = 0; this.lastPos = spawn ? { ...spawn } : null; this.sidestepUntil = 0;
    this._graphKey = null; this._graph = null;
    this._seed = (this._seed ^ 0x9E3779B9) >>> 0 || 1;
  }

  // ---- grafo de waypoints (cacheado; performance: sem rebuild por frame) ----
  _buildGraph(waypoints, boxes) {
    const key = `${waypoints.length}|${boxes.length}|${waypoints[0]?.x},${waypoints[0]?.z}`;
    if (this._graphKey === key) return this._graph;
    const adj = waypoints.map(() => []);
    for (let i = 0; i < waypoints.length; i++) {
      const near = waypoints.map((w, j) => [dist2d(waypoints[i], w), j])
        .filter(([d, j]) => j !== i && d < 22).sort((a, b) => a[0] - b[0]).slice(0, 6);
      for (const [d, j] of near) if (losClear(waypoints[i], waypoints[j], boxes)) adj[i].push([j, d]);
    }
    this._graphKey = key; this._graph = adj;
    return adj;
  }
  _findPath(from, goal, waypoints, boxes) {
    if (!waypoints?.length || losClear(from, goal, boxes)) return [goal];
    const adj = this._buildGraph(waypoints, boxes);
    const nearest = p => waypoints.reduce((bi, w, i) => dist2d(p, w) < dist2d(p, waypoints[bi]) ? i : bi, 0);
    const start = nearest(from), end = nearest(goal);
    // A* simples (waypoints de duelo são dezenas, não milhares)
    const open = new Map([[start, 0]]), came = new Map(), g = new Map([[start, 0]]);
    while (open.size) {
      let cur = null, best = Infinity;
      for (const [n, f] of open) if (f < best) { best = f; cur = n; }
      open.delete(cur);
      if (cur === end) break;
      for (const [n, cost] of adj[cur]) {
        const ng = g.get(cur) + cost;
        if (ng < (g.get(n) ?? Infinity)) {
          g.set(n, ng); came.set(n, cur);
          open.set(n, ng + dist2d(waypoints[n], waypoints[end]));
        }
      }
    }
    if (start !== end && !came.has(end)) return [goal]; // sem rota: tenta direto
    const idx = [end];
    while (idx[0] !== start) idx.unshift(came.get(idx[0]));
    return [...idx.map(i => waypoints[i]), goal];
  }
  _followPath(pos, goal, obs, boxes, time) {
    if (!this.pathGoal || dist2d(this.pathGoal, goal) > 2 || time >= this.repathAt || !this.path.length) {
      this.path = this._findPath(pos, goal, obs.waypoints ?? [], boxes);
      this.pathGoal = { ...goal }; this.repathAt = time + 0.5;
    }
    while (this.path.length > 1 && dist2d(pos, this.path[0]) < 1.2) this.path.shift();
    const t = this.path[0] ?? goal, d = dist2d(pos, t);
    return d < 0.3 ? { x: 0, z: 0, arrived: dist2d(pos, goal) < 1.5 }
                   : { x: (t.x - pos.x) / d, z: (t.z - pos.z) / d, arrived: false };
  }

  _pickWeapon(obs, dist) {
    const inv = obs.self.weapons ?? obs.self.inventory;
    if (!Array.isArray(inv) || !inv.length) return obs.self.weaponId ?? null;
    let best = obs.self.weaponId ?? null, bestScore = -Infinity;
    for (const slot of inv) {
      const id = typeof slot === 'string' ? slot : slot.id ?? slot.weaponId;
      const w = this.weapons.find(x => x.id === id) ?? weaponById(id);
      if (!w || (typeof slot === 'object' && (slot.ammo ?? slot.mag ?? 1) <= 0)) continue;
      const ideal = IDEAL[w.class] ?? 15;
      const score = -Math.abs(dist - ideal) + (w.damage * w.pellets * w.rpm) / 4000;
      if (score > bestScore) { bestScore = score; best = id; }
    }
    return best;
  }
  _pickBuy(money, currentId) {
    const cur = this.weapons.find(w => w.id === currentId);
    const power = w => (w.damage * w.pellets * w.rpm) / 60 * (0.6 + Math.min(w.range.end, 90) / 120);
    const curPower = cur ? power(cur) : 0;
    const cands = this.weapons.filter(w => w.price <= money && w.id !== currentId && power(w) > curPower * 1.15)
      .sort((a, b) => power(b) - power(a));
    return cands[0]?.id ?? null;
  }

  update(dt, obs) {
    const time = obs.time ?? 0, self = obs.self, enemy = obs.enemy ?? {};
    const boxes = (obs.colliders ?? []).map(boxOf).filter(Boolean);
    const weapon = this.weapons.find(w => w.id === self.weaponId) ?? weaponById(self.weaponId);
    const ammo = self.ammo ?? self.mag ?? weapon?.mag ?? 0;
    const out = { move: { x: 0, z: 0 }, jump: false, crouch: false, sprint: false,
      fire: false, ads: false, aimYaw: this.yaw, aimPitch: this.pitch,
      weaponId: self.weaponId ?? null, reload: false, buyId: null };
    if ((self.hp ?? 100) <= 0) { this.state = 'dead'; return out; }

    // --- percepção: só visible/lastSeen/heard, nunca posição exata oculta ---
    let visible = !!enemy.visible && enemy.pos && (enemy.hp ?? 1) > 0;
    if (visible && !losClear(self.pos, enemy.pos, boxes)) visible = false; // parede no meio
    if (visible) {
      if (this.visibleSince == null) { this.visibleSince = time; this.errAt = 0; }
      this.lastSeenPos = { ...enemy.pos }; this.lastSeenAt = time;
    } else this.visibleSince = null;
    if (enemy.lastSeenPos && (enemy.lastSeenAt ?? -1) > this.lastSeenAt) {
      this.lastSeenPos = { ...enemy.lastSeenPos }; this.lastSeenAt = enemy.lastSeenAt;
    }
    const heardPos = obs.heardPos ?? enemy.heardPos, heardAt = obs.heardAt ?? enemy.heardAt;
    if (heardPos && heardAt != null && heardAt > this.heardAt && !visible) {
      // som dá região: perturba a posição p/ não virar wallhack
      this.heardPos = { x: heardPos.x + (this._rand() - 0.5) * 6, y: heardPos.y ?? 0, z: heardPos.z + (this._rand() - 0.5) * 6 };
      this.heardAt = heardAt;
    }
    const knownPos = visible ? enemy.pos
      : (time - this.lastSeenAt < 8 ? this.lastSeenPos
      : (time - this.heardAt < 6 ? this.heardPos : null));
    const dist = knownPos ? dist2d(self.pos, knownPos) : Infinity;
    const lowHp = (self.hp ?? 100) <= 35;
    const needReload = ammo <= 0 || (weapon && ammo <= Math.max(2, weapon.mag * 0.2));

    // --- compra ---
    if (obs.buyPhase) {
      this.state = 'buy';
      if (!this.bought) { out.buyId = this._pickBuy(self.money ?? 0, self.weaponId); this.bought = true; }
      return out;
    }
    this.bought = false;

    // --- decide estado ---
    let goal = null;
    if ((lowHp || (needReload && ammo <= 0)) && knownPos && (obs.coverPoints?.length)) {
      this.state = lowHp ? 'cover' : 'reload';
      // cobertura: quebra LOS p/ o inimigo e fica perto de mim
      goal = [...obs.coverPoints].sort((a, b) =>
        (dist2d(self.pos, a) + (losClear(a, knownPos, boxes) ? 25 : 0)) -
        (dist2d(self.pos, b) + (losClear(b, knownPos, boxes) ? 25 : 0)))[0];
      out.crouch = dist2d(self.pos, goal) < 1.5;
      out.sprint = !out.crouch;
      if (needReload && (self.reserve ?? 1) > 0) out.reload = true;
    } else if (visible) {
      this.state = 'engage';
    } else if (knownPos) {
      this.state = 'chase'; goal = knownPos;
    } else {
      this.state = 'search';
      const wps = obs.waypoints ?? [];
      if (wps.length) {
        if (this.patrolIdx < 0 || dist2d(self.pos, wps[this.patrolIdx]) < 1.6)
          this.patrolIdx = Math.floor(this._rand() * wps.length);
        goal = wps[this.patrolIdx];
      }
      if (needReload && (self.reserve ?? 1) > 0) out.reload = true; // recarrega seguro
    }
    if (lowHp && visible && dist < 8 && !obs.coverPoints?.length) this.state = 'retreat';

    // --- movimento ---
    let desired = { x: 0, z: 0 };
    if (this.state === 'engage' || this.state === 'retreat') {
      const ideal = IDEAL[weapon?.class] ?? 15;
      const ux = (enemy.pos.x - self.pos.x) / (dist || 1), uz = (enemy.pos.z - self.pos.z) / (dist || 1);
      const radial = this.state === 'retreat' ? -1 : clamp((dist - ideal) / 6, -1, 1);
      if (time >= this.strafeUntil) {
        this.strafeDir = this._rand() < 0.5 ? -1 : 1;
        this.strafeUntil = time + (0.4 + this._rand() * 0.7) / this.cfg.strafe;
      }
      const strafeAmt = weapon?.class === 'sniper' ? 0.25 : 0.85;
      desired = { x: ux * radial - uz * this.strafeDir * strafeAmt,
                  z: uz * radial + ux * this.strafeDir * strafeAmt };
      out.crouch = weapon?.class === 'sniper' || (dist > 25 && this.diffName !== 'easy');
    } else if (goal) {
      const step = this._followPath(self.pos, goal, obs, boxes, time);
      desired = { x: step.x, z: step.z };
      out.sprint = this.state === 'chase' || dist2d(self.pos, goal) > 12 || out.sprint;
      if (step.arrived && this.state === 'chase') { this.lastSeenAt = -Infinity; this.heardAt = -Infinity; }
    }
    // preso em parede? pula e desvia de lado
    if (this.lastPos && (desired.x || desired.z) && time - this.stuckAt > 0.8) {
      if (dist2d(self.pos, this.lastPos) < 0.25 && self.grounded !== false) {
        out.jump = true; this.sidestepUntil = time + 0.45; this.repathAt = 0;
      }
      this.stuckAt = time; this.lastPos = { ...self.pos };
    }
    if (time < this.sidestepUntil) desired = { x: -desired.z * this.strafeDir, z: desired.x * this.strafeDir };

    // bhop: pula ao tocar o chão e alterna strafe no ar (zigue-zague ~±35°)
    const wantBhop = this.bhop || obs.bhop;
    if (wantBhop && (desired.x || desired.z) && this.state !== 'engage') {
      if (self.grounded) { out.jump = true; this.strafeDir *= -1; }
      const a = this.strafeDir * 0.6, c = Math.cos(a), s = Math.sin(a);
      desired = { x: desired.x * c - desired.z * s, z: desired.x * s + desired.z * c };
      out.sprint = true;
    }
    const len = Math.hypot(desired.x, desired.z);
    if (len > 0.01) out.move = { x: desired.x / len, z: desired.z / len };

    // --- mira: alvo previsto + erro angular + velocidade de giro limitada ---
    const aimTarget = visible ? enemy.pos : knownPos;
    if (aimTarget) {
      let tx = aimTarget.x, tz = aimTarget.z;
      if (visible && enemy.vel) { // previsão de movimento (lead parcial por dificuldade)
        const lead = this.cfg.lead * clamp(0.06 + dist / 500, 0, 0.25);
        tx += (enemy.vel.x ?? 0) * lead; tz += (enemy.vel.z ?? 0) * lead;
      }
      if (time >= this.errAt) { // erro novo a cada ~0.15s, some conforme reage
        const settle = visible ? clamp((time - this.visibleSince) / 1.2, 0.25, 1) : 1;
        const e = this.cfg.errDeg * D2R / settle * 0.6;
        this.errYaw = (this._rand() * 2 - 1) * e;
        this.errPitch = (this._rand() * 2 - 1) * e * 0.6;
        this.errAt = time + 0.15;
      }
      const wantYaw = yawTo(self.pos, { x: tx, z: tz }) + this.errYaw;
      const dy = clamp(angDiff(wantYaw, this.yaw), -this.cfg.turn * dt, this.cfg.turn * dt);
      this.yaw += dy;
      const wantPitch = Math.atan2(((aimTarget.y ?? 0) + 1.35) - ((self.pos.y ?? 0) + 1.6), dist || 1) + this.errPitch;
      this.pitch += clamp(wantPitch - this.pitch, -this.cfg.turn * dt, this.cfg.turn * dt);
    } else if (out.move.x || out.move.z) {
      const wantYaw = Math.atan2(-out.move.x, -out.move.z);
      this.yaw += clamp(angDiff(wantYaw, this.yaw), -this.cfg.turn * dt, this.cfg.turn * dt);
      this.pitch += clamp(0 - this.pitch, -this.cfg.turn * dt, this.cfg.turn * dt);
    }
    out.aimYaw = this.yaw; out.aimPitch = clamp(this.pitch, -1.4, 1.4);

    // --- tiro: só visível, após reação, em rajadas conforme distância/arma ---
    out.weaponId = this._pickWeapon(obs, dist === Infinity ? 15 : dist);
    if (visible && weapon && ammo > 0 && out.weaponId === self.weaponId) {
      const reacted = time - this.visibleSince >= this.cfg.reaction;
      const inRange = dist <= (weapon.range?.end ?? 60) * 1.15;
      out.ads = dist > (IDEAL[weapon.class] ?? 15) || weapon.class === 'sniper';
      if (reacted && inRange) {
        if (time >= this.pauseUntil && time >= this.burstUntil) {
          const far = clamp(dist / 40, 0, 1);
          const burstLen = weapon.auto ? this.cfg.burst * (1 - far * 0.6) : 60 / weapon.rpm;
          this.burstUntil = time + burstLen;
          this.pauseUntil = this.burstUntil + this.cfg.pause * (0.5 + far) * (weapon.class === 'lmg' ? 0.4 : 1);
        }
        if (time < this.burstUntil) {
          if (weapon.auto) out.fire = true;
          else if (time >= this.nextShotAt) { out.fire = true; this.nextShotAt = time + 60 / weapon.rpm; }
        }
      }
    } else if (needReload && !visible && (self.reserve ?? 1) > 0) out.reload = true;
    return out;
  }
}
