// Simulação do jogo: jogador, zumbis, combate, sobrevivência, veículos,
// eventos aleatórios. O host (ou solo) simula os zumbis; convidados recebem
// snapshots e enviam ações. Eventos saem por this.emit(tipo, dados).
import { World, TILE, MAP_W, MAP_H, makeRng } from './world.js';
import { WEAPONS, GUNS, ITEMS, CLOTHING, BACKPACKS, MOODLES, RANDOM_EVENTS, BODY_PARTS, PART_ARMOR_SLOT, isGun } from './data.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
let nextZombieId = 1;

export function itemDef(id) {
  return WEAPONS[id] || ITEMS[id] || CLOTHING[id] || BACKPACKS[id] || { name: id, icon: '❓', weight: .5 };
}
export function newItemInstance(id, qty = 1) {
  const def = itemDef(id);
  const inst = { id, qty };
  if (WEAPONS[id]) { inst.dur = def.dur === Infinity ? Infinity : def.dur; if (isGun(id)) { inst.mag = Math.floor(def.mag * .6); inst.jammed = false; } }
  if (CLOTHING[id] || BACKPACKS[id]) inst.cond = 70 + Math.random() * 30;
  if (id === 'lanterna') inst.battery = 60 + Math.random() * 40;
  if (id === 'galao') inst.fuel = 5 + Math.random() * 15; // litros
  if (def.spoilDays) inst.fresh = def.spoilDays; // dias até estragar
  return inst;
}
export const condOf = inst => {
  if (!inst) return 100;
  if (inst.cond != null) return inst.cond;
  const def = WEAPONS[inst.id];
  if (def && def.dur !== Infinity) return clamp(inst.dur / def.dur * 100, 0, 100);
  return 100;
};

export class Game {
  constructor(seed, { isHost = true, playerName = 'Sobrevivente' } = {}) {
    this.world = new World(seed);
    this.seed = seed;
    this.isHost = isHost;
    this.rng = makeRng(seed ^ 0x9e3779b9);
    this.time = 8;            // hora do dia (8h)
    this.day = 1;
    this.power = true;
    this.raining = false;
    this.rainUntil = 0;
    this.kills = 0;
    this.zombies = [];
    this.remotePlayers = new Map(); // id -> estado remoto (render)
    this.noises = [];         // {x,y,radius,t}
    this.tracers = [];        // efeitos visuais de tiro
    this.particles = [];
    this.floaters = [];       // textos flutuantes
    this.listeners = new Map();
    this.eventTimer = 90 + this.rng() * 120;
    this.spawnTimer = 0;
    this.player = this.freshPlayer(playerName);
    if (isHost) this.populateZombies(130);
  }

  on(ev, fn) { (this.listeners.get(ev) || this.listeners.set(ev, []).get(ev)).push(fn); }
  emit(ev, data) { for (const fn of this.listeners.get(ev) || []) { try { fn(data); } catch (e) { console.error(e); } } }
  toast(msg, kind = '') { this.emit('toast', { msg, kind }); }

  freshPlayer(name) {
    const s = this.world.spawn;
    return {
      name, x: s.x + (this.rng() - .5) * 60, y: s.y + (this.rng() - .5) * 60,
      angle: -Math.PI / 2, hp: 100, stamina: 100, hunger: 82, thirst: 78, sleep: 90,
      mood: 70, panic: 0, dead: false, crouch: false, aim: false, running: false,
      moving: false, flashlight: false, vehicleId: null, busy: 0, busyLabel: '',
      inventory: [newItemInstance('taco'), newItemInstance('lata_feijao'), newItemInstance('garrafa_agua'),
        newItemInstance('bandagem', 2), newItemInstance('lanterna')],
      hotbar: ['taco', null, null, null, null], selSlot: 0,
      clothing: { torso: { id: 'camiseta', cond: 90 }, pernas: { id: 'calca_jeans', cond: 85 }, pes: { id: 'tenis', cond: 80 } },
      backpack: { id: 'mochila_escolar', cond: 85 },
      wounds: [], infected: 0, // 0 = saudável; >0 = horas de infecção Knox
      buffs: {}, attackCd: 0, pushCd: 0, hurtCd: 0, swingAnim: 0, stepNoiseT: 0,
      daysSurvived: 0,
    };
  }

  // ---------- Inventário ----------
  invFind(id) { return this.player.inventory.find(i => i.id === id); }
  invCount(id) { return this.invFind(id)?.qty || 0; }
  carryWeight() {
    const p = this.player;
    let w = p.inventory.reduce((s, i) => s + itemDef(i.id).weight * i.qty, 0);
    for (const c of Object.values(p.clothing)) if (c) w += CLOTHING[c.id].weight;
    if (p.backpack) w += BACKPACKS[p.backpack.id].weight;
    return w;
  }
  carryCapacity() {
    const p = this.player;
    let cap = 10;
    if (p.backpack) cap += BACKPACKS[p.backpack.id].capacity * clamp(p.backpack.cond / 100, .3, 1);
    return cap;
  }
  addItem(id, qty = 1, instance = null) {
    const p = this.player;
    const stackable = !WEAPONS[id] && !CLOTHING[id] && !BACKPACKS[id] && id !== 'lanterna' && id !== 'galao';
    if (stackable) {
      const ex = this.invFind(id);
      if (ex) { ex.qty += qty; return ex; }
    }
    const inst = instance || newItemInstance(id, qty);
    inst.qty = qty;
    p.inventory.push(inst);
    // Arma nova vai para um slot livre da hotbar.
    if (WEAPONS[id] && !p.hotbar.includes(id)) {
      const free = p.hotbar.indexOf(null);
      if (free >= 0) p.hotbar[free] = id;
    }
    return inst;
  }
  removeItem(id, qty = 1) {
    const p = this.player;
    const inst = this.invFind(id);
    if (!inst) return false;
    inst.qty -= qty;
    if (inst.qty <= 0) {
      p.inventory = p.inventory.filter(i => i !== inst);
      p.hotbar = p.hotbar.map(h => h === id ? null : h);
    }
    return true;
  }
  equippedWeapon() {
    const id = this.player.hotbar[this.player.selSlot];
    return id ? this.invFind(id) : null;
  }

  // ---------- Barulho ----------
  makeNoise(x, y, radius, label = '') {
    this.noises.push({ x, y, radius, t: 0, label });
    if (this.isHost) this.alertZombies(x, y, radius);
    this.emit('noise', { x, y, radius });
  }
  alertZombies(x, y, radius) {
    for (const z of this.zombies) {
      if (z.state === 'dead' || z.state === 'down') continue;
      const d = Math.hypot(z.x - x, z.y - y);
      if (d < radius * (0.7 + this.rng() * 0.6)) {
        if (z.state !== 'chase') { z.state = 'investigate'; }
        z.tx = x + (this.rng() - .5) * 60; z.ty = y + (this.rng() - .5) * 60;
        z.alertT = 14;
      }
    }
  }

  // ---------- Zumbis ----------
  populateZombies(n) {
    const R = this.rng;
    for (let i = 0; i < n; i++) {
      // Grupos pequenos: 40% nasce perto de outro zumbi.
      let x, y;
      if (this.zombies.length && R() < .4) {
        const o = this.zombies[Math.floor(R() * this.zombies.length)];
        x = o.x + (R() - .5) * 160; y = o.y + (R() - .5) * 160;
      } else {
        x = (8 + R() * (MAP_W - 16)) * TILE; y = (8 + R() * (MAP_H - 16)) * TILE;
      }
      if (Math.hypot(x - this.world.spawn.x, y - this.world.spawn.y) < 320) continue;
      if (this.world.collide(x, y, 12)) continue;
      this.spawnZombie(x, y);
    }
    // Horda guardando o esconderijo
    const sh = this.world.stashHouse;
    if (sh) for (let i = 0; i < 10; i++)
      this.spawnZombie((sh.x + sh.w / 2) * TILE + (R() - .5) * 260, (sh.y + sh.h + 2) * TILE + (R() - .5) * 160);
  }
  spawnZombie(x, y, kind = null) {
    const R = this.rng;
    kind = kind || (R() < .06 ? 'corredor' : R() < .08 ? 'brutamontes' : 'normal');
    const z = {
      id: nextZombieId++, x, y, angle: R() * Math.PI * 2, kind,
      hp: kind === 'brutamontes' ? 260 : kind === 'corredor' ? 70 : 100,
      speed: kind === 'corredor' ? 118 : kind === 'brutamontes' ? 42 : 52 + R() * 22,
      state: 'wander', tx: x, ty: y, wanderT: R() * 6, alertT: 0,
      attackCd: 0, downT: 0, targetId: null, stuckT: 0, lastX: x, lastY: y,
      shirt: ['#5a6b4a', '#6b4a4a', '#4a5a6b', '#6b624a', '#555'][Math.floor(R() * 5)],
      anim: R() * 10,
    };
    this.zombies.push(z);
    return z;
  }

  // Alvos que os zumbis podem perseguir (jogador local + remotos no host).
  targets() {
    const list = [{ id: 'self', x: this.player.x, y: this.player.y, dead: this.player.dead, crouch: this.player.crouch, inCar: this.player.vehicleId != null }];
    for (const [id, rp] of this.remotePlayers)
      list.push({ id, x: rp.x, y: rp.y, dead: rp.dead, crouch: rp.crouch, inCar: false });
    return list;
  }

  updateZombies(dt) {
    const targets = this.targets();
    const night = this.isNight();
    for (const z of this.zombies) {
      if (z.state === 'dead') continue;
      z.anim += dt * (z.state === 'chase' ? 9 : 4);
      z.attackCd -= dt;
      if (z.state === 'down') {
        z.downT -= dt;
        if (z.downT <= 0 && z.hp > 0) z.state = 'chase';
        continue;
      }
      // Percepção: visão em cone + LOS
      let seen = null, seenD = 1e9;
      for (const t of targets) {
        if (t.dead) continue;
        const d = Math.hypot(t.x - z.x, t.y - z.y);
        const viewDist = (night ? 190 : 270) * (t.crouch ? .55 : 1) * (t.inCar ? 1.3 : 1);
        if (d > viewDist || d >= seenD) continue;
        const ang = Math.atan2(t.y - z.y, t.x - z.x);
        if (d > 46 && Math.abs(angDiff(ang, z.angle)) > 1.05) continue;
        if (!this.world.hasLOS(z.x, z.y, t.x, t.y)) continue;
        seen = t; seenD = d;
      }
      if (seen) {
        z.state = 'chase'; z.targetId = seen.id;
        z.tx = seen.x; z.ty = seen.y; z.alertT = 10;
      }
      let moveSpeed = 0, destX = z.tx, destY = z.ty;
      if (z.state === 'chase') {
        moveSpeed = z.speed * 1.55;
        z.alertT -= dt;
        if (z.alertT <= 0 && !seen) z.state = 'investigate';
        // Ataque
        const t = targets.find(tt => tt.id === z.targetId);
        if (t && !t.dead && Math.hypot(t.x - z.x, t.y - z.y) < 34 && z.attackCd <= 0) {
          z.attackCd = 1.05;
          if (t.id === 'self') this.zombieAttackPlayer(z);
          else this.emit('remoteHurt', { id: t.id });
        }
      } else if (z.state === 'investigate') {
        moveSpeed = z.speed * 1.15;
        z.alertT -= dt;
        if (Math.hypot(z.tx - z.x, z.ty - z.y) < 26 || z.alertT <= 0) z.state = 'wander';
      } else { // wander
        z.wanderT -= dt;
        if (z.wanderT <= 0) {
          z.wanderT = 3 + this.rng() * 7;
          z.tx = z.x + (this.rng() - .5) * 420; z.ty = z.y + (this.rng() - .5) * 420;
        }
        moveSpeed = z.speed * .45;
      }
      // Movimento com colisão; se travado numa porta/janela, bate nela.
      const dx = destX - z.x, dy = destY - z.y;
      const d = Math.hypot(dx, dy);
      if (d > 8 && moveSpeed > 0) {
        const want = Math.atan2(dy, dx);
        z.angle += clamp(angDiff(want, z.angle), -dt * 2.6, dt * 2.6);
        const vx = Math.cos(z.angle) * moveSpeed * dt;
        const vy = Math.sin(z.angle) * moveSpeed * dt;
        const ox = z.x, oy = z.y;
        this.world.tryMove(z, vx, vy, 12);
        const moved = Math.hypot(z.x - ox, z.y - oy);
        if (moved < moveSpeed * dt * .25 && (z.state === 'chase' || z.state === 'investigate')) {
          z.stuckT += dt;
          if (z.stuckT > .7) { z.stuckT = 0; this.zombieBashObstacle(z); }
        } else z.stuckT = 0;
      }
    }
    // Separação simples entre zumbis próximos (evita empilhar)
    const grid = new Map();
    for (const z of this.zombies) {
      if (z.state === 'dead') continue;
      const k = Math.floor(z.x / 40) + ',' + Math.floor(z.y / 40);
      (grid.get(k) || grid.set(k, []).get(k)).push(z);
    }
    for (const cell of grid.values()) {
      for (let i = 0; i < cell.length; i++) for (let j = i + 1; j < cell.length; j++) {
        const a = cell[i], b = cell[j];
        const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 > 0 && d2 < 26 * 26) {
          const d = Math.sqrt(d2), push = (26 - d) / d * .5;
          a.x -= dx * push * .5; a.y -= dy * push * .5;
          b.x += dx * push * .5; b.y += dy * push * .5;
        }
      }
    }
  }

  zombieBashObstacle(z) {
    // Acha porta/janela/barricada na frente e bate nela.
    const fx = Math.floor((z.x + Math.cos(z.angle) * 30) / TILE);
    const fy = Math.floor((z.y + Math.sin(z.angle) * 30) / TILE);
    const key = this.world.key(fx, fy);
    const door = this.world.doors.get(key);
    const win = this.world.windows.get(key);
    const dmg = z.kind === 'brutamontes' ? 16 : 7;
    if (door && (!door.open || door.barricade > 0)) {
      if (door.barricade > 0) { door.hp -= dmg; if (door.hp <= 0) { door.barricade--; door.hp = 90; this.toast('Uma barricada foi destruída!', 'bad'); } }
      else { door.hp -= dmg; if (door.hp <= 0) { door.open = true; door.hp = 0; this.toast('Um zumbi arrombou uma porta!', 'bad'); } }
      this.makeNoise(z.x, z.y, 190);
      this.emit('doorChanged', { key, door: { ...door } });
    } else if (win && (!win.broken || win.barricade > 0)) {
      if (win.barricade > 0) { win.hp -= dmg; if (win.hp <= 0) { win.barricade--; win.hp = 70; } }
      else { win.hp -= dmg; if (win.hp <= 0) { win.broken = true; this.makeNoise(z.x, z.y, 320); this.toast('Vidro quebrando por perto!', 'bad'); } }
      this.emit('windowChanged', { key, win: { ...win } });
    } else {
      // Desvia um pouco para tentar outro caminho
      z.angle += (this.rng() - .5) * 1.6;
      z.tx = z.x + Math.cos(z.angle) * 120; z.ty = z.y + Math.sin(z.angle) * 120;
    }
  }

  zombieAttackPlayer(z) {
    const p = this.player;
    if (p.dead || p.hurtCd > 0 || p.vehicleId != null) return;
    p.hurtCd = .55;
    p.panic = clamp(p.panic + 16, 0, 100);
    // Chance de o zumbi só agarrar/errar se você estiver correndo
    if (p.running && this.rng() < .35) { this.toast('Você escapou de um agarrão!'); return; }
    const part = BODY_PARTS[Math.floor(this.rng() * BODY_PARTS.length)];
    const slot = PART_ARMOR_SLOT[part];
    const cloth = p.clothing[slot];
    const armor = cloth ? CLOTHING[cloth.id].armor * clamp(cloth.cond / 100, 0, 1) : 0;
    if (cloth) { cloth.cond = clamp(cloth.cond - 4 - this.rng() * 7, 0, 100); if (cloth.cond <= 0) { this.toast(`Sua roupa (${CLOTHING[cloth.id].name}) rasgou de vez!`, 'bad'); p.clothing[slot] = null; } }
    if (p.backpack && this.rng() < .3) p.backpack.cond = clamp(p.backpack.cond - 5, 0, 100);
    const roll = this.rng() * 100;
    let kind = null;
    if (roll < 13) kind = 'mordida';
    else if (roll < 38) kind = 'laceração';
    else if (roll < 78) kind = 'arranhão';
    if (!kind || this.rng() * 100 < armor) {
      p.hp -= 2;
      this.toast(armor > 8 ? `A roupa segurou o ataque no(a) ${part}!` : `Zumbi arranhou sua roupa (${part}) sem ferir.`);
      this.emit('hurt', {});
      return;
    }
    const wound = {
      part, kind, bleeding: kind !== 'arranhão' || this.rng() < .5,
      bandaged: false, disinfected: false, infectedWound: false, heal: 0,
    };
    p.wounds.push(wound);
    p.hp -= kind === 'mordida' ? 14 : kind === 'laceração' ? 9 : 4;
    // Infecção Knox: mordida ~96%, laceração 25%, arranhão 7% (estilo PZ)
    const infChance = kind === 'mordida' ? .96 : kind === 'laceração' ? .25 : .07;
    if (!p.infected && this.rng() < infChance) p.infected = 0.001;
    this.toast(`☣️ ${kind[0].toUpperCase() + kind.slice(1)} no(a) ${part}!`, 'bad');
    this.emit('hurt', { wound });
    this.checkDeath(kind === 'mordida' ? 'mordido até a morte' : 'ferimentos');
  }

  // ---------- Combate do jogador ----------
  playerAttack() {
    const p = this.player;
    if (p.dead || p.attackCd > 0 || p.busy > 0 || p.vehicleId != null) return;
    const inst = this.equippedWeapon();
    const wid = inst ? inst.id : 'punho';
    const def = WEAPONS[wid];
    if (isGun(wid)) return this.shoot(inst, def);
    p.attackCd = 1 / def.speed * (p.stamina < 15 ? 1.5 : 1);
    p.stamina = clamp(p.stamina - (4 + def.weight), 0, 100);
    p.swingAnim = 1;
    this.makeNoise(p.x, p.y, def.noise);
    // Arma gasta: pode quebrar no meio do golpe
    if (inst && inst.dur !== Infinity) {
      inst.dur -= 1;
      if (inst.dur <= 0) {
        this.toast(`Sua arma (${def.name}) quebrou!`, 'bad');
        this.removeItem(wid, 1);
        return;
      }
    }
    let hitAny = false;
    for (const z of this.zombies) {
      if (z.state === 'dead') continue;
      const d = dist(p, z);
      if (d > def.range + 14) continue;
      const ang = Math.atan2(z.y - p.y, z.x - p.x);
      if (Math.abs(angDiff(ang, p.angle)) > 1.15) continue;
      hitAny = true;
      let dmg = def.dmg * (0.8 + this.rng() * 0.5) * (p.hunger < 20 ? .75 : 1);
      const crit = this.rng() < def.crit;
      if (crit) dmg *= 2.1;
      this.damageZombie(z, dmg, def.knock + (crit ? .25 : 0), wid);
      // Arma presa no zumbi (raro; mais comum com durabilidade baixa)
      const stuckChance = 0.004 + Math.pow(1 - condOf(inst) / 100, 2) * 0.06;
      if (inst && this.rng() < stuckChance) {
        p.busy = 0.9; p.busyLabel = 'Soltando a arma…';
        this.toast('A arma ficou presa no zumbi!', 'bad');
      }
      break; // um alvo por golpe
    }
    if (!hitAny && wid === 'serra') this.makeNoise(p.x, p.y, def.noise);
  }

  shoot(inst, def) {
    const p = this.player;
    if (inst.jammed) { this.toast('Arma emperrada! Aperte R para des emperrar.'.replace('des emperrar', 'desemperrar'), 'bad'); return; }
    if (inst.mag <= 0) { this.toast('Sem munição no pente. Aperte R para recarregar.', 'bad'); this.makeNoise(p.x, p.y, 60); return; }
    // Chance de emperrar: rara em boa condição, punitiva se negligenciada
    const jamChance = 0.003 + Math.pow(1 - condOf(inst) / 100, 2) * 0.14;
    p.attackCd = 1 / def.speed;
    if (this.rng() < jamChance) {
      inst.jammed = true;
      this.toast(`💥 A ${def.name} emperrou! Aperte R.`, 'bad');
      this.makeNoise(p.x, p.y, 120);
      return;
    }
    inst.mag--;
    if (inst.dur !== Infinity) inst.dur = Math.max(0, inst.dur - 1);
    p.swingAnim = 1;
    p.panic = clamp(p.panic + 4, 0, 100);
    this.makeNoise(p.x, p.y, def.noise, 'tiro');
    this.emit('shot', { x: p.x, y: p.y });
    for (let i = 0; i < def.pellets; i++) {
      const ang = p.angle + (this.rng() - .5) * 2 * def.spread * (p.aim ? 1 : 2.4) * (p.panic > 60 ? 1.8 : 1);
      const wallDist = this.world.rayDist(p.x, p.y, ang, def.range);
      let best = null, bestD = wallDist;
      for (const z of this.zombies) {
        if (z.state === 'dead') continue;
        const d = dist(p, z);
        if (d > bestD) continue;
        const za = Math.atan2(z.y - p.y, z.x - p.x);
        const perp = Math.abs(Math.sin(angDiff(za, ang))) * d;
        if (perp < 15 && Math.cos(angDiff(za, ang)) > 0) { best = z; bestD = d; }
      }
      const ex = p.x + Math.cos(ang) * bestD, ey = p.y + Math.sin(ang) * bestD;
      this.tracers.push({ x0: p.x, y0: p.y, x1: ex, y1: ey, t: .09 });
      if (best) {
        const headshot = this.rng() < (p.aim ? .22 : .08);
        this.damageZombie(best, def.dmg * (headshot ? 2.6 : 1) * (0.85 + this.rng() * .4), .3, inst.id);
        if (headshot) this.floaters.push({ x: best.x, y: best.y - 24, text: 'HEADSHOT', t: 1, color: '#ffd24a' });
      }
    }
  }

  reloadOrUnjam() {
    const p = this.player;
    const inst = this.equippedWeapon();
    if (!inst || !isGun(inst.id) || p.busy > 0) return;
    const def = GUNS[inst.id];
    if (inst.jammed) {
      p.busy = 1.4; p.busyLabel = 'Desemperrando…';
      setTimeout(() => { inst.jammed = false; this.toast('Arma desemperrada.'); }, 1400);
      return;
    }
    const ammo = this.invCount(def.ammo);
    if (ammo <= 0) { this.toast(`Sem ${itemDef(def.ammo).name} na mochila.`, 'bad'); return; }
    if (inst.mag >= def.mag) { this.toast('Pente cheio.'); return; }
    p.busy = 1.6; p.busyLabel = 'Recarregando…';
    setTimeout(() => {
      const take = Math.min(def.mag - inst.mag, this.invCount(def.ammo));
      inst.mag += take;
      this.removeItem(def.ammo, take);
      this.toast(`Recarregado (${inst.mag}/${def.mag}).`);
    }, 1600);
  }

  push() {
    const p = this.player;
    if (p.dead || p.pushCd > 0 || p.vehicleId != null) return;
    p.pushCd = .55;
    p.stamina = clamp(p.stamina - 3, 0, 100);
    p.swingAnim = .6;
    for (const z of this.zombies) {
      if (z.state === 'dead') continue;
      const d = dist(p, z);
      if (d > 46) continue;
      const ang = Math.atan2(z.y - p.y, z.x - p.x);
      if (Math.abs(angDiff(ang, p.angle)) > 1.2) continue;
      if (z.state === 'down') {
        // Pisar na cabeça
        this.damageZombie(z, 26 + this.rng() * 14, 0, 'pisao');
        this.makeNoise(p.x, p.y, 55);
      } else {
        z.x += Math.cos(ang) * 34; z.y += Math.sin(ang) * 34;
        if (this.rng() < .55) { z.state = 'down'; z.downT = 2.4 + this.rng() * 2; }
        else { z.state = 'chase'; z.tx = p.x; z.ty = p.y; z.alertT = 8; }
      }
      break;
    }
  }

  damageZombie(z, dmg, knockChance, weaponId) {
    if (this.isHost) this.applyZombieDamage(z, dmg, knockChance);
    else this.emit('guestAttack', { zombieId: z.id, dmg, knock: knockChance, weaponId });
    // Feedback local imediato (sangue)
    for (let i = 0; i < 7; i++)
      this.particles.push({ x: z.x, y: z.y, vx: (this.rng() - .5) * 130, vy: (this.rng() - .5) * 130, t: .45, color: '#8a1620', r: 2.5 });
  }
  applyZombieDamage(z, dmg, knockChance) {
    if (z.state === 'dead') return;
    z.hp -= dmg;
    if (z.state !== 'down') { z.state = 'chase'; z.alertT = Math.max(z.alertT, 9); }
    if (z.hp <= 0) {
      z.state = 'dead';
      this.kills++;
      // Corpo saqueável
      const cont = { id: 'corpse' + z.id, x: z.x, y: z.y, kind: 'zumbi', label: 'Corpo de zumbi', items: [], looted: false };
      if (this.rng() < .45) cont.items = this.world.rollLoot('zumbi');
      this.world.containers.push(cont);
      this.emit('zombieDied', { id: z.id, x: z.x, y: z.y, container: cont });
      return;
    }
    if (knockChance && this.rng() < knockChance && z.state !== 'down') {
      z.state = 'down'; z.downT = 2 + this.rng() * 2.6;
    }
  }

  // ---------- Uso de itens ----------
  useItem(inst) {
    const p = this.player;
    const def = itemDef(inst.id);
    const done = (msg, kind = 'good') => { this.toast(msg, kind); this.emit('inventoryChanged', {}); };
    if (WEAPONS[inst.id]) {
      if (!p.hotbar.includes(inst.id)) {
        const free = p.hotbar.indexOf(null);
        p.hotbar[free >= 0 ? free : p.selSlot] = inst.id;
      }
      p.selSlot = p.hotbar.indexOf(inst.id);
      return done(`${def.icon} ${def.name} equipado(a).`);
    }
    if (CLOTHING[inst.id]) {
      const slot = CLOTHING[inst.id].slot;
      const old = p.clothing[slot];
      p.clothing[slot] = { id: inst.id, cond: inst.cond ?? 100 };
      this.removeItem(inst.id, 1);
      if (old) this.addItem(old.id, 1, { id: old.id, qty: 1, cond: old.cond });
      return done(`Vestiu ${def.name}.`);
    }
    if (BACKPACKS[inst.id]) {
      const old = p.backpack;
      p.backpack = { id: inst.id, cond: inst.cond ?? 100 };
      this.removeItem(inst.id, 1);
      if (old) this.addItem(old.id, 1, { id: old.id, qty: 1, cond: old.cond });
      return done(`Mochila equipada: ${def.name} (+${def.capacity}kg).`);
    }
    if (inst.id === 'lanterna') { this.toggleFlashlight(); return; }
    if (inst.id === 'pilha') {
      const fl = this.invFind('lanterna');
      if (!fl) return done('Você não tem lanterna.', 'bad');
      fl.battery = 100; this.removeItem('pilha', 1);
      return done('Pilhas trocadas. Lanterna cheia.');
    }
    if (def.type === 'food' || def.type === 'drink') {
      if (def.canned && !this.invFind('abridor'))
        return done('Lata fechada! Precisa de um abridor de latas.', 'bad');
      if (inst.fresh != null && inst.fresh <= 0) {
        p.hp -= 6; p.mood -= 10;
        this.removeItem(inst.id, 1);
        return done(`🤢 ${def.name} estava estragado! Você passou mal.`, 'bad');
      }
      if (def.raw) { p.hp -= 4; p.mood -= 6; }
      p.hunger = clamp(p.hunger + (def.hunger || 0), 0, 100);
      p.thirst = clamp(p.thirst + (def.thirst || 0), 0, 100);
      if (def.sleep) p.sleep = clamp(p.sleep - def.sleep, 0, 100); // café/energético: sleep negativo = acorda
      p.mood = clamp(p.mood + (def.mood || 0), 0, 100);
      if (def.stamina) p.stamina = clamp(p.stamina + def.stamina, 0, 100);
      if (def.alcohol) { p.buffs.bebado = (p.buffs.bebado || 0) + def.alcohol * 240; p.panic = clamp(p.panic - 25, 0, 100); }
      if (def.disinfect && p.wounds.length) this.disinfectWounds();
      this.removeItem(inst.id, 1);
      return done(`${def.icon} Consumiu ${def.name}.`);
    }
    if (def.type === 'med') return this.useMedicine(inst, def, done);
    if (def.use === 'read') { p.mood = clamp(p.mood + def.mood, 0, 100); this.removeItem(inst.id, 1); return done(`📖 Leu ${def.name}. Humor melhorou.`); }
    if (def.use === 'smoke') {
      if (!this.invFind('isqueiro') && !this.invFind('fosforo')) return done('Precisa de isqueiro ou fósforos.', 'bad');
      p.mood = clamp(p.mood + def.mood, 0, 100); p.panic = clamp(p.panic - 12, 0, 100);
      this.removeItem(inst.id, 1); return done('🚬 Um cigarro para acalmar os nervos.');
    }
    if (inst.id === 'mapa') { this.world.explored.fill(1); this.removeItem('mapa', 1); return done('🗺️ Mapa estudado: cidade revelada no minimapa.'); }
    if (inst.id === 'radio') return done('📻 Só estática… e um chiado que parece respiração.');
    if (inst.id === 'fita' || inst.id === 'kit_costura' || inst.id === 'kit_reparo')
      return done('Use o botão "Reparar" no item danificado da mochila.');
    done(`${def.icon} ${def.name}: sem uso direto agora.`);
  }

  useMedicine(inst, def, done) {
    const p = this.player;
    switch (def.heal) {
      case 'bandage': {
        const w = p.wounds.find(w => !w.bandaged) || p.wounds[0];
        if (!w) return done('Nenhum ferimento para enfaixar.', 'bad');
        w.bandaged = true; w.bleeding = false;
        this.removeItem(inst.id, 1);
        return done(`🩹 Ferimento (${w.kind}, ${w.part}) enfaixado.`);
      }
      case 'disinfect': {
        if (!p.wounds.length) return done('Nenhum ferimento para desinfetar.', 'bad');
        this.disinfectWounds();
        this.removeItem(inst.id, 1);
        return done('🧴 Ferimentos desinfetados. Ardeu!');
      }
      case 'antibiotic': {
        const w = p.wounds.find(w => w.infectedWound);
        if (w) w.infectedWound = false;
        p.buffs.antibiotico = 3600;
        this.removeItem(inst.id, 1);
        return done('💊 Antibiótico tomado. (Não cura a infecção Knox…)');
      }
      case 'painkiller':
        p.buffs.analgesico = 900; this.removeItem(inst.id, 1);
        return done('💊 Analgésico: a dor some por um tempo.');
      case 'antidepressant':
        p.mood = clamp(p.mood + 30, 0, 100); this.removeItem(inst.id, 1);
        return done('💊 Humor estabilizado.');
      case 'vitamin':
        p.hp = clamp(p.hp + 8, 0, 100); p.stamina = clamp(p.stamina + 20, 0, 100);
        this.removeItem(inst.id, 1); return done('💊 Vitaminas tomadas.');
      case 'saline':
        p.hp = clamp(p.hp + 18, 0, 100); p.thirst = clamp(p.thirst + 20, 0, 100);
        this.removeItem(inst.id, 1); return done('💉 Soro aplicado.');
      case 'kit': {
        for (const w of p.wounds) { w.bandaged = true; w.bleeding = false; w.disinfected = true; w.infectedWound = false; }
        p.hp = clamp(p.hp + 25, 0, 100);
        this.removeItem(inst.id, 1); return done('🧰 Kit médico: todos os ferimentos tratados.');
      }
    }
  }
  disinfectWounds() { for (const w of this.player.wounds) { w.disinfected = true; w.infectedWound = false; } }

  // Reparo de equipamentos (durabilidade de tudo).
  repairItem(inst) {
    const p = this.player;
    const def = itemDef(inst.id);
    const cond = condOf(inst);
    if (cond >= 98) { this.toast('Já está em ótimo estado.'); return; }
    let tool = null, gain = 0;
    if (CLOTHING[inst.id] || BACKPACKS[inst.id]) { tool = 'kit_costura'; gain = 45; }
    else if (isGun(inst.id)) { tool = 'kit_reparo'; gain = 40; }
    else if (WEAPONS[inst.id] || def.type === 'tool') { tool = this.invFind('kit_reparo') ? 'kit_reparo' : 'fita'; gain = tool === 'fita' ? 22 : 45; }
    if (!tool || !this.invFind(tool)) {
      this.toast(`Precisa de ${tool ? itemDef(tool).name : 'material de reparo'} para reparar.`, 'bad');
      return;
    }
    this.removeItem(tool, 1);
    if (inst.cond != null) inst.cond = clamp(inst.cond + gain, 0, 100);
    else if (WEAPONS[inst.id] && def.dur !== Infinity) inst.dur = Math.min(def.dur, inst.dur + def.dur * gain / 100);
    if (inst.jammed) inst.jammed = false;
    p.busy = 2; p.busyLabel = 'Reparando…';
    this.toast(`🔧 ${def.name} reparado(a) (+${gain}%).`);
    this.emit('inventoryChanged', {});
  }

  toggleFlashlight() {
    const p = this.player;
    const fl = this.invFind('lanterna');
    if (!fl) { this.toast('Você não tem lanterna.', 'bad'); return; }
    if (!p.flashlight && fl.battery <= 0) { this.toast('Lanterna sem bateria! Troque as pilhas.', 'bad'); return; }
    p.flashlight = !p.flashlight;
  }

  // ---------- Cozinha / barricada / dormir ----------
  insideBuilding(x = this.player.x, y = this.player.y) {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    return this.world.buildings.some(b => tx > b.x && tx < b.x + b.w - 1 && ty > b.y && ty < b.y + b.h - 1);
  }
  cookItem(inst) {
    const def = itemDef(inst.id);
    if (!def.cookTo) { this.toast('Isso não vai ao fogão.'); return; }
    if (!this.insideBuilding()) { this.toast('Precisa estar dentro de uma casa (fogão).', 'bad'); return; }
    if (!this.power && !this.invFind('isqueiro') && !this.invFind('fosforo')) {
      this.toast('Sem energia e sem fogo para cozinhar.', 'bad'); return;
    }
    if (inst.fresh != null && inst.fresh <= 0) { this.toast('Estragado demais para cozinhar.', 'bad'); return; }
    this.player.busy = 3; this.player.busyLabel = 'Cozinhando…';
    const cookedId = def.cookTo;
    this.removeItem(inst.id, 1);
    setTimeout(() => { this.addItem(cookedId, 1); this.toast(`🍳 Pronto: ${itemDef(cookedId).name}!`); this.emit('inventoryChanged', {}); }, 3000);
    this.makeNoise(this.player.x, this.player.y, 90);
  }
  barricade() {
    const p = this.player;
    const fx = Math.floor((p.x + Math.cos(p.angle) * 40) / TILE);
    const fy = Math.floor((p.y + Math.sin(p.angle) * 40) / TILE);
    const key = this.world.key(fx, fy);
    const target = this.world.doors.get(key) || this.world.windows.get(key);
    if (!target) { this.toast('Fique de frente para uma porta ou janela para barricar.'); return; }
    if (target.barricade >= 4) { this.toast('Barricada máxima (4 tábuas).'); return; }
    if (!this.invFind('tabua') || !this.invFind('prego') || !this.invFind('martelo')) {
      this.toast('Precisa de tábua + pregos + martelo.', 'bad'); return;
    }
    this.removeItem('tabua', 1);
    if (this.rng() < .4) this.removeItem('prego', 1);
    const hammer = this.invFind('martelo');
    if (hammer && hammer.dur !== Infinity) { hammer.dur -= 2; if (hammer.dur <= 0) { this.removeItem('martelo', 1); this.toast('O martelo quebrou!', 'bad'); } }
    target.barricade++;
    target.hp = 90;
    p.busy = 2.2; p.busyLabel = 'Barricando…';
    this.makeNoise(p.x, p.y, 260);
    this.toast(`🪵 Barricada colocada (${target.barricade}/4 tábuas).`);
    this.emit(this.world.doors.has(key) ? 'doorChanged' : 'windowChanged',
      { key, door: target, win: target });
  }
  sleep() {
    const p = this.player;
    if (!this.insideBuilding()) { this.toast('Dormir na rua é suicídio. Ache uma casa.', 'bad'); return; }
    if (this.zombies.some(z => z.state === 'chase' && dist(z, p) < 260)) {
      this.toast('Zumbis por perto! Impossível dormir.', 'bad'); return;
    }
    const hours = 7;
    this.advanceTime(hours);
    p.sleep = 100;
    p.hp = clamp(p.hp + 14, 0, 100);
    p.hunger = clamp(p.hunger - 16, 0, 100);
    p.thirst = clamp(p.thirst - 20, 0, 100);
    this.toast(`😴 Você dormiu ${hours}h. Acordou no dia ${this.day}, ${String(Math.floor(this.time)).padStart(2, '0')}:00.`);
    if (this.isHost) { // zumbis vagam enquanto você dorme
      for (const z of this.zombies) if (z.state !== 'dead') { z.state = 'wander'; z.tx = z.x + (this.rng() - .5) * 500; z.ty = z.y + (this.rng() - .5) * 500; }
    }
    this.emit('slept', { time: this.time, day: this.day });
  }
  advanceTime(hours) {
    this.time += hours;
    while (this.time >= 24) { this.time -= 24; this.day++; this.onNewDay(); }
  }
  onNewDay() {
    // Comida estraga; geladeira só conserva com energia.
    for (const inst of this.player.inventory) {
      if (inst.fresh == null) continue;
      const def = itemDef(inst.id);
      inst.fresh -= def.fridge && this.power ? 0.25 : 1;
    }
    this.toast(`🌅 Dia ${this.day}. Você ainda está vivo.`, 'good');
  }

  // ---------- Veículos ----------
  nearestCar(maxD = 70) {
    let best = null, bd = maxD;
    for (const car of this.world.cars) {
      const d = Math.hypot(car.x - this.player.x, car.y - this.player.y);
      if (d < bd) { bd = d; best = car; }
    }
    return best;
  }
  carCond(car) { return Math.round((car.engine + car.tires + car.battery) / 3); }
  tryEnterCar(car) {
    const p = this.player;
    if (p.vehicleId != null) { // sair
      const c = this.world.cars[p.vehicleId];
      c.speed = 0; c.driverId = null;
      p.vehicleId = null;
      p.x = c.x + Math.cos(c.angle + Math.PI / 2) * 44;
      p.y = c.y + Math.sin(c.angle + Math.PI / 2) * 44;
      this.emit('carChanged', { car: { ...c } });
      return;
    }
    if (!car) return;
    const hasKey = !!this.invFind('chave_carro');
    if (!car.unlocked && !hasKey) {
      // Ligação direta (hotwire): leva tempo e pode disparar alarme
      p.busy = 4; p.busyLabel = 'Fazendo ligação direta…';
      this.toast('🔌 Sem chave: tentando ligação direta…');
      setTimeout(() => {
        if (this.rng() < .72) {
          car.unlocked = true;
          this.toast('🚗 Ligação direta funcionou!');
          this.enterCar(car);
        } else {
          this.toast('A ligação direta falhou. Tente de novo.', 'bad');
          if (car.alarm) this.triggerAlarm(car);
        }
      }, 4000);
      return;
    }
    car.unlocked = true;
    this.enterCar(car);
  }
  enterCar(car) {
    const p = this.player;
    if (car.battery <= 2) { this.toast('🔋 Bateria morta. O carro não liga.', 'bad'); }
    else if (car.fuel <= 0) { this.toast('⛽ Tanque vazio!', 'bad'); }
    else this.toast('🚗 Você entrou no carro. WASD dirige, H buzina, E sai.');
    p.vehicleId = car.id;
    car.driverId = 'self';
    this.emit('carChanged', { car: { ...car } });
  }
  triggerAlarm(car) {
    car.alarm = false;
    this.toast('🚨 ALARME DO CARRO DISPAROU!', 'bad');
    this.makeNoise(car.x, car.y, 900);
    setTimeout(() => this.makeNoise(car.x, car.y, 900), 2500);
  }
  honk() {
    const p = this.player;
    if (p.vehicleId == null) return;
    const car = this.world.cars[p.vehicleId];
    this.makeNoise(car.x, car.y, 700);
    this.toast('📯 BIIIIP! (os zumbis ouviram)');
  }
  refuelCar(car) {
    const galao = this.invFind('galao');
    if (!galao || galao.fuel <= 0) { this.toast('Precisa de um galão com gasolina.', 'bad'); return; }
    const add = Math.min(40 - car.fuel, galao.fuel);
    car.fuel += add; galao.fuel -= add;
    this.player.busy = 3; this.player.busyLabel = 'Abastecendo…';
    this.toast(`⛽ +${add.toFixed(0)}L no tanque (${car.fuel.toFixed(0)}L).`);
    this.emit('carChanged', { car: { ...car } });
  }
  siphonCar(car) {
    let galao = this.invFind('galao');
    if (!galao) { this.toast('Precisa de um galão vazio para sifonar.', 'bad'); return; }
    const take = Math.min(car.fuel, 20 - (galao.fuel || 0));
    if (take <= 0) { this.toast('Nada para sifonar (tanque ou galão cheio/vazio).', 'bad'); return; }
    car.fuel -= take; galao.fuel = (galao.fuel || 0) + take;
    this.player.busy = 3; this.player.busyLabel = 'Sifonando gasolina…';
    this.toast(`⛽ Sifonou ${take.toFixed(0)}L para o galão.`);
    this.emit('carChanged', { car: { ...car } });
  }
  repairCar(car, part) {
    const p = this.player;
    const need = {
      engine: ['chave_inglesa', 'pecas_motor', 'Motor'],
      tires: [null, 'pneu_reserva', 'Pneus'],
      battery: ['chave_inglesa', 'bateria_carro', 'Bateria'],
    }[part];
    if (!need) return;
    if (car[part] >= 95) { this.toast(`${need[2]} já está ótimo.`); return; }
    if (need[0] && !this.invFind(need[0])) { this.toast(`Precisa de ${itemDef(need[0]).name}.`, 'bad'); return; }
    if (!this.invFind(need[1])) { this.toast(`Precisa de ${itemDef(need[1]).name}.`, 'bad'); return; }
    this.removeItem(need[1], 1);
    car[part] = clamp(car[part] + 55, 0, 100);
    p.busy = 4; p.busyLabel = `Reparando ${need[2].toLowerCase()}…`;
    this.makeNoise(car.x, car.y, 160);
    this.toast(`🔧 ${need[2]} reparado (${Math.round(car[part])}%).`);
    this.emit('carChanged', { car: { ...car } });
  }
  updateDriving(dt, input) {
    const p = this.player;
    const car = this.world.cars[p.vehicleId];
    if (!car) { p.vehicleId = null; return; }
    const canRun = car.fuel > 0 && car.battery > 2 && car.engine > 3;
    const maxSpeed = 330 * clamp(car.engine / 100, .25, 1) * clamp(car.tires / 100, .4, 1);
    if (canRun && input.up) car.speed += 190 * dt;
    if (input.down) car.speed -= (car.speed > 0 ? 320 : 110) * dt;
    car.speed *= Math.pow(.35, dt); // atrito
    car.speed = clamp(car.speed, -110, maxSpeed);
    if (Math.abs(car.speed) > 4) {
      const steer = (input.left ? -1 : 0) + (input.right ? 1 : 0);
      car.angle += steer * dt * 1.9 * clamp(Math.abs(car.speed) / 160, 0, 1) * Math.sign(car.speed);
      // Consumo de combustível + desgaste
      car.fuel = Math.max(0, car.fuel - Math.abs(car.speed) / 330 * dt * .55);
      car.engine = Math.max(0, car.engine - dt * .012);
      car.tires = Math.max(0, car.tires - dt * .02);
      car.battery = Math.max(0, car.battery - dt * .004);
      // Pane: motor ruim pode apagar
      if (car.engine < 25 && this.rng() < dt * .05) {
        car.speed = 0;
        this.toast('🚗💨 O motor apagou! Condição crítica.', 'bad');
        this.makeNoise(car.x, car.y, 300);
      }
      this.makeNoiseThrottled(car.x, car.y, 300 + Math.abs(car.speed), 'motor');
    }
    const nx = car.x + Math.cos(car.angle) * car.speed * dt;
    const ny = car.y + Math.sin(car.angle) * car.speed * dt;
    // Colisão do carro com o mundo (testa os cantos)
    const corners = [[30, 14], [30, -14], [-30, 14], [-30, -14]];
    let blocked = false;
    for (const [lx, ly] of corners) {
      const wx = nx + lx * Math.cos(car.angle) - ly * Math.sin(car.angle);
      const wy = ny + lx * Math.sin(car.angle) + ly * Math.cos(car.angle);
      if (this.world.isSolidTile(Math.floor(wx / TILE), Math.floor(wy / TILE))) blocked = true;
    }
    if (blocked) {
      if (Math.abs(car.speed) > 90) {
        car.engine = Math.max(0, car.engine - 9);
        car.tires = Math.max(0, car.tires - 5);
        p.hp -= 5;
        this.makeNoise(car.x, car.y, 520);
        this.toast('💥 Você bateu o carro!', 'bad');
      }
      car.speed = 0;
    } else { car.x = nx; car.y = ny; }
    p.x = car.x; p.y = car.y; p.angle = car.angle;
    // Atropelar zumbis
    if (Math.abs(car.speed) > 55) {
      for (const z of this.zombies) {
        if (z.state === 'dead') continue;
        if (Math.hypot(z.x - car.x, z.y - car.y) < 42) {
          this.damageZombie(z, Math.abs(car.speed) * .45, .9, 'carro');
          car.speed *= .82;
          car.engine = Math.max(0, car.engine - 1.2);
          this.makeNoise(car.x, car.y, 380);
        }
      }
    }
    if (car.fuel <= 0 && Math.abs(car.speed) < 2) this.toast('⛽ Sem combustível!', 'bad');
  }
  makeNoiseThrottled(x, y, radius, label) {
    const now = performance.now();
    if (now - (this._noiseT || 0) < 900) return;
    this._noiseT = now;
    this.makeNoise(x, y, radius, label);
  }

  // ---------- Sobrevivência / moodles ----------
  isNight() { return this.time < 5.5 || this.time > 19.5; }
  darkness() {
    // 0 = dia claro, 1 = noite fechada
    const t = this.time;
    if (t >= 7 && t <= 18) return 0;
    if (t > 18 && t < 20) return (t - 18) / 2;
    if (t >= 20 || t < 4.5) return 1;
    return 1 - (t - 4.5) / 2.5;
  }
  moodles() {
    const p = this.player, out = [];
    const add = id => out.push({ id, ...MOODLES[id] });
    if (p.hunger > 78) add('bem_alimentado');
    if (p.thirst > 78) add('hidratado');
    if (p.hunger < 22) add('faminto');
    if (p.thirst < 22) add('sedento');
    if (p.stamina < 14) add('exausto');
    if (p.sleep < 24) add('sonolento');
    if (p.panic > 55) add('panico');
    if (p.mood < 32) add('entediado');
    if (p.mood < 14) add('deprimido');
    if (p.wounds.some(w => w.bleeding)) add('sangrando');
    else if (p.wounds.length) add('ferido');
    if (p.infected > 6) add('infectado');
    if (p.infected > 20) add('febre');
    if (p.buffs.bebado > 0) add('bebado');
    if (p.buffs.analgesico > 0) add('analgesico');
    if (this.raining && !this.insideBuilding()) add('molhado');
    if (this.carryWeight() > this.carryCapacity()) add('sobrecarregado');
    if (p.panic > 75 && p.stamina > 30) add('adrenalina');
    return out;
  }
  updateSurvival(dt) {
    const p = this.player;
    if (p.dead) return;
    const hourRate = dt / 30; // 1h de jogo = 30s reais
    p.hunger = clamp(p.hunger - hourRate * 2.1 * (p.running ? 1.6 : 1), 0, 100);
    p.thirst = clamp(p.thirst - hourRate * 2.9 * (p.running ? 1.7 : 1), 0, 100);
    p.sleep = clamp(p.sleep - hourRate * 4.4, 0, 100);
    p.panic = clamp(p.panic - dt * 2.2, 0, 100);
    // Humor: cai com fome/sede/tédio, sobe com conforto
    p.mood = clamp(p.mood + dt * ((p.hunger > 60 && p.thirst > 60 ? .12 : -.25) + (this.insideBuilding() ? .05 : 0)), 0, 100);
    // Estamina
    const regen = (p.thirst > 60 ? 9 : 5.5) * (p.sleep < 20 ? .55 : 1);
    if (!p.running) p.stamina = clamp(p.stamina + regen * dt, 0, 100);
    // Ferimentos
    for (const w of [...p.wounds]) {
      if (w.bleeding) p.hp -= dt * .55;
      if (!w.bandaged && !w.disinfected && this.rng() < dt * .004) w.infectedWound = true;
      if (w.infectedWound) p.hp -= dt * .3;
      w.heal += dt * (w.bandaged ? 1 : .35) * (w.disinfected ? 1.5 : 1) * (p.hunger > 50 ? 1.3 : .7);
      const need = w.kind === 'mordida' ? 900 : w.kind === 'laceração' ? 600 : 320;
      if (w.heal > need) {
        p.wounds = p.wounds.filter(x => x !== w);
        this.toast(`Ferimento curado (${w.part}).`, 'good');
      }
    }
    // Infecção Knox progride e mata em ~2-3 dias
    if (p.infected > 0) {
      p.infected += hourRate;
      if (p.infected > 14) p.hp -= dt * (p.infected > 30 ? .5 : .14);
      if (p.infected > 20) { p.hunger = clamp(p.hunger - hourRate * 3, 0, 100); p.thirst = clamp(p.thirst - hourRate * 4, 0, 100); }
    }
    if (p.hunger <= 0) p.hp -= dt * .35;
    if (p.thirst <= 0) p.hp -= dt * .55;
    if (p.sleep <= 0) { p.stamina = clamp(p.stamina - dt * 2, 0, 100); p.mood = clamp(p.mood - dt * .4, 0, 100); }
    // Regeneração lenta se bem alimentado e sem sangrar
    if (p.hunger > 55 && p.thirst > 45 && !p.wounds.some(w => w.bleeding) && p.hp < 100)
      p.hp = clamp(p.hp + dt * .16, 0, 100);
    for (const k of Object.keys(p.buffs)) { p.buffs[k] -= dt; if (p.buffs[k] <= 0) delete p.buffs[k]; }
    // Lanterna consome bateria
    if (p.flashlight) {
      const fl = this.invFind('lanterna');
      if (fl) { fl.battery -= dt * .55; if (fl.battery <= 0) { fl.battery = 0; p.flashlight = false; this.toast('🔦 A lanterna apagou (sem bateria).', 'bad'); } }
    }
    this.checkDeath(p.infected > 14 ? 'a infecção' : p.hunger <= 0 ? 'fome' : p.thirst <= 0 ? 'sede' : 'ferimentos');
  }
  checkDeath(cause) {
    const p = this.player;
    if (!p.dead && p.hp <= 0) {
      p.hp = 0; p.dead = true;
      this.emit('died', { cause, day: this.day, kills: this.kills });
    }
  }

  // ---------- Eventos aleatórios (host) ----------
  randomEvent() {
    const total = RANDOM_EVENTS.reduce((s, e) => s + e.weight, 0);
    let r = this.rng() * total, ev = RANDOM_EVENTS[0];
    for (const e of RANDOM_EVENTS) { r -= e.weight; if (r <= 0) { ev = e; break; } }
    const p = this.player;
    this.toast(`🎲 ${ev.name}: ${ev.desc}`, ev.id === 'aviao' ? '' : 'bad');
    this.emit('randomEvent', { id: ev.id, name: ev.name, desc: ev.desc });
    switch (ev.id) {
      case 'helicoptero':
        this.makeNoise(p.x, p.y, 1500);
        setTimeout(() => this.makeNoise(p.x, p.y, 1500), 6000);
        break;
      case 'tiros_distantes': {
        const a = this.rng() * Math.PI * 2, d = 700 + this.rng() * 500;
        this.makeNoise(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 1100);
        break;
      }
      case 'queda_energia':
        this.power = false;
        break;
      case 'chuva':
        this.raining = true; this.rainUntil = this.day * 24 + this.time + 3;
        break;
      case 'casa_alarme': {
        const b = this.world.buildings[Math.floor(this.rng() * this.world.buildings.length)];
        this.makeNoise((b.x + b.w / 2) * TILE, (b.y + b.h / 2) * TILE, 1000);
        break;
      }
      case 'horda_migrando': {
        const a = this.rng() * Math.PI * 2;
        const hx = clamp(p.x + Math.cos(a) * 900, 200, MAP_W * TILE - 200);
        const hy = clamp(p.y + Math.sin(a) * 900, 200, MAP_H * TILE - 200);
        for (let i = 0; i < 16; i++) {
          const z = this.spawnZombie(hx + (this.rng() - .5) * 220, hy + (this.rng() - .5) * 220);
          z.state = 'investigate'; z.tx = p.x; z.ty = p.y; z.alertT = 60;
        }
        break;
      }
      case 'grito': {
        const a = this.rng() * Math.PI * 2;
        this.makeNoise(p.x + Math.cos(a) * 600, p.y + Math.sin(a) * 600, 900);
        break;
      }
    }
  }

  // ---------- Loop principal ----------
  update(dt, input) {
    const p = this.player;
    dt = Math.min(dt, .05);
    // Relógio: 1h de jogo = 30s reais (dia completo = 12 min)
    const prevDay = this.day;
    this.advanceTime(dt / 30);
    if (this.raining && this.day * 24 + this.time > this.rainUntil) { this.raining = false; this.toast('🌤️ A chuva parou.'); }
    p.attackCd -= dt; p.pushCd -= dt; p.hurtCd -= dt;
    p.swingAnim = Math.max(0, p.swingAnim - dt * 5);
    if (p.busy > 0) p.busy -= dt;

    if (!p.dead && p.vehicleId != null) {
      this.updateDriving(dt, input);
    } else if (!p.dead) {
      this.updatePlayerMove(dt, input);
    }
    if (this.isHost) {
      this.updateZombies(dt);
      this.eventTimer -= dt;
      if (this.eventTimer <= 0) { this.eventTimer = 150 + this.rng() * 240; this.randomEvent(); }
      // Reposição lenta de zumbis longe dos jogadores (teto p/ performance)
      this.spawnTimer -= dt;
      const alive = this.zombies.filter(z => z.state !== 'dead').length;
      if (this.spawnTimer <= 0 && alive < 150) {
        this.spawnTimer = 20;
        const a = this.rng() * Math.PI * 2, d = 1100 + this.rng() * 600;
        const x = clamp(p.x + Math.cos(a) * d, 160, MAP_W * TILE - 160);
        const y = clamp(p.y + Math.sin(a) * d, 160, MAP_H * TILE - 160);
        if (!this.world.collide(x, y, 12)) this.spawnZombie(x, y);
      }
      // Limpa cadáveres antigos da lista (containers permanecem)
      if (this.zombies.length > 260) this.zombies = this.zombies.filter(z => z.state !== 'dead');
    }
    this.updateSurvival(dt);
    // Efeitos
    this.tracers = this.tracers.filter(t => (t.t -= dt) > 0);
    this.particles = this.particles.filter(pt => { pt.t -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; return pt.t > 0; });
    this.floaters = this.floaters.filter(f => { f.t -= dt; f.y -= dt * 22; return f.t > 0; });
    this.noises = this.noises.filter(n => (n.t += dt) < 1.2);
  }

  updatePlayerMove(dt, input) {
    const p = this.player;
    let dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    if (input.joyX || input.joyY) { dx = input.joyX; dy = input.joyY; }
    const len = Math.hypot(dx, dy);
    p.moving = len > .1;
    p.aim = !!input.aim;
    p.crouch = !!input.crouch;
    const overloaded = this.carryWeight() > this.carryCapacity();
    p.running = !!input.run && p.moving && !p.crouch && !p.aim && p.stamina > 2 && !overloaded;
    let speed = 148;
    if (p.crouch) speed = 74;
    if (p.aim) speed = 82;
    if (p.running) speed = 252;
    if (overloaded) speed *= .62;
    if (p.buffs.bebado) speed *= .9;
    if (p.wounds.some(w => w.part.includes('perna') || w.part.includes('pé'))) speed *= .78;
    const shoe = p.clothing.pes;
    if (shoe && CLOTHING[shoe.id].speedBonus) speed *= 1 + CLOTHING[shoe.id].speedBonus;
    if (p.moving) {
      dx /= Math.max(1, len); dy /= Math.max(1, len);
      if (p.buffs.bebado) { const wob = Math.sin(performance.now() / 380) * .35; const c = Math.cos(wob), s = Math.sin(wob); const ndx = dx * c - dy * s; dy = dx * s + dy * c; dx = ndx; }
      this.world.tryMove(p, dx * speed * dt, dy * speed * dt, 13);
      if (p.running) p.stamina = clamp(p.stamina - dt * 7.5, 0, 100);
      // Barulho dos passos
      p.stepNoiseT -= dt;
      if (p.stepNoiseT <= 0) {
        p.stepNoiseT = p.running ? .32 : .5;
        const radius = p.crouch ? 42 : p.running ? 300 : 120;
        this.makeNoiseThrottled(p.x, p.y, radius * (this.raining ? 1.25 : 1), 'passos');
      }
    }
    // Direção: mira no mouse ou direção do movimento
    if (p.aim || input.mouseAim) p.angle = input.aimAngle;
    else if (p.moving) p.angle = Math.atan2(dy, dx);
  }

  // Snapshot compacto de zumbis p/ rede: [id,x,y,angle,estado]
  zombieSnapshot() {
    return this.zombies.filter(z => z.state !== 'dead').map(z => [
      z.id, Math.round(z.x), Math.round(z.y), Math.round(z.angle * 100) / 100,
      z.state === 'down' ? 3 : z.state === 'chase' ? 2 : z.state === 'investigate' ? 1 : 0,
      z.kind === 'corredor' ? 1 : z.kind === 'brutamontes' ? 2 : 0,
    ]);
  }
  applyZombieSnapshot(list) {
    const seen = new Set();
    for (const [id, x, y, angle, state, kind] of list) {
      seen.add(id);
      let z = this.zombies.find(zz => zz.id === id);
      if (!z) {
        z = { id, x, y, angle, kind: kind === 1 ? 'corredor' : kind === 2 ? 'brutamontes' : 'normal',
          hp: 100, state: 'wander', tx: x, ty: y, anim: Math.random() * 10, shirt: '#5a6b4a', attackCd: 0, downT: 0 };
        this.zombies.push(z);
      }
      z.tx = x; z.ty = y; z.tangle = angle;
      z.state = state === 3 ? 'down' : state === 2 ? 'chase' : state === 1 ? 'investigate' : 'wander';
    }
    for (const z of this.zombies) if (!seen.has(z.id) && z.state !== 'dead') z.state = 'dead';
  }
  interpolateRemoteZombies(dt) {
    for (const z of this.zombies) {
      if (z.tx == null || z.state === 'dead') continue;
      const k = Math.min(1, dt * 10);
      z.x += (z.tx - z.x) * k; z.y += (z.ty - z.y) * k;
      if (z.tangle != null) z.angle += angDiff(z.tangle, z.angle) * k;
      z.anim += dt * 6;
    }
  }
}
