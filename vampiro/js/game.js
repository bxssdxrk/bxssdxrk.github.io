// Noite Eterna — motor do jogo (canvas 2D, pooling, grade espacial)
import { WEAPONS, PASSIVES, EVOLUTIONS, ENEMIES } from './data.js?v=4';
import { sprite, spriteWhite, drawSprite } from './sprites.js?v=4';

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const irand = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const dist2 = (x1, y1, x2, y2) => { const dx = x2 - x1, dy = y2 - y1; return dx * dx + dy * dy; };
const hash2 = (x, y) => { let h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); };
const WDEF = Object.fromEntries(WEAPONS.map(w => [w.id, w]));
const PDEF = Object.fromEntries(PASSIVES.map(p => [p.id, p]));
const EDEF = Object.fromEntries(ENEMIES.map(e => [e.id, e]));
const EIDX = Object.fromEntries(ENEMIES.map((e, i) => [e.id, i]));
export const DAWN_TIME = 15 * 60;

function weaponStats(id, lvl, evolved) {
  const d = WDEF[id], s = {};
  for (const k in d.base) s[k] = d.base[k] + (d.per[k] || 0) * (lvl - 1);
  if (!['pentagram','garlic'].includes(id)) s.amount += Math.floor((lvl - 1) / 3);
  if (evolved) { s.dmg *= 1.9; s.cd *= 0.72; s.amount += 1; s.area *= 1.35; s.dur *= 1.4; s.pierce += 2; }
  return s;
}

export class Game {
  constructor(canvas, audio, opts) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.audio = audio; this.opts = opts;
    this.character = opts.character; this.stage = opts.stage;
    this.meta = opts.meta || {}; this.settings = opts.settings || {};
    this.net = opts.net || { mode: 'solo' }; // solo|host|guest
    this.running = false; this.paused = false; this.over = false;
    this.time = 0; this.kills = 0; this.gold = 0; this.level = 1;
    this.xp = 0; this.xpNeed = this.xpFor(1); this.pendingLevels = 0;
    this.rerolls = 1 + (this.meta.rerolls || 0); this.banishes = 1; this.skips = 1;
    this.revives = this.meta.revives || 0; this.banned = new Set();
    this.endless = false; this.victoryShown = false;
    this.cam = { x: 0, y: 0, shake: 0 };
    this.keys = {}; this.inputVec = { x: 0, y: 0 };
    this.enemies = []; this.projs = []; this.gems = []; this.pickups = [];
    this.particles = []; this.numbers = []; this.pools = []; this.fx = [];
    this.grid = new Map(); this.enemySeq = 1;
    this.spawnTimer = 0; this.patternTimer = 40; this.eliteTimer = 100;
    this.bossAt = [300, 600, 870]; this.boss = null;
    this.pickupTimer = rand(25, 40);
    this.remote = null; this.snapTimer = 0; this.stateTimer = 0;
    this.combo = 0; this.comboTimer = 0;
    this.weapons = [{ id: this.character.weapon, lvl: 1, evolved: false, timer: 0.3, angle: 0 }];
    this.passives = {}; // id -> lvl
    this.player = {
      x: 0, y: 0, vx: 0, vy: 0, face: 1, moveAng: 0, moving: false,
      hp: 100, maxHp: 100, iframes: 0, hurtFlash: 0, walkPhase: 0,
    };
    this.recalcStats(true);
    this.player.hp = this.player.maxHp;
    this.makeGroundTile();
    this.resize();
    this._onResize = () => this.resize();
    addEventListener('resize', this._onResize);
    this._last = 0;
    this._loop = t => {
      if (!this.running) return;
      const dt = Math.min(0.05, (t - this._last) / 1000 || 0.016);
      this._last = t;
      if (!this.paused && !this.over) this.update(dt);
      this.render();
      requestAnimationFrame(this._loop);
    };
  }

  xpFor(lvl) { return Math.round(5 + lvl * 4 + Math.pow(lvl, 1.7)); }

  recalcStats(init = false) {
    const s = {
      might: 1, area: 1, projSpeed: 1, duration: 1, amount: 0, cooldown: 1,
      moveSpeed: 1, maxHp: 100, regen: 0, armor: 0, luck: 1, magnet: 70,
      xpGain: 1, greed: 1,
    };
    const apply = (per, mult = 1) => {
      for (const k in per) {
        if (k === 'maxHp' || k === 'regen' || k === 'armor' || k === 'amount') s[k] += per[k] * mult;
        else if (k === 'magnet') s.magnet *= (1 + per[k] * mult);
        else if (s[k] !== undefined) s[k] += per[k] * mult;
      }
    };
    if (this.character.stats) apply(this.character.stats);
    apply(this.meta.per || {});
    for (const id in this.passives) apply(PDEF[id].per, this.passives[id]);
    s.cooldown = Math.max(0.35, s.cooldown);
    const oldMax = this.player.maxHp;
    this.stats = s;
    this.player.maxHp = Math.round(s.maxHp);
    if (!init && this.player.maxHp > oldMax) this.player.hp += this.player.maxHp - oldMax;
    this.player.hp = Math.min(this.player.hp, this.player.maxHp);
  }

  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.W = innerWidth; this.H = innerHeight;
    this.cv.width = this.W * dpr; this.cv.height = this.H * dpr;
    this.cv.style.width = this.W + 'px'; this.cv.style.height = this.H + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
  }

  makeGroundTile() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'), p = this.stage.palette;
    g.imageSmoothingEnabled = false;
    g.fillStyle = p.ground; g.fillRect(0, 0, 256, 256);
    const groundImg = sprite(this.stage.decor === 'shelves' ? 'ground_library' : 'ground_forest');
    if (groundImg) {
      for (let x = 0; x < 256; x += 64) for (let y = 0; y < 256; y += 64) g.drawImage(groundImg, x, y, 64, 64);
      g.fillStyle = this.stage.decor === 'shelves' ? 'rgba(16,8,28,0.42)' : 'rgba(4,14,8,0.38)';
      g.fillRect(0, 0, 256, 256);
    }
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(${irand(0,255)},${irand(0,255)},${irand(0,255)},${rand(0.02,0.06)})`;
      g.fillRect(rand(0,256), rand(0,256), rand(1,3), rand(1,3));
    }
    g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1;
    if (this.stage.decor === 'shelves') {
      for (let i = 0; i <= 256; i += 64) { g.beginPath(); g.moveTo(i,0); g.lineTo(i,256); g.stroke(); g.beginPath(); g.moveTo(0,i); g.lineTo(256,i); g.stroke(); }
      g.fillStyle = 'rgba(255,210,130,0.05)'; g.fillRect(0,0,256,128);
    } else {
      for (let i = 0; i < 40; i++) {
        g.strokeStyle = `rgba(90,160,90,${rand(0.15,0.4)})`;
        const x = rand(0,256), y = rand(0,256);
        g.beginPath(); g.moveTo(x,y); g.lineTo(x+rand(-3,3), y-rand(4,9)); g.stroke();
      }
    }
    this.groundTile = c;
  }

  start() {
    this.running = true; this._last = performance.now();
    requestAnimationFrame(this._loop);
    // leva inicial simpática
    for (let i = 0; i < 8; i++) this.spawnEnemy('bat');
  }
  destroy() { this.running = false; removeEventListener('resize', this._onResize); }
  setPaused(p) { this.paused = p; this._last = performance.now(); }

  // ---------- entrada ----------
  moveVector() {
    let x = this.inputVec.x, y = this.inputVec.y;
    if (this.keys['a'] || this.keys['arrowleft']) x -= 1;
    if (this.keys['d'] || this.keys['arrowright']) x += 1;
    if (this.keys['w'] || this.keys['arrowup']) y -= 1;
    if (this.keys['s'] || this.keys['arrowdown']) y += 1;
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    return { x, y, mag: Math.min(1, m) };
  }

  // ---------- spawns ----------
  hpScale() { const t = this.time / 60; return 1 + t * 0.55 + Math.pow(Math.max(0, t - 8), 2) * 0.09; }
  dmgScale() { return 1 + (this.time / 60) * 0.12; }

  spawnEnemy(type, x, y, opts = {}) {
    const d = EDEF[type]; if (!d) return null;
    if (x === undefined) {
      const a = rand(0, TAU), r = Math.max(this.W, this.H) * 0.62 + rand(0, 120);
      x = this.player.x + Math.cos(a) * r; y = this.player.y + Math.sin(a) * r;
    }
    const elite = !!opts.elite, boss = !!opts.boss;
    const hp = d.hp * this.hpScale() * (elite ? 14 : boss ? 1 : 1) * (this.net.mode !== 'solo' ? 1.6 : 1);
    const e = {
      id: this.enemySeq++, type, x, y, vx: 0, vy: 0,
      hp, maxHp: hp, speed: d.speed * rand(0.85, 1.15) * (elite ? 0.8 : 1),
      dmg: d.dmg * this.dmgScale() * (elite ? 2 : 1), xp: d.xp * (elite ? 20 : boss ? 60 : 1),
      r: d.radius * (elite ? 1.9 : boss ? 2.6 : rand(0.9, 1.1)),
      elite, boss, flash: 0, knockX: 0, knockY: 0, phase: rand(0, TAU),
      touchCd: 0, slow: 0, dead: false, wob: rand(0.7, 1.3),
    };
    this.enemies.push(e);
    if (boss) { this.boss = e; this.opts.onToast?.(`⚠ ${d.name} despertou! ⚠`); this.audio.sfx('thunder'); this.shake(10); }
    else if (elite) this.opts.onToast?.('✨ Um elite apareceu! Derrube-o pelo baú!');
    return e;
  }

  director(dt) {
    if (this.net.mode === 'guest') return;
    const t = this.time;
    this.spawnTimer -= dt;
    const cap = Math.min(320, 40 + t * 0.55);
    if (this.spawnTimer <= 0 && this.enemies.length < cap) {
      this.spawnTimer = Math.max(0.12, 1.5 - t * 0.0035);
      const batch = 1 + Math.floor(t / 75);
      for (let i = 0; i < batch; i++) this.spawnEnemy(this.pickType());
    }
    this.patternTimer -= dt;
    if (this.patternTimer <= 0) {
      this.patternTimer = rand(38, 55);
      const kind = irand(0, 2), type = this.pickType();
      if (kind === 0) { // anel
        const n = 24 + Math.floor(t / 20);
        for (let i = 0; i < n; i++) { const a = i / n * TAU; this.spawnEnemy(type, this.player.x + Math.cos(a) * 520, this.player.y + Math.sin(a) * 520); }
        this.opts.onToast?.('🦇 Eles cercaram você!');
      } else if (kind === 1) { // parede
        const a = rand(0, TAU), px = Math.cos(a), py = Math.sin(a);
        for (let i = -14; i <= 14; i++) this.spawnEnemy(type, this.player.x + px * 560 - py * i * 34, this.player.y + py * 560 + px * i * 34);
        this.opts.onToast?.('🧟 Uma parede de monstros se aproxima!');
      } else { // enxame rápido
        for (let i = 0; i < 40; i++) this.spawnEnemy('bat');
        this.opts.onToast?.('🦇 Enxame de morcegos!');
      }
    }
    this.eliteTimer -= dt;
    if (this.eliteTimer <= 0) { this.eliteTimer = rand(55, 80); this.spawnEnemy(this.time > 480 ? 'brute' : 'wolf', undefined, undefined, { elite: true }); }
    if (this.bossAt.length && t >= this.bossAt[0]) { this.bossAt.shift(); this.spawnEnemy('boss', undefined, undefined, { boss: true }); }
    this.pickupTimer -= dt;
    if (this.pickupTimer <= 0) {
      this.pickupTimer = rand(30, 55);
      const kinds = ['chicken', 'magnet', 'bomb', 'gold', 'gold'];
      const a = rand(0, TAU), r = rand(200, 460);
      this.pickups.push({ kind: kinds[irand(0, kinds.length - 1)], x: this.player.x + Math.cos(a) * r, y: this.player.y + Math.sin(a) * r, phase: rand(0, TAU) });
    }
  }

  pickType() {
    const t = this.time, pool = [['bat', 10]];
    if (t > 35) pool.push(['skeleton', 8]);
    if (t > 110) pool.push(['zombie', 7]);
    if (t > 210) pool.push(['ghost', 6]);
    if (t > 330) pool.push(['wolf', 6]);
    if (t > 450) pool.push(['mummy', 5]);
    if (t > 600) pool.push(['brute', 2.2]);
    let sum = 0; for (const [, w] of pool) sum += w;
    let r = Math.random() * sum;
    for (const [id, w] of pool) { r -= w; if (r <= 0) return id; }
    return 'bat';
  }

  // ---------- grade espacial ----------
  rebuildGrid() {
    this.grid.clear();
    for (const e of this.enemies) {
      const k = Math.floor(e.x / 72) + ',' + Math.floor(e.y / 72);
      let a = this.grid.get(k); if (!a) { a = []; this.grid.set(k, a); }
      a.push(e);
    }
  }
  enemiesNear(x, y, r) {
    const out = [], c = 72;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
    const y0 = Math.floor((y - r) / c), y1 = Math.floor((y + r) / c);
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
      const a = this.grid.get(gx + ',' + gy); if (!a) continue;
      for (const e of a) if (!e.dead && dist2(x, y, e.x, e.y) < (r + e.r) * (r + e.r)) out.push(e);
    }
    return out;
  }
  nearestEnemy(x, y, maxR = 900) {
    let best = null, bd = maxR * maxR;
    for (const e of this.enemies) { if (e.dead) continue; const d = dist2(x, y, e.x, e.y); if (d < bd) { bd = d; best = e; } }
    return best;
  }

  shake(n) { if (this.settings.shake !== false) this.cam.shake = Math.max(this.cam.shake, n); }

  burst(x, y, color, n = 10, speed = 160, life = 0.5, size = 3) {
    for (let i = 0; i < n; i++) {
      if (this.particles.length > 900) return;
      const a = rand(0, TAU), s = rand(0.2, 1) * speed;
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30, life: rand(0.5, 1) * life, maxLife: life, color, size: rand(0.5, 1.4) * size, grav: 220 });
    }
  }
  dmgNumber(x, y, val, crit, color) {
    if (this.settings.dmgnum === false || this.numbers.length > 120) return;
    this.numbers.push({ x: x + rand(-8, 8), y: y - 14, val: Math.round(val), crit, color: color || (crit ? '#ffd94d' : '#fff'), life: 0.75, vy: -62 });
  }

  damageEnemy(e, dmg, knock = 0, ang = 0, color) {
    if (e.dead) return;
    const crit = Math.random() < 0.08 * this.stats.luck;
    if (crit) dmg *= 1.9;
    if (this.net.mode === 'guest') {
      this.net.coop?.send('dmg', { id: e.id, dmg: Math.round(dmg) });
      e.flash = 0.1; this.dmgNumber(e.x, e.y, dmg, crit, color);
      this.audio.sfx('hit');
      return;
    }
    e.hp -= dmg; e.flash = 0.12;
    if (knock && !e.boss) { const k = knock * (e.elite ? 0.25 : 1); e.knockX += Math.cos(ang) * k; e.knockY += Math.sin(ang) * k; }
    this.dmgNumber(e.x, e.y, dmg, crit, color);
    this.audio.sfx('hit');
    if (e.hp <= 0) this.killEnemy(e);
  }

  killEnemy(e) {
    e.dead = true; this.kills++;
    const d = EDEF[e.type];
    this.burst(e.x, e.y, d.color, e.elite || e.boss ? 46 : 12, e.boss ? 320 : 180, 0.65, e.boss ? 5 : 3);
    this.audio.sfx('kill');
    // gema de XP (fundida em valores maiores)
    const val = e.xp;
    this.gems.push({ x: e.x, y: e.y, val, vx: rand(-40, 40), vy: rand(-40, 40), magnet: false, phase: rand(0, TAU) });
    if (Math.random() < 0.02 * this.stats.luck) this.pickups.push({ kind: 'gold', x: e.x, y: e.y, phase: 0 });
    if (Math.random() < 0.004 * this.stats.luck) this.pickups.push({ kind: 'chicken', x: e.x, y: e.y, phase: 0 });
    if (e.elite || e.boss) {
      this.pickups.push({ kind: 'chest', x: e.x, y: e.y, phase: 0, boss: e.boss });
      this.shake(e.boss ? 14 : 7);
      if (e.boss) { this.boss = null; this.opts.onToast?.('🏆 Chefe derrotado! Pegue o baú!'); }
    }
    if (this.gems.length > 500) { // funde gemas antigas p/ performance
      let total = 0; const keep = this.gems.splice(0, 250);
      for (const g of keep) total += g.val;
      this.gems.push({ x: keep[0].x, y: keep[0].y, val: total, vx: 0, vy: 0, magnet: false, phase: 0, big: true });
    }
  }

  gainXp(v) {
    this.xp += v * this.stats.xpGain;
    while (this.xp >= this.xpNeed) {
      this.xp -= this.xpNeed; this.level++; this.pendingLevels++;
      this.xpNeed = this.xpFor(this.level);
    }
    if (this.pendingLevels > 0 && !this.levelUpOpen) this.openLevelUp();
  }

  healPlayer(v) {
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + v);
    this.dmgNumber(this.player.x, this.player.y - 20, v, false, '#7dff8a');
  }

  // ---------- armas ----------
  fireWeapons(dt) {
    const p = this.player, st = this.stats;
    for (const w of this.weapons) {
      const s = weaponStats(w.id, w.lvl, w.evolved);
      const dmg = s.dmg * st.might, amount = Math.round(s.amount + st.amount);
      const area = s.area * st.area, dur = s.dur * st.duration;
      if (w.id === 'garlic') { // aura contínua
        w.tick = (w.tick || 0) - dt;
        if (w.tick <= 0) {
          w.tick = 0.45;
          for (const e of this.enemiesNear(p.x, p.y, area)) {
            this.damageEnemy(e, dmg, 60, Math.atan2(e.y - p.y, e.x - p.x), '#b6ff7d');
            if (w.evolved) this.healPlayer(0.35);
          }
        }
        continue;
      }
      if (w.id === 'books') continue; // órbita tratada no update
      w.timer -= dt;
      if (w.timer > 0) continue;
      w.timer = s.cd * st.cooldown;
      const def = WDEF[w.id];
      if (w.id === 'whip') {
        w.flip = !w.flip;
        const dir = (w.flip ? 1 : -1) * p.face;
        this.fx.push({ kind: 'slash', x: p.x + dir * area * 0.55, y: p.y, dir, r: area, life: 0.22, maxLife: 0.22, color: w.evolved ? '#ff4d6d' : def.color });
        this.audio.sfx('slash');
        for (const e of this.enemiesNear(p.x + dir * area * 0.55, p.y, area * 0.85)) {
          if (Math.sign(e.x - p.x) === dir || Math.abs(e.x - p.x) < 26) {
            this.damageEnemy(e, dmg, s.knock || 260, dir > 0 ? 0 : Math.PI, '#ffb3c2');
            if (w.evolved) this.healPlayer(0.6);
          }
        }
        if (amount > 1) { // segundo golpe do outro lado
          const d2 = -dir;
          this.fx.push({ kind: 'slash', x: p.x + d2 * area * 0.55, y: p.y, dir: d2, r: area, life: 0.22, maxLife: 0.22, color: def.color, delay: 0.12 });
          for (const e of this.enemiesNear(p.x + d2 * area * 0.55, p.y, area * 0.85))
            if (Math.sign(e.x - p.x) === d2 || Math.abs(e.x - p.x) < 26) this.damageEnemy(e, dmg, s.knock || 260, d2 > 0 ? 0 : Math.PI);
        }
      } else if (w.id === 'missile' || w.id === 'fireball') {
        for (let i = 0; i < amount; i++) {
          const t = this.nearestEnemy(p.x, p.y, 760);
          const a = t ? Math.atan2(t.y - p.y, t.x - p.x) + rand(-0.14, 0.14) : rand(0, TAU);
          this.projs.push({ kind: w.id, x: p.x, y: p.y - 10, vx: Math.cos(a) * s.speed * st.projSpeed, vy: Math.sin(a) * s.speed * st.projSpeed, dmg, pierce: s.pierce, life: 2.4, r: w.id === 'fireball' ? 13 : 9, color: def.color, area, knock: s.knock || 120, hitSet: new Set(), evolved: w.evolved });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'knives') {
        const base = p.moving ? p.moveAng : (p.face > 0 ? 0 : Math.PI);
        for (let i = 0; i < amount; i++) {
          const a = base + (i - (amount - 1) / 2) * 0.13;
          this.projs.push({ kind: 'knife', x: p.x, y: p.y - 8, vx: Math.cos(a) * s.speed * st.projSpeed, vy: Math.sin(a) * s.speed * st.projSpeed, dmg, pierce: s.pierce, life: 1.6, r: 8, color: def.color, knock: 90, hitSet: new Set(), ang: a });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'axe') {
        for (let i = 0; i < amount; i++) {
          this.projs.push({ kind: 'axe', x: p.x + rand(-30, 30), y: p.y, vx: rand(-90, 90) * st.projSpeed, vy: -430 * st.projSpeed, grav: 620, dmg, pierce: 999, life: dur + 0.6, r: 16 * st.area, color: def.color, knock: 200, hitSet: new Map(), ang: 0, evolved: w.evolved });
        }
        this.audio.sfx('slash');
      } else if (w.id === 'lightning') {
        const targets = [...this.enemies].filter(e => !e.dead && dist2(p.x, p.y, e.x, e.y) < 720 * 720);
        for (let i = 0; i < amount && targets.length; i++) {
          const e = targets.splice(irand(0, targets.length - 1), 1)[0];
          this.fx.push({ kind: 'bolt', x: e.x, y: e.y, life: 0.24, maxLife: 0.24, seed: Math.random() * 100 });
          this.burst(e.x, e.y, '#ffe94d', 8, 200, 0.35, 2.5);
          for (const n of this.enemiesNear(e.x, e.y, area)) this.damageEnemy(n, n === e ? dmg : dmg * 0.5, 140, Math.atan2(n.y - e.y, n.x - e.x), '#ffe94d');
        }
        if (targets.length || amount) this.audio.sfx('thunder');
      } else if (w.id === 'holy') {
        for (let i = 0; i < amount; i++) {
          const t = this.nearestEnemy(p.x + rand(-160, 160), p.y + rand(-160, 160), 620);
          const x = t ? t.x + rand(-40, 40) : p.x + rand(-240, 240);
          const y = t ? t.y + rand(-40, 40) : p.y + rand(-240, 240);
          this.projs.push({ kind: 'holyBottle', x: p.x, y: p.y - 14, tx: x, ty: y, t: 0, dur: 0.55, dmg, area, life: 0.55, r: 9, color: def.color, poolDur: dur, evolved: w.evolved });
        }
      } else if (w.id === 'cross') {
        for (let i = 0; i < amount; i++) {
          const t = this.nearestEnemy(p.x, p.y, 700);
          const a = (t ? Math.atan2(t.y - p.y, t.x - p.x) : rand(0, TAU)) + i * 0.5;
          this.projs.push({ kind: 'cross', x: p.x, y: p.y - 10, vx: Math.cos(a) * s.speed * st.projSpeed, vy: Math.sin(a) * s.speed * st.projSpeed, dmg, pierce: 999, life: dur + 1.2, r: 15 * st.area, color: def.color, knock: 220, hitSet: new Map(), ang: 0, home: dur * 0.5, evolved: w.evolved });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'tracer') {
        for (let i = 0; i < amount; i++) {
          const a = rand(0, TAU);
          this.projs.push({ kind: 'tracer', x: p.x, y: p.y - 10, vx: Math.cos(a) * s.speed * st.projSpeed, vy: Math.sin(a) * s.speed * st.projSpeed, dmg, pierce: 999, life: dur, r: 10, color: def.color, knock: 60, hitSet: new Map(), evolved: w.evolved });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'pentagram') {
        const chance = clamp(0.35 + w.lvl * 0.08, 0, 1) * this.stats.luck;
        this.fx.push({ kind: 'pentagram', x: p.x, y: p.y, life: 1.1, maxLife: 1.1, ok: Math.random() < chance });
        this.audio.sfx('evolve');
        if (Math.random() < chance) {
          this.shake(12);
          for (const e of [...this.enemies]) {
            if (dist2(p.x, p.y, e.x, e.y) < 900 * 900) {
              if (e.boss || e.elite) this.damageEnemy(e, e.maxHp * 0.25, 0, 0, '#c77dff');
              else this.damageEnemy(e, 99999, 0, 0, '#c77dff');
            }
          }
        } else this.opts.onToast?.('🔮 O pentagrama falhou...');
      }
    }
    // livros orbitais
    const bw = this.weapons.find(w => w.id === 'books');
    if (bw) {
      const s = weaponStats('books', bw.lvl, bw.evolved);
      bw.angle = (bw.angle || 0) + dt * (bw.evolved ? 3.4 : 2.6);
      const n = Math.round(s.amount + st.amount), R = (86 + bw.lvl * 6) * st.area;
      bw.orbitR = R; bw.orbitN = n;
      for (let i = 0; i < n; i++) {
        const a = bw.angle + i / n * TAU;
        const bx = p.x + Math.cos(a) * R, by = p.y + Math.sin(a) * R * 0.82;
        for (const e of this.enemiesNear(bx, by, 30)) {
          if (!e.bookCd || this.time > e.bookCd) {
            e.bookCd = this.time + 0.42;
            this.damageEnemy(e, s.dmg * st.might, 300, a + Math.PI / 2, '#9fd8ff');
          }
        }
      }
    }
  }

  updateProjectiles(dt) {
    const p = this.player;
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const pr = this.projs[i];
      pr.life -= dt;
      if (pr.kind === 'holyBottle') {
        pr.t += dt;
        const k = Math.min(1, pr.t / pr.dur);
        pr.x = p.x + (pr.tx - p.x) * k; pr.y = (p.y - 14) + (pr.ty - p.y) * k - Math.sin(k * Math.PI) * 90;
        if (k >= 1) {
          this.pools.push({ x: pr.tx, y: pr.ty, r: pr.area, dmg: pr.dmg, life: pr.poolDur, maxLife: pr.poolDur, tick: 0, evolved: pr.evolved });
          this.burst(pr.tx, pr.ty, '#7dd7ff', 14, 160, 0.4, 3);
          this.audio.sfx('hit');
          this.projs.splice(i, 1);
        }
        continue;
      }
      if (pr.grav) pr.vy += pr.grav * dt;
      if (pr.kind === 'cross') {
        pr.home -= dt;
        if (pr.home <= 0) {
          const a = Math.atan2(p.y - pr.y, p.x - pr.x);
          pr.vx += Math.cos(a) * 1500 * dt; pr.vy += Math.sin(a) * 1500 * dt;
          const sp = Math.hypot(pr.vx, pr.vy), max = 460;
          if (sp > max) { pr.vx *= max / sp; pr.vy *= max / sp; }
          if (dist2(p.x, p.y, pr.x, pr.y) < 30 * 30 && pr.life < 1) pr.life = 0;
        }
      }
      if (pr.kind === 'tracer') { // quica nas bordas da tela
        const hw = this.W / 2 + 40, hh = this.H / 2 + 40;
        if (Math.abs(pr.x - this.cam.x) > hw) pr.vx *= -1;
        if (Math.abs(pr.y - this.cam.y) > hh) pr.vy *= -1;
      }
      pr.x += pr.vx * dt; pr.y += pr.vy * dt;
      if (pr.ang !== undefined) pr.ang += dt * 11;
      if (pr.kind === 'fireball' && Math.random() < 0.7)
        this.particles.push({ x: pr.x, y: pr.y, vx: rand(-25, 25), vy: rand(-45, -5), life: 0.4, maxLife: 0.4, color: Math.random() < 0.5 ? '#ff8c42' : '#ffd166', size: rand(2, 5), grav: -60 });
      if (pr.life <= 0) { this.projs.splice(i, 1); continue; }
      // colisão
      for (const e of this.enemiesNear(pr.x, pr.y, pr.r + 6)) {
        if (pr.hitSet instanceof Map) {
          if ((pr.hitSet.get(e.id) || 0) > this.time) continue;
          pr.hitSet.set(e.id, this.time + 0.38);
        } else {
          if (pr.hitSet.has(e.id)) continue;
          pr.hitSet.add(e.id);
        }
        this.damageEnemy(e, pr.dmg, pr.knock || 100, Math.atan2(pr.vy, pr.vx));
        if (pr.kind === 'fireball') {
          this.burst(pr.x, pr.y, '#ff8c42', 18, 240, 0.45, 4);
          this.audio.sfx('explosion'); this.shake(3);
          for (const n of this.enemiesNear(pr.x, pr.y, pr.area)) if (n !== e) this.damageEnemy(n, pr.dmg * 0.6, 200, Math.atan2(n.y - pr.y, n.x - pr.x), '#ffb703');
        }
        if (pr.pierce !== 999) {
          pr.pierce--;
          if (pr.pierce < 0) { pr.life = 0; break; }
        }
      }
      if (pr.life <= 0) this.projs.splice(i, 1);
    }
    // poças de água benta
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const pool = this.pools[i];
      pool.life -= dt; pool.tick -= dt;
      if (pool.tick <= 0) {
        pool.tick = 0.4;
        for (const e of this.enemiesNear(pool.x, pool.y, pool.r)) {
          e.slow = Math.max(e.slow, 0.5);
          this.damageEnemy(e, pool.dmg, 30, Math.atan2(e.y - pool.y, e.x - pool.x), '#7dd7ff');
        }
      }
      if (pool.life <= 0) this.pools.splice(i, 1);
    }
  }

  // ---------- dano ao jogador / morte ----------
  hurtPlayer(dmg) {
    const p = this.player;
    if (p.iframes > 0 || this.over) return;
    dmg = Math.max(1, dmg - this.stats.armor);
    p.hp -= dmg; p.iframes = 0.45; p.hurtFlash = 0.35;
    this.shake(6); this.audio.sfx('hurt');
    this.burst(p.x, p.y, '#ff3355', 10, 170, 0.45, 3);
    this.opts.onHurt?.();
    if (p.hp <= 0) {
      if (this.revives > 0) {
        this.revives--; p.hp = Math.round(p.maxHp * 0.5); p.iframes = 2.5;
        this.opts.onToast?.('🕊 Você reviveu! A noite não acabou...');
        this.audio.sfx('evolve');
        for (const e of this.enemiesNear(p.x, p.y, 300)) { e.knockX += (e.x - p.x) * 3; e.knockY += (e.y - p.y) * 3; }
      } else this.gameOver(false);
    }
  }

  gameOver(victory) {
    if (this.over) return;
    this.over = true;
    const stats = this.runStats();
    if (victory) this.audio.sfx('victory'); else { this.audio.sfx('gameover'); this.burst(this.player.x, this.player.y, '#ff3355', 60, 300, 1, 4); }
    setTimeout(() => victory ? this.opts.onVictory?.(stats) : this.opts.onGameOver?.(stats), victory ? 400 : 1100);
  }
  runStats() {
    return {
      time: this.time, kills: this.kills, level: this.level, gold: this.gold,
      weapons: this.weapons.map(w => ({ ...w })), passives: { ...this.passives },
      endless: this.endless,
    };
  }
  continueEndless() { this.endless = true; this.over = false; this.paused = false; this._last = performance.now(); }

  // ---------- level up / escolhas ----------
  buildChoices() {
    const pool = [];
    for (const d of WEAPONS) {
      if (this.banned.has(d.id)) continue;
      const owned = this.weapons.find(w => w.id === d.id);
      if (owned && owned.lvl < d.max && !owned.evolved)
        pool.push({ type: 'weapon', id: d.id, lvl: owned.lvl + 1, weight: 10, rarity: owned.lvl >= 6 ? 'rare' : 'common' });
      else if (!owned && this.weapons.length < 6)
        pool.push({ type: 'weapon', id: d.id, lvl: 1, isNew: true, weight: 7, rarity: d.id === 'pentagram' ? 'epic' : 'common' });
    }
    for (const d of PASSIVES) {
      if (this.banned.has(d.id)) continue;
      const lvl = this.passives[d.id] || 0;
      if (lvl < d.max) {
        const evoHint = EVOLUTIONS.some(e => e.requires === d.id && this.weapons.some(w => w.id === e.from && !w.evolved));
        pool.push({ type: 'passive', id: d.id, lvl: lvl + 1, isNew: lvl === 0, weight: evoHint ? 11 : 8, rarity: evoHint ? 'rare' : 'common', evoHint });
      } else if (Object.keys(this.passives).length >= 6 && lvl === 0) { /* cheio */ }
    }
    // passivas novas só se houver espaço
    const passiveCount = Object.keys(this.passives).length;
    const filtered = pool.filter(c => !(c.type === 'passive' && c.isNew && passiveCount >= 6));
    const out = [];
    const luckBoost = this.stats.luck;
    while (out.length < 3 && filtered.length) {
      let sum = 0; for (const c of filtered) sum += c.weight * (c.rarity === 'epic' ? luckBoost : 1);
      let r = Math.random() * sum, idx = 0;
      for (let i = 0; i < filtered.length; i++) { r -= filtered[i].weight * (filtered[i].rarity === 'epic' ? luckBoost : 1); if (r <= 0) { idx = i; break; } }
      out.push(filtered.splice(idx, 1)[0]);
    }
    while (out.length < 3) out.push({ type: 'gold', id: 'gold', lvl: 0, rarity: 'common' });
    return out;
  }

  openLevelUp() {
    this.levelUpOpen = true; this.paused = true;
    this.audio.sfx('levelup');
    this.burst(this.player.x, this.player.y, '#ffd94d', 34, 230, 0.8, 3.5);
    this.currentChoices = this.buildChoices();
    this.opts.onLevelUp?.(this.currentChoices, { level: this.level, rerolls: this.rerolls, banishes: this.banishes, skips: this.skips });
  }
  rerollChoices() {
    if (this.rerolls <= 0) return null;
    this.rerolls--; this.currentChoices = this.buildChoices();
    return this.currentChoices;
  }
  banishChoice(choice) {
    if (this.banishes <= 0 || choice.type === 'gold') return null;
    this.banishes--; this.banned.add(choice.id);
    this.currentChoices = this.buildChoices();
    return this.currentChoices;
  }
  skipChoice() {
    if (this.skips > 0) this.skips--;
    this.gold += Math.round(10 * this.stats.greed);
    this.finishLevelUp();
  }
  applyChoice(choice) {
    if (choice.type === 'weapon') {
      const owned = this.weapons.find(w => w.id === choice.id);
      if (owned) owned.lvl = Math.min(WDEF[choice.id].max, owned.lvl + 1);
      else this.weapons.push({ id: choice.id, lvl: 1, evolved: false, timer: 0.2, angle: 0 });
    } else if (choice.type === 'passive') {
      this.passives[choice.id] = (this.passives[choice.id] || 0) + 1;
      this.recalcStats();
    } else if (choice.type === 'gold') this.gold += Math.round(25 * this.stats.greed);
    else if (choice.type === 'heal') this.healPlayer(40);
    this.audio.sfx('select');
    this.finishLevelUp();
  }
  finishLevelUp() {
    this.pendingLevels--;
    if (this.pendingLevels > 0) { this.currentChoices = this.buildChoices(); this.opts.onLevelUp?.(this.currentChoices, { level: this.level, rerolls: this.rerolls, banishes: this.banishes, skips: this.skips }); }
    else { this.levelUpOpen = false; this.paused = false; this._last = performance.now(); this.opts.onLevelUpDone?.(); }
  }

  // ---------- baú / evolução ----------
  openChest(isBoss) {
    this.paused = true; this.chestOpen = true;
    this.audio.sfx('chest');
    const roll = Math.random() * this.stats.luck;
    const count = isBoss ? (roll > 0.75 ? 5 : 3) : (roll > 0.92 ? 5 : roll > 0.55 ? 3 : 1);
    const rewards = [];
    // evolução tem prioridade
    const evo = EVOLUTIONS.find(e => {
      const w = this.weapons.find(w => w.id === e.from);
      return w && !w.evolved && w.lvl >= WDEF[e.from].max && (this.passives[e.requires] || 0) > 0;
    });
    if (evo) {
      const w = this.weapons.find(w => w.id === evo.from);
      w.evolved = true; w.evoId = evo.id;
      rewards.push({ type: 'evolution', evo });
      this.audio.sfx('evolve');
    }
    while (rewards.length < count) {
      const c = this.buildChoices()[0];
      if (!c || c.type === 'gold') rewards.push({ type: 'gold', amount: Math.round(rand(30, 80) * this.stats.greed) });
      else {
        if (c.type === 'weapon') { const o = this.weapons.find(w => w.id === c.id); if (o) o.lvl = Math.min(8, o.lvl + 1); else this.weapons.push({ id: c.id, lvl: 1, evolved: false, timer: 0.2, angle: 0 }); }
        else { this.passives[c.id] = (this.passives[c.id] || 0) + 1; this.recalcStats(); }
        rewards.push({ type: 'upgrade', choice: c });
      }
    }
    for (const r of rewards) if (r.type === 'gold') this.gold += r.amount;
    this.opts.onChest?.(rewards);
  }
  closeChest() { this.chestOpen = false; this.paused = false; this._last = performance.now(); }

  // ---------- update ----------
  update(dt) {
    this.time += dt;
    const p = this.player, st = this.stats;
    if (!this.endless && !this.victoryShown && this.time >= DAWN_TIME) {
      this.victoryShown = true; this.gameOver(true); return;
    }
    // movimento
    const mv = this.moveVector();
    p.moving = mv.mag > 0.05;
    const speed = 175 * st.moveSpeed;
    p.vx = mv.x * speed; p.vy = mv.y * speed;
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.moving) {
      p.moveAng = Math.atan2(mv.y, mv.x);
      if (Math.abs(mv.x) > 0.1) p.face = mv.x > 0 ? 1 : -1;
      p.walkPhase += dt * 11;
      if (Math.random() < 0.25) this.particles.push({ x: p.x + rand(-6, 6), y: p.y + 16, vx: rand(-15, 15), vy: rand(-25, -5), life: 0.45, maxLife: 0.45, color: 'rgba(200,190,220,0.5)', size: rand(2, 4), grav: -30 });
    }
    if (st.regen > 0) p.hp = Math.min(p.maxHp, p.hp + st.regen * dt);
    p.iframes = Math.max(0, p.iframes - dt);
    p.hurtFlash = Math.max(0, p.hurtFlash - dt);
    this.comboTimer -= dt; if (this.comboTimer <= 0) this.combo = 0;

    this.director(dt);
    this.rebuildGrid();
    this.fireWeapons(dt);
    this.updateProjectiles(dt);
    this.updateEnemies(dt);
    this.updatePickups(dt);
    this.updateFx(dt);
    this.updateNet(dt);

    // câmera suave
    this.cam.x += (p.x - this.cam.x) * Math.min(1, dt * 7);
    this.cam.y += (p.y - this.cam.y) * Math.min(1, dt * 7);
    this.cam.shake = Math.max(0, this.cam.shake - dt * 34);
  }

  updateEnemies(dt) {
    const p = this.player;
    const targets = [{ x: p.x, y: p.y, isLocal: true }];
    if (this.remote && this.net.mode === 'host') targets.push({ x: this.remote.x, y: this.remote.y, isLocal: false });
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.dead) { this.enemies.splice(i, 1); continue; }
      e.flash = Math.max(0, e.flash - dt);
      e.slow = Math.max(0, e.slow - dt);
      e.touchCd = Math.max(0, e.touchCd - dt);
      if (this.net.mode === 'guest') { // interpola snapshot
        if (e.tx !== undefined) { e.x += (e.tx - e.x) * Math.min(1, dt * 10); e.y += (e.ty - e.y) * Math.min(1, dt * 10); }
        continue;
      }
      // alvo mais próximo
      let tgt = targets[0], bd = Infinity;
      for (const t of targets) { const d = dist2(e.x, e.y, t.x, t.y); if (d < bd) { bd = d; tgt = t; } }
      let a = Math.atan2(tgt.y - e.y, tgt.x - e.x);
      if (e.type === 'bat') a += Math.sin(this.time * 3.2 * e.wob + e.phase) * 0.55;
      if (e.type === 'ghost') a += Math.sin(this.time * 1.7 + e.phase) * 0.35;
      const sp = e.speed * (e.slow > 0 ? 0.55 : 1);
      e.x += (Math.cos(a) * sp + e.knockX) * dt;
      e.y += (Math.sin(a) * sp + e.knockY) * dt;
      e.knockX *= Math.pow(0.0001, dt); e.knockY *= Math.pow(0.0001, dt);
      e.face = Math.cos(a) >= 0 ? 1 : -1;
      // separação leve (amostra vizinhos)
      if ((e.id + Math.floor(this.time * 20)) % 3 === 0) {
        for (const n of this.enemiesNear(e.x, e.y, e.r + 14)) {
          if (n === e) continue;
          const dx = e.x - n.x, dy = e.y - n.y, d2 = dx * dx + dy * dy, min = e.r + n.r;
          if (d2 > 0.01 && d2 < min * min) { const d = Math.sqrt(d2); e.x += dx / d * 22 * dt; e.y += dy / d * 22 * dt; }
        }
      }
      // contato
      if (tgt.isLocal && bd < (e.r + 17) * (e.r + 17) && e.touchCd <= 0) {
        e.touchCd = 0.7;
        this.hurtPlayer(e.dmg);
      }
      // longe demais: recicla pra frente do jogador
      if (bd > 1500 * 1500 && !e.elite && !e.boss) {
        const ang = rand(0, TAU), r = Math.max(this.W, this.H) * 0.62;
        e.x = p.x + Math.cos(ang) * r; e.y = p.y + Math.sin(ang) * r;
      }
    }
    if (this.boss && this.boss.dead) this.boss = null;
  }

  updatePickups(dt) {
    const p = this.player, magnetR = this.stats.magnet;
    for (let i = this.gems.length - 1; i >= 0; i--) {
      const g = this.gems[i];
      const d2 = dist2(p.x, p.y, g.x, g.y);
      if (this.net.mode !== 'guest' && d2 < magnetR * magnetR) g.magnet = true;
      if (g.magnet) {
        const a = Math.atan2(p.y - g.y, p.x - g.x);
        const sp = 620;
        g.vx = Math.cos(a) * sp; g.vy = Math.sin(a) * sp;
      } else { g.vx *= 0.88; g.vy *= 0.88; }
      g.x += g.vx * dt; g.y += g.vy * dt;
      if (this.net.mode !== 'guest' && d2 < 30 * 30) {
        this.gems.splice(i, 1);
        this.combo++; this.comboTimer = 1.2;
        this.audio.sfx('pickup', this.combo);
        this.burst(g.x, g.y, '#54f0ff', 4, 90, 0.3, 2);
        this.gainXp(g.val);
        if (this.net.mode === 'host') this.net.coop?.send('evt', { xp: g.val });
      }
    }
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      if (dist2(p.x, p.y, pk.x, pk.y) < 36 * 36) {
        this.pickups.splice(i, 1);
        this.collectPickup(pk);
      }
    }
  }

  collectPickup(pk) {
    const p = this.player;
    if (pk.kind === 'chicken') { this.healPlayer(30); this.opts.onToast?.('🍗 Frango do chão! +30 HP'); this.audio.sfx('pickup'); }
    else if (pk.kind === 'gold') { const v = Math.round(rand(8, 26) * this.stats.greed); this.gold += v; this.dmgNumber(p.x, p.y - 24, v, false, '#ffd94d'); this.audio.sfx('coin'); }
    else if (pk.kind === 'magnet') { for (const g of this.gems) g.magnet = true; this.opts.onToast?.('🧲 Ímã! Todas as gemas vêm até você!'); this.audio.sfx('evolve'); }
    else if (pk.kind === 'bomb') {
      this.opts.onToast?.('💣 BOOM!'); this.audio.sfx('explosion'); this.shake(13);
      this.fx.push({ kind: 'shockwave', x: p.x, y: p.y, life: 0.55, maxLife: 0.55 });
      for (const e of [...this.enemies]) if (dist2(p.x, p.y, e.x, e.y) < 720 * 720 && !e.boss) this.damageEnemy(e, e.elite ? e.maxHp * 0.4 : 99999, 500, Math.atan2(e.y - p.y, e.x - p.x), '#ffb703');
    }
    else if (pk.kind === 'chest') this.openChest(pk.boss);
  }

  updateFx(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt; pt.vy += (pt.grav || 0) * dt;
      pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const n = this.numbers[i];
      n.life -= dt; n.y += n.vy * dt; n.vy *= 0.92;
      if (n.life <= 0) this.numbers.splice(i, 1);
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      if (f.delay > 0) { f.delay -= dt; continue; }
      f.life -= dt;
      if (f.life <= 0) this.fx.splice(i, 1);
    }
  }

  // ---------- rede ----------
  updateNet(dt) {
    if (this.net.mode === 'solo' || !this.net.coop) return;
    const coop = this.net.coop, p = this.player;
    this.stateTimer -= dt;
    if (this.stateTimer <= 0) {
      this.stateTimer = 1 / 15;
      coop.send('state', { x: Math.round(p.x), y: Math.round(p.y), hp: Math.round(p.hp), maxHp: p.maxHp, face: p.face, lvl: this.level, name: this.opts.playerName || 'Caçador', color: this.character.color, icon: this.character.icon, charId: this.character.id });
    }
    if (this.net.mode === 'host') {
      this.snapTimer -= dt;
      if (this.snapTimer <= 0) {
        this.snapTimer = 0.1;
        const list = this.enemies.slice(0, 340).map(e => [e.id, EIDX[e.type], Math.round(e.x), Math.round(e.y), Math.round(100 * e.hp / e.maxHp), e.elite ? 1 : e.boss ? 2 : 0]);
        const gems = this.gems.slice(0, 220).map(g => [Math.round(g.x), Math.round(g.y), g.val]);
        coop.send('snap', { t: this.time, kills: this.kills, e: list, g: gems });
      }
    }
  }

  onNetMessage(name, data) {
    if (name === 'state') this.remote = { ...data, at: performance.now() };
    else if (name === 'dmg' && this.net.mode === 'host') {
      const e = this.enemies.find(en => en.id === data.id);
      if (e && typeof data.dmg === 'number') this.damageEnemy(e, clamp(data.dmg, 0, 99999), 60, 0);
    } else if (name === 'evt' && this.net.mode === 'guest') {
      if (data.xp) this.gainXp(data.xp);
    } else if (name === 'snap' && this.net.mode === 'guest') {
      this.time = Math.max(this.time, data.t || 0);
      this.kills = data.kills || this.kills;
      const seen = new Set();
      const byId = new Map(this.enemies.map(e => [e.id, e]));
      const next = [];
      for (const [id, ti, x, y, hpPct, flag] of data.e || []) {
        seen.add(id);
        let e = byId.get(id);
        if (!e) {
          const type = ENEMIES[ti]?.id || 'bat', d = EDEF[type];
          e = { id, type, x, y, tx: x, ty: y, hp: hpPct, maxHp: 100, r: d.radius * (flag === 1 ? 1.9 : flag === 2 ? 2.6 : 1), elite: flag === 1, boss: flag === 2, flash: 0, phase: id, dead: false, face: 1, slow: 0, touchCd: 0 };
          if (e.boss) this.boss = e;
        }
        e.tx = x; e.ty = y; e.hp = hpPct;
        next.push(e);
      }
      this.enemies = next;
      this.gems = (data.g || []).map(([x, y, val]) => ({ x, y, val, vx: 0, vy: 0, magnet: false, phase: x }));
    }
  }

  // ---------- render ----------
  render() {
    const ctx = this.ctx, p = this.player, pal = this.stage.palette;
    const shX = this.cam.shake ? rand(-this.cam.shake, this.cam.shake) : 0;
    const shY = this.cam.shake ? rand(-this.cam.shake, this.cam.shake) : 0;
    const camX = this.cam.x + shX, camY = this.cam.y + shY;
    ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, this.W, this.H);
    // chão
    const ts = 256;
    const ox = -((camX - this.W / 2) % ts), oy = -((camY - this.H / 2) % ts);
    for (let x = ox - ts; x < this.W + ts; x += ts)
      for (let y = oy - ts; y < this.H + ts; y += ts)
        ctx.drawImage(this.groundTile, x, y);
    ctx.save();
    ctx.translate(this.W / 2 - camX, this.H / 2 - camY);
    this.drawDecor(camX, camY);
    // poças
    for (const pool of this.pools) {
      const a = clamp(pool.life / pool.maxLife, 0, 1);
      const g = ctx.createRadialGradient(pool.x, pool.y, 4, pool.x, pool.y, pool.r);
      g.addColorStop(0, `rgba(150,225,255,${0.55 * a})`);
      g.addColorStop(0.75, `rgba(70,150,255,${0.35 * a})`);
      g.addColorStop(1, 'rgba(70,150,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(pool.x, pool.y, pool.r, pool.r * 0.78, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(190,240,255,${0.7 * a})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(pool.x, pool.y, pool.r * (0.92 + Math.sin(this.time * 5) * 0.03), pool.r * 0.72, 0, 0, TAU); ctx.stroke();
    }
    // aura de alho
    const gw = this.weapons.find(w => w.id === 'garlic');
    if (gw) {
      const s = weaponStats('garlic', gw.lvl, gw.evolved), R = s.area * this.stats.area;
      const g = ctx.createRadialGradient(p.x, p.y, R * 0.2, p.x, p.y, R);
      g.addColorStop(0, 'rgba(182,255,125,0.05)');
      g.addColorStop(0.8, 'rgba(182,255,125,0.16)');
      g.addColorStop(1, 'rgba(182,255,125,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(200,255,160,0.35)'; ctx.setLineDash([6, 10]); ctx.lineDashOffset = -this.time * 30;
      ctx.beginPath(); ctx.arc(p.x, p.y, R * 0.97, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    }
    // gemas
    for (const g of this.gems) this.drawGem(g);
    for (const pk of this.pickups) this.drawPickup(pk);
    // inimigos ordenados por y
    const sorted = [...this.enemies].sort((a, b) => a.y - b.y);
    for (const e of sorted) this.drawEnemy(e);
    if (this.remote && performance.now() - this.remote.at < 4000) this.drawRemote();
    this.drawPlayer();
    // livros orbitais
    const bw = this.weapons.find(w => w.id === 'books');
    if (bw && bw.orbitN) {
      for (let i = 0; i < bw.orbitN; i++) {
        const a = bw.angle + i / bw.orbitN * TAU;
        const bx = p.x + Math.cos(a) * bw.orbitR, by = p.y + Math.sin(a) * bw.orbitR * 0.82;
        ctx.save(); ctx.translate(bx, by); ctx.rotate(a + Math.PI / 2);
        if (drawSprite(ctx, 'proj_book', 0, 0, 40)) { ctx.restore(); continue; }
        ctx.shadowColor = '#9fd8ff'; ctx.shadowBlur = 14;
        ctx.fillStyle = bw.evolved ? '#c77dff' : '#3a6ea5';
        ctx.fillRect(-11, -14, 22, 28);
        ctx.fillStyle = '#f5ecd7'; ctx.fillRect(-8, -11, 16, 22);
        ctx.fillStyle = bw.evolved ? '#7b2cbf' : '#274b73'; ctx.fillRect(-2, -14, 4, 28);
        ctx.restore();
      }
    }
    for (const pr of this.projs) this.drawProj(pr);
    for (const f of this.fx) if (!f.delay || f.delay <= 0) this.drawFx(f);
    // partículas
    for (const pt of this.particles) {
      ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // números de dano
    ctx.textAlign = 'center';
    for (const n of this.numbers) {
      ctx.globalAlpha = clamp(n.life / 0.75, 0, 1);
      ctx.font = `bold ${n.crit ? 21 : 15}px Verdana, sans-serif`;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 3.5;
      ctx.strokeText(n.val, n.x, n.y);
      ctx.fillStyle = n.color; ctx.fillText(n.val, n.x, n.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // vinheta + névoa das bordas
    const vg = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.42, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(4,2,12,0.84)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, this.W, this.H);
    // brilho da lua
    const mg = ctx.createRadialGradient(this.W * 0.82, this.H * 0.1, 10, this.W * 0.82, this.H * 0.1, 340);
    mg.addColorStop(0, 'rgba(220,225,255,0.14)'); mg.addColorStop(1, 'rgba(220,225,255,0)');
    ctx.fillStyle = mg; ctx.fillRect(0, 0, this.W, this.H);
  }

  drawDecor(camX, camY) {
    const ctx = this.ctx, cell = 190;
    const x0 = Math.floor((camX - this.W / 2) / cell) - 1, x1 = Math.floor((camX + this.W / 2) / cell) + 1;
    const y0 = Math.floor((camY - this.H / 2) / cell) - 1, y1 = Math.floor((camY + this.H / 2) / cell) + 1;
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
      const h = hash2(gx, gy);
      if (h > 0.42) continue;
      const x = gx * cell + h * 900 % cell, y = gy * cell + hash2(gy, gx) * cell;
      const prop = this.stage.decor === 'shelves'
        ? (h < 0.08 ? 'decor_candle' : h < 0.16 ? 'decor_torch' : 'decor_shelf')
        : (h < 0.10 ? 'decor_grave' : h < 0.17 ? 'decor_rock' : h < 0.24 ? 'decor_bush' : (gx + gy) % 3 === 0 ? 'decor_tree2' : 'decor_tree');
      const propImg = sprite(prop);
      if (propImg) {
        const ph = prop === 'decor_shelf' ? 76 : prop.startsWith('decor_tree') ? 118 : 54;
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath(); ctx.ellipse(x, y + ph * 0.42, ph * 0.34, ph * 0.1, 0, 0, TAU); ctx.fill();
        if ((prop === 'decor_candle' || prop === 'decor_torch')) {
          const fl = 0.16 + Math.sin(this.time * 8 + gx * 3 + gy) * 0.035;
          const fg = ctx.createRadialGradient(x, y - 8, 4, x, y - 8, 92);
          fg.addColorStop(0, `rgba(255,183,71,${fl})`); fg.addColorStop(1, 'rgba(255,183,71,0)');
          ctx.fillStyle = fg; ctx.fillRect(x - 92, y - 100, 184, 184);
        }
        drawSprite(ctx, prop, x, y, ph, hash2(gx * 7, gy * 3) > 0.5);
        continue;
      }
      if (this.stage.decor === 'shelves') {
        // estante com livros coloridos
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x - 46, y + 26, 96, 10);
        ctx.fillStyle = '#4a2f1d'; ctx.fillRect(x - 48, y - 58, 96, 88);
        ctx.fillStyle = '#5d3b24'; ctx.fillRect(x - 44, y - 54, 88, 80);
        const cols = ['#8e2f3c', '#2f5d8e', '#3c8e4f', '#8e7430', '#5d2f8e', '#a34a24'];
        for (let row = 0; row < 3; row++) {
          let bx = x - 40;
          while (bx < x + 36) {
            const bw = 5 + hash2(bx, row + gy) * 6;
            ctx.fillStyle = cols[Math.floor(hash2(bx * 3, gy + row) * cols.length)];
            ctx.fillRect(bx, y - 50 + row * 27, bw, 21);
            bx += bw + 1.5;
          }
          ctx.fillStyle = '#3a2415'; ctx.fillRect(x - 44, y - 28 + row * 27, 88, 4);
        }
        if (h < 0.1) { // vela
          const fl = Math.sin(this.time * 9 + gx) * 2;
          ctx.fillStyle = '#f5ecd7'; ctx.fillRect(x + 52, y + 8, 7, 16);
          ctx.shadowColor = '#ffb703'; ctx.shadowBlur = 22;
          ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.ellipse(x + 55, y + 2 + fl * 0.4, 4, 7 + fl, 0, 0, TAU); ctx.fill();
          ctx.shadowBlur = 0;
        }
      } else {
        if (h < 0.14) { // lápide
          ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x, y + 16, 22, 7, 0, 0, TAU); ctx.fill();
          ctx.fillStyle = '#8b93a7';
          ctx.beginPath(); ctx.moveTo(x - 15, y + 16); ctx.lineTo(x - 15, y - 12); ctx.quadraticCurveTo(x, y - 28, x + 15, y - 12); ctx.lineTo(x + 15, y + 16); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#6d7488'; ctx.font = 'bold 11px Georgia'; ctx.textAlign = 'center'; ctx.fillText('RIP', x, y + 2);
        } else { // pinheiro sombrio
          ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x, y + 30, 34, 10, 0, 0, TAU); ctx.fill();
          ctx.fillStyle = '#3a281a'; ctx.fillRect(x - 5, y + 8, 10, 24);
          const greens = ['#123524', '#17452e', '#1d573a'];
          for (let i = 0; i < 3; i++) {
            const w = 58 - i * 14, top = y - 66 + i * 30;
            ctx.fillStyle = greens[i];
            ctx.beginPath(); ctx.moveTo(x - w / 2, top + 44); ctx.lineTo(x, top); ctx.lineTo(x + w / 2, top + 44); ctx.closePath(); ctx.fill();
          }
          ctx.fillStyle = 'rgba(190,220,255,0.25)';
          ctx.beginPath(); ctx.moveTo(x - 6, y - 52); ctx.lineTo(x, y - 66); ctx.lineTo(x + 6, y - 52); ctx.closePath(); ctx.fill();
        }
      }
    }
  }

  drawGem(g) {
    const ctx = this.ctx;
    const bob = Math.sin(this.time * 4 + g.phase) * 2.5;
    const big = g.val >= 25, med = g.val >= 6;
    const s = g.big ? 13 : big ? 10 : med ? 8 : 6;
    const color = big ? '#ff4d8d' : med ? '#3ddc84' : '#54f0ff';
    const gemName = big ? 'gem_red' : med ? 'gem_green' : 'gem_blue';
    if (sprite(gemName)) {
      ctx.save(); ctx.shadowColor = color; ctx.shadowBlur = 10;
      drawSprite(ctx, gemName, g.x, g.y + bob, s * 3.4);
      ctx.restore();
      return;
    }
    ctx.save(); ctx.translate(g.x, g.y + bob);
    ctx.shadowColor = color; ctx.shadowBlur = 12;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.72, 0); ctx.lineTo(0, s); ctx.lineTo(-s * 0.72, 0); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.36, 0); ctx.lineTo(0, 0); ctx.lineTo(-s * 0.36, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  drawPickup(pk) {
    const ctx = this.ctx;
    const bob = Math.sin(this.time * 3.4 + pk.phase) * 4;
    const icons = { chicken: '🍗', magnet: '🧲', bomb: '💣', gold: '🪙', chest: '🎁' };
    const pkName = { chicken: 'pickup_chicken', magnet: 'pickup_magnet', bomb: 'pickup_bomb', gold: 'pickup_coin', chest: 'pickup_chest' }[pk.kind];
    if (pkName && sprite(pkName)) {
      ctx.save();
      ctx.shadowColor = pk.kind === 'chest' ? '#ffd94d' : 'rgba(255,255,255,0.55)';
      ctx.shadowBlur = pk.kind === 'chest' ? 26 : 12;
      drawSprite(ctx, pkName, pk.x, pk.y + bob, pk.kind === 'chest' ? 52 : 38);
      ctx.restore();
      if (pk.kind === 'chest' && Math.random() < 0.3)
        this.particles.push({ x: pk.x + rand(-18, 18), y: pk.y + rand(-14, 6), vx: 0, vy: -38, life: 0.7, maxLife: 0.7, color: '#ffd94d', size: 2.4, grav: -20 });
      return;
    }
    ctx.save(); ctx.translate(pk.x, pk.y + bob);
    ctx.shadowColor = pk.kind === 'chest' ? '#ffd94d' : 'rgba(255,255,255,0.6)';
    ctx.shadowBlur = pk.kind === 'chest' ? 26 : 12;
    ctx.font = `${pk.kind === 'chest' ? 40 : 30}px serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(icons[pk.kind] || '❓', 0, 0);
    ctx.restore();
    if (pk.kind === 'chest' && Math.random() < 0.3)
      this.particles.push({ x: pk.x + rand(-18, 18), y: pk.y + rand(-14, 6), vx: 0, vy: -38, life: 0.7, maxLife: 0.7, color: '#ffd94d', size: 2.4, grav: -20 });
  }

  drawEnemy(e) {
    const ctx = this.ctx, d = EDEF[e.type];
    const bob = Math.sin(this.time * 7 * e.wob + e.phase) * (e.type === 'ghost' || e.type === 'bat' ? 5 : 2.2);
    ctx.save(); ctx.translate(e.x, e.y + bob * 0.4);
    // sombra
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath(); ctx.ellipse(0, e.r * 0.95 - bob * 0.4, e.r * 0.85, e.r * 0.3, 0, 0, TAU); ctx.fill();
    if (e.elite || e.boss) {
      ctx.shadowColor = e.boss ? '#ff3355' : '#ffd94d'; ctx.shadowBlur = 24;
      ctx.strokeStyle = e.boss ? 'rgba(255,51,85,0.7)' : 'rgba(255,217,77,0.7)';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(0, e.r * 0.95 - bob * 0.4, e.r * 1.15, e.r * 0.42, 0, 0, TAU); ctx.stroke();
    }
    const flash = e.flash > 0;
    const eName = 'enemy_' + e.type + (Math.floor(this.time * (e.type === 'bat' ? 10 : 5) + e.phase) % 2 ? '_2' : '');
    const eImg = sprite(eName) || sprite('enemy_' + e.type);
    if (eImg) {
      const eh = e.r * (e.boss ? 3.1 : e.elite ? 3.0 : 3.3);
      const ew = eh * (eImg.naturalWidth / eImg.naturalHeight);
      ctx.scale(e.face || 1, 1);
      if (e.type === 'ghost') ctx.globalAlpha = 0.88;
      ctx.drawImage(eImg, -ew / 2, -eh * 0.62, ew, eh);
      if (flash) {
        const wImg = spriteWhite(eName) || spriteWhite('enemy_' + e.type);
        if (wImg) { ctx.globalAlpha = 0.85; ctx.drawImage(wImg, -ew / 2, -eh * 0.62, ew, eh); }
      }
      ctx.globalAlpha = 1;
      ctx.restore();
      if ((e.elite || e.boss) && e.hp < e.maxHp) {
        const w = e.r * 2.1, frac = clamp(e.hp / e.maxHp, 0, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(e.x - w / 2, e.y - e.r - 22, w, 6);
        ctx.fillStyle = e.boss ? '#ff3355' : '#ffd94d'; ctx.fillRect(e.x - w / 2 + 1, e.y - e.r - 21, (w - 2) * frac, 4);
      }
      return;
    }
    ctx.scale(e.face || 1, 1);
    const body = flash ? '#ffffff' : d.color;
    const r = e.r, t = this.time;
    if (e.type === 'bat') {
      const flap = Math.sin(t * 22 + e.phase) * 0.75;
      ctx.fillStyle = flash ? '#fff' : '#4a3566';
      for (const s of [-1, 1]) {
        ctx.save(); ctx.scale(s, 1); ctx.rotate(-flap * 0.6);
        ctx.beginPath(); ctx.moveTo(4, 0); ctx.quadraticCurveTo(r * 1.5, -r * 0.9, r * 1.9, -r * 0.15);
        ctx.quadraticCurveTo(r * 1.35, r * 0.25, r * 1.1, -r * 0.05); ctx.quadraticCurveTo(r * 0.8, r * 0.4, 4, r * 0.4);
        ctx.closePath(); ctx.fill(); ctx.restore();
      }
      ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(0, 0, r * 0.72, r * 0.82, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.6); ctx.lineTo(-r * 0.62, -r * 1.25); ctx.lineTo(-r * 0.12, -r * 0.8); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(r * 0.5, -r * 0.6); ctx.lineTo(r * 0.62, -r * 1.25); ctx.lineTo(r * 0.12, -r * 0.8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ff3355';
      ctx.beginPath(); ctx.arc(-r * 0.26, -r * 0.15, r * 0.13, 0, TAU); ctx.arc(r * 0.26, -r * 0.15, r * 0.13, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.moveTo(-r * 0.2, r * 0.28); ctx.lineTo(-r * 0.1, r * 0.52); ctx.lineTo(0, r * 0.28); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(r * 0.2, r * 0.28); ctx.lineTo(r * 0.1, r * 0.52); ctx.lineTo(0, r * 0.28); ctx.closePath(); ctx.fill();
    } else if (e.type === 'ghost') {
      ctx.globalAlpha = 0.82;
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(0, -r * 0.25, r * 0.85, Math.PI, 0);
      ctx.lineTo(r * 0.85, r * 0.75);
      for (let i = 0; i < 4; i++) ctx.quadraticCurveTo(r * (0.64 - i * 0.42), r * (0.45 + Math.sin(t * 8 + i + e.phase) * 0.14), r * (0.43 - i * 0.42), r * 0.75);
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#1b2440';
      ctx.beginPath(); ctx.ellipse(-r * 0.3, -r * 0.3, r * 0.14, r * 0.22, 0, 0, TAU); ctx.ellipse(r * 0.3, -r * 0.3, r * 0.14, r * 0.22, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, r * 0.08, r * 0.16, r * 0.24, 0, 0, TAU); ctx.fill();
    } else if (e.type === 'wolf') {
      const run = Math.sin(t * 13 + e.phase);
      ctx.fillStyle = flash ? '#fff' : '#3d4457';
      for (const [lx, ph] of [[-r * 0.55, 0], [r * 0.45, Math.PI]]) {
        ctx.fillRect(lx - 3, r * 0.35 + Math.sin(t * 13 + e.phase + ph) * 5, 7, r * 0.62);
      }
      ctx.fillStyle = body;
      ctx.beginPath(); ctx.ellipse(0, 0, r * 1.05, r * 0.66, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-r * 1.0, -r * 0.2); ctx.quadraticCurveTo(-r * 1.65, -r * 0.75 + run * 3, -r * 1.5, r * 0.15); ctx.quadraticCurveTo(-r * 1.15, r * 0.1, -r * 0.95, r * 0.3); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.ellipse(r * 0.95, -r * 0.38, r * 0.52, r * 0.46, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(r * 1.25, -r * 0.3); ctx.lineTo(r * 1.75, -r * 0.08); ctx.lineTo(r * 1.25, r * 0.14); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(r * 0.72, -r * 0.72); ctx.lineTo(r * 0.82, -r * 1.2); ctx.lineTo(r * 1.05, -r * 0.78); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(r * 1.05, -r * 0.45, r * 0.11, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(r * 1.45, r * 0.02); ctx.lineTo(r * 1.52, r * 0.24); ctx.lineTo(r * 1.6, r * 0.02); ctx.closePath(); ctx.fill();
    } else {
      // humanoides: esqueleto, zumbi, múmia, bruto, chefe
      const sway = Math.sin(t * 6 * e.wob + e.phase) * 0.09;
      ctx.rotate(sway);
      const legSwing = Math.sin(t * 8 * e.wob + e.phase) * r * 0.28;
      ctx.fillStyle = flash ? '#fff' : (e.type === 'skeleton' ? '#cfd4dc' : e.type === 'mummy' ? '#c9b896' : '#2e4034');
      ctx.fillRect(-r * 0.42 + legSwing * 0.5, r * 0.55, r * 0.34, r * 0.62);
      ctx.fillRect(r * 0.1 - legSwing * 0.5, r * 0.55, r * 0.34, r * 0.62);
      // braços esticados
      ctx.fillStyle = body;
      const armY = -r * 0.05 + Math.sin(t * 6 + e.phase) * 2;
      ctx.save(); ctx.rotate(-0.25); ctx.fillRect(r * 0.3, armY - r * 0.62, r * 0.95, r * 0.3); ctx.restore();
      ctx.save(); ctx.rotate(0.18); ctx.fillRect(r * 0.3, armY + r * 0.32, r * 0.9, r * 0.3); ctx.restore();
      // tronco
      ctx.beginPath(); ctx.ellipse(0, r * 0.12, r * 0.72, r * 0.78, 0, 0, TAU); ctx.fill();
      if (e.type === 'skeleton') {
        ctx.strokeStyle = flash ? '#fff' : '#9aa2b1'; ctx.lineWidth = 2.4;
        for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, -r * 0.18 + i * r * 0.3, r * 0.44, 0.25, Math.PI - 0.25); ctx.stroke(); }
      } else if (e.type === 'mummy') {
        ctx.strokeStyle = 'rgba(120,100,70,0.8)'; ctx.lineWidth = 3;
        for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(-r * 0.65, -r * 0.4 + i * r * 0.34); ctx.lineTo(r * 0.65, -r * 0.55 + i * r * 0.34); ctx.stroke(); }
      } else if (e.type === 'zombie' || e.type === 'brute' || e.type === 'boss') {
        ctx.fillStyle = e.type === 'zombie' ? '#4a5d3a' : '#3a2b4a';
        ctx.beginPath(); ctx.ellipse(0, r * 0.05, r * 0.66, r * 0.62, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(140,20,40,0.55)';
        ctx.beginPath(); ctx.ellipse(r * 0.2, r * 0.25, r * 0.2, r * 0.3, 0.4, 0, TAU); ctx.fill();
      }
      // cabeça
      ctx.fillStyle = body;
      ctx.beginPath(); ctx.arc(r * 0.12, -r * 0.88, r * 0.52, 0, TAU); ctx.fill();
      if (e.type === 'mummy') {
        ctx.strokeStyle = 'rgba(120,100,70,0.85)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(r * 0.12 - r * 0.5, -r * 1.05); ctx.lineTo(r * 0.12 + r * 0.5, -r * 0.78); ctx.stroke();
      }
      // olhos
      const eyeC = e.type === 'skeleton' ? '#10131c' : '#ff3355';
      ctx.fillStyle = eyeC;
      ctx.beginPath(); ctx.arc(r * 0.3, -r * 0.92, r * 0.1, 0, TAU); ctx.arc(r * 0.02, -r * 0.92, r * 0.1, 0, TAU); ctx.fill();
      if (e.type === 'skeleton') {
        ctx.fillStyle = '#10131c'; ctx.fillRect(r * 0.02, -r * 0.62, r * 0.3, r * 0.1);
        ctx.strokeStyle = '#8b93a7'; ctx.lineWidth = 1.4;
        for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(r * 0.06 + i * r * 0.08, -r * 0.62); ctx.lineTo(r * 0.06 + i * r * 0.08, -r * 0.52); ctx.stroke(); }
      }
      if (e.boss) { // coroa + capa
        ctx.fillStyle = '#5b1049';
        ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.5); ctx.quadraticCurveTo(-r * 1.5, r * 0.6, -r * 1.1, r * 1.25); ctx.lineTo(-r * 0.2, r * 0.9); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ffd94d';
        const cy = -r * 1.42;
        ctx.beginPath();
        ctx.moveTo(r * 0.12 - r * 0.42, cy + r * 0.3); ctx.lineTo(r * 0.12 - r * 0.42, cy);
        ctx.lineTo(r * 0.12 - r * 0.2, cy + r * 0.18); ctx.lineTo(r * 0.12, cy - r * 0.14);
        ctx.lineTo(r * 0.12 + r * 0.2, cy + r * 0.18); ctx.lineTo(r * 0.12 + r * 0.42, cy);
        ctx.lineTo(r * 0.12 + r * 0.42, cy + r * 0.3); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ff3355'; ctx.beginPath(); ctx.arc(r * 0.12, cy + r * 0.16, r * 0.09, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
    // barra de HP elite/chefe
    if ((e.elite || e.boss) && e.hp < e.maxHp) {
      const w = e.r * 2.1, frac = clamp(e.hp / e.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(e.x - w / 2, e.y - e.r - 22, w, 6);
      ctx.fillStyle = e.boss ? '#ff3355' : '#ffd94d'; ctx.fillRect(e.x - w / 2 + 1, e.y - e.r - 21, (w - 2) * frac, 4);
    }
  }

  drawPlayer() {
    const ctx = this.ctx, p = this.player, ch = this.character;
    ctx.save(); ctx.translate(p.x, p.y);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.ellipse(0, 20, 17, 6.5, 0, 0, TAU); ctx.fill();
    if (p.iframes > 0 && Math.floor(this.time * 18) % 2 === 0) ctx.globalAlpha = 0.45;
    const bob = p.moving ? Math.abs(Math.sin(p.walkPhase)) * 3.4 : Math.sin(this.time * 2.4) * 1.4;
    const pName = 'player_' + ch.id + (p.moving && Math.floor(p.walkPhase / Math.PI) % 2 ? '_2' : '');
    if (sprite(pName) || sprite('player_' + ch.id)) {
      ctx.translate(0, -bob);
      // aura suave pra destacar o herói na multidão
      const ag = ctx.createRadialGradient(0, -8, 6, 0, -8, 52);
      ag.addColorStop(0, 'rgba(255,224,150,0.20)'); ag.addColorStop(1, 'rgba(255,224,150,0)');
      ctx.fillStyle = ag; ctx.fillRect(-52, -60, 104, 104);
      drawSprite(ctx, sprite(pName) ? pName : 'player_' + ch.id, 0, -14, 62, p.face < 0);
      if (p.hurtFlash > 0) {
        const wImg = spriteWhite(pName) || spriteWhite('player_' + ch.id);
        if (wImg) { ctx.globalAlpha = Math.min(0.8, p.hurtFlash * 2); ctx.drawImage(wImg, p.face < 0 ? 31 : -31, -45, p.face < 0 ? -62 : 62, 62); ctx.globalAlpha = 1; }
      }
      ctx.restore();
      const w = 46, frac = clamp(p.hp / p.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(p.x - w / 2, p.y - 56, w, 7);
      ctx.fillStyle = frac > 0.35 ? '#3ddc84' : '#ff3355';
      ctx.fillRect(p.x - w / 2 + 1, p.y - 55, (w - 2) * frac, 5);
      return;
    }
    ctx.translate(0, -bob);
    ctx.scale(p.face, 1);
    // capa esvoaçante
    const sway = Math.sin(this.time * (p.moving ? 10 : 3)) * 4;
    ctx.fillStyle = ch.color;
    ctx.beginPath();
    ctx.moveTo(-4, -16); ctx.quadraticCurveTo(-24 - sway, 2, -19 - sway, 21);
    ctx.quadraticCurveTo(-8, 15, -2, 20); ctx.lineTo(2, -14); ctx.closePath(); ctx.fill();
    // pernas
    ctx.fillStyle = '#23202e';
    const ls = p.moving ? Math.sin(p.walkPhase) * 7 : 0;
    ctx.fillRect(-8 + ls * 0.6, 8, 7, 13);
    ctx.fillRect(2 - ls * 0.6, 8, 7, 13);
    // corpo / túnica
    const grad = ctx.createLinearGradient(0, -22, 0, 18);
    grad.addColorStop(0, ch.color); grad.addColorStop(1, '#14101f');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.ellipse(1, -2, 14.5, 19, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,217,77,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-11, 6); ctx.quadraticCurveTo(1, 11, 13, 6); ctx.stroke();
    // braço + arma inicial flutuando
    ctx.fillStyle = '#f0c8a0';
    ctx.beginPath(); ctx.arc(14, 2 + Math.sin(this.time * 6) * 1.6, 4.6, 0, TAU); ctx.fill();
    // cabeça com capuz
    ctx.fillStyle = '#f0c8a0';
    ctx.beginPath(); ctx.arc(2, -24, 10.5, 0, TAU); ctx.fill();
    ctx.fillStyle = ch.color;
    ctx.beginPath(); ctx.arc(0, -26, 12.5, Math.PI * 0.95, Math.PI * 2.05); ctx.quadraticCurveTo(14, -16, 8, -13); ctx.quadraticCurveTo(0, -19, -11, -14); ctx.quadraticCurveTo(-14, -20, -12, -27); ctx.closePath(); ctx.fill();
    // olhos determinados
    ctx.fillStyle = '#191423';
    ctx.beginPath(); ctx.arc(6, -24, 1.9, 0, TAU); ctx.arc(11.5, -24, 1.9, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#191423'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(3.5, -28.5); ctx.lineTo(8, -27); ctx.moveTo(14, -28.5); ctx.lineTo(9.5, -27); ctx.stroke();
    if (p.hurtFlash > 0) {
      ctx.globalAlpha = p.hurtFlash * 1.6;
      ctx.fillStyle = '#ff3355';
      ctx.beginPath(); ctx.ellipse(0, -6, 18, 27, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    // barra de HP sobre o jogador
    const w = 46, frac = clamp(p.hp / p.maxHp, 0, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(p.x - w / 2, p.y - 52, w, 7);
    ctx.fillStyle = frac > 0.35 ? '#3ddc84' : '#ff3355';
    ctx.fillRect(p.x - w / 2 + 1, p.y - 51, (w - 2) * frac, 5);
  }

  drawRemote() {
    const ctx = this.ctx, r = this.remote;
    ctx.save(); ctx.translate(r.x, r.y);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.ellipse(0, 20, 17, 6.5, 0, 0, TAU); ctx.fill();
    if (r.charId && sprite('player_' + r.charId)) {
      drawSprite(ctx, 'player_' + r.charId, 0, -14, 62, (r.face || 1) < 0);
      ctx.restore();
      ctx.font = 'bold 12px Verdana'; ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 3;
      const label2 = `${r.name || 'Parceiro'} · Nv ${r.lvl || 1}`;
      ctx.strokeText(label2, r.x, r.y - 52);
      ctx.fillStyle = '#9fd8ff'; ctx.fillText(label2, r.x, r.y - 52);
      const w2 = 46, frac2 = clamp((r.hp || 1) / (r.maxHp || 1), 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(r.x - w2 / 2, r.y - 48, w2, 6);
      ctx.fillStyle = '#54f0ff'; ctx.fillRect(r.x - w2 / 2 + 1, r.y - 47, (w2 - 2) * frac2, 4);
      return;
    }
    ctx.scale(r.face || 1, 1);
    ctx.fillStyle = r.color || '#2f5d8e';
    ctx.beginPath(); ctx.ellipse(0, -2, 14.5, 19, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f0c8a0';
    ctx.beginPath(); ctx.arc(2, -24, 10.5, 0, TAU); ctx.fill();
    ctx.fillStyle = r.color || '#2f5d8e';
    ctx.beginPath(); ctx.arc(0, -26, 12.5, Math.PI, TAU); ctx.fill();
    ctx.restore();
    ctx.font = 'bold 12px Verdana'; ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 3;
    const label = `${r.icon || '🧛'} ${r.name || 'Parceiro'} · Nv ${r.lvl || 1}`;
    ctx.strokeText(label, r.x, r.y - 46);
    ctx.fillStyle = '#9fd8ff'; ctx.fillText(label, r.x, r.y - 46);
    const w = 46, frac = clamp((r.hp || 1) / (r.maxHp || 1), 0, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(r.x - w / 2, r.y - 42, w, 6);
    ctx.fillStyle = '#54f0ff'; ctx.fillRect(r.x - w / 2 + 1, r.y - 41, (w - 2) * frac, 4);
  }

  drawProj(pr) {
    const ctx = this.ctx;
    const projSprite = { knife: 'proj_knife', axe: 'proj_axe', cross: 'proj_cross', missile: 'proj_missile', fireball: 'proj_fireball', holyBottle: 'proj_holy', tracer: 'proj_tracer' }[pr.kind];
    if (projSprite && sprite(projSprite)) {
      ctx.save(); ctx.translate(pr.x, pr.y);
      const spin = ['axe', 'cross', 'holyBottle'].includes(pr.kind);
      ctx.rotate(spin ? pr.ang || this.time * 9 : Math.atan2(pr.vy || 0, pr.vx || 1));
      ctx.shadowColor = pr.color; ctx.shadowBlur = 12;
      const ph = pr.kind === 'axe' || pr.kind === 'cross' ? 42 : 34;
      drawSprite(ctx, projSprite, 0, 0, ph);
      ctx.restore();
      return;
    }
    ctx.save(); ctx.translate(pr.x, pr.y);
    if (pr.kind === 'missile') {
      const a = Math.atan2(pr.vy, pr.vx); ctx.rotate(a);
      ctx.shadowColor = pr.color; ctx.shadowBlur = 16;
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 11);
      g.addColorStop(0, '#fff'); g.addColorStop(0.4, pr.color); g.addColorStop(1, 'rgba(120,60,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 11, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(160,110,255,0.5)';
      ctx.beginPath(); ctx.moveTo(-6, -4); ctx.lineTo(-24, 0); ctx.lineTo(-6, 4); ctx.closePath(); ctx.fill();
    } else if (pr.kind === 'fireball') {
      ctx.shadowColor = '#ff8c42'; ctx.shadowBlur = 20;
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 15);
      g.addColorStop(0, '#fff7d6'); g.addColorStop(0.45, '#ffb703'); g.addColorStop(0.8, '#f15a29'); g.addColorStop(1, 'rgba(241,90,41,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 15, 0, TAU); ctx.fill();
    } else if (pr.kind === 'knife') {
      ctx.rotate(pr.ang);
      ctx.shadowColor = '#dfe6f2'; ctx.shadowBlur = 8;
      ctx.fillStyle = '#e8edf5';
      ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-4, -3.4); ctx.lineTo(-8, 0); ctx.lineTo(-4, 3.4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5d3b24'; ctx.fillRect(-13, -2.2, 6, 4.4);
    } else if (pr.kind === 'axe') {
      ctx.rotate(pr.ang);
      ctx.shadowColor = pr.color; ctx.shadowBlur = 10;
      ctx.fillStyle = '#7a4a24'; ctx.fillRect(-2.5, -17, 5, 34);
      ctx.fillStyle = '#c7cedb';
      ctx.beginPath(); ctx.moveTo(2, -17); ctx.quadraticCurveTo(19, -12, 17, 2); ctx.quadraticCurveTo(9, -2, 2, 1); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-2, -17); ctx.quadraticCurveTo(-19, -12, -17, 2); ctx.quadraticCurveTo(-9, -2, -2, 1); ctx.closePath(); ctx.fill();
    } else if (pr.kind === 'cross') {
      ctx.rotate(pr.ang);
      ctx.shadowColor = '#ffd94d'; ctx.shadowBlur = 16;
      ctx.fillStyle = '#ffd94d';
      ctx.fillRect(-4, -17, 8, 34); ctx.fillRect(-13, -8, 26, 8);
      ctx.fillStyle = '#fff3c4'; ctx.fillRect(-1.6, -17, 3.2, 34); ctx.fillRect(-13, -5.6, 26, 3.2);
    } else if (pr.kind === 'tracer') {
      const a = Math.atan2(pr.vy, pr.vx); ctx.rotate(a);
      ctx.shadowColor = pr.color; ctx.shadowBlur = 14;
      ctx.strokeStyle = pr.color; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(8, 0); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(8, 0, 4.5, 0, TAU); ctx.fill();
    } else if (pr.kind === 'holyBottle') {
      ctx.rotate(this.time * 9);
      ctx.font = '22px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.shadowColor = '#7dd7ff'; ctx.shadowBlur = 12;
      ctx.fillText('🧪', 0, 0);
    }
    ctx.restore();
  }

  drawFx(f) {
    const ctx = this.ctx, k = 1 - f.life / f.maxLife;
    ctx.save();
    if (f.kind === 'slash') {
      ctx.translate(f.x, f.y); ctx.scale(f.dir, 1);
      if (sprite('fx_whip')) {
        ctx.globalAlpha = (1 - k) * 0.95;
        ctx.rotate(-0.5 + k * 1.1);
        drawSprite(ctx, 'fx_whip', f.r * 0.35, 0, f.r * 1.7);
        ctx.restore();
        return;
      }
      ctx.globalAlpha = (1 - k) * 0.95;
      const g = ctx.createRadialGradient(0, 0, f.r * 0.15, 0, 0, f.r);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.55, f.color + 'cc');
      g.addColorStop(1, 'rgba(255,77,109,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, f.r, -1.15 + k * 0.7, 0.55 + k * 0.7);
      ctx.arc(0, 0, f.r * 0.34, 0.55 + k * 0.7, -1.15 + k * 0.7, true);
      ctx.closePath(); ctx.fill();
    } else if (f.kind === 'bolt') {
      ctx.globalAlpha = 1 - k;
      if (sprite('fx_lightning')) drawSprite(ctx, 'fx_lightning', f.x, f.y - 70, 170);
      ctx.strokeStyle = '#fff7ae'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.shadowColor = '#ffe94d'; ctx.shadowBlur = 18;
      ctx.beginPath();
      let x = f.x + Math.sin(f.seed) * 26, y = f.y - 330;
      ctx.moveTo(x, y);
      while (y < f.y - 12) { y += rand(34, 58); x += rand(-22, 22); ctx.lineTo(x, Math.min(y, f.y)); }
      ctx.lineTo(f.x, f.y); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,233,77,0.55)'; ctx.lineWidth = 9; ctx.stroke();
      const g = ctx.createRadialGradient(f.x, f.y, 2, f.x, f.y, 52);
      g.addColorStop(0, 'rgba(255,247,174,0.85)'); g.addColorStop(1, 'rgba(255,233,77,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, 52, 0, TAU); ctx.fill();
    } else if (f.kind === 'pentagram') {
      ctx.translate(f.x, f.y);
      ctx.globalAlpha = Math.sin(k * Math.PI) * 0.95;
      ctx.rotate(k * 0.7);
      ctx.strokeStyle = f.ok ? '#c77dff' : '#665577'; ctx.lineWidth = 4;
      ctx.shadowColor = '#c77dff'; ctx.shadowBlur = 22;
      const R = 240 + k * 480;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i <= 5; i++) {
        const a = -Math.PI / 2 + (i * 4 % 5) / 5 * TAU;
        const px = Math.cos(a) * R, py = Math.sin(a) * R;
        i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.stroke();
      if (f.ok) { ctx.fillStyle = `rgba(199,125,255,${0.16 * (1 - k)})`; ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill(); }
    } else if (f.kind === 'shockwave') {
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = '#ffb703'; ctx.lineWidth = 7 * (1 - k) + 1;
      ctx.shadowColor = '#ff8c42'; ctx.shadowBlur = 24;
      ctx.beginPath(); ctx.arc(f.x, f.y, 60 + k * 660, 0, TAU); ctx.stroke();
      ctx.fillStyle = `rgba(255,183,3,${0.13 * (1 - k)})`;
      ctx.beginPath(); ctx.arc(f.x, f.y, 60 + k * 660, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
}
