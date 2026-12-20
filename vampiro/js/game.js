// Noite Eterna — motor do jogo (canvas 2D, pooling, grade espacial)
import { WEAPONS, PASSIVES, EVOLUTIONS, ENEMIES, MOONS, AFFIXES, CURSED_CARDS } from './data.js?v=19';
import { sprite, spriteWhite, drawSprite } from './sprites.js?v=19';

// v13: sprite = hitbox. Antes o jogador era desenhado com 168px de altura
// pra uma hitbox de 72px de diâmetro (2,3x) e os inimigos com ~6,2*r
// (~3,1x o diâmetro) — contato visual não batia com o dano. Agora a altura
// desenhada é o diâmetro da hitbox (2*r), centrada na entidade, e a câmera
// base aproximou de 0.85 pra 1.15 pra leitura continuar boa na tela.
// Zoom manual (0.5x–1.5x) e dinâmico (até 0.68x) seguem como na v7.
export const BASE_ZOOM = 1.15;
export const PLAYER_RADIUS = 36; // raio de contato usado em updateEnemies
export const BOOK_RADIUS = 52;   // raio de acerto dos tomos orbitais
export const FAMILIAR_RADIUS = 34; // raio da mordida do familiar
// Altura desenhada (px do mundo) = diâmetro da hitbox.
export const hitboxDrawHeight = r => r * 2;
export const playerDrawHeight = () => hitboxDrawHeight(PLAYER_RADIUS);
export const enemyDrawHeight = e => hitboxDrawHeight(e.r);
const PROJ_RADIUS = { knife: 15, axe: 30, cross: 28, missile: 17, fireball: 24,
  holyBottle: 9, tracer: 19, scythe: 34, poison: 16, meteor: 30 };
export const projectileDrawHeight = pr =>
  hitboxDrawHeight(pr.r ?? PROJ_RADIUS[pr.kind] ?? 16);
export const MIN_MANUAL_ZOOM = 0.5;
export const MAX_MANUAL_ZOOM = 1.5;
export const MIN_DYNAMIC_ZOOM = 0.68;
export const ZOOM = BASE_ZOOM; // compatibilidade com testes/código antigo

export function clampManualZoom(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(MAX_MANUAL_ZOOM, Math.max(MIN_MANUAL_ZOOM, n)) : 1;
}
export function weightedEntityCount(counts = {}) {
  if (typeof counts === 'number') return Math.max(0, counts);
  return Math.max(0,
    (counts.enemies || 0) +
    (counts.gems || 0) * 0.18 +
    (counts.projectiles || 0) * 0.25 +
    (counts.pickups || 0) * 0.5 +
    (counts.enemyProjectiles || 0) * 0.5 +
    (counts.particles || 0) * 0.03 +
    (counts.numbers || 0) * 0.05);
}
export function dynamicZoomTarget(counts) {
  const weighted = weightedEntityCount(counts);
  const calm = 55, crowded = 300;
  if (weighted <= calm) return 1;
  if (weighted >= crowded) return MIN_DYNAMIC_ZOOM;
  const t = (weighted - calm) / (crowded - calm);
  const smooth = t * t * (3 - 2 * t); // smoothstep: sem degrau no meio
  return 1 - (1 - MIN_DYNAMIC_ZOOM) * smooth;
}
export function nextDynamicZoom(current, counts, dt, enabled = true) {
  const cur = Math.min(1, Math.max(MIN_DYNAMIC_ZOOM, Number(current) || 1));
  const desired = enabled ? dynamicZoomTarget(counts) : 1;
  // Histerese assimétrica: afasta com facilidade quando lota, mas só volta
  // a aproximar quando a tela esvazia de verdade (sem oscilar no limiar).
  let target = cur;
  if (desired <= MIN_DYNAMIC_ZOOM + 0.001 || desired >= 0.999 ||
      desired < cur - 0.004 || desired > cur + 0.075) target = desired;
  const rate = target < cur ? 2.2 : 0.85; // afasta rápido, aproxima devagar
  const alpha = 1 - Math.exp(-rate * Math.max(0, dt || 0));
  const next = cur + (target - cur) * alpha;
  return Math.abs(target - next) < 0.001 ? target : Math.min(1, Math.max(MIN_DYNAMIC_ZOOM, next));
}
export function effectiveZoom(manualZoom = 1, dynamicFactor = 1) {
  const dyn = Math.min(1, Math.max(MIN_DYNAMIC_ZOOM, Number(dynamicFactor) || 1));
  return BASE_ZOOM * clampManualZoom(manualZoom) * dyn;
}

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
// v15 (lag): tipos de projétil/fx viajam como índice, não string.
const PROJ_KINDS = ['knife', 'axe', 'cross', 'missile', 'fireball', 'holyBottle', 'tracer', 'scythe', 'poison', 'meteor'];
const FX_KINDS = ['slash', 'bolt', 'frost', 'pentagram', 'meteorMark', 'shockwave'];
const kindIdx = (list, k) => Math.max(0, list.indexOf(k));
export const DAWN_TIME = 15 * 60;
export const TURBO_TIME = 5 * 60;
const MOON_CYCLE = MOONS.reduce((a, m) => a + m.dur, 0);
export function moonAt(t) {
  let x = ((t % MOON_CYCLE) + MOON_CYCLE) % MOON_CYCLE;
  for (let i = 0; i < MOONS.length; i++) {
    if (x < MOONS[i].dur) return { ...MOONS[i], idx: i, left: MOONS[i].dur - x };
    x -= MOONS[i].dur;
  }
  return { ...MOONS[0], idx: 0, left: MOONS[0].dur };
}
export const AFFIX_IDX = Object.fromEntries(AFFIXES.map((a, i) => [a.id, i]));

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
    this.revives = this.meta.revives || 0; this._metaRevives = this.revives; this.banned = new Set();
    this.endless = false; this.victoryShown = false;
    this.cam = { x: 0, y: 0, shake: 0 };
    this.manualZoom = clampManualZoom(this.settings.zoom ?? 1);
    this.dynamicZoom = this.settings.dynamicZoom !== false;
    this.dynamicZoomFactor = 1;
    this.zoom = effectiveZoom(this.manualZoom, this.dynamicZoomFactor);
    this._zoomTimer = 0; this._screenDensity = 0;
    this.keys = {}; this.inputVec = { x: 0, y: 0 };
    this.enemies = []; this.projs = []; this.gems = []; this.pickups = [];
    this.particles = []; this.numbers = []; this.pools = []; this.fx = [];
    this.eprojs = []; this.remoteProjs = []; this.remotePools = []; this.remoteFx = [];
    this.grid = new Map(); this._cellPool = []; this.enemySeq = 1; this.pickupSeq = 1;
    this._pool = { particle: [], number: [], gem: [], proj: [] };
    this.freezeT = 0; this.fps = 60; this.quality = 1; this._acc = 0;
    this.dead = false; this.reviveProgress = 0; this._bothDeadSent = false;
    this.deaths = 0; this.downT = 0; this.selfReviveT = 0;
    this.spawnTimer = 0; this.patternTimer = 40; this.eliteTimer = 100;
    this.bossAt = [300, 600, 870]; this.boss = null;
    this.pickupTimer = rand(25, 40);
    this.remote = null; this.snapTimer = 0; this.stateTimer = 0;
    this.combo = 0; this.comboTimer = 0;
    // v17
    this.turbo = !!opts.turbo;
    this.dawnTime = this.turbo ? TURBO_TIME : DAWN_TIME;
    if (this.turbo) { this.bossAt = [90, 180, 270]; this.eliteTimer = 45; this.patternTimer = 25; }
    this.moon = moonAt(0); this._moonIdx = 0;
    this.contract = null; this.contractTimer = this.turbo ? 60 : 150;
    this.cursedTaken = []; this.cursedMods = {};
    this.props = []; this.propSeq = 1; this.propTimer = 6;
    this.merchant = null; this.merchantTimer = this.turbo ? 110 : 210;
    this.poi = null; this.poiTimer = this.turbo ? 80 : 170; this.poiSeq = 0;
    this.dashCd = 0; this.dashT = 0; this.dashDir = { x: 1, y: 0 }; this.playerSlowT = 0;
    this.hitstop = 0; this.killCombo = 0; this.killComboTimer = 0; this.bestCombo = 0;
    this.gemsCollected = 0; this.elitesKilled = 0; this.bossesKilled = 0;
    this.contractsDone = 0; this.evolutionsDone = 0; this.lastHurtAt = -99;
    this.seenEnemies = new Set();
    this.emote = null; this.remoteEmote = null; this.pingMark = null;
    this._levelBurst = 0;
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
      const raw = Math.min(0.1, (t - this._last) / 1000 || 0.016);
      this._last = t;
      if (raw > 0) {
        this.fps += (1 / raw - this.fps) * 0.05;
        // qualidade automática: corta efeitos se o fps cair (celular fraco)
        this.quality = this.fps > 50 ? 1 : this.fps > 34 ? 0.6 : 0.32;
      }
      if (!this.paused && !this.over) {
        // passo fixo de 1/60 com teto de 3 passos: simulação estável
        // mesmo com frame longo, sem espiral da morte.
        this._acc = Math.min(this._acc + raw, 0.05);
        while (this._acc >= 1 / 60) {
          if (this.hitstop > 0) { this.hitstop -= 1 / 60; this.update((1 / 60) * 0.06); }
          else this.update(1 / 60);
          this._acc -= 1 / 60;
        }
      } else { this._acc = 0; if (this.net.mode !== 'solo') this.updateNet(raw); }
      this.render();
      requestAnimationFrame(this._loop);
    };
  }

  xpFor(lvl) { return Math.round(5 + lvl * 4 + Math.pow(lvl, 1.7)); }

  recalcStats(init = false) {
    const s = {
      might: 1, area: 1, projSpeed: 1, duration: 1, amount: 0, cooldown: 1,
      moveSpeed: 1, maxHp: 100, regen: 0, armor: 0, luck: 1, magnet: 205,
      xpGain: 1, greed: 1, curse: 0, revives: 0,
    };
    const apply = (per, mult = 1) => {
      for (const k in per) {
        if (k === 'maxHp' || k === 'regen' || k === 'armor' || k === 'amount' || k === 'revives') s[k] += per[k] * mult;
        else if (k === 'magnet') s.magnet *= (1 + per[k] * mult);
        else if (s[k] !== undefined) s[k] += per[k] * mult;
      }
    };
    if (this.character.stats) apply(this.character.stats);
    apply(this.meta.per || {});
    for (const id in this.passives) apply(PDEF[id].per, this.passives[id]);
    // v17: cartas amaldiçoadas (poder com preço) entram nas stats
    for (const k in (this.cursedMods || {})) {
      if (k === 'maxHpPct') continue;
      if (k === 'maxHp' || k === 'armor' || k === 'amount') s[k] += this.cursedMods[k];
      else if (k === 'magnet') s.magnet *= (1 + this.cursedMods[k]);
      else if (s[k] !== undefined) s[k] += this.cursedMods[k];
    }
    if (this.cursedMods?.maxHpPct) s.maxHp = Math.max(20, Math.round(s.maxHp * (1 + this.cursedMods.maxHpPct)));
    s.cooldown = Math.max(0.35, s.cooldown);
    const oldMax = this.player.maxHp;
    this.stats = s;
    this.player.maxHp = Math.round(s.maxHp);
    if (!init && this.player.maxHp > oldMax) this.player.hp += this.player.maxHp - oldMax;
    this.player.hp = Math.min(this.player.hp, this.player.maxHp);
    { const entitled = (this.meta.revives || 0) + s.revives;
      if (init) this._revivesGranted = entitled;
      else if (entitled > (this._revivesGranted || 0)) { this.revives += entitled - this._revivesGranted; this._revivesGranted = entitled; } }
  }

  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.W = innerWidth; this.H = innerHeight;
    this.cv.width = this.W * dpr; this.cv.height = this.H * dpr;
    this.cv.style.width = this.W + 'px'; this.cv.style.height = this.H + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false; // pixel art crisp
  }

  setZoomSettings(settings = {}) {
    if (settings.zoom !== undefined) this.manualZoom = clampManualZoom(settings.zoom);
    if (settings.dynamicZoom !== undefined) this.dynamicZoom = settings.dynamicZoom !== false;
    if (!this.dynamicZoom) this.dynamicZoomFactor = nextDynamicZoom(this.dynamicZoomFactor, 0, 10, false);
    this.zoom = effectiveZoom(this.manualZoom, this.dynamicZoomFactor);
    return this.zoom;
  }
  adjustManualZoom(delta) {
    const next = clampManualZoom(Math.round((this.manualZoom + delta) * 20) / 20);
    if (next === this.manualZoom) return this.manualZoom;
    this.manualZoom = next;
    this.settings.zoom = next;
    this.zoom = effectiveZoom(this.manualZoom, this.dynamicZoomFactor);
    this.opts.onZoomChange?.(next);
    return next;
  }
  viewSize() { return { w: this.W / this.zoom, h: this.H / this.zoom }; }
  spawnPoint(margin = 170) {
    const { w, h } = this.viewSize();
    const a = rand(0, TAU), dx = Math.cos(a), dy = Math.sin(a);
    // Raio até a borda do retângulo expandido da viewport: nasce fora da
    // tela em qualquer zoom/ângulo, sem ficar longe demais nos eixos curtos.
    const t = Math.min(
      Math.abs(dx) > 0.001 ? (w / 2 + margin) / Math.abs(dx) : Infinity,
      Math.abs(dy) > 0.001 ? (h / 2 + margin) / Math.abs(dy) : Infinity) + rand(0, 90);
    return { x: this.player.x + dx * t, y: this.player.y + dy * t };
  }
  updateZoom(dt) {
    this._zoomTimer -= dt;
    if (this._zoomTimer <= 0) {
      this._zoomTimer = 0.15;
      const { w, h } = this.viewSize();
      const x0 = this.cam.x - w / 2, x1 = this.cam.x + w / 2;
      const y0 = this.cam.y - h / 2, y1 = this.cam.y + h / 2;
      const countInView = arr => {
        let n = 0;
        for (const e of arr) if (e.x >= x0 && e.x <= x1 && e.y >= y0 && e.y <= y1) n++;
        return n;
      };
      const weighted = weightedEntityCount({
        enemies: countInView(this.enemies),
        gems: countInView(this.gems),
        projectiles: countInView(this.projs) + countInView(this.remoteProjs),
        pickups: countInView(this.pickups),
        enemyProjectiles: countInView(this.eprojs),
        particles: countInView(this.particles),
        numbers: countInView(this.numbers),
      });
      // EMA curta: um pico de partículas não faz a câmera pular.
      this._screenDensity += (weighted - this._screenDensity) * 0.45;
    }
    this.dynamicZoomFactor = nextDynamicZoom(
      this.dynamicZoomFactor, this._screenDensity, dt, this.dynamicZoom);
    this.zoom = effectiveZoom(this.manualZoom, this.dynamicZoomFactor);
  }

  makeGroundTile() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'), p = this.stage.palette;
    g.imageSmoothingEnabled = false; // pixel art crisp
    g.fillStyle = p.ground; g.fillRect(0, 0, 256, 256);
    const groundImg = sprite(this.stage.decor === 'shelves' ? 'ground_library' : 'ground_forest');
    if (groundImg) {
      for (let x = 0; x < 256; x += 64) for (let y = 0; y < 256; y += 64) g.drawImage(groundImg, x, y, 64, 64);
      g.fillStyle = this.stage.decor === 'shelves' ? 'rgba(16,8,28,0.30)' : 'rgba(4,14,8,0.28)';
      g.fillRect(0, 0, 256, 256);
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
    if (this.running) return;
    this.running = true; this._last = performance.now();
    requestAnimationFrame(this._loop);
    // leva inicial simpática
    for (let i = 0; i < 8; i++) this.spawnEnemy('bat');
  }
  destroy() { this.running = false; clearTimeout(this._gameOverTimer); removeEventListener('resize', this._onResize); }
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
      const pt = this.spawnPoint();
      x = pt.x; y = pt.y;
    }
    const elite = !!opts.elite, boss = !!opts.boss;
    if (this.enemies.length >= 400 && !boss && !elite) return null; // teto duro
    if (this.enemies.length >= 420) { // chefe/elite expulsa fodder longe
      const idx = this.enemies.findIndex(e => !e.elite && !e.boss);
      if (idx >= 0) this.enemies.splice(idx, 1); else if (!boss) return null;
    }
    const moon = this.moon || {};
    let affix = null;
    if (elite && !boss) affix = opts.affix || AFFIXES[irand(0, AFFIXES.length - 1)].id;
    const eliteMul = { brute: 4, knight: 6, wolf: 14 }[type] || 10;
    const hp = d.hp * this.hpScale() * (elite ? eliteMul : 1) * (this.net.mode !== 'solo' ? 1.6 : 1);
    const e = {
      id: this.enemySeq++, type, x, y, vx: 0, vy: 0, affix,
      hp, maxHp: hp, speed: d.speed * 1.24 * (moon.enemySpeed || 1) * (1 + (this.stats?.curse || 0) * 0.6) * rand(0.85, 1.15) * (elite ? 0.8 : 1),
      dmg: d.dmg * this.dmgScale() * (moon.enemyDmg || 1) * (elite ? 2 : 1), xp: boss ? 400 : d.xp * (elite ? 20 : 1),
      r: d.radius * 1.45 * (elite ? 1.9 : boss ? 2.6 : rand(0.9, 1.1)),
      elite, boss, flash: 0, knockX: 0, knockY: 0, phase: rand(0, TAU),
      touchCd: 0, slow: 0, dead: false, wob: rand(0.7, 1.3), poisonT: 0, poisonDps: 0, shootCd: rand(1, 2.4), summonCd: rand(3, 5), lungeCd: rand(1.5, 3), frozen: 0,
    };
    this.enemies.push(e); this.seenEnemies?.add(type); if (elite) this.seenEnemies?.add('elite');
    if (boss) { this.boss = e; this.opts.onToast?.(`⚠ ${d.name} despertou! ⚠`); this.audio.sfx('thunder'); this.shake(10); }
    else if (elite) {
      const af = AFFIXES.find(a => a.id === affix);
      this.opts.onToast?.(`✨ Elite ${af ? af.icon + ' ' + af.name : ''}! ${af ? af.desc : 'Derrube-o pelo baú!'}`);
      if (affix === 'gemeos' && !opts.twin) {
        const twin = this.spawnEnemy(type, x + rand(-160, 160), y + rand(-160, 160), { elite: true, affix: 'gemeos', twin: true });
        if (twin) { twin.hp = twin.maxHp *= 0.75; e.hp = e.maxHp *= 0.75; }
      }
    }
    return e;
  }

  director(dt) {
    if (this.net.mode === 'guest') return;
    const t = this.time;
    this.spawnTimer -= dt;
    const cap = Math.min(260, 38 + t * 0.48) * (1 + (this.stats.curse || 0)) * (this.moon.spawnMul || 1) * (this.turbo ? 1.35 : 1);
    if (this.spawnTimer <= 0 && this.enemies.length < cap) {
      this.spawnTimer = Math.max(0.12, 1.5 - t * 0.0035);
      const batch = 1 + Math.floor(t / 75);
      for (let i = 0; i < batch; i++) this.spawnEnemy(this.pickType());
    }
    this.patternTimer -= dt;
    if (this.patternTimer <= 0) {
      this.patternTimer = rand(38, 55);
      const kind = irand(0, 2), type = this.pickType();
      const view = this.viewSize();
      const patternR = Math.max(view.w, view.h) / 2 + 240;
      if (kind === 0) { // anel
        const n = 18 + Math.floor(t / 26);
        for (let i = 0; i < n; i++) { const a = i / n * TAU; this.spawnEnemy(type, this.player.x + Math.cos(a) * patternR, this.player.y + Math.sin(a) * patternR); }
        this.opts.onToast?.('🦇 Eles cercaram você!');
      } else if (kind === 1) { // parede
        const a = rand(0, TAU), px = Math.cos(a), py = Math.sin(a);
        for (let i = -10; i <= 10; i++) this.spawnEnemy(type, this.player.x + px * patternR - py * i * 58, this.player.y + py * patternR + px * i * 58);
        this.opts.onToast?.('🧟 Uma parede de monstros se aproxima!');
      } else { // enxame rápido
        for (let i = 0; i < 30; i++) this.spawnEnemy('bat');
        this.opts.onToast?.('🦇 Enxame de morcegos!');
      }
    }
    this.eliteTimer -= dt;
    if (this.eliteTimer <= 0) { this.eliteTimer = rand(55, 80) * (this.moon.eliteMul || 1) * (this.turbo ? 0.6 : 1); this.spawnEnemy(this.time > 480 ? 'brute' : 'wolf', undefined, undefined, { elite: true }); }
    if (this.bossAt.length && t >= this.bossAt[0]) { this.bossAt.shift(); this.spawnEnemy('boss', undefined, undefined, { boss: true }); }
    this.pickupTimer -= dt;
    if (this.pickupTimer <= 0) {
      this.pickupTimer = rand(30, 55);
      const kinds = ['chicken', 'magnet', 'bomb', 'gold', 'gold', 'rosary', 'clock', 'vacuum', 'bag'];
      const a = rand(0, TAU), r = rand(300, Math.max(680, Math.min(this.viewSize().w, this.viewSize().h) * 0.48));
      this.pickups.push({ id: this.pickupSeq++, kind: kinds[irand(0, kinds.length - 1)], x: this.player.x + Math.cos(a) * r, y: this.player.y + Math.sin(a) * r, phase: rand(0, TAU) });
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
    if (t > 160) pool.push(['spider', 6]);
    if (t > 260) pool.push(['ghoul', 5.5]);
    if (t > 380) pool.push(['slime', 5]);
    if (t > 500) pool.push(['cultist', 4]);
    if (t > 660) pool.push(['knight', 3]);
    if (t > 780) pool.push(['necromancer', 1.8]);
    if (t > 140) pool.push(['bombskull', 4.5]);
    if (t > 300) pool.push(['lantern', 3]);
    if (t > 240) pool.push(['kappa', 3.2]);
    if (t > 540) pool.push(['cyclops', 2.6]);
    let sum = 0; for (const [, w] of pool) sum += w;
    let r = Math.random() * sum;
    for (const [id, w] of pool) { r -= w; if (r <= 0) return id; }
    return 'bat';
  }

  // ---------- grade espacial ----------
  rebuildGrid() {
    for (const a of this.grid.values()) { a.length = 0; this._cellPool.push(a); }
    this.grid.clear();
    for (const e of this.enemies) {
      if (e.dead) continue;
      const k = (Math.floor(e.x / 110) + 4096) * 8192 + (Math.floor(e.y / 110) + 4096);
      let a = this.grid.get(k);
      if (!a) { a = this._cellPool.pop() || []; this.grid.set(k, a); }
      a.push(e);
    }
  }
  // Sem alocação: callback por inimigo no raio (hot path de armas/colisão).
  forEachNear(x, y, r, fn) {
    const c = 110;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
    const y0 = Math.floor((y - r) / c), y1 = Math.floor((y + r) / c);
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
      const a = this.grid.get((gx + 4096) * 8192 + (gy + 4096)); if (!a) continue;
      for (let i = 0; i < a.length; i++) {
        const e = a[i];
        if (!e.dead && dist2(x, y, e.x, e.y) < (r + e.r) * (r + e.r)) fn(e);
      }
    }
  }
  enemiesNear(x, y, r) {
    const out = [];
    this.forEachNear(x, y, r, e => out.push(e));
    return out;
  }
  nearestEnemy(x, y, maxR = 900) {
    maxR *= 1.18; // alcance acompanha a arena mais visível da v7
    let best = null, bd = maxR * maxR;
    for (const e of this.enemies) { if (e.dead) continue; const d = dist2(x, y, e.x, e.y); if (d < bd) { bd = d; best = e; } }
    return best;
  }

  shake(n) { if (this.settings.shake !== false) this.cam.shake = Math.max(this.cam.shake, n); }

  burst(x, y, color, n = 10, speed = 160, life = 0.5, size = 3) {
    n = Math.round(n * this.quality);
    const cap = 520 * this.quality;
    for (let i = 0; i < n; i++) {
      if (this.particles.length > cap) return;
      const a = rand(0, TAU), sp = rand(0.2, 1) * speed;
      const pt = this._pool.particle.pop() || {};
      pt.x = x; pt.y = y; pt.vx = Math.cos(a) * sp; pt.vy = Math.sin(a) * sp - 30;
      pt.life = rand(0.5, 1) * life; pt.maxLife = life; pt.color = color;
      pt.size = rand(0.5, 1.4) * size * 1.8; pt.grav = 220;
      this.particles.push(pt);
    }
  }
  dmgNumber(x, y, val, crit, color) {
    if (this.settings.dmgnum === false || this.numbers.length > 70 * this.quality) return;
    const nm = this._pool.number.pop() || {};
    nm.x = x + rand(-14, 14); nm.y = y - 26; nm.val = Math.round(val); nm.crit = crit;
    nm.color = color || (crit ? '#ffd94d' : '#fff'); nm.life = 0.75; nm.vy = -95;
    this.numbers.push(nm);
  }

  damageEnemy(e, dmg, knock = 0, ang = 0, color, poisonDps = 0, critPreRolled = null) {
    if (e.dead || !Number.isFinite(dmg)) return;
    const crit = critPreRolled !== null ? critPreRolled : Math.random() < 0.08 * this.stats.luck;
    if (crit && critPreRolled === null) dmg *= 1.9;
    if (this.net.mode === 'guest') {
      (this._dmgQueue ??= []).push({ id: e.id, dmg: Math.round(dmg), ps: poisonDps ? Math.round(poisonDps) : 0, crit: crit ? 1 : 0, knock: Math.round(knock), ang: +ang.toFixed(2) });
      e.flash = 0.1; this.dmgNumber(e.x, e.y, dmg, crit, color);
      this.audio.sfx('hit');
      return;
    }
    if (e.type === 'knight' && !e.elite && !e.boss) dmg *= 0.45; // armadura
    if (e.affix === 'blindado' && !crit) dmg *= 0.3; // v17: só crítico fere
    if (poisonDps > 0) { e.poisonT = 3; e.poisonDps = Math.max(e.poisonDps, poisonDps); }
    e.hp -= dmg; e.flash = 0.12;
    if (knock && !e.boss) { const k = knock * (e.elite ? 0.25 : 1); e.knockX += Math.cos(ang) * k; e.knockY += Math.sin(ang) * k; }
    this.dmgNumber(e.x, e.y, dmg, crit, color);
    this.audio.sfx('hit');
    if (e.hp <= 0) this.killEnemy(e);
  }

  killEnemy(e) {
    e.dead = true; this.kills++;
    this.killCombo++; this.killComboTimer = 3;
    this.bestCombo = Math.max(this.bestCombo, this.killCombo);
    if (e.elite) { this.elitesKilled++; this.hitstop = Math.max(this.hitstop, 0.045); }
    if (e.boss) { this.bossesKilled++; this.hitstop = Math.max(this.hitstop, 0.09); }
    if ((e.type === 'bombskull' || e.affix === 'explosivo') && !e._exploded) {
      e._exploded = true;
      const R = e.affix === 'explosivo' ? 230 : 170;
      this.fx.push({ kind: 'shockwave', x: e.x, y: e.y, life: 0.4, maxLife: 0.4 });
      this.burst(e.x, e.y, '#ff9100', 26, 340, 0.5, 4);
      this.audio.sfx('explosion');
      for (const n of [...this.enemies]) if (n !== e && !n.dead && dist2(e.x, e.y, n.x, n.y) < R * R)
        this.damageEnemy(n, 60 + this.time * 0.25, 320, Math.atan2(n.y - e.y, n.x - e.x), '#ffb703');
      if (dist2(e.x, e.y, this.player.x, this.player.y) < R * R) this.hurtPlayer(e.dmg * 1.1);
      if (this.net.mode === 'host' && this.remote && !this.remote.dead && dist2(e.x, e.y, this.remote.x, this.remote.y) < R * R)
        this.net.coop?.send('evt', { hurt: Math.round(e.dmg * 1.1) });
    }
    if (e.type === 'kappa' && e.stolenXp > 0) e.xp += e.stolenXp;
    const d = EDEF[e.type];
    this.burst(e.x, e.y, d.color, e.elite || e.boss ? 46 : 12, e.boss ? 320 : 180, 0.65, e.boss ? 5 : 3);
    this.audio.sfx('kill');
    // gema de XP (fundida em valores maiores)
    const val = Math.round(e.xp * (this.moon.gemMul || 1));
    const gem = this._pool.gem.pop() || {};
    gem.x = e.x; gem.y = e.y; gem.val = val; gem.vx = rand(-60, 60); gem.vy = rand(-60, 60);
    gem.magnet = false; gem.phase = rand(0, TAU); gem.big = false;
    this.gems.push(gem);
    if (e.type === 'slime' && !e.mini && this.enemies.length < 280) {
      for (let i = 0; i < 2; i++) {
        const m = this.spawnEnemy('slime', e.x + rand(-40, 40), e.y + rand(-40, 40));
        if (m) { m.mini = true; m.hp = m.maxHp *= 0.35; m.r *= 0.62; m.speed *= 1.35; m.xp = 1; }
      }
    }
    if (this.pickups.length < 80 && Math.random() < 0.02 * this.stats.luck) this.pickups.push({ id: this.pickupSeq++, kind: 'gold', x: e.x, y: e.y, phase: 0 });
    if (Math.random() < 0.004 * this.stats.luck) this.pickups.push({ id: this.pickupSeq++, kind: 'chicken', x: e.x, y: e.y, phase: 0 });
    if (e.elite || e.boss) {
      this.pickups.push({ id: this.pickupSeq++, kind: 'chest', x: e.x, y: e.y, phase: 0, boss: e.boss });
      this.shake(e.boss ? 14 : 7);
      if (e.boss) { this.boss = null; this.opts.onToast?.('🏆 Chefe derrotado! Pegue o baú!'); }
    }
    if (this.gems.length > 260) { // funde gemas (estilo VS) p/ performance
      let total = 0; const keep = this.gems.splice(0, 160);
      for (const g of keep) { total += g.val; if (this._pool.gem.length < 300) this._pool.gem.push(g); }
      const big = this._pool.gem.pop() || {};
      big.x = keep[0].x; big.y = keep[0].y; big.val = total; big.vx = 0; big.vy = 0;
      big.magnet = false; big.phase = 0; big.big = true;
      this.gems.push(big);
    }
  }

  gainXp(v) {
    this.xp += v * this.stats.xpGain * (this.moon.xpMul || 1);
    while (this.xp >= this.xpNeed) {
      this.xp -= this.xpNeed; this.level++; this.pendingLevels++;
      this.xpNeed = this.xpFor(this.level);
    }
    if (this.pendingLevels > 0 && !this.levelUpOpen && !this.chestOpen && !this.dead && !this.over) this.openLevelUp();
  }

  healPlayer(v) {
    if (this.dead || this.over) return;
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + v);
    this.dmgNumber(this.player.x, this.player.y - 20, v, false, '#7dff8a');
  }

  // ---------- armas ----------
  fireWeapons(dt) {
    if (this.dead || this.over) return; // v18: caido nao ataca (nem aura/livros)
    const p = this.player, st = this.stats;
    for (const w of this.weapons) {
      const s = weaponStats(w.id, w.lvl, w.evolved);
      const dmg = s.dmg * st.might, amount = Math.round(s.amount + st.amount);
      const area = s.area * st.area * 1.85, dur = s.dur * st.duration; // área acompanha a arena ampla da v7
      if (w.id === 'garlic') { // aura contínua
        w.tick = (w.tick || 0) - dt;
        if (w.tick <= 0) {
          w.tick = 0.45;
          this._garlicHeal = 0;
          this.forEachNear(p.x, p.y, area, e => {
            this.damageEnemy(e, dmg, 60, Math.atan2(e.y - p.y, e.x - p.x), '#b6ff7d');
            if (w.evolved) this._garlicHeal = Math.min(2.5, (this._garlicHeal || 0) + 0.35);
          });
          if (this._garlicHeal) this.healPlayer(this._garlicHeal);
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
          const t = this.nearestEnemy(p.x, p.y, 1050);
          const a = t ? Math.atan2(t.y - p.y, t.x - p.x) + rand(-0.14, 0.14) : rand(0, TAU);
          this.projs.push({ kind: w.id, x: p.x, y: p.y - 10, vx: Math.cos(a) * s.speed * 1.35 * st.projSpeed, vy: Math.sin(a) * s.speed * 1.35 * st.projSpeed, dmg, pierce: s.pierce, life: 2.4, r: w.id === 'fireball' ? 24 : 17, color: def.color, area, knock: s.knock || 120, hitSet: new Set(), evolved: w.evolved });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'knives') {
        const base = p.moving ? p.moveAng : (p.face > 0 ? 0 : Math.PI);
        for (let i = 0; i < amount; i++) {
          const a = base + (i - (amount - 1) / 2) * 0.13;
          this.projs.push({ kind: 'knife', x: p.x, y: p.y - 8, vx: Math.cos(a) * s.speed * 1.35 * st.projSpeed, vy: Math.sin(a) * s.speed * 1.35 * st.projSpeed, dmg, pierce: s.pierce, life: 1.6, r: 15, color: def.color, knock: 90, hitSet: new Set(), ang: a });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'axe') {
        for (let i = 0; i < amount; i++) {
          this.projs.push({ kind: 'axe', x: p.x + rand(-30, 30), y: p.y, vx: rand(-90, 90) * st.projSpeed, vy: -430 * st.projSpeed, grav: 620, dmg, pierce: 999, life: dur + 0.6, r: 30 * st.area, color: def.color, knock: 200, hitSet: new Map(), ang: 0, evolved: w.evolved });
        }
        this.audio.sfx('slash');
      } else if (w.id === 'lightning') {
        const targets = this._targets || (this._targets = []);
        targets.length = 0;
        for (const e of this.enemies) if (!e.dead && dist2(p.x, p.y, e.x, e.y) < 1120 * 1120) targets.push(e);
        for (let i = 0; i < amount && targets.length; i++) {
          const idx = irand(0, targets.length - 1);
          const e = targets[idx]; targets[idx] = targets[targets.length - 1]; targets.pop();
          this.fx.push({ kind: 'bolt', x: e.x, y: e.y, life: 0.24, maxLife: 0.24, seed: Math.random() * 100 });
          this.burst(e.x, e.y, '#ffe94d', 8, 200, 0.35, 2.5);
          for (const n of this.enemiesNear(e.x, e.y, area)) this.damageEnemy(n, n === e ? dmg : dmg * 0.5, 140, Math.atan2(n.y - e.y, n.x - e.x), '#ffe94d');
        }
        this.audio.sfx('thunder');
      } else if (w.id === 'holy') {
        for (let i = 0; i < amount; i++) {
          const t = this.nearestEnemy(p.x + rand(-220, 220), p.y + rand(-220, 220), 850);
          const x = t ? t.x + rand(-40, 40) : p.x + rand(-240, 240);
          const y = t ? t.y + rand(-40, 40) : p.y + rand(-240, 240);
          this.projs.push({ kind: 'holyBottle', x: p.x, y: p.y - 14, tx: x, ty: y, t: 0, dur: 0.55, dmg, area, life: 0.55, r: 9, color: def.color, poolDur: dur, evolved: w.evolved });
        }
      } else if (w.id === 'cross') {
        for (let i = 0; i < amount; i++) {
          const t = this.nearestEnemy(p.x, p.y, 950);
          const a = (t ? Math.atan2(t.y - p.y, t.x - p.x) : rand(0, TAU)) + i * 0.5;
          this.projs.push({ kind: 'cross', x: p.x, y: p.y - 10, vx: Math.cos(a) * s.speed * 1.35 * st.projSpeed, vy: Math.sin(a) * s.speed * 1.35 * st.projSpeed, dmg, pierce: 999, life: dur + 1.2, r: 28 * st.area, color: def.color, knock: 220, hitSet: new Map(), ang: 0, home: dur * 0.5, evolved: w.evolved });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'tracer') {
        for (let i = 0; i < amount; i++) {
          const a = rand(0, TAU);
          this.projs.push({ kind: 'tracer', x: p.x, y: p.y - 10, vx: Math.cos(a) * s.speed * 1.35 * st.projSpeed, vy: Math.sin(a) * s.speed * 1.35 * st.projSpeed, dmg, pierce: 999, life: dur, r: 19, color: def.color, knock: 60, hitSet: new Map(), evolved: w.evolved });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'scythe') {
        for (let i = 0; i < amount; i++) {
          const t = this.nearestEnemy(p.x, p.y, 950);
          const a = (t ? Math.atan2(t.y - p.y, t.x - p.x) : rand(0, TAU)) + i * 0.65;
          this.projs.push({ kind: 'scythe', x: p.x, y: p.y - 16, vx: Math.cos(a) * s.speed * 1.35 * st.projSpeed, vy: Math.sin(a) * s.speed * 1.35 * st.projSpeed, dmg, pierce: 999, life: dur + 1.4, r: 34 * st.area, color: def.color, knock: s.knock || 200, hitSet: new Map(), ang: 0, home: dur * 0.55, evolved: w.evolved });
        }
        this.audio.sfx('slash');
      } else if (w.id === 'frost') {
        this.fx.push({ kind: 'frost', x: p.x, y: p.y, r: area, life: 0.55, maxLife: 0.55, color: def.color });
        this.audio.sfx('thunder');
        this.forEachNear(p.x, p.y, area, e => {
          e.frozen = Math.max(e.frozen || 0, w.evolved ? 1.6 : 0.9);
          e.slow = Math.max(e.slow, 1.6);
          this.damageEnemy(e, dmg, s.knock || 300, Math.atan2(e.y - p.y, e.x - p.x), '#b3e5fc');
        });
        this.burst(p.x, p.y, '#b3e5fc', 26, 340, 0.55, 3.5);
      } else if (w.id === 'poison') {
        const base = p.moving ? p.moveAng : (p.face > 0 ? 0 : Math.PI);
        for (let i = 0; i < amount; i++) {
          const t = this.nearestEnemy(p.x, p.y, 900);
          const a = t && i % 2 === 0 ? Math.atan2(t.y - p.y, t.x - p.x) + rand(-0.2, 0.2)
            : base + (i - (amount - 1) / 2) * 0.22;
          this.projs.push({ kind: 'poison', x: p.x, y: p.y - 14, vx: Math.cos(a) * s.speed * 1.35 * st.projSpeed, vy: Math.sin(a) * s.speed * 1.35 * st.projSpeed, dmg, pierce: s.pierce, life: 1.7, r: 16, color: def.color, knock: 60, hitSet: new Set(), ang: a, poisonDps: dmg * 0.55 });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'meteor') {
        for (let i = 0; i < amount; i++) {
          const t = this.nearestEnemy(p.x + rand(-260, 260), p.y + rand(-260, 260), 900);
          const x = t ? t.x + rand(-50, 50) : p.x + rand(-380, 380);
          const y = t ? t.y + rand(-50, 50) : p.y + rand(-380, 380);
          this.projs.push({ kind: 'meteor', x: x - 340, y: y - 520, tx: x, ty: y, t: 0, dur: 0.62, dmg, area, life: 0.62, r: 30, color: def.color, evolved: w.evolved });
          this.fx.push({ kind: 'meteorMark', x, y, r: area, life: 0.62, maxLife: 0.62 });
        }
      } else if (w.id === 'familiar') {
        // familiar é entidade persistente tratada em updateFamiliars;
        // aqui só garante a quantidade (amount) de familiares ativos.
        this._familiarWeapon = w;
      } else if (w.id === 'pentagram') {
        const chance = clamp((0.35 + w.lvl * 0.08) * this.stats.luck, 0, 1);
        const ok = Math.random() < chance; // v18: um sorteio so (visual = resultado)
        this.fx.push({ kind: 'pentagram', x: p.x, y: p.y, life: 1.1, maxLife: 1.1, ok });
        this.audio.sfx('evolve');
        if (ok) {
          this.shake(12);
          for (const e of [...this.enemies]) {
            if (dist2(p.x, p.y, e.x, e.y) < 1400 * 1400) {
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
      const n = Math.round(s.amount + st.amount), R = (155 + bw.lvl * 11) * st.area;
      bw.orbitR = R; bw.orbitN = n;
      for (let i = 0; i < n; i++) {
        const a = bw.angle + i / n * TAU;
        const bx = p.x + Math.cos(a) * R, by = p.y + Math.sin(a) * R * 0.82;
        this.forEachNear(bx, by, BOOK_RADIUS, e => {
          if (!e.bookCd || this.time > e.bookCd) {
            e.bookCd = this.time + 0.42;
            this.damageEnemy(e, s.dmg * st.might, 300, a + Math.PI / 2, '#9fd8ff');
          }
        });
      }
    }
  }

  updateProjectiles(dt) {
    if (this.projs.length > 220) this.projs.splice(0, this.projs.length - 220);
    if (this.pools.length > 48) this.pools.splice(0, this.pools.length - 48);
    const p = this.player;
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const pr = this.projs[i];
      pr.life -= dt;
      if (pr.kind === 'meteor') {
        pr.t += dt;
        const k = Math.min(1, pr.t / pr.dur);
        pr.x = (pr.tx - 340) + 340 * k; pr.y = (pr.ty - 520) + 520 * k;
        if (Math.random() < 0.85) this.burst(pr.x, pr.y, '#ff9100', 2, 60, 0.35, 3);
        if (k >= 1) {
          this.fx.push({ kind: 'shockwave', x: pr.tx, y: pr.ty, life: 0.5, maxLife: 0.5 });
          this.burst(pr.tx, pr.ty, '#ff9100', 34, 380, 0.6, 4.5);
          this.audio.sfx('explosion'); this.shake(6);
          this.forEachNear(pr.tx, pr.ty, pr.area, e =>
            this.damageEnemy(e, pr.dmg, 380, Math.atan2(e.y - pr.ty, e.x - pr.tx), '#ffb703'));
          this.damageProps(pr.tx, pr.ty, pr.area, pr.dmg);
          this.projs[i] = this.projs[this.projs.length - 1]; this.projs.pop();
        }
        continue;
      }
      if (pr.kind === 'holyBottle') {
        pr.t += dt;
        const k = Math.min(1, pr.t / pr.dur);
        pr.x = p.x + (pr.tx - p.x) * k; pr.y = (p.y - 14) + (pr.ty - p.y) * k - Math.sin(k * Math.PI) * 90;
        if (k >= 1) {
          this.pools.push({ x: pr.tx, y: pr.ty, r: pr.area, dmg: pr.dmg, life: pr.poolDur, maxLife: pr.poolDur, tick: 0, evolved: pr.evolved });
          this.burst(pr.tx, pr.ty, '#7dd7ff', 14, 160, 0.4, 3);
          this.audio.sfx('hit');
          this.projs[i] = this.projs[this.projs.length - 1]; this.projs.pop();
        }
        continue;
      }
      if (pr.grav) pr.vy += pr.grav * dt;
      if (pr.kind === 'cross' || pr.kind === 'scythe') {
        pr.home -= dt;
        if (pr.home <= 0) {
          const a = Math.atan2(p.y - pr.y, p.x - pr.x);
          pr.vx += Math.cos(a) * 1500 * dt; pr.vy += Math.sin(a) * 1500 * dt;
          const sp = Math.hypot(pr.vx, pr.vy), max = 640;
          if (sp > max) { pr.vx *= max / sp; pr.vy *= max / sp; }
          if (dist2(p.x, p.y, pr.x, pr.y) < 52 * 52 && pr.life < 1) pr.life = 0;
        }
      }
      if (pr.kind === 'tracer') { // quica nas bordas da tela
        const hw = this.W / this.zoom / 2 + 60, hh = this.H / this.zoom / 2 + 60;
        if (Math.abs(pr.x - this.cam.x) > hw) pr.vx *= -1;
        if (Math.abs(pr.y - this.cam.y) > hh) pr.vy *= -1;
      }
      pr.x += pr.vx * dt; pr.y += pr.vy * dt;
      if (pr.ang !== undefined) pr.ang += dt * 11;
      if (pr.kind === 'fireball' && Math.random() < 0.7)
        this.particles.push({ x: pr.x, y: pr.y, vx: rand(-25, 25), vy: rand(-45, -5), life: 0.4, maxLife: 0.4, color: Math.random() < 0.5 ? '#ff8c42' : '#ffd166', size: rand(2, 5), grav: -60 });
      if (pr.life <= 0) { this.projs[i] = this.projs[this.projs.length - 1]; this.projs.pop(); continue; }
      // colisão (projéteis fantasma da rede são só visuais)
      if (pr.netGhost) continue;
      if (this.props.length) {
        if (this.net.mode === 'guest') {
          for (const prop of this.props) if (dist2(pr.x, pr.y, prop.x, prop.y) < (pr.r + prop.r) * (pr.r + prop.r)) {
            if (pr._propCd && pr._propCd.get(prop.id) > this.time) continue;
            (pr._propCd ??= new Map()).set(prop.id, this.time + 0.25);
            this.net.coop?.send('evt', { propHit: prop.id, dmg: Math.round(pr.dmg) });
          }
        } else this.damageProps(pr.x, pr.y, pr.r + 6, pr.dmg);
      }
      let consumed = false;
      this.forEachNear(pr.x, pr.y, pr.r + 8, e => {
        if (consumed) return;
        if (pr.hitSet instanceof Map) {
          if ((pr.hitSet.get(e.id) || 0) > this.time) return;
          pr.hitSet.set(e.id, this.time + 0.38);
        } else {
          if (pr.hitSet.has(e.id)) return;
          pr.hitSet.add(e.id);
        }
        this.damageEnemy(e, pr.dmg, pr.knock || 100, Math.atan2(pr.vy, pr.vx), pr.kind === 'poison' ? '#aeea00' : undefined, pr.poisonDps || 0);
        if (pr.kind === 'fireball') {
          this.burst(pr.x, pr.y, '#ff8c42', 18, 240, 0.45, 4);
          this.audio.sfx('explosion'); this.shake(3);
          this.forEachNear(pr.x, pr.y, pr.area, n => { if (n !== e) this.damageEnemy(n, pr.dmg * 0.6, 200, Math.atan2(n.y - pr.y, n.x - pr.x), '#ffb703'); });
        }
        if (pr.pierce !== 999) {
          pr.pierce--;
          if (pr.pierce < 0) { pr.life = 0; consumed = true; }
        }
      });
      // v15: as chaves aqui são essenciais — sem elas o pop() rodava em
      // TODA iteração e apagava o projétil no primeiro frame (adagas,
      // machado, bola de fogo etc. "não ativavam"). Idem poças abaixo.
      if (pr.life <= 0) { this.projs[i] = this.projs[this.projs.length - 1]; this.projs.pop(); }
    }
    // poças de água benta
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const pool = this.pools[i];
      pool.life -= dt; pool.tick -= dt;
      if (pool.tick <= 0) {
        pool.tick = 0.4;
        this.forEachNear(pool.x, pool.y, pool.r, e => {
          e.slow = Math.max(e.slow, 0.5);
          this.damageEnemy(e, pool.dmg, 30, Math.atan2(e.y - pool.y, e.x - pool.x), '#7dd7ff');
        });
      }
      if (pool.life <= 0) { this.pools[i] = this.pools[this.pools.length - 1]; this.pools.pop(); }
    }
  }

  updateFamiliars(dt) {
    if (this.dead || this.over) return; // v18: familiar nao morde com dono caido
    const w = this.weapons.find(x => x.id === 'familiar');
    this.familiars = this.familiars || [];
    if (!w) { this.familiars.length = 0; return; }
    const s = weaponStats('familiar', w.lvl, w.evolved);
    const want = Math.round(s.amount + this.stats.amount) + (w.evolved ? 2 : 0);
    while (this.familiars.length < want)
      this.familiars.push({ x: this.player.x, y: this.player.y - 60, vx: 0, vy: 0, biteCd: 0, phase: rand(0, TAU) });
    if (this.familiars.length > want) this.familiars.length = want;
    const dmg = s.dmg * this.stats.might, speed = s.speed * 1.3;
    for (const f of this.familiars) {
      f.biteCd -= dt;
      const t = this.nearestEnemy(f.x, f.y, 900);
      const tx = t ? t.x : this.player.x + Math.cos(this.time * 2 + f.phase) * 130;
      const ty = t ? t.y - 20 : this.player.y - 90 + Math.sin(this.time * 3 + f.phase) * 30;
      const a = Math.atan2(ty - f.y, tx - f.x);
      f.vx += Math.cos(a) * 2600 * dt; f.vy += Math.sin(a) * 2600 * dt;
      const sp = Math.hypot(f.vx, f.vy);
      if (sp > speed) { f.vx *= speed / sp; f.vy *= speed / sp; }
      f.x += f.vx * dt; f.y += f.vy * dt;
      f.face = f.vx >= 0 ? 1 : -1;
      if (t && f.biteCd <= 0 && dist2(f.x, f.y, t.x, t.y) < (t.r + FAMILIAR_RADIUS) * (t.r + FAMILIAR_RADIUS)) {
        f.biteCd = Math.max(0.18, s.cd * this.stats.cooldown);
        this.damageEnemy(t, dmg, 90, a, '#b388ff');
        this.burst(t.x, t.y, '#7c4dff', 5, 150, 0.35, 2.5);
      }
    }
  }

  // ---------- dano ao jogador / morte ----------
  hurtPlayer(dmg) {
    const p = this.player;
    if (p.iframes > 0 || this.over || this.dead || this.levelUpOpen || this.paused || this.chestOpen) return;
    if (this.dashT > 0) return; // v17: i-frames da investida
    dmg = Math.max(1, dmg - this.stats.armor);
    this.lastHurtAt = this.time; this.killCombo = 0;
    p.hp -= dmg; p.iframes = 0.45; p.hurtFlash = 0.35;
    this.shake(6); this.audio.sfx('hurt');
    this.burst(p.x, p.y, '#ff3355', 10, 170, 0.45, 3);
    this.opts.onHurt?.();
    if (p.hp <= 0) {
      p.hp = 0; this.deaths++; this.downT = 0; this.reviveProgress = 0; this.dashT = 0;
      if (this.revives > 0) {
        this.revives--; p.hp = Math.round(p.maxHp * 0.5); p.iframes = 2.5;
        this.opts.onToast?.('🕊 Você reviveu! A noite não acabou...');
        this.audio.sfx('evolve');
        this.forEachNear(p.x, p.y, 460, e => { e.knockX += (e.x - p.x) * 3; e.knockY += (e.y - p.y) * 3; });
      } else if (this.net.mode !== 'solo' && (!this.remote || !this.remote.dead)) {
        // coop: cai e espera o parceiro reviver ficando perto
        this.dead = true; this.reviveProgress = 0; this.projs.length = 0; this.pools.length = 0;
        this.opts.onToast?.(this.net.mode !== 'solo' && this.remote ? '⚰ Você caiu! Seu parceiro precisa ficar perto para te reviver!' : '⚰ Você caiu! Levantando em 3s...');
        this.audio.sfx('gameover');
        this.net.coop?.send('evt', { down: true });
      } else if (this.net.mode !== 'solo') {
        this.dead = true; this.projs.length = 0; this.pools.length = 0;
        this.net.coop?.send('evt', { down: true, both: true }); this.net.coop?.send('evt', { bothDead: true });
        this.gameOver(false);
      } else this.gameOver(false);
    }
  }

  gameOver(victory) {
    if (this.over) return;
    this.over = true;
    const stats = this.runStats();
    if (victory) this.audio.sfx('victory'); else { this.audio.sfx('gameover'); this.burst(this.player.x, this.player.y, '#ff3355', 60, 300, 1, 4); }
    this._gameOverTimer = setTimeout(() => { if (this.running || this.over) victory ? this.opts.onVictory?.(stats) : this.opts.onGameOver?.(stats); }, victory ? 400 : 1100);
  }
  reviveFromDown(msg) {
    const p = this.player;
    this.dead = false; this.reviveProgress = 0; this.downT = 0; this.selfReviveT = 0;
    this._bothDeadSent = false; // v18: reseta pra proxima queda poder encerrar de novo
    p.hp = Math.round(p.maxHp * 0.5); p.iframes = 2.5; this.dashT = 0;
    this.opts.onToast?.(msg);
    this.audio.sfx('evolve');
    this.net.coop?.send('evt', { revived: true });
  }
  onPartnerLeave() {
    // v18: parceiro saiu -> solo; se estou caido, auto-revive no update (3s)
    this.net = { mode: 'solo' }; this.remote = null;
    this.remoteProjs = []; this.remotePools = []; this.remoteFx = []; this.eprojs = [];
    // v18: objetos vindos de snapshot nao tem campos do host -> normaliza pra nao virar NaN
    this.merchant = null; this.merchantTimer = Math.max(this.merchantTimer || 0, 60);
    this.poi = null; this.poiTimer = Math.max(this.poiTimer || 0, 60);
    if (this.contract) { this.contract.baseKills = this.kills; this.contract.baseGems = this.gemsCollected;
      this.contract.baseElites = this.elitesKilled; this.contract.hurtAtStart = this.lastHurtAt; this.contract.progress = 0; }
    if (this.dead && !this.over) { this.selfReviveT = 0; this.reviveProgress = 0; }
  }
  playersInfo() {
    const me = { name: this.opts.playerName || 'Caçador', hp: Math.ceil(this.player.hp), maxHp: this.player.maxHp,
      level: this.level, kills: this.kills, deaths: this.deaths, gold: this.gold,
      hunter: this.character.name, charId: this.character.id, dead: this.dead, self: true,
      weapons: this.weapons.map(w => ({ id: w.id, lvl: w.lvl, evolved: !!w.evolved })),
      passives: { ...this.passives } };
    const out = [me];
    if (this.net.mode !== 'solo' && this.remote) {
      const r = this.remote;
      out.push({ name: r.name || 'Parceiro', hp: Math.ceil(r.hp ?? 0), maxHp: r.maxHp || 100,
        level: r.lvl || 1, kills: r.kills ?? this.kills, deaths: r.deaths || 0, gold: r.gold ?? 0,
        hunter: r.hunter || '', charId: r.charId || '', dead: !!r.dead, self: false,
        weapons: Array.isArray(r.weapons) ? r.weapons.map(w => Array.isArray(w) ? { id: w[0], lvl: w[1] || 1, evolved: !!w[2] } : { id: w, lvl: 1, evolved: false }) : [],
        passives: r.passives || {} });
    }
    return out;
  }
  runStats() {
    return {
      time: this.time, kills: this.kills, level: this.level, gold: this.gold,
      weapons: this.weapons.map(w => ({ ...w })), passives: { ...this.passives },
      endless: this.endless, turbo: this.turbo, coop: this.net.mode !== 'solo',
      elites: this.elitesKilled, bosses: this.bossesKilled, contracts: this.contractsDone,
      evolutions: this.evolutionsDone, enemyTypes: [...this.seenEnemies], cursed: this.cursedTaken.length, bestCombo: this.bestCombo,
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
    const luckBoost = this.stats.luck + (this.moon.luck || 0);
    while (out.length < 3 && filtered.length) {
      let sum = 0; for (const c of filtered) sum += c.weight * (c.rarity === 'epic' ? luckBoost : 1);
      let r = Math.random() * sum, idx = 0;
      for (let i = 0; i < filtered.length; i++) { r -= filtered[i].weight * (filtered[i].rarity === 'epic' ? luckBoost : 1); if (r <= 0) { idx = i; break; } }
      out.push(filtered.splice(idx, 1)[0]);
    }
    while (out.length < 3) out.push({ type: 'gold', id: 'gold', lvl: 0, rarity: 'common' });
    // v17: às vezes surge a 4ª carta — vermelha, poderosa, com preço
    const cursedPool = CURSED_CARDS.filter(c => !this.cursedTaken.includes(c.id) && !this.banned.has(c.id));
    if (cursedPool.length && Math.random() < 0.38)
      out.push({ type: 'cursed', id: cursedPool[irand(0, cursedPool.length - 1)].id, lvl: 0, rarity: 'cursed' });
    return out;
  }

  openLevelUp() {
    this.levelUpOpen = true; this.paused = true;
    this.audio.sfx('levelup');
    this.burst(this.player.x, this.player.y, '#ffd94d', 34, 230, 0.8, 3.5);
    this.fx.push({ kind: 'shockwave', x: this.player.x, y: this.player.y, life: 0.55, maxLife: 0.55 });
    this.currentChoices = this.buildChoices();
    this.opts.onLevelUp?.(this.currentChoices, { level: this.level, rerolls: this.rerolls, banishes: this.banishes, skips: this.skips });
  }
  rerollChoices() {
    if (!this.levelUpOpen || this.rerolls <= 0) return null;
    this.rerolls--; this.currentChoices = this.buildChoices();
    return this.currentChoices;
  }
  banishChoice(choice) {
    if (!this.levelUpOpen || this.banishes <= 0 || choice.type === 'gold' || choice.type === 'cursed') return null;
    this.banishes--; this.banned.add(choice.id);
    this.currentChoices = this.buildChoices();
    return this.currentChoices;
  }
  skipChoice() {
    if (!this.levelUpOpen && this.pendingLevels <= 0) return;
    if (this.skips <= 0) return;
    this.skips--;
    this.gold += Math.round(10 * this.stats.greed);
    this.finishLevelUp();
  }
  applyChoice(choice) {
    if (choice.type === 'weapon') {
      const owned = this.weapons.find(w => w.id === choice.id);
      if (owned) owned.lvl = Math.min(WDEF[choice.id].max, owned.lvl + 1);
      else if (this.weapons.length < 6) this.weapons.push({ id: choice.id, lvl: 1, evolved: false, timer: 0.2, angle: 0 });
    } else if (choice.type === 'passive') {
      const cur = this.passives[choice.id] || 0;
      if (cur === 0 && Object.keys(this.passives).length >= 6) { /* cheio: ignora */ }
      else this.passives[choice.id] = Math.min(PDEF[choice.id]?.max ?? 5, cur + 1);
      this.recalcStats();
    } else if (choice.type === 'cursed') {
      const def = CURSED_CARDS.find(c => c.id === choice.id);
      if (def && !this.cursedTaken.includes(def.id)) {
        this.cursedTaken.push(def.id);
        for (const k in def.mods) this.cursedMods[k] = (this.cursedMods[k] || 0) + def.mods[k];
        this.recalcStats();
        this.opts.onToast?.(`🔴 ${def.name} aceito... a noite cobra seu preço.`);
      }
    } else if (choice.type === 'gold') this.gold += Math.round(25 * this.stats.greed);
    else if (choice.type === 'heal') this.healPlayer(40);
    this.audio.sfx('select');
    this.finishLevelUp();
  }
  finishLevelUp() {
    this.pendingLevels--;
    if (this.pendingLevels > 0) { this.currentChoices = this.buildChoices(); this.opts.onLevelUp?.(this.currentChoices, { level: this.level, rerolls: this.rerolls, banishes: this.banishes, skips: this.skips }); }
    else { this.levelUpOpen = false; this.opts.onLevelUpDone?.();
      if (this._chestQueued > 0) { this._chestQueued--; this.openChest(this._chestBoss); }
      else if (!this.chestOpen) { this.paused = false; this._last = performance.now(); } }
  }

  // ---------- baú / evolução ----------
  openChest(isBoss) {
    if (this.levelUpOpen) { this._chestQueued = (this._chestQueued || 0) + 1; this._chestBoss = this._chestBoss || isBoss; return; }
    this.paused = true; this.chestOpen = true;
    this.audio.sfx('chest');
    const roll = Math.random() * this.stats.luck;
    const count = isBoss ? (roll > 0.75 ? 5 : 3) : (roll > 0.92 ? 5 : roll > 0.55 ? 3 : 1);
    const rewards = [];
    // evolução tem prioridade
    while (rewards.length < count) {
      const evo = EVOLUTIONS.find(e => {
        const w = this.weapons.find(w => w.id === e.from);
        return w && !w.evolved && w.lvl >= WDEF[e.from].max && (this.passives[e.requires] || 0) > 0;
      });
      if (!evo) break;
      const w = this.weapons.find(w => w.id === evo.from);
      w.evolved = true; w.evoId = evo.id; this.evolutionsDone++;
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
  closeChest() { if (!this.chestOpen) return; this.chestOpen = false;
    if (!this.levelUpOpen) { this.paused = false; this._last = performance.now(); }
    if (this.pendingLevels > 0 && !this.dead) this.openLevelUp();
    else if (this._chestQueued > 0) { this._chestQueued--; this.openChest(this._chestBoss); } }

  // ---------- update ----------
  update(dt) {
    // v18: pausa sincronizada - parceiro pausado congela o mundo (sem dessync de relogio)
    if (this.net.mode !== 'solo' && this.remote?.paused &&
        performance.now() - (this.remote.at || 0) < 4000) { this.updateNet(dt); return; }
    this.time += dt;
    const p = this.player, st = this.stats;
    if (!this.endless && !this.victoryShown && this.time >= this.dawnTime) {
      this.victoryShown = true; this.gameOver(true); return;
    }
    this.freezeT = Math.max(0, this.freezeT - dt);
    // v18: maquina de estados caido/revive (host e guest iguais)
    if (this.dead && !this.over) {
      this.downT += dt;
      const remoteFresh = this.remote && performance.now() - (this.remote.at || 0) < 4000;
      const partnerAlive = this.net.mode !== 'solo' && remoteFresh && !this.remote.dead;
      const partnerDown = this.net.mode !== 'solo' && remoteFresh && this.remote.dead;
      if (partnerDown) {
        // os dois caidos = fim de jogo, dos dois lados, toda vez
        this.net.coop?.send('evt', { bothDead: true });
        this.gameOver(false);
      } else if (partnerAlive && this.downT > 60) {
        this.opts.onToast?.('⚰ Você sangrou até o fim...');
        this.net.coop?.send('evt', { bothDead: true });
        this.gameOver(false);
      } else if (partnerAlive) {
        this.selfReviveT = 0;
        if (dist2(p.x, p.y, this.remote.x, this.remote.y) < 150 * 150) {
          this.reviveProgress += dt * (1 + (this.passives.revival || 0) * 0.5);
          if (this.reviveProgress >= 3) this.reviveFromDown('🕊 Seu parceiro te reviveu!');
        } else this.reviveProgress = Math.max(0, this.reviveProgress - dt * 0.5);
      } else {
        // solo (parceiro saiu ou nunca houve): auto-revive em 3s pra nao travar caido pra sempre
        this.selfReviveT += dt;
        this.reviveProgress = Math.min(3, this.selfReviveT);
        if (this.selfReviveT >= 3) this.reviveFromDown('🕊 Você se levantou sozinho. A noite continua solo!');
      }
    }
    if (!this.dead && this.pendingLevels > 0 && !this.levelUpOpen && !this.chestOpen && !this.over) this.openLevelUp();
    // movimento
    const mv = this.dead ? { x: 0, y: 0, mag: 0 } : this.moveVector();
    p.moving = mv.mag > 0.05;
    const speed = 238 * st.moveSpeed * (this.playerSlowT > 0 ? 0.55 : 1);
    if (this.dead) { this.dashT = 0; p.vx = 0; p.vy = 0; }
    if (this.dashT > 0) {
      this.dashT -= dt;
      p.vx = this.dashDir.x * 980; p.vy = this.dashDir.y * 980;
      this.particles.push({ x: p.x, y: p.y, vx: -this.dashDir.x * 60, vy: -this.dashDir.y * 60, life: 0.3, maxLife: 0.3, color: 'rgba(160,220,255,0.8)', size: 5, grav: 0 });
    } else { p.vx = mv.x * speed; p.vy = mv.y * speed; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.moving) {
      p.moveAng = Math.atan2(mv.y, mv.x);
      if (Math.abs(mv.x) > 0.1) p.face = mv.x > 0 ? 1 : -1;
      p.walkPhase += dt * 11;
      if (Math.random() < 0.25) this.particles.push({ x: p.x + rand(-6, 6), y: p.y + 16, vx: rand(-15, 15), vy: rand(-25, -5), life: 0.45, maxLife: 0.45, color: 'rgba(200,190,220,0.5)', size: rand(2, 4), grav: -30 });
    }
    if (st.regen > 0 && !this.dead) p.hp = Math.min(p.maxHp, p.hp + st.regen * dt);
    p.iframes = Math.max(0, p.iframes - dt);
    p.hurtFlash = Math.max(0, p.hurtFlash - dt);
    this.comboTimer -= dt; if (this.comboTimer <= 0) this.combo = 0;

    // v15: parceiro desenhado interpolado/extrapolado entre states (15 Hz)
    if (this.remote && this.remote.rx !== undefined) {
      const r = this.remote;
      r.rx += (r.rvx || 0) * dt; r.ry += (r.rvy || 0) * dt;
      const k = 1 - Math.exp(-dt * 12);
      r.rx += (r.x - r.rx) * k; r.ry += (r.y - r.ry) * k;
    }
    this.updateZoom(dt);
    this.updateSystems(dt);
    this.director(dt);
    this.rebuildGrid();
    this.fireWeapons(dt);
    this.updateFamiliars(dt);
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
    const targets = this.dead ? [] : [{ x: p.x, y: p.y, isLocal: true }];
    if (this.remote && this.net.mode === 'host' && !this.remote.dead) targets.push({ x: this.remote.x, y: this.remote.y, isLocal: false });
    if (!targets.length) targets.push({ x: p.x, y: p.y, isLocal: true });
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.dead) { this.enemies[i] = this.enemies[this.enemies.length - 1]; this.enemies.pop(); continue; }
      e.flash = Math.max(0, e.flash - dt);
      e.slow = Math.max(0, e.slow - dt);
      e.touchCd = Math.max(0, e.touchCd - dt);
      if (this.net.mode === 'guest') { // interpola + extrapola snapshot
        if (e.tx !== undefined) {
          // v15: extrapola no máx. 0,22s (se o snapshot atrasar, o
          // inimigo não foge pra longe e volta com tranco) e suaviza
          // com alfa exponencial (mesmo comportamento a 30/60/120 fps).
          e.extraT = (e.extraT || 0) + dt;
          if (e.extraT <= 0.22) { e.tx += (e.vx || 0) * dt; e.ty += (e.vy || 0) * dt; }
          const k = 1 - Math.exp(-dt * 11);
          e.x += (e.tx - e.x) * k; e.y += (e.ty - e.y) * k;
          e.face = (e.vx || 0) >= 0 ? 1 : -1;
        }
        continue;
      }
      // veneno (DoT)
      if (e.poisonT > 0) {
        e.poisonT -= dt;
        e.hp -= e.poisonDps * dt;
        if (Math.random() < dt * 6) this.dmgNumber(e.x, e.y, e.poisonDps * 0.5, false, '#aeea00');
        if (e.hp <= 0) { this.killEnemy(e); continue; }
      }
      // alvo mais próximo
      let tgt = targets[0], bd = Infinity;
      for (const t of targets) { const d = dist2(e.x, e.y, t.x, t.y); if (d < bd) { bd = d; tgt = t; } }
      let a = Math.atan2(tgt.y - e.y, tgt.x - e.x);
      if (e.type === 'bat') a += Math.sin(this.time * 3.2 * e.wob + e.phase) * 0.55;
      if (e.type === 'ghost') a += Math.sin(this.time * 1.7 + e.phase) * 0.35;
      if (e.type === 'spider') a += Math.sin(this.time * 5.5 * e.wob + e.phase) * 0.8;
      let sp = e.speed * (e.slow > 0 ? 0.55 : 1);
      if (this.freezeT > 0 || e.frozen > 0) sp = 0;
      e.frozen = Math.max(0, (e.frozen || 0) - dt);
      // comportamentos especiais
      if (e.type === 'cultist') {
        if (bd < 430 * 430) sp *= -0.55; // mantém distância
        else if (bd < 620 * 620) sp = 0;
        e.shootCd -= dt;
        if (e.shootCd <= 0 && bd < 760 * 760 && this.freezeT <= 0) {
          e.shootCd = rand(2.2, 3.4);
          const sa = Math.atan2(tgt.y - e.y, tgt.x - e.x);
          this.eprojs.push({ x: e.x, y: e.y - 30, vx: Math.cos(sa) * 330, vy: Math.sin(sa) * 330, dmg: e.dmg * 0.9, life: 3.2, r: 20 });
        }
      } else if (e.type === 'necromancer') {
        if (bd < 520 * 520) sp *= -0.4;
        e.summonCd -= dt;
        if (e.summonCd <= 0 && this.enemies.length < 270 && this.freezeT <= 0) {
          e.summonCd = rand(4.5, 6.5);
          for (let i = 0; i < 3; i++) this.spawnEnemy('skeleton', e.x + rand(-90, 90), e.y + rand(-90, 90));
          this.burst(e.x, e.y, '#69f0ae', 16, 200, 0.5, 3);
        }
      } else if (e.type === 'ghoul') {
        e.lungeCd -= dt;
        if (e.lungeCd <= 0 && bd < 560 * 560) { e.lungeCd = rand(2.4, 3.6); e.lungeT = 0.55; }
        if (e.lungeT > 0) { e.lungeT -= dt; sp *= 2.5; }
      } else if (e.type === 'bombskull') {
        if (bd < 150 * 150) { e.fuseT = (e.fuseT || 0) + dt; sp *= 0.35; if (e.fuseT > 0.55) { this.killEnemy(e); continue; } }
        else e.fuseT = 0;
      } else if (e.type === 'lantern') {
        if (bd < 520 * 520) sp *= -0.5; else if (bd < 760 * 760) sp = 0;
        e.buffCd = (e.buffCd || 0) - dt;
        if (e.buffCd <= 0) {
          e.buffCd = 1;
          this.forEachNear(e.x, e.y, 340, n => { if (n !== e && !n.elite && !n.boss) { n.hp = Math.min(n.maxHp, n.hp + n.maxHp * 0.04); n.buffT = 1.2; } });
        }
      } else if (e.type === 'kappa') {
        // rouba gemas e foge do jogador; matar devolve tudo (xp bônus)
        let gem = null, gd = 700 * 700;
        for (const g of this.gems) { const d2 = dist2(e.x, e.y, g.x, g.y); if (d2 < gd) { gd = d2; gem = g; } }
        if (bd < 380 * 380) { a += Math.PI; sp *= 1.25; }
        else if (gem) {
          a = Math.atan2(gem.y - e.y, gem.x - e.x);
          if (gd < 55 * 55) {
            const gi = this.gems.indexOf(gem);
            if (gi >= 0) { this.gems[gi] = this.gems[this.gems.length - 1]; this.gems.pop(); e.stolenXp = (e.stolenXp || 0) + gem.val; }
          }
        }
      } else if (e.type === 'cyclops') {
        if (bd < 560 * 560) sp *= -0.35; else if (bd < 900 * 900) sp = 0;
        e.shootCd -= dt;
        if (e.shootCd <= 0 && bd < 1050 * 1050 && this.freezeT <= 0) {
          e.shootCd = rand(3.2, 4.4);
          const sa = Math.atan2(tgt.y - e.y, tgt.x - e.x);
          this.eprojs.push({ x: e.x, y: e.y - 40, vx: Math.cos(sa) * 265, vy: Math.sin(sa) * 265, dmg: e.dmg * 1.15, life: 4, r: 34 });
          this.audio.sfx('shoot');
        }
      }
      if (e.affix === 'invocador') {
        e.summonCd -= dt;
        if (e.summonCd <= 0 && this.enemies.length < 270 && this.freezeT <= 0) {
          e.summonCd = rand(4, 6);
          for (let i = 0; i < 2; i++) this.spawnEnemy('bat', e.x + rand(-80, 80), e.y + rand(-80, 80));
          this.burst(e.x, e.y, '#69f0ae', 12, 180, 0.45, 3);
        }
      }
      if (e.buffT > 0) { e.buffT -= dt; sp *= 1.35; } // lanterna acelerando a horda
      e.x += (Math.cos(a) * sp + e.knockX) * dt;
      e.y += (Math.sin(a) * sp + e.knockY) * dt;
      e.knockX *= Math.pow(0.0001, dt); e.knockY *= Math.pow(0.0001, dt);
      e.face = Math.cos(a) >= 0 ? 1 : -1;
      // separação leve (amostra vizinhos)
      if ((e.id + Math.floor(this.time * 20)) % 3 === 0) {
        this.forEachNear(e.x, e.y, e.r + 20, n => {
          if (n === e) return;
          const dx = e.x - n.x, dy = e.y - n.y, d2 = dx * dx + dy * dy, min = (e.r + n.r) * 0.82;
          if (d2 > 0.01 && d2 < min * min) { const d = Math.sqrt(d2); e.x += dx / d * 34 * dt; e.y += dy / d * 34 * dt; }
        });
      }
      // contato
      if (bd < (e.r + PLAYER_RADIUS) * (e.r + PLAYER_RADIUS) && e.touchCd <= 0 && this.freezeT <= 0 && !(e.frozen > 0)) {
        e.touchCd = 0.7;
        if (e.affix === 'vampirico') e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.03);
        if (tgt.isLocal) {
          if (e.affix === 'congelante') this.playerSlowT = 1.6;
          this.hurtPlayer(e.dmg);
        }
        else if (this.net.mode === 'host' && this.remote && !this.remote.dead)
          this.net.coop?.send('evt', { hurt: Math.round(e.dmg) });
      }
      // longe demais: recicla pra frente do jogador
      if (bd > 2600 * 2600 && !e.elite && !e.boss) {
        const pt = this.spawnPoint();
        e.x = pt.x; e.y = pt.y;
      }
    }
    if (this.boss && this.boss.dead) this.boss = null;
    // projéteis inimigos (cultista) — host/solo simulam, convidado recebe no snapshot
    if (this.net.mode !== 'guest') {
      for (let i = this.eprojs.length - 1; i >= 0; i--) {
        const ep = this.eprojs[i];
        ep.life -= dt; ep.x += ep.vx * dt; ep.y += ep.vy * dt;
        let hit = false;
        if (!this.dead && dist2(ep.x, ep.y, p.x, p.y) < 44 * 44) { this.hurtPlayer(ep.dmg); hit = true; }
        else if (this.net.mode === 'host' && this.remote && !this.remote.dead &&
                 dist2(ep.x, ep.y, this.remote.x, this.remote.y) < 44 * 44) {
          this.net.coop?.send('evt', { hurt: Math.round(ep.dmg) }); hit = true;
        }
        if (hit || ep.life <= 0) { this.eprojs[i] = this.eprojs[this.eprojs.length - 1]; this.eprojs.pop(); }
      }
    }
  }

  updatePickups(dt) {
    const p = this.player, magnetR = this.stats.magnet;
    const guestPos = (this.net.mode === 'host' && this.remote && !this.remote.dead) ? this.remote : null;
    for (let i = this.gems.length - 1; i >= 0; i--) {
      const g = this.gems[i];
      if (this.net.mode === 'guest') {
        if (!this.dead && dist2(p.x, p.y, g.x, g.y) < magnetR * magnetR) g.magnet = true; else if (this.dead) g.magnet = false;
        if (g.magnet) {
          const a = Math.atan2(p.y - g.y, p.x - g.x);
          g.x += Math.cos(a) * 700 * dt; g.y += Math.sin(a) * 700 * dt;
        }
        continue;
      }
      const nearLocal = !this.dead && dist2(p.x, p.y, g.x, g.y) < magnetR * magnetR;
      const nearGuest = guestPos && dist2(guestPos.x, guestPos.y, g.x, g.y) < magnetR * magnetR;
      if (nearLocal || nearGuest) { g.magnet = true; g.toGuest = !!nearGuest && !nearLocal; }
      const tgt = g.toGuest && guestPos ? guestPos : p;
      if (g.magnet) {
        const a = Math.atan2(tgt.y - g.y, tgt.x - g.x);
        g.vx = Math.cos(a) * 860; g.vy = Math.sin(a) * 860;
      } else { g.vx *= 0.88; g.vy *= 0.88; }
      g.x += g.vx * dt; g.y += g.vy * dt;
      const collectR = 52;
      if ((!this.dead && dist2(p.x, p.y, g.x, g.y) < collectR * collectR) ||
          (guestPos && dist2(guestPos.x, guestPos.y, g.x, g.y) < collectR * collectR)) {
        this.gems[i] = this.gems[this.gems.length - 1]; this.gems.pop();
        if (this._pool.gem.length < 300) this._pool.gem.push(g);
        this.combo++; this.comboTimer = 1.2; this.gemsCollected++;
        this.audio.sfx('pickup', this.combo);
        this.burst(g.x, g.y, '#54f0ff', 4, 120, 0.3, 2.5);
        this.gainXp(g.val);
        if (this.net.mode === 'host') this.net.coop?.send('evt', { xp: g.val });
      }
    }
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      if (this.net.mode === 'guest') {
        if (!this.dead && (!pk.requested || this.time - pk.requested > 0.6) && dist2(p.x, p.y, pk.x, pk.y) < 58 * 58) {
          pk.requested = this.time;
          this.net.coop?.send('evt', { pickup: pk.id });
        }
        continue;
      }
      const byLocal = !this.dead && dist2(p.x, p.y, pk.x, pk.y) < 58 * 58;
      const byGuest = guestPos && dist2(guestPos.x, guestPos.y, pk.x, pk.y) < 58 * 58;
      if (byLocal || byGuest) {
        this.pickups[i] = this.pickups[this.pickups.length - 1]; this.pickups.pop();
        if (byGuest && !byLocal) this.grantPickupToGuest(pk);
        else this.collectPickup(pk);
      }
    }
  }

  grantPickupToGuest(pk) {
    if (['magnet', 'vacuum', 'bomb', 'rosary', 'clock'].includes(pk.kind)) { this.collectPickup(pk); return; }
    this.net.coop?.send('evt', { grant: pk.kind, boss: !!pk.boss });
  }

  collectPickup(pk) {
    if (this.dead || this.over) return;
    const p = this.player;
    if (pk.kind === 'chicken') { this.healPlayer(30); this.opts.onToast?.('🍗 Frango do chão! +30 HP'); this.audio.sfx('pickup'); }
    else if (pk.kind === 'gold') { const v = Math.round(rand(8, 26) * this.stats.greed); this.gold += v; this.dmgNumber(p.x, p.y - 24, v, false, '#ffd94d'); this.audio.sfx('coin'); }
    else if (pk.kind === 'magnet') { for (const g of this.gems) g.magnet = true; this.opts.onToast?.('🧲 Ímã! Todas as gemas vêm até você!'); this.audio.sfx('evolve'); }
    else if (pk.kind === 'bomb') {
      this.opts.onToast?.('💣 BOOM!'); this.audio.sfx('explosion'); this.shake(13);
      this.fx.push({ kind: 'shockwave', x: p.x, y: p.y, life: 0.55, maxLife: 0.55 });
      for (const e of [...this.enemies]) if (dist2(p.x, p.y, e.x, e.y) < 1120 * 1120 && !e.boss) this.damageEnemy(e, e.elite ? e.maxHp * 0.4 : 99999, 500, Math.atan2(e.y - p.y, e.x - p.x), '#ffb703');
    }
    else if (pk.kind === 'chest') this.openChest(pk.boss);
    else if (pk.kind === 'rosary') {
      this.opts.onToast?.('📿 Rosário sagrado! A tela foi purificada!');
      this.audio.sfx('evolve'); this.shake(12);
      this.fx.push({ kind: 'pentagram', x: p.x, y: p.y, life: 1.1, maxLife: 1.1, ok: true });
      for (const e of [...this.enemies]) {
        if (e.boss || e.elite) this.damageEnemy(e, e.maxHp * 0.3, 0, 0, '#ffe082');
        else this.damageEnemy(e, 99999, 0, 0, '#ffe082');
      }
    }
    else if (pk.kind === 'clock') {
      this.freezeT = 5;
      this.opts.onToast?.('⏰ O tempo parou! 5 segundos de respiro!');
      this.audio.sfx('evolve');
    }
    else if (pk.kind === 'vacuum') {
      for (const g of this.gems) g.magnet = true;
      this.opts.onToast?.('🌀 Vácuo! Todas as gemas do mapa vêm até você!');
      this.audio.sfx('evolve');
    }
    else if (pk.kind === 'bag') {
      const v = Math.round(rand(90, 220) * this.stats.greed);
      this.gold += v;
      this.dmgNumber(p.x, p.y - 40, v, true, '#ffd94d');
      this.opts.onToast?.(`💰 Saco de tesouro! +${v} de ouro`);
      this.audio.sfx('coin');
    }
  }

  updateFx(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt; pt.vy += (pt.grav || 0) * dt;
      pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      if (pt.life <= 0) {
        this.particles[i] = this.particles[this.particles.length - 1]; this.particles.pop();
        if (this._pool.particle.length < 600) this._pool.particle.push(pt);
      }
    }
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const n = this.numbers[i];
      n.life -= dt; n.y += n.vy * dt; n.vy *= 0.92;
      if (n.life <= 0) {
        this.numbers[i] = this.numbers[this.numbers.length - 1]; this.numbers.pop();
        if (this._pool.number.length < 120) this._pool.number.push(n);
      }
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      if (f.delay > 0) { f.delay -= dt; continue; }
      f.life -= dt;
      if (f.life <= 0) { this.fx[i] = this.fx[this.fx.length - 1]; this.fx.pop(); }
    }
    for (let i = this.remoteFx.length - 1; i >= 0; i--) {
      const f = this.remoteFx[i];
      f.life -= dt;
      if (f.life <= 0) { this.remoteFx[i] = this.remoteFx[this.remoteFx.length - 1]; this.remoteFx.pop(); }
    }
  }


  // ---------- v17: sistemas ----------
  tryDash(dx, dy) {
    if (this.dashCd > 0 || this.dead || this.over || this.paused) return false;
    const mv = this.moveVector();
    let x = Number.isFinite(dx) ? dx : mv.x, y = Number.isFinite(dy) ? dy : mv.y;
    if (!x && !y) { x = Math.cos(this.player.moveAng || 0); y = Math.sin(this.player.moveAng || 0); }
    const m = Math.hypot(x, y) || 1;
    this.dashDir = { x: x / m, y: y / m };
    this.dashT = 0.18; this.dashCd = 2.2;
    this.player.iframes = Math.max(this.player.iframes, 0.28);
    this.burst(this.player.x, this.player.y, '#cfe8ff', 12, 220, 0.35, 3);
    this.audio.sfx('slash');
    return true;
  }
  sendEmote(text) {
    this.emote = { text: String(text).slice(0, 4), t: 2.2 };
    if (text === '📍') this.pingMark = { x: this.player.x, y: this.player.y, t: 4 };
    this.net.coop?.send('evt', { emote: this.emote.text, px: Math.round(this.player.x), py: Math.round(this.player.y) });
  }
  startContract() {
    const kinds = [
      { kind: 'kills', goal: 60 + Math.floor(this.time / 60) * 12, dur: 60, label: n => `Mate ${n} monstros` },
      { kind: 'gems', goal: 35, dur: 60, label: n => `Colete ${n} gemas` },
      { kind: 'nodmg', goal: 40, dur: 40, label: () => 'Não tome dano por 40s' },
      { kind: 'elite', goal: 1, dur: 75, label: () => 'Derrube um elite' },
    ];
    const c = kinds[irand(0, kinds.length - 1)];
    this.contract = { ...c, label: c.label(c.goal), left: c.dur, baseKills: this.kills,
      baseGems: this.gemsCollected, baseElites: this.elitesKilled, hurtAtStart: this.lastHurtAt, progress: 0 };
    this.opts.onToast?.(`📜 Contrato: ${this.contract.label} (${c.dur}s) — recompensa: baú!`);
    this.audio.sfx('select');
  }
  contractProgress() {
    const c = this.contract; if (!c) return 0;
    if (c.kind === 'kills') return this.kills - c.baseKills;
    if (c.kind === 'gems') return this.gemsCollected - c.baseGems;
    if (c.kind === 'elite') return this.elitesKilled - c.baseElites;
    if (c.kind === 'nodmg') return this.lastHurtAt > c.hurtAtStart && this.lastHurtAt >= this.time - c.dur ? 0 : Math.min(c.goal, c.dur - c.left);
    return 0;
  }
  completeContract() {
    this.contractsDone++;
    this.opts.onToast?.('📜 Contrato cumprido! Baú a caminho!');
    this.audio.sfx('evolve');
    this.pickups.push({ id: this.pickupSeq++, kind: 'chest', x: this.player.x + rand(-120, 120), y: this.player.y + rand(-120, 120), phase: 0, boss: false });
    const gold = Math.round(60 * this.stats.greed);
    this.gold += gold;
    if (this.net.mode === 'host') this.net.coop?.send('evt', { contractGold: gold });
    this.contract = null; this.contractTimer = this.turbo ? 75 : 150;
  }
  damageProps(x, y, r, dmg) {
    if (this.net.mode === 'guest') return;
    for (let i = this.props.length - 1; i >= 0; i--) {
      const pr = this.props[i];
      if (dist2(x, y, pr.x, pr.y) > (r + pr.r) * (r + pr.r)) continue;
      pr.hp -= dmg; pr.flash = 0.12;
      if (pr.hp > 0) continue;
      this.props[i] = this.props[this.props.length - 1]; this.props.pop();
      this.breakProp(pr);
    }
  }
  breakProp(pr) {
    this.burst(pr.x, pr.y, pr.kind === 'barrel' ? '#ff9100' : '#a1887f', 18, 240, 0.5, 3.5);
    if (pr.kind === 'barrel') {
      this.audio.sfx('explosion'); this.shake(5);
      this.fx.push({ kind: 'shockwave', x: pr.x, y: pr.y, life: 0.4, maxLife: 0.4 });
      for (const e of [...this.enemies]) if (dist2(pr.x, pr.y, e.x, e.y) < 210 * 210)
        this.damageEnemy(e, 90 + this.time * 0.4, 380, Math.atan2(e.y - pr.y, e.x - pr.x), '#ffb703');
      if (dist2(pr.x, pr.y, this.player.x, this.player.y) < 150 * 150) this.hurtPlayer(12);
      if (this.net.mode === 'host' && this.remote && !this.remote.dead &&
          dist2(pr.x, pr.y, this.remote.x, this.remote.y) < 150 * 150)
        this.net.coop?.send('evt', { hurt: 12 });
      // encadeia barris vizinhos
      for (const o of [...this.props]) if (o !== pr && o.kind === 'barrel' && dist2(pr.x, pr.y, o.x, o.y) < 210 * 210) {
        this.props.splice(this.props.indexOf(o), 1); this.breakProp(o);
      }
    } else {
      this.audio.sfx('hit');
      const roll = Math.random();
      if (roll < 0.45) this.pickups.push({ id: this.pickupSeq++, kind: 'gold', x: pr.x, y: pr.y, phase: 0 });
      else if (roll < 0.6) this.pickups.push({ id: this.pickupSeq++, kind: 'chicken', x: pr.x, y: pr.y, phase: 0 });
      else {
        const gem = this._pool.gem.pop() || {};
        Object.assign(gem, { x: pr.x, y: pr.y, val: irand(3, 9), vx: rand(-60, 60), vy: rand(-60, 60), magnet: false, phase: 0, big: false });
        this.gems.push(gem);
      }
    }
  }
  merchantBuy(kind) {
    const m = this.merchant; if (!m || m.used || this.dead || this.over || this.paused) return false;
    if (dist2(m.x, m.y, this.player.x, this.player.y) > 220 * 220) return false;
    const prices = { heal: 30, reroll: 40, upgrade: 80 };
    if (kind === 'steal') {
      m.used = true; this.merchant = null; this.merchantTimer = this.turbo ? 110 : 210;
      this.gold += Math.round(120 * this.stats.greed);
      this.opts.onToast?.('🦹 Você roubou o mercador! Ele não gostou nada...');
      if (this.net.mode === 'guest') this.net.coop?.send('evt', { stealMerchant: true });
      else this.spawnEnemy('knight', m.x, m.y, { elite: true, affix: 'vampirico' });
      return true;
    }
    const price = prices[kind]; if (!price || this.gold < price) return false;
    if (kind === 'heal' && this.player.hp >= this.player.maxHp) return false;
    this.gold -= price; m.used = true;
    if (kind === 'heal') this.healPlayer(60);
    else if (kind === 'reroll') { this.rerolls += 2; this.banishes += 1; this.opts.onToast?.('🎲 +2 rerolar, +1 banir!'); }
    else {
      const c = this.buildChoices().find(x => x.type !== 'cursed' && x.type !== 'gold');
      if (c) {
        if (c.type === 'weapon') { const o = this.weapons.find(w => w.id === c.id); if (o) o.lvl = Math.min(8, o.lvl + 1); else this.weapons.push({ id: c.id, lvl: 1, evolved: false, timer: 0.2, angle: 0 }); }
        else { this.passives[c.id] = (this.passives[c.id] || 0) + 1; this.recalcStats(); }
        this.opts.onToast?.('⬆ Melhoria comprada do mercador!');
      } else this.gold += price;
    }
    this.audio.sfx('coin');
    return true;
  }
  updateSystems(dt) {
    // Lua (host/solo autoritativo; convidado recebe no snapshot)
    if (this.net.mode !== 'guest') {
      const m = moonAt(this.time);
      if (m.idx !== this._moonIdx) {
        this._moonIdx = m.idx;
        this.opts.onToast?.(`${m.icon} ${m.name}: ${m.desc}`);
        this.audio.sfx('thunder');
      }
      this.moon = m;
    }
    this.killComboTimer -= dt; if (this.killComboTimer <= 0) this.killCombo = 0;
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.playerSlowT = Math.max(0, this.playerSlowT - dt);
    if (this.emote) { this.emote.t -= dt; if (this.emote.t <= 0) this.emote = null; }
    if (this.remoteEmote) { this.remoteEmote.t -= dt; if (this.remoteEmote.t <= 0) this.remoteEmote = null; }
    if (this.pingMark) { this.pingMark.t -= dt; if (this.pingMark.t <= 0) this.pingMark = null; }
    if (this.net.mode === 'guest') return;
    // Contratos
    if (!this.contract) {
      this.contractTimer -= dt;
      if (this.contractTimer <= 0) this.startContract();
    } else {
      const c = this.contract;
      c.left -= dt; c.progress = this.contractProgress();
      const failed = (c.kind === 'nodmg' && this.lastHurtAt > c.hurtAtStart && this.lastHurtAt > this.time - c.dur);
      if (c.progress >= c.goal && !failed) this.completeContract();
      else if (c.left <= 0 || failed) {
        this.opts.onToast?.('📜 Contrato falhou... a noite não perdoa.');
        this.contract = null; this.contractTimer = this.turbo ? 75 : 150;
      }
    }
    // Props destrutíveis
    this.propTimer -= dt;
    if (this.propTimer <= 0) {
      this.propTimer = rand(7, 13);
      if (this.props.length < 16) {
        const a = rand(0, TAU), r = rand(320, 760);
        const kind = Math.random() < 0.45 ? 'barrel' : 'vase';
        this.props.push({ id: this.propSeq++, kind, x: this.player.x + Math.cos(a) * r, y: this.player.y + Math.sin(a) * r,
          hp: kind === 'barrel' ? 30 : 12, r: 30, flash: 0 });
      }
    }
    for (const pr of this.props) pr.flash = Math.max(0, (pr.flash || 0) - dt);
    this.props = this.props.filter(pr => dist2(pr.x, pr.y, this.player.x, this.player.y) < 2400 * 2400 ||
      (this.remote && dist2(pr.x, pr.y, this.remote.x, this.remote.y) < 2400 * 2400));
    // vaso quebra ao encostar
    for (let i = this.props.length - 1; i >= 0; i--) {
      const pr = this.props[i];
      if (pr.kind === 'vase' && ((!this.dead && dist2(pr.x, pr.y, this.player.x, this.player.y) < 62 * 62) ||
        (this.remote && !this.remote.dead && dist2(pr.x, pr.y, this.remote.x, this.remote.y) < 62 * 62))) {
        this.props[i] = this.props[this.props.length - 1]; this.props.pop();
        this.breakProp(pr);
      }
    }
    // Mercador errante
    if (!this.merchant) {
      this.merchantTimer -= dt;
      if (this.merchantTimer <= 0) {
        const a = rand(0, TAU);
        this.merchant = { x: this.player.x + Math.cos(a) * 620, y: this.player.y + Math.sin(a) * 620,
          vx: -Math.cos(a) * 55, vy: -Math.sin(a) * 55, t: 50, used: false, face: 1, phase: rand(0, TAU) };
        this.opts.onToast?.('🎩 Um mercador errante apareceu! Encoste nele para negociar.');
      }
    } else {
      const m = this.merchant;
      m.t -= dt; m.x += m.vx * dt; m.y += m.vy * dt; m.face = m.vx >= 0 ? 1 : -1;
      if (m.t <= 0) { this.merchant = null; this.merchantTimer = this.turbo ? 110 : 210; }
    }
    // POI: altar de risco / círculo de defesa (alternando)
    if (!this.poi) {
      this.poiTimer -= dt;
      if (this.poiTimer <= 0) {
        this.poiSeq++;
        const a = rand(0, TAU), r = rand(650, 950);
        this.poi = { kind: this.poiSeq % 2 ? 'circle' : 'altar',
          x: this.player.x + Math.cos(a) * r, y: this.player.y + Math.sin(a) * r,
          r: 190, progress: 0, need: this.poiSeq % 2 ? 20 : 5, t: 90 };
        this.opts.onToast?.(this.poi.kind === 'circle'
          ? '⭕ Círculo de Defesa surgiu! Segure a posição por um baú!'
          : '🗿 Altar de Risco surgiu! Fique no círculo: buff forte, preço incluso.');
      }
    } else {
      const poi = this.poi;
      poi.t -= dt;
      const insideLocal = !this.dead && dist2(poi.x, poi.y, this.player.x, this.player.y) < poi.r * poi.r;
      const insideRemote = this.remote && !this.remote.dead && dist2(poi.x, poi.y, this.remote.x, this.remote.y) < poi.r * poi.r;
      if (insideLocal || insideRemote) {
        poi.progress += dt;
        if (poi.kind === 'circle' && Math.random() < dt * 1.6) {
          const a = rand(0, TAU);
          this.spawnEnemy(this.pickType(), poi.x + Math.cos(a) * 520, poi.y + Math.sin(a) * 520);
        }
        if (poi.progress >= poi.need) {
          if (poi.kind === 'circle') {
            this.pickups.push({ id: this.pickupSeq++, kind: 'chest', x: poi.x, y: poi.y, phase: 0, boss: false });
            this.opts.onToast?.('⭕ Círculo defendido! Baú garantido!');
          } else {
            const buffs = [
              () => { this.cursedMods.might = (this.cursedMods.might || 0) + 0.25; this.cursedMods.curse = (this.cursedMods.curse || 0) + 0.12; return '+25% dano, horda mais densa'; },
              () => { this.cursedMods.moveSpeed = (this.cursedMods.moveSpeed || 0) + 0.18; this.cursedMods.armor = (this.cursedMods.armor || 0) - 1; return '+18% velocidade, -1 armadura'; },
              () => { this.cursedMods.greed = (this.cursedMods.greed || 0) + 0.5; this.cursedMods.maxHpPct = (this.cursedMods.maxHpPct || 0) - 0.15; return '+50% ouro, -15% vida máx'; },
            ];
            const buffIdx = irand(0, buffs.length - 1);
            const txt = buffs[buffIdx]();
            this.recalcStats();
            this.opts.onToast?.(`🗿 Altar aceito: ${txt}`);
            if (this.net.mode === 'host') this.net.coop?.send('evt', { altar: txt, altarIdx: buffIdx });
          }
          this.audio.sfx('evolve');
          this.poi = null; this.poiTimer = this.turbo ? 85 : 170;
        }
      } else poi.progress = Math.max(0, poi.progress - dt * 0.6);
      if (this.poi && poi.t <= 0) { this.poi = null; this.poiTimer = this.turbo ? 85 : 170; }
    }
  }

  // ---------- rede ----------
  // Snapshot do host (12 Hz) com TUDO que o convidado precisa pra ver o
  // mesmo mundo: inimigos (com velocidade p/ extrapolação), gemas, itens,
  // poças, projéteis, projéteis inimigos e efeitos. Arrays compactos.
  updateNet(dt) {
    if (this.net.mode === 'solo' || !this.net.coop) return;
    if (this._dmgQueue?.length) { // v18: batch de dano do guest (1 msg/frame)
      const byId = new Map();
      for (const d of this._dmgQueue) {
        const cur = byId.get(d.id);
        if (cur) { cur.dmg += d.dmg; cur.ps = Math.max(cur.ps, d.ps); cur.crit = cur.crit || d.crit; }
        else byId.set(d.id, { ...d });
      }
      this._dmgQueue.length = 0;
      this.net.coop.send('dmg', { batch: [...byId.values()].slice(0, 200) });
    }
    const coop = this.net.coop, p = this.player;
    this.stateTimer -= dt;
    if (this.stateTimer <= 0) {
      this.stateTimer = 1 / 15;
      const gw = this.weapons.find(w => w.id === 'garlic');
      const bw = this.weapons.find(w => w.id === 'books');
      // v15: campos estáticos (nick/cor/ícone/armas) só a cada ~2s ou
      // quando as armas mudam — o resto é posição/HP a 15 Hz.
      const wKey = this.weapons.map(w => w.id + w.lvl + (w.evolved?1:0)).join(',') + '|' + JSON.stringify(this.passives) + '|' + this.deaths;
      this._stateSeq = (this._stateSeq || 0) + 1;
      const full = this._stateSeq % 30 === 1 || wKey !== this._stateWKey;
      this._stateWKey = wKey;
      const state = {
        x: Math.round(p.x), y: Math.round(p.y), hp: Math.round(p.hp),
        face: p.face, lvl: this.level, dead: this.dead ? 1 : 0, deaths: this.deaths, kills: this.kills, gold: this.gold, paused: this.paused ? 1 : 0, maxHp: p.maxHp,
        garlicR: (gw && !this.dead) ? Math.round(weaponStats('garlic', gw.lvl, gw.evolved).area * this.stats.area * 1.85) : 0,
        books: (bw && bw.orbitN && !this.dead) ? [bw.orbitN, Math.round(bw.orbitR), +(bw.angle || 0).toFixed(2)] : null,
        familiars: this.dead ? [] : (this.familiars || []).map(f => [Math.round(f.x), Math.round(f.y)]),
        dash: this.dashT > 0 ? 1 : 0,
      };
      if (full) Object.assign(state, {
        maxHp: p.maxHp, name: this.opts.playerName || 'Caçador',
        color: this.character.color, icon: this.character.icon,
        charId: this.character.id, hunter: this.character.name,
        weapons: this.weapons.map(w => [w.id, w.lvl, w.evolved ? 1 : 0]), passives: { ...this.passives },
      });
      coop.send('state', state);
      // projéteis visuais do convidado pro host ver (host manda os dele no snap)
      if (this.net.mode === 'guest') {
        coop.send('proj', { p: this.projs.slice(0, 64).map(pr => [kindIdx(PROJ_KINDS, pr.kind), Math.round(pr.x), Math.round(pr.y), Math.round((pr.vx || 0) / 5), Math.round((pr.vy || 0) / 5), +(pr.ang || 0).toFixed(2)]),
          pools: this.pools.slice(0, 16).map(pl => [Math.round(pl.x), Math.round(pl.y), Math.round(pl.r)]),
          fx: this.fx.slice(0, 16).map(f => [kindIdx(FX_KINDS, f.kind), Math.round(f.x), Math.round(f.y), f.dir || 1, Math.round(f.r || 0)]) });
      }
    }
    if (this.net.mode === 'host') {
      this.snapTimer -= dt;
      if (this.snapTimer <= 0) {
        this.snapTimer = 1 / 12;
        // v15: prioriza o que está perto do convidado (é o que ele vê e
        // no que as armas dele miram), flags empacotadas num inteiro e
        // velocidade quantizada /5 — snapshot bem menor nos mesmos 12 Hz.
        const gx = this.remote ? this.remote.x : p.x, gy = this.remote ? this.remote.y : p.y;
        const near = (a, b) => Math.min(dist2(a.x, a.y, gx, gy), dist2(a.x, a.y, p.x, p.y)) -
                               Math.min(dist2(b.x, b.y, gx, gy), dist2(b.x, b.y, p.x, p.y));
        const list = [...this.enemies].sort((a,b) => ((b.boss?2:b.elite?1:0) - (a.boss?2:a.elite?1:0)) || near(a,b)).slice(0, 240).map(e => {
          const vx = e._pvx === undefined || Math.abs(e.x - e._pvx) > 200 ? 0 : Math.round(clamp((e.x - e._pvx) * 12, -900, 900) / 5);
          const vy = e._pvy === undefined || Math.abs(e.y - e._pvy) > 200 ? 0 : Math.round(clamp((e.y - e._pvy) * 12, -900, 900) / 5);
          e._pvx = e.x; e._pvy = e.y;
          const flags = (e.elite ? 1 : e.boss ? 2 : 0) | (e.flash > 0 ? 4 : 0) |
            (e.poisonT > 0 ? 8 : 0) | ((e.frozen > 0 || this.freezeT > 0) ? 16 : 0) | (e.mini ? 32 : 0);
          return [e.id, EIDX[e.type], Math.round(e.x), Math.round(e.y),
            Math.round(100 * e.hp / e.maxHp), flags, vx, vy,
            e.affix ? AFFIX_IDX[e.affix] + 1 : 0];
        });
        coop.send('snap', {
          t: Math.round(this.time * 10) / 10, kills: this.kills, freeze: this.freezeT > 0 ? 1 : 0,
          e: list,
          g: [...this.gems].sort(near).slice(0, 140).map(g => [Math.round(g.x), Math.round(g.y), g.val]),
          pk: [...this.pickups].sort((a,b) => ((b.kind==='chest'?1:0)-(a.kind==='chest'?1:0)) || near(a,b)).slice(0, 40).map(pk => [pk.id, pk.kind, Math.round(pk.x), Math.round(pk.y), pk.boss ? 1 : 0]),
          pools: this.pools.slice(0, 16).map(pl => [Math.round(pl.x), Math.round(pl.y), Math.round(pl.r)]),
          p: this.projs.slice(0, 64).map(pr => [kindIdx(PROJ_KINDS, pr.kind), Math.round(pr.x), Math.round(pr.y), Math.round((pr.vx || 0) / 5), Math.round((pr.vy || 0) / 5), +(pr.ang || 0).toFixed(2)]),
          ep: this.eprojs.slice(0, 40).map(ep => [Math.round(ep.x), Math.round(ep.y), Math.round(ep.r || 20)]),
          moon: this.moon.idx,
          contract: this.contract ? [this.contract.kind, this.contract.label, Math.round(this.contract.progress || 0), this.contract.goal, Math.ceil(this.contract.left)] : null,
          props: this.props.slice(0, 20).map(pr => [pr.id, pr.kind === 'barrel' ? 1 : 0, Math.round(pr.x), Math.round(pr.y)]),
          merchant: this.merchant ? [Math.round(this.merchant.x), Math.round(this.merchant.y), this.merchant.face] : null,
          poi: this.poi ? [this.poi.kind === 'circle' ? 1 : 0, Math.round(this.poi.x), Math.round(this.poi.y), Math.round(this.poi.progress * 10) / 10, this.poi.need] : null,
          fx: this.fx.slice(0, 16).map(f => [kindIdx(FX_KINDS, f.kind), Math.round(f.x), Math.round(f.y), f.dir || 1, Math.round(f.r || 0)]),
        });
      }
    }
  }

  onNetMessage(name, data) {
    if (!data || typeof data !== 'object') return;
    if (name === 'state') {
      if (typeof data.x !== 'number' || typeof data.y !== 'number') return;
      const prev = this.remote;
      // v15: state compacto mescla com o anterior (estáticos vêm raramente);
      // rx/ry = posição de desenho interpolada (sem teleportar a 15 Hz).
      const now = performance.now();
      const dtS = prev ? Math.max(0.016, (now - prev.at) / 1000) : 0.066;
      this.remote = { ...prev, ...data, at: now,
        dead: !!data.dead,
        books: Array.isArray(data.books) ? { n: data.books[0], r: data.books[1], a: data.books[2] } : data.books,
        name: String(data.name || prev?.name || 'Parceiro').slice(0, 16),
        rx: prev?.rx ?? data.x, ry: prev?.ry ?? data.y,
        rvx: prev ? clamp((data.x - prev.x) / dtS, -420, 420) : 0,
        rvy: prev ? clamp((data.y - prev.y) / dtS, -420, 420) : 0 };
      if (Math.abs(this.remote.rx - data.x) > 600 || Math.abs(this.remote.ry - data.y) > 600) {
        this.remote.rx = data.x; this.remote.ry = data.y;
      }
      if (!data.dead) this._bothDeadSent = false;
      if (data.dead && this.dead && !this._bothDeadSent) {
        this._bothDeadSent = true;
        this.net.coop?.send('evt', { bothDead: true });
        this.gameOver(false);
      }
    }
    else if (name === 'proj') {
      // visuais do parceiro (só desenho, sem colisão local)
      const arr = Array.isArray(data.p) ? data.p.slice(0, 90) : [];
      this.remoteProjs = arr.filter(a => Array.isArray(a)).map(([kind, x, y, vx, vy, ang]) =>
        ({ kind: PROJ_KINDS[kind] || 'missile', x: +x || 0, y: +y || 0, vx: (+vx || 0) * 5, vy: (+vy || 0) * 5, ang: +ang || 0, color: '#b388ff' }));
      this.remotePools = (Array.isArray(data.pools) ? data.pools.slice(0, 24) : [])
        .map(([x, y, r]) => ({ x: +x || 0, y: +y || 0, r: +r || 60 }));
      this.remoteFx = (Array.isArray(data.fx) ? data.fx.slice(0, 16) : [])
        .map(([kind, x, y, dir, r]) => ({ kind: FX_KINDS[kind] || 'slash', x: +x || 0, y: +y || 0, dir: dir || 1, r: +r || 0, life: 0.3, maxLife: 0.3 }));
    }
    else if (name === 'dmg' && this.net.mode === 'host' && !(this.remote && this.remote.dead) && !this.paused) {
      if (Array.isArray(data.batch)) { for (const d of data.batch.slice(0, 200)) this.onNetMessage('dmg', d); return; }
      const e = this.enemies.find(en => en.id === data.id);
      if (e && Number.isFinite(data.dmg) && this.remote &&
          dist2(e.x, e.y, this.remote.x, this.remote.y) < 1800 * 1800)
        this.damageEnemy(e, clamp(data.dmg, 0, 99999), clamp(+data.knock || 60, 0, 600),
          Number.isFinite(data.ang) ? data.ang : 0, undefined, clamp(+data.ps || 0, 0, 9999), !!data.crit);
    }
    else if (name === 'evt') this.onNetEvent(data);
    else if (name === 'snap' && this.net.mode === 'guest') {
      this.time = Math.max(this.time, +data.t || 0);
      this.kills = +data.kills || this.kills;
      if (data.freeze) this.freezeT = Math.max(this.freezeT, 0.2);
      const byId = new Map(this.enemies.map(e => [e.id, e]));
      const next = [];
      for (const row of (Array.isArray(data.e) ? data.e.slice(0, 260) : [])) {
        if (!Array.isArray(row)) continue;
        const [id, ti, x, y, hpPct, flags, vx5, vy5, affixIdx] = row;
        const flag = flags & 3, flash = flags & 4, poison = flags & 8,
              frozen = flags & 16, mini = flags & 32;
        const vx = (+vx5 || 0) * 5, vy = (+vy5 || 0) * 5;
        let e = byId.get(id);
        if (!e) {
          const type = ENEMIES[ti]?.id || 'bat', d = EDEF[type];
          this.seenEnemies.add(type); if (flag === 1) this._snapElites = (this._snapElites || 0);
          e = { id, type, x, y, tx: x, ty: y, vx: 0, vy: 0, hp: hpPct, maxHp: 100,
            speed: d.speed * 1.24, dmg: d.dmg, xp: d.xp, wob: 1,
            r: d.radius * 1.45 * (flag === 1 ? 1.9 : flag === 2 ? 2.6 : mini ? 0.62 : 1),
            elite: flag === 1, boss: flag === 2, flash: 0, phase: id % 6.28, dead: false,
            face: 1, slow: 0, touchCd: 0, poisonT: 0, frozen: 0, knockX: 0, knockY: 0, mini: !!mini, affix: affixIdx ? AFFIXES[affixIdx - 1]?.id : null };
          if (e.boss) this.boss = e;
        }
        e.tx = x; e.ty = y; e.vx = vx; e.vy = vy; e.extraT = 0;
        e.hp = hpPct; e.maxHp = 100;
        if (flash) e.flash = 0.12;
        e.poisonT = poison ? 1 : 0; e.frozen = frozen ? 0.5 : 0;
        if (affixIdx) e.affix = AFFIXES[affixIdx - 1]?.id || e.affix;
        if (Math.abs(e.x - x) > 700 || Math.abs(e.y - y) > 700) { e.x = x; e.y = y; }
        next.push(e);
      }
      this.enemies = next;
      if (this.boss && !next.includes(this.boss)) this.boss = null;
      this.gems = (Array.isArray(data.g) ? data.g.slice(0, 160) : [])
        .map(([x, y, val]) => ({ x: +x || 0, y: +y || 0, val: +val || 1, vx: 0, vy: 0, magnet: false, phase: (+x || 0) % 6.28, big: val >= 25 }));
      const prevPk = new Map(this.pickups.map(pk => [pk.id, pk]));
      this.pickups = (Array.isArray(data.pk) ? data.pk.slice(0, 60) : [])
        .map(([id, kind, x, y, boss]) => prevPk.get(id) ||
          ({ id, kind: String(kind).slice(0, 16), x: +x || 0, y: +y || 0, boss: !!boss, phase: id % 6.28 }));
      this.remotePools = (Array.isArray(data.pools) ? data.pools.slice(0, 24) : [])
        .map(([x, y, r]) => ({ x: +x || 0, y: +y || 0, r: +r || 60 }));
      this.remoteProjs = (Array.isArray(data.p) ? data.p.slice(0, 64) : [])
        .map(([kind, x, y, vx, vy, ang]) => ({ kind: PROJ_KINDS[kind] || 'missile', x: +x || 0, y: +y || 0, vx: (+vx || 0) * 5, vy: (+vy || 0) * 5, ang: +ang || 0, color: '#b388ff' }));
      this.eprojs = (Array.isArray(data.ep) ? data.ep.slice(0, 60) : [])
        .map(([x, y, r]) => ({ x: +x || 0, y: +y || 0, vx: 0, vy: 0, dmg: 0, life: 1, r: +r || 20 }));
      // v17: estado do mundo do host
      if (typeof data.moon === 'number' && MOONS[data.moon]) {
        const m = moonAt(this.time);
        this.moon = { ...MOONS[data.moon], idx: data.moon, left: m.idx === data.moon ? m.left : MOONS[data.moon].dur };
        this._moonIdx = data.moon;
      }
      this.contract = Array.isArray(data.contract)
        ? { kind: String(data.contract[0]).slice(0, 12), label: String(data.contract[1]).slice(0, 60),
            progress: +data.contract[2] || 0, goal: +data.contract[3] || 1, left: +data.contract[4] || 0 }
        : null;
      const prevProps = new Map(this.props.map(pr => [pr.id, pr]));
      this.props = (Array.isArray(data.props) ? data.props.slice(0, 24) : [])
        .map(([id, kind, x, y]) => prevProps.get(id) || ({ id, kind: kind ? 'barrel' : 'vase', x: +x || 0, y: +y || 0, hp: 99, r: 30, flash: 0 }));
      this.merchant = Array.isArray(data.merchant)
        ? { x: +data.merchant[0] || 0, y: +data.merchant[1] || 0, face: data.merchant[2] || 1, used: this.merchant?.used || false, phase: 0 }
        : null;
      this.poi = Array.isArray(data.poi)
        ? { kind: data.poi[0] ? 'circle' : 'altar', x: +data.poi[1] || 0, y: +data.poi[2] || 0, r: 190, progress: +data.poi[3] || 0, need: +data.poi[4] || 20 }
        : null;
      this.remoteFx = (Array.isArray(data.fx) ? data.fx.slice(0, 16) : [])
        .map(([kind, x, y, dir, r]) => ({ kind: FX_KINDS[kind] || 'slash', x: +x || 0, y: +y || 0, dir: dir || 1, r: +r || 0, life: 0.3, maxLife: 0.3 }));
    }
  }

  onNetEvent(data) {
    if (data.xp && this.net.mode === 'guest') this.gainXp(clamp(+data.xp, 0, 999999));
    else if (data.hurt && this.net.mode === 'guest') this.hurtPlayer(clamp(+data.hurt, 0, 999));
    else if (data.pickup !== undefined && this.net.mode === 'host') {
      const idx = this.pickups.findIndex(pk => pk.id === data.pickup);
      if (idx >= 0 && this.remote && !this.remote.dead &&
          dist2(this.remote.x, this.remote.y, this.pickups[idx].x, this.pickups[idx].y) < 260 * 260) {
        const pk = this.pickups[idx];
        this.pickups[idx] = this.pickups[this.pickups.length - 1]; this.pickups.pop();
        this.grantPickupToGuest(pk);
      }
    }
    else if (data.grant && this.net.mode === 'guest') {
      this.collectPickup({ kind: String(data.grant).slice(0, 16), boss: !!data.boss, x: this.player.x, y: this.player.y, phase: 0 });
    }
    else if (data.down) {
      if (this.remote) this.remote.dead = true;
      if (data.both || this.dead) { this.dead = true; this.projs.length = 0; this.pools.length = 0; this.gameOver(false); }
      else this.opts.onToast?.('⚰ Seu parceiro caiu! Fique perto dele para reviver!');
    }
    else if (data.revived) this.opts.onToast?.('🕊 Seu parceiro voltou à luta!');
    else if (data.bothDead) { this.dead = true; this.gameOver(false); }
    else if (data.emote) {
      this.remoteEmote = { text: String(data.emote).slice(0, 4), t: 2.2 };
      if (data.emote === '📍') this.pingMark = { x: +data.px || 0, y: +data.py || 0, t: 4 };
    }
    else if (data.contractGold && this.net.mode === 'guest') { this.gold += clamp(+data.contractGold, 0, 9999); this.contractsDone++; this.opts.onToast?.('📜 Contrato cumprido pela dupla!'); }
    else if (data.propHit !== undefined && this.net.mode === 'host') {
      const prop = this.props.find(pr => pr.id === data.propHit);
      if (prop && this.remote && dist2(prop.x, prop.y, this.remote.x, this.remote.y) < 1400 * 1400)
        this.damageProps(prop.x, prop.y, 1, clamp(+data.dmg || 10, 0, 9999));
    }
    else if (data.stealMerchant && this.net.mode === 'host' && this.merchant) {
      const m = this.merchant; this.merchant = null; this.merchantTimer = this.turbo ? 110 : 210;
      this.spawnEnemy('knight', m.x, m.y, { elite: true, affix: 'vampirico' });
      this.opts.onToast?.('🦹 Seu parceiro roubou o mercador! Ele virou elite vingativo!');
    }
    else if (data.altar && this.net.mode === 'guest') {
      const mods = [{might:0.25,curse:0.12},{moveSpeed:0.18,armor:-1},{greed:0.5,maxHpPct:-0.15}][data.altarIdx];
      if (mods) { for (const k in mods) this.cursedMods[k] = (this.cursedMods[k] || 0) + mods[k]; this.recalcStats(); }
      this.opts.onToast?.(`🗿 Altar aceito pela dupla: ${String(data.altar).slice(0, 60)}`);
    }
  }

  // ---------- render ----------
  render() {
    const ctx = this.ctx, p = this.player, pal = this.stage.palette;
    const shX = this.cam.shake ? rand(-this.cam.shake, this.cam.shake) : 0;
    const shY = this.cam.shake ? rand(-this.cam.shake, this.cam.shake) : 0;
    const camX = this.cam.x + shX, camY = this.cam.y + shY;
    ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, this.W, this.H);
    const zoom = this.zoom;
    const viewW = this.W / zoom, viewH = this.H / zoom;
    this._view = { x0: camX - viewW / 2 - 220, x1: camX + viewW / 2 + 220, y0: camY - viewH / 2 - 260, y1: camY + viewH / 2 + 220 };
    ctx.save();
    ctx.scale(zoom, zoom);
    ctx.translate(viewW / 2 - camX, viewH / 2 - camY);
    // chão em espaço do MUNDO: rola 1:1 com a câmera junto de entidades
    // e decoração — sem parallax (bx pediu remover o efeito).
    const ts = 512;
    const gx0 = Math.floor((camX - viewW / 2) / ts) * ts, gy0 = Math.floor((camY - viewH / 2) / ts) * ts;
    for (let x = gx0; x < camX + viewW / 2 + ts; x += ts)
      for (let y = gy0; y < camY + viewH / 2 + ts; y += ts)
        ctx.drawImage(this.groundTile, x, y, ts, ts);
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
    if (gw && !this.dead) {
      const s = weaponStats('garlic', gw.lvl, gw.evolved), R = s.area * this.stats.area * 1.85;
      const g = ctx.createRadialGradient(p.x, p.y, R * 0.2, p.x, p.y, R);
      g.addColorStop(0, 'rgba(182,255,125,0.05)');
      g.addColorStop(0.8, 'rgba(182,255,125,0.16)');
      g.addColorStop(1, 'rgba(182,255,125,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(200,255,160,0.35)'; ctx.setLineDash([6, 10]); ctx.lineDashOffset = -this.time * 30;
      ctx.beginPath(); ctx.arc(p.x, p.y, R * 0.97, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    }
    for (const pool of this.remotePools) {
      ctx.fillStyle = 'rgba(90,170,255,0.28)';
      ctx.beginPath(); ctx.ellipse(pool.x, pool.y, pool.r, pool.r * 0.78, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(190,240,255,0.55)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(pool.x, pool.y, pool.r * 0.95, pool.r * 0.74, 0, 0, TAU); ctx.stroke();
    }
    if (this.remote && this.remote.garlicR > 0 && performance.now() - this.remote.at < 4000) {
      ctx.fillStyle = 'rgba(182,255,125,0.13)';
      ctx.beginPath(); ctx.arc(this.remote.rx ?? this.remote.x, this.remote.ry ?? this.remote.y, this.remote.garlicR, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(200,255,160,0.4)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(this.remote.rx ?? this.remote.x, this.remote.ry ?? this.remote.y, this.remote.garlicR * 0.97, 0, TAU); ctx.stroke();
    }
    // gemas (com culling)
    for (const g of this.gems) if (this._inView(g.x, g.y)) this.drawGem(g);
    for (const pk of this.pickups) if (this._inView(pk.x, pk.y)) this.drawPickup(pk);
    this.drawWorldV17();
    // inimigos ordenados por y (in-place, sem cópia; culling por viewport)
    this.enemies.sort((a, b) => a.y - b.y);
    for (const e of this.enemies) if (this._inView(e.x, e.y)) this.drawEnemy(e);
    if (this.remote && performance.now() - this.remote.at < 4000) this.drawRemote();
    this.drawPlayer();
    // livros orbitais
    const bw = this.weapons.find(w => w.id === 'books');
    if (bw && bw.orbitN && !this.dead) {
      for (let i = 0; i < bw.orbitN; i++) {
        const a = bw.angle + i / bw.orbitN * TAU;
        const bx = p.x + Math.cos(a) * bw.orbitR, by = p.y + Math.sin(a) * bw.orbitR * 0.82;
        ctx.save(); ctx.translate(bx, by); ctx.rotate(a + Math.PI / 2);
        if (drawSprite(ctx, 'proj_book', 0, 0, hitboxDrawHeight(BOOK_RADIUS))) { ctx.restore(); continue; }
        ctx.shadowBlur = 0;
        ctx.fillStyle = bw.evolved ? '#c77dff' : '#3a6ea5';
        ctx.fillRect(-11, -14, 22, 28);
        ctx.fillStyle = '#f5ecd7'; ctx.fillRect(-8, -11, 16, 22);
        ctx.fillStyle = bw.evolved ? '#7b2cbf' : '#274b73'; ctx.fillRect(-2, -14, 4, 28);
        ctx.restore();
      }
    }
    for (const pr of this.projs) if (this._inView(pr.x, pr.y)) this.drawProj(pr);
    for (const pr of this.remoteProjs) if (this._inView(pr.x, pr.y)) this.drawProj(pr);
    for (const ep of this.eprojs) if (this._inView(ep.x, ep.y)) this.drawEProj(ep);
    if (!this.dead) for (const f of this.familiars || []) this.drawFamiliar(f);
    for (const f of this.fx) if (!f.delay || f.delay <= 0) this.drawFx(f);
    for (const f of this.remoteFx) this.drawFx(f);
    // partículas
    for (const pt of this.particles) {
      if (!this._inView(pt.x, pt.y)) continue;
      ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // números de dano
    ctx.textAlign = 'center';
    for (const n of this.numbers) {
      ctx.globalAlpha = clamp(n.life / 0.75, 0, 1);
      const pop = 1 + Math.max(0, n.life - 0.55) * 1.6;
      ctx.font = `bold ${Math.round((n.crit ? 30 : 22) * pop)}px Verdana, sans-serif`;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 3.5;
      ctx.strokeText(n.val, n.x, n.y);
      ctx.fillStyle = n.color; ctx.fillText(n.val, n.x, n.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // vinheta + brilho da lua (gradientes cacheados — nada de criar por frame)
    if (!this._vg || this._vgW !== this.W || this._vgH !== this.H) {
      this._vgW = this.W; this._vgH = this.H;
      const vg = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.42, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.78);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(4,2,12,0.84)');
      this._vg = vg;
      const mg = ctx.createRadialGradient(this.W * 0.82, this.H * 0.1, 10, this.W * 0.82, this.H * 0.1, 340);
      mg.addColorStop(0, 'rgba(220,225,255,0.14)'); mg.addColorStop(1, 'rgba(220,225,255,0)');
      this._mg = mg;
    }
    ctx.fillStyle = this._vg; ctx.fillRect(0, 0, this.W, this.H);
    ctx.fillStyle = this._mg; ctx.fillRect(0, 0, this.W, this.H);
    if (this.freezeT > 0) { ctx.fillStyle = 'rgba(140,210,255,0.13)'; ctx.fillRect(0, 0, this.W, this.H); }
    // v17: clima da Lua + HP baixo pulsante
    if (this.moon.id === 'sangue') { ctx.fillStyle = 'rgba(160,10,30,0.13)'; ctx.fillRect(0, 0, this.W, this.H); }
    if (this.moon.dark) {
      const dg = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.22, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.62);
      dg.addColorStop(0, 'rgba(0,0,10,0)'); dg.addColorStop(1, `rgba(0,0,10,${this.moon.dark})`);
      ctx.fillStyle = dg; ctx.fillRect(0, 0, this.W, this.H);
    }
    if (!this.dead && p.hp / p.maxHp < 0.3) {
      const pulse = 0.1 + Math.sin(this.time * 6) * 0.06;
      const lg = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.34, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.72);
      lg.addColorStop(0, 'rgba(200,0,30,0)'); lg.addColorStop(1, `rgba(200,0,30,${pulse + 0.12})`);
      ctx.fillStyle = lg; ctx.fillRect(0, 0, this.W, this.H);
    }
  }

  _inView(x, y) {
    const v = this._view;
    return !v || (x >= v.x0 && x <= v.x1 && y >= v.y0 && y <= v.y1);
  }
  drawEProj(ep) {
    const ctx = this.ctx;
    if (drawSprite(ctx, 'proj_eshot', ep.x, ep.y, hitboxDrawHeight(ep.r ?? 20))) return;
    ctx.fillStyle = '#b388ff';
    ctx.beginPath(); ctx.arc(ep.x, ep.y, 17, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(ep.x, ep.y, 7, 0, TAU); ctx.fill();
  }
  drawFamiliar(f) {
    const ctx = this.ctx;
    const bob = Math.sin(this.time * 14 + f.phase) * 7;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(f.x, f.y + 34, 24, 8, 0, 0, TAU); ctx.fill();
    if (!drawSprite(ctx, 'proj_familiar', f.x, f.y + bob, hitboxDrawHeight(FAMILIAR_RADIUS), f.face < 0)) {
      ctx.font = '48px serif'; ctx.textAlign = 'center';
      ctx.fillText('🦇', f.x, f.y + bob);
    }
  }
  drawWorldV17() {
    const ctx = this.ctx;
    // POI altar/círculo + seta na borda da tela
    if (this.poi) {
      const poi = this.poi;
      ctx.save();
      ctx.strokeStyle = poi.kind === 'circle' ? 'rgba(255,183,3,0.85)' : 'rgba(199,125,255,0.85)';
      ctx.lineWidth = 4; ctx.setLineDash([14, 10]); ctx.lineDashOffset = -this.time * 40;
      ctx.beginPath(); ctx.ellipse(poi.x, poi.y, poi.r, poi.r * 0.78, 0, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      if (poi.progress > 0) {
        ctx.strokeStyle = '#7dff8a'; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.ellipse(poi.x, poi.y, poi.r, poi.r * 0.78, 0, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, poi.progress / poi.need)); ctx.stroke();
      }
      if (poi.kind === 'altar') drawSprite(ctx, 'decor_altar', poi.x, poi.y - 30, 130);
      else drawSprite(ctx, 'decor_circle', poi.x, poi.y, 190);
      ctx.font = 'bold 21px Verdana, sans-serif'; ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 5;
      const label = poi.kind === 'circle' ? `⭕ Defenda ${Math.ceil(poi.need - poi.progress)}s` : `🗿 Altar ${Math.ceil(poi.need - poi.progress)}s`;
      ctx.strokeText(label, poi.x, poi.y - poi.r * 0.78 - 16);
      ctx.fillStyle = '#fff'; ctx.fillText(label, poi.x, poi.y - poi.r * 0.78 - 16);
      ctx.restore();
      this.drawEdgeArrow(poi.x, poi.y, poi.kind === 'circle' ? '⭕' : '🗿');
    }
    for (const pr of this.props) {
      if (!this._inView(pr.x, pr.y)) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(pr.x, pr.y + 26, 30, 9, 0, 0, TAU); ctx.fill();
      if (!drawSprite(ctx, pr.kind === 'barrel' ? 'prop_barrel' : 'prop_vase', pr.x, pr.y, pr.kind === 'barrel' ? 72 : 56)) {
        ctx.font = '52px serif'; ctx.textAlign = 'center';
        ctx.fillText(pr.kind === 'barrel' ? '🛢️' : '🏺', pr.x, pr.y + 18);
      }
      if (pr.flash > 0) { ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.arc(pr.x, pr.y, 30, 0, TAU); ctx.fill(); }
    }
    if (this.merchant) {
      const m = this.merchant, bob = Math.sin(this.time * 7 + (m.phase || 0)) * 3;
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath(); ctx.ellipse(m.x, m.y + 34, 30, 10, 0, 0, TAU); ctx.fill();
      if (!drawSprite(ctx, 'npc_merchant' + (Math.floor(this.time * 5) % 2 ? '_2' : ''), m.x, m.y + bob, 76, m.face < 0)) {
        ctx.font = '64px serif'; ctx.textAlign = 'center'; ctx.fillText('🎩', m.x, m.y + bob);
      }
      ctx.font = 'bold 20px Verdana, sans-serif'; ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 5;
      ctx.strokeText('🎩 Mercador', m.x, m.y - 58);
      ctx.fillStyle = '#ffd94d'; ctx.fillText('🎩 Mercador', m.x, m.y - 58);
      this.drawEdgeArrow(m.x, m.y, '🎩');
    }
    if (this.pingMark) {
      const pm = this.pingMark;
      ctx.strokeStyle = '#54f0ff'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(pm.x, pm.y, 34 + Math.sin(this.time * 8) * 8, 0, TAU); ctx.stroke();
      ctx.font = '40px serif'; ctx.textAlign = 'center'; ctx.fillText('📍', pm.x, pm.y - 44);
      this.drawEdgeArrow(pm.x, pm.y, '📍');
    }
    if (this.emote) { ctx.font = '44px serif'; ctx.textAlign = 'center'; ctx.fillText(this.emote.text, this.player.x, this.player.y - 92); }
    if (this.remoteEmote && this.remote) {
      ctx.font = '44px serif'; ctx.textAlign = 'center';
      ctx.fillText(this.remoteEmote.text, this.remote.rx ?? this.remote.x, (this.remote.ry ?? this.remote.y) - 92);
    }
  }
  drawEdgeArrow(x, y, icon) {
    if (this._inView(x, y)) return;
    const ctx = this.ctx, v = this._view; if (!v) return;
    const cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2;
    const a = Math.atan2(y - cy, x - cx);
    const ex = cx + Math.cos(a) * (v.x1 - v.x0) * 0.44, ey = cy + Math.sin(a) * (v.y1 - v.y0) * 0.42;
    ctx.save(); ctx.translate(ex, ey);
    ctx.fillStyle = 'rgba(10,6,20,0.75)';
    ctx.beginPath(); ctx.arc(0, 0, 34, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,217,77,0.8)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.font = '34px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(icon, 0, 2);
    ctx.restore();
  }
  drawDecor(camX, camY) {
    const ctx = this.ctx, cell = 330;
    const x0 = Math.floor((camX - this.W / this.zoom / 2) / cell) - 1, x1 = Math.floor((camX + this.W / this.zoom / 2) / cell) + 1;
    const y0 = Math.floor((camY - this.H / this.zoom / 2) / cell) - 1, y1 = Math.floor((camY + this.H / this.zoom / 2) / cell) + 1;
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
      const h = hash2(gx, gy);
      if (h > 0.42) continue;
      const x = gx * cell + h * 900 % cell, y = gy * cell + hash2(gy, gx) * cell;
      const prop = this.stage.decor === 'shelves'
        ? (h < 0.08 ? 'decor_candle' : h < 0.16 ? 'decor_torch' : 'decor_shelf')
        : (h < 0.10 ? 'decor_grave' : h < 0.17 ? 'decor_rock' : h < 0.24 ? 'decor_bush' : (gx + gy) % 3 === 0 ? 'decor_tree2' : 'decor_tree');
      const propImg = sprite(prop);
      if (propImg) {
        const ph = prop === 'decor_shelf' ? 96 : prop.startsWith('decor_tree') ? 144 : 64;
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
          ctx.shadowColor = '#ffb703'; ctx.shadowBlur = 0;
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
    const s = g.big ? 15 : big ? 12 : med ? 10 : 8; // fallback procedural (raio)
    const gemH = g.big ? 54 : big ? 44 : med ? 36 : 30;
    const color = big ? '#ff4d8d' : med ? '#3ddc84' : '#54f0ff';
    const gemName = big ? 'gem_red' : med ? 'gem_green' : 'gem_blue';
    if (sprite(gemName)) {
      ctx.save(); drawSprite(ctx, gemName, g.x, g.y + bob, gemH);
      ctx.restore();
      return;
    }
    ctx.save(); ctx.translate(g.x, g.y + bob);
    ctx.shadowColor = color; ctx.shadowBlur = 0;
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
    const icons = { chicken: '🍗', magnet: '🧲', bomb: '💣', gold: '🪙', chest: '🎁', rosary: '📿', clock: '⏰', vacuum: '🌀', bag: '💰' };
    const pkName = { chicken: 'pickup_chicken', magnet: 'pickup_magnet', bomb: 'pickup_bomb', gold: 'pickup_coin', chest: 'pickup_chest', rosary: 'pickup_rosary', clock: 'pickup_clock', vacuum: 'pickup_vacuum', bag: 'pickup_bag' }[pk.kind];
    if (pkName && sprite(pkName)) {
      ctx.save();
      ctx.shadowColor = pk.kind === 'chest' ? '#ffd94d' : 'rgba(255,255,255,0.55)';
      ctx.shadowBlur = 0;
      drawSprite(ctx, pkName, pk.x, pk.y + bob, pk.kind === 'chest' ? 76 : 56);
      ctx.restore();
      if (pk.kind === 'chest' && Math.random() < 0.3)
        this.particles.push({ x: pk.x + rand(-18, 18), y: pk.y + rand(-14, 6), vx: 0, vy: -38, life: 0.7, maxLife: 0.7, color: '#ffd94d', size: 2.4, grav: -20 });
      return;
    }
    ctx.save(); ctx.translate(pk.x, pk.y + bob);
    ctx.shadowColor = pk.kind === 'chest' ? '#ffd94d' : 'rgba(255,255,255,0.6)';
    ctx.shadowBlur = 0;
    ctx.font = `${pk.kind === 'chest' ? 64 : 48}px serif`;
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
      ctx.shadowBlur = 0;
      ctx.strokeStyle = e.boss ? 'rgba(255,51,85,0.7)' : 'rgba(255,217,77,0.7)';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(0, e.r * 0.95 - bob * 0.4, e.r * 1.15, e.r * 0.42, 0, 0, TAU); ctx.stroke();
    }
    const flash = e.flash > 0;
    const eName = 'enemy_' + e.type + (Math.floor(this.time * (e.type === 'bat' ? 10 : 5) + e.phase) % 2 ? '_2' : '');
    const eImg = sprite(eName) || sprite('enemy_' + e.type);
    if (eImg) {
      const eh = enemyDrawHeight(e); // = diâmetro da hitbox
      const ew = eh * (eImg.naturalWidth / eImg.naturalHeight);
      ctx.scale(e.face || 1, 1);
      if (e.type === 'ghost') ctx.globalAlpha = 0.88;
      ctx.drawImage(eImg, -ew / 2, -eh / 2, ew, eh);
      if (flash) {
        const wImg = spriteWhite(eName) || spriteWhite('enemy_' + e.type);
        if (wImg) { ctx.globalAlpha = 0.85; ctx.drawImage(wImg, -ew / 2, -eh / 2, ew, eh); }
      } else if (e.poisonT > 0 || e.frozen > 0) {
        ctx.globalAlpha = 0.4;
        ctx.fillStyle = e.frozen > 0 ? '#81d4fa' : '#76ff03';
        ctx.beginPath(); ctx.ellipse(0, 0, ew * 0.42, eh * 0.42, 0, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
      if ((e.elite || e.boss) && e.hp < e.maxHp) {
        const w = e.r * 2, frac = clamp(e.hp / e.maxHp, 0, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(e.x - w / 2, e.y - e.r - 18, w, 9);
        ctx.fillStyle = e.boss ? '#ff3355' : '#ffd94d'; ctx.fillRect(e.x - w / 2 + 1, e.y - e.r - 17, (w - 2) * frac, 7);
      }
      if (e.affix) {
        const af = AFFIXES.find(a => a.id === e.affix);
        if (af) {
          ctx.strokeStyle = af.color; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.ellipse(e.x, e.y + e.r * 0.9, e.r * 1.25, e.r * 0.45, 0, 0, TAU); ctx.stroke();
          ctx.font = 'bold 19px Verdana, sans-serif'; ctx.textAlign = 'center';
          ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 4;
          const label = `${af.icon} ${af.name}`;
          ctx.strokeText(label, e.x, e.y - e.r - 26);
          ctx.fillStyle = af.color; ctx.fillText(label, e.x, e.y - e.r - 26);
        }
      }
      if (e.type === 'bombskull' && e.fuseT > 0) {
        ctx.fillStyle = Math.floor(this.time * 14) % 2 ? '#ff3355' : '#fff';
        ctx.beginPath(); ctx.arc(e.x, e.y - e.r - 14, 8, 0, TAU); ctx.fill();
      }
      return;
    }
    ctx.scale((e.face || 1) * 0.78, 0.78); // fallback também ~hitbox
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
    ctx.beginPath(); ctx.ellipse(0, 34, 30, 10, 0, 0, TAU); ctx.fill();
    if (this.dead) { // caixão esperando revive
      ctx.font = '72px serif'; ctx.textAlign = 'center';
      ctx.fillText('⚰️', 0, 24);
      ctx.restore();
      this.drawNameLabel(p.x, p.y - 76, this.opts.playerName || 'Caçador', '#ffd94d');
      if (this.reviveProgress > 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(p.x - 42, p.y - 64, 84, 11);
        ctx.fillStyle = '#7dff8a'; ctx.fillRect(p.x - 40, p.y - 62, 80 * Math.min(1, this.reviveProgress / 3), 7);
      }
      return;
    }
    if (p.iframes > 0 && Math.floor(this.time * 18) % 2 === 0) ctx.globalAlpha = 0.45;
    const bob = p.moving ? Math.abs(Math.sin(p.walkPhase)) * 4 : Math.sin(this.time * 2.4) * 2;
    const pName = 'player_' + ch.id + (p.moving && Math.floor(p.walkPhase / Math.PI) % 2 ? '_2' : '');
    if (sprite(pName) || sprite('player_' + ch.id)) {
      ctx.translate(0, -bob);
      // aura suave pra destacar o herói na multidão
      const ag = ctx.createRadialGradient(0, 0, 10, 0, 0, 84);
      ag.addColorStop(0, 'rgba(255,224,150,0.20)'); ag.addColorStop(1, 'rgba(255,224,150,0)');
      ctx.fillStyle = ag; ctx.fillRect(-84, -84, 168, 168);
      const ph = playerDrawHeight(); // = diâmetro da hitbox (72)
      drawSprite(ctx, sprite(pName) ? pName : 'player_' + ch.id, 0, 0, ph, p.face < 0);
      if (p.hurtFlash > 0) {
        const wImg = spriteWhite(pName) || spriteWhite('player_' + ch.id);
        if (wImg) {
          const pw = ph * (wImg.naturalWidth / wImg.naturalHeight);
          ctx.globalAlpha = Math.min(0.8, p.hurtFlash * 2);
          ctx.drawImage(wImg, p.face < 0 ? pw / 2 : -pw / 2, -ph / 2, p.face < 0 ? -pw : pw, ph);
          ctx.globalAlpha = 1;
        }
      }
      ctx.restore();
      this.drawNameLabel(p.x, p.y - 62, this.opts.playerName || 'Caçador', '#ffd94d');
      const w = 84, frac = clamp(p.hp / p.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(p.x - w / 2, p.y - 54, w, 11);
      ctx.fillStyle = frac > 0.35 ? '#3ddc84' : '#ff3355';
      ctx.fillRect(p.x - w / 2 + 2, p.y - 52, (w - 4) * frac, 7);
      return;
    }
    ctx.translate(0, -bob);
    ctx.scale(p.face * 1.25, 1.25); // fallback ~hitbox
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
    this.drawNameLabel(p.x, p.y - 62, this.opts.playerName || 'Caçador', '#ffd94d');
    const w = 84, frac = clamp(p.hp / p.maxHp, 0, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(p.x - w / 2, p.y - 54, w, 11);
    ctx.fillStyle = frac > 0.35 ? '#3ddc84' : '#ff3355';
    ctx.fillRect(p.x - w / 2 + 2, p.y - 52, (w - 4) * frac, 7);
  }

  drawNameLabel(x, y, name, color) {
    const ctx = this.ctx;
    ctx.font = 'bold 20px Verdana, sans-serif'; ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 5;
    ctx.strokeText(name, x, y);
    ctx.fillStyle = color; ctx.fillText(name, x, y);
  }
  drawRemote() {
    const ctx = this.ctx, r = this.remote;
    const rx = r.rx ?? r.x, ry = r.ry ?? r.y; // posição interpolada (v15)
    ctx.save(); ctx.translate(rx, ry);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.ellipse(0, 34, 30, 10, 0, 0, TAU); ctx.fill();
    if (r.dead) {
      ctx.font = '72px serif'; ctx.textAlign = 'center';
      ctx.fillText('⚰️', 0, 24);
      ctx.restore();
      this.drawNameLabel(rx, ry - 76, `${r.name || 'Parceiro'} (caído!)`, '#ff8a80');
      return;
    }
    if (r.books && r.books.n) {
      for (let i = 0; i < r.books.n; i++) {
        const a = (r.books.a || 0) + this.time * 0 + i / r.books.n * TAU;
        drawSprite(ctx, 'proj_book', Math.cos(a) * r.books.r, Math.sin(a) * r.books.r * 0.82, hitboxDrawHeight(BOOK_RADIUS));
      }
    }
    for (const [fx2, fy2] of r.familiars || [])
      drawSprite(ctx, 'proj_familiar', fx2 - rx, fy2 - ry, hitboxDrawHeight(FAMILIAR_RADIUS));
    if (r.charId && sprite('player_' + r.charId)) {
      drawSprite(ctx, 'player_' + r.charId, 0, 0, playerDrawHeight(), (r.face || 1) < 0);
      ctx.restore();
      this.drawNameLabel(rx, ry - 62, `${r.name || 'Parceiro'} · Nv ${r.lvl || 1}`, '#9fd8ff');
      const w2 = 84, frac2 = clamp((r.hp || 1) / (r.maxHp || 1), 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(rx - w2 / 2, ry - 54, w2, 11);
      ctx.fillStyle = '#54f0ff'; ctx.fillRect(rx - w2 / 2 + 2, ry - 52, (w2 - 4) * frac2, 7);
      return;
    }
    ctx.scale((r.face || 1) * 1.25, 1.25);
    ctx.fillStyle = r.color || '#2f5d8e';
    ctx.beginPath(); ctx.ellipse(0, -2, 14.5, 19, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f0c8a0';
    ctx.beginPath(); ctx.arc(2, -24, 10.5, 0, TAU); ctx.fill();
    ctx.fillStyle = r.color || '#2f5d8e';
    ctx.beginPath(); ctx.arc(0, -26, 12.5, Math.PI, TAU); ctx.fill();
    ctx.restore();
    this.drawNameLabel(rx, ry - 62, `${r.name || 'Parceiro'} · Nv ${r.lvl || 1}`, '#9fd8ff');
    const w = 84, frac = clamp((r.hp || 1) / (r.maxHp || 1), 0, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(rx - w / 2, ry - 54, w, 11);
    ctx.fillStyle = '#54f0ff'; ctx.fillRect(rx - w / 2 + 2, ry - 52, (w - 4) * frac, 7);
  }

  drawProj(pr) {
    const ctx = this.ctx;
    const projSprite = { knife: 'proj_knife', axe: 'proj_axe', cross: 'proj_cross', missile: 'proj_missile', fireball: 'proj_fireball', holyBottle: 'proj_holy', tracer: 'proj_tracer', scythe: 'proj_scythe', poison: 'proj_poison', meteor: 'proj_meteor' }[pr.kind];
    if (projSprite && sprite(projSprite)) {
      ctx.save(); ctx.translate(pr.x, pr.y);
      const spin = ['axe', 'cross', 'holyBottle', 'scythe'].includes(pr.kind);
      ctx.rotate(spin ? pr.ang || this.time * 9 : Math.atan2(pr.vy || 0, pr.vx || 1));
      drawSprite(ctx, projSprite, 0, 0, projectileDrawHeight(pr)); // = 2*r
      ctx.restore();
      return;
    }
    ctx.save(); ctx.translate(pr.x, pr.y);
    if (pr.kind === 'missile') {
      const a = Math.atan2(pr.vy, pr.vx); ctx.rotate(a);
      ctx.shadowColor = pr.color; ctx.shadowBlur = 0;
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 11);
      g.addColorStop(0, '#fff'); g.addColorStop(0.4, pr.color); g.addColorStop(1, 'rgba(120,60,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 11, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(160,110,255,0.5)';
      ctx.beginPath(); ctx.moveTo(-6, -4); ctx.lineTo(-24, 0); ctx.lineTo(-6, 4); ctx.closePath(); ctx.fill();
    } else if (pr.kind === 'fireball') {
      ctx.shadowColor = '#ff8c42'; ctx.shadowBlur = 0;
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 15);
      g.addColorStop(0, '#fff7d6'); g.addColorStop(0.45, '#ffb703'); g.addColorStop(0.8, '#f15a29'); g.addColorStop(1, 'rgba(241,90,41,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 15, 0, TAU); ctx.fill();
    } else if (pr.kind === 'knife') {
      ctx.rotate(pr.ang);
      ctx.shadowColor = '#dfe6f2'; ctx.shadowBlur = 0;
      ctx.fillStyle = '#e8edf5';
      ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-4, -3.4); ctx.lineTo(-8, 0); ctx.lineTo(-4, 3.4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5d3b24'; ctx.fillRect(-13, -2.2, 6, 4.4);
    } else if (pr.kind === 'axe') {
      ctx.rotate(pr.ang);
      ctx.shadowColor = pr.color; ctx.shadowBlur = 0;
      ctx.fillStyle = '#7a4a24'; ctx.fillRect(-2.5, -17, 5, 34);
      ctx.fillStyle = '#c7cedb';
      ctx.beginPath(); ctx.moveTo(2, -17); ctx.quadraticCurveTo(19, -12, 17, 2); ctx.quadraticCurveTo(9, -2, 2, 1); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-2, -17); ctx.quadraticCurveTo(-19, -12, -17, 2); ctx.quadraticCurveTo(-9, -2, -2, 1); ctx.closePath(); ctx.fill();
    } else if (pr.kind === 'cross') {
      ctx.rotate(pr.ang);
      ctx.shadowColor = '#ffd94d'; ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffd94d';
      ctx.fillRect(-4, -17, 8, 34); ctx.fillRect(-13, -8, 26, 8);
      ctx.fillStyle = '#fff3c4'; ctx.fillRect(-1.6, -17, 3.2, 34); ctx.fillRect(-13, -5.6, 26, 3.2);
    } else if (pr.kind === 'tracer') {
      const a = Math.atan2(pr.vy, pr.vx); ctx.rotate(a);
      ctx.shadowColor = pr.color; ctx.shadowBlur = 0;
      ctx.strokeStyle = pr.color; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(8, 0); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(8, 0, 4.5, 0, TAU); ctx.fill();
    } else if (pr.kind === 'holyBottle') {
      ctx.rotate(this.time * 9);
      ctx.font = '22px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.shadowColor = '#7dd7ff'; ctx.shadowBlur = 0;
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
        drawSprite(ctx, 'fx_whip', f.r * 0.35, 0, f.r * 1.2); // largura ~2,1*r = alcance do golpe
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
      if (sprite('fx_lightning')) drawSprite(ctx, 'fx_lightning', f.x, f.y - 110, 220);
      ctx.strokeStyle = '#fff7ae'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.shadowColor = '#ffe94d'; ctx.shadowBlur = 0;
      ctx.beginPath();
      let x = f.x + Math.sin(f.seed || 1) * 40, y = f.y - 560;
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
      ctx.shadowColor = '#c77dff'; ctx.shadowBlur = 0;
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
    } else if (f.kind === 'frost') {
      ctx.translate(f.x, f.y);
      ctx.globalAlpha = (1 - k) * 0.85;
      ctx.strokeStyle = '#b3e5fc'; ctx.lineWidth = 14 * (1 - k) + 3;
      ctx.beginPath(); ctx.arc(0, 0, f.r * (0.25 + k * 0.85), 0, TAU); ctx.stroke();
      ctx.fillStyle = `rgba(129,212,250,${0.22 * (1 - k)})`;
      ctx.beginPath(); ctx.arc(0, 0, f.r * (0.25 + k * 0.85), 0, TAU); ctx.fill();
      ctx.fillStyle = '#e1f5fe';
      for (let i = 0; i < 14; i++) {
        const a = i / 14 * TAU + k;
        ctx.save(); ctx.rotate(a); ctx.translate(f.r * (0.3 + k * 0.75), 0); ctx.rotate(a);
        ctx.fillRect(-4, -20, 8, 40); ctx.restore();
      }
    } else if (f.kind === 'meteorMark') {
      ctx.translate(f.x, f.y);
      ctx.globalAlpha = 0.5 + Math.sin(this.time * 22) * 0.3;
      ctx.strokeStyle = '#ff9100'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.ellipse(0, 0, f.r, f.r * 0.7, 0, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(255,145,0,0.16)';
      ctx.beginPath(); ctx.ellipse(0, 0, f.r, f.r * 0.7, 0, 0, TAU); ctx.fill();
    } else if (f.kind === 'shockwave') {
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = '#ffb703'; ctx.lineWidth = 7 * (1 - k) + 1;
      ctx.shadowColor = '#ff8c42'; ctx.shadowBlur = 0;
      ctx.beginPath(); ctx.arc(f.x, f.y, 90 + k * 950, 0, TAU); ctx.stroke();
      ctx.fillStyle = `rgba(255,183,3,${0.13 * (1 - k)})`;
      ctx.beginPath(); ctx.arc(f.x, f.y, 90 + k * 950, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
}
