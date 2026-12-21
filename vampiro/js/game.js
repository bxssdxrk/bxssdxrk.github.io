// Noite Eterna — motor do jogo (canvas 2D, pooling, grade espacial)
import { WEAPONS, PASSIVES, EVOLUTIONS, ENEMIES, MOONS, AFFIXES, CURSED_CARDS, difficultyById, modeById } from './data.js?v=21';
import { sprite, spriteWhite, drawSprite } from './sprites.js?v=21';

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
  holyBottle: 9, tracer: 19, scythe: 34, poison: 16, meteor: 30, arrow: 16, caltrop: 22, totem: 26, aegis: 28 };
export const projectileDrawHeight = pr =>
  hitboxDrawHeight(pr.r ?? PROJ_RADIUS[pr.kind] ?? 16);
export const MIN_MANUAL_ZOOM = 0.3;
export const MAX_MANUAL_ZOOM = 1.5;
export const MIN_DYNAMIC_ZOOM = 0.45;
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
  const calm = 35, crowded = 240;
  if (weighted <= calm) return 1;
  if (weighted >= crowded) return MIN_DYNAMIC_ZOOM;
  const t = (weighted - calm) / (crowded - calm);
  const smooth = t * t * (3 - 2 * t); // smoothstep: sem degrau no meio
  return 1 - (1 - MIN_DYNAMIC_ZOOM) * smooth;
}
export function nextDynamicZoom(current, counts, dt, enabled = true) {
  const cur = Math.min(1, Math.max(MIN_DYNAMIC_ZOOM, Number(current) || 1));
  const desired = enabled ? dynamicZoomTarget(counts) : 1;
  // v21: sem zona morta de 0.075 (a câmera ficava presa afastada e o
  // dinâmico parecia morto). Afasta rápido, aproxima devagar, sempre move.
  const target = desired;
  const rate = target < cur ? 2.2 : 0.7;
  const alpha = 1 - Math.exp(-rate * Math.max(0, dt || 0));
  const next = cur + (target - cur) * alpha;
  return Math.abs(target - next) < 0.001 ? target : Math.min(1, Math.max(MIN_DYNAMIC_ZOOM, next));
}
export function effectiveZoom(manualZoom = 1, dynamicFactor = 1) {
  const dyn = Math.min(1, Math.max(MIN_DYNAMIC_ZOOM, Number(dynamicFactor) || 1));
  return BASE_ZOOM * clampManualZoom(manualZoom) * dyn;
}

// v21 baús: premium raro (boss sempre; elite 12%; eventos 8–10%),
// comum é o baú barato de recompensa pequena.
export function chestTierFor(source, roll = Math.random()) {
  if (source === 'boss') return 'premium';
  const premiumChance = source === 'elite' ? 0.12 : source === 'contract' ? 0.10 : 0.08;
  return roll < premiumChance ? 'premium' : 'common';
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
const PROJ_KINDS = ['knife', 'axe', 'cross', 'missile', 'fireball', 'holyBottle', 'tracer', 'scythe', 'poison', 'meteor', 'arrow', 'caltrop', 'totem', 'aegis'];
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

// v20: evolução com multiplicadores por arma (antes um genérico só
// estourava familiar/fireball e deixava holy/garlic/books/frost fracos).
const EVO_MUL = {
  familiar: { dmg: 1.45, cd: 0.85, area: 1.2, dur: 1.1 },
  fireball: { dmg: 1.75, cd: 0.75 },
  poison:   { dmg: 1.8, cd: 0.75, dur: 1.3 },
  holy:     { dmg: 2.1, cd: 0.72 },
  garlic:   { dmg: 1.7, cd: 0.85 },
  books:    { dmg: 1.9, cd: 0.72 },
  frost:    { dmg: 2.0, cd: 0.8 },
  whip:     { dmg: 1.9, cd: 0.72 },
  pentagram:{ dmg: 1, cd: 0.8, area: 1.15, dur: 1.2, amount: 0, pierce: 0 },
  axe:      { dmg: 2.0, cd: 0.8, area: 1.5, dur: 1.15, amount: 1, pierce: 0 },
  caltrops: { dmg: 1.9, cd: 0.8, area: 1.55, dur: 1.6, amount: 1, pierce: 0 },
  bow:      { dmg: 2.2, cd: 0.82, area: 1.6, dur: 1.2, amount: 1, pierce: 4 },
  totem:    { dmg: 1.8, cd: 0.75, area: 1.3, dur: 1.7, amount: 1, pierce: 1 },
  aegis:    { dmg: 1.9, cd: 0.85, area: 1.45, dur: 1.1, amount: 2, pierce: 0 },
};
export function weaponStats(id, lvl, evolved) {
  const d = WDEF[id], s = {};
  for (const k in d.base) s[k] = d.base[k] + (d.per[k] || 0) * (lvl - 1);
  if (!['pentagram','garlic'].includes(id)) s.amount += Math.floor((lvl - 1) / 3);
  if (evolved) {
    const m = EVO_MUL[id] || {};
    s.dmg *= m.dmg ?? 1.9; s.cd *= m.cd ?? 0.72;
    s.amount += m.amount ?? 1; s.area *= m.area ?? 1.35;
    s.dur *= m.dur ?? 1.4; s.pierce += m.pierce ?? 2;
  }
  return s;
}
// v20: chance do pentagrama alinhada ao card (~35% nv1 -> ~78% nv8);
// projétil extra = +4pp, evolução = +10pp, sorte multiplica.
export function pentagramChance(lvl, amountExtra = 0, luck = 1, evolved = false) {
  const base = 0.29 + 0.061 * lvl + 0.04 * Math.max(0, amountExtra) + (evolved ? 0.10 : 0);
  return clamp(base * luck, 0, 0.95);
}
export function hpScaleAt(minutes) {
  const t = Math.max(0, minutes);
  return 1 + t * 0.5 + Math.pow(Math.max(0, t - 8), 2) * 0.055; // v20: quadrático suavizado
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
    this.spawnTimer = 0; this.patternTimer = 40; this.eliteTimer = 135; this._elitesSpawned = 0; // v20: 1º elite mais tarde
    this.bossAt = [300, 600, 870]; this.boss = null;
    this.pickupTimer = rand(25, 40);
    this.remote = null; this.snapTimer = 0; this.stateTimer = 0;
    this.combo = 0; this.comboTimer = 0;
    // v17
    this.mode = modeById(opts.mode || (opts.turbo ? 'turbo' : 'classica'));
    this.turbo = this.mode.id === 'turbo';
    this.difficulty = difficultyById(opts.difficulty);
    this.noEvolution = this.mode.id === 'sem_evolucao';
    this.dawnTime = this.mode.minutes > 0 ? this.mode.minutes * 60 : Infinity;
    if (this.turbo) { this.bossAt = [90, 180, 270]; this.eliteTimer = 60; this.patternTimer = 25; }
    if (this.mode.id === 'extrema') { this.bossAt = [150, 330, 510]; this.eliteTimer = 55; this.patternTimer = 28; }
    if (this.mode.id === 'horda') { this.bossAt = [300, 600, 900, 1200, 1500, 1800]; }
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
        // qualidade dos efeitos (settings): auto corta se o fps cair
        const eq = this.settings.effectsQuality || 'auto';
        this.quality = eq === 'low' ? 0.35 : eq === 'high' ? 1
          : this.fps > 50 ? 1 : this.fps > 34 ? 0.6 : 0.32;
        if (this.settings.hitstop === false) this.hitstop = 0;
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
      } else { this._acc = 0; if (this.net.mode !== 'solo') this.updateNet(raw);
        // v20 juice: FX de level-up/baú/morte animam sob o overlay de pausa
        if (this.levelUpOpen || this.chestOpen || this.over) this.updateFx(Math.min(raw, 0.033)); }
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
      critChance: 0, critDmg: 0, dashCd: 0, thorns: 0, healing: 0,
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
    s.greed *= (this.difficulty?.reward || 1); // v21 recompensa da dificuldade
    s.cooldown = Math.max(0.35, s.cooldown);
    s.magnet = Math.min(620, s.magnet); // v20: teto do raio de coleta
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

  // v20: aplica settings ao vivo (mesmo objeto de save.settings).
  // Local apenas: nada aqui manda mensagem de rede (pausa coop intacta).
  applySettings(settings = {}) {
    this.settings = settings;
    this.setZoomSettings(settings);
    const eq = settings.effectsQuality || 'auto';
    if (eq === 'low') this.quality = 0.35; else if (eq === 'high') this.quality = 1;
    if (settings.hitstop === false) this.hitstop = 0;
    return this.settings;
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
    const tc = Math.min(t, 1700); // v21: zoom mínimo não joga spawn a 4km
    return { x: this.player.x + dx * tc, y: this.player.y + dy * tc };
  }
  updateZoom(dt) {
    this._zoomTimer -= dt;
    if (this._zoomTimer <= 0) {
      this._zoomTimer = 0.15;
      // v21: densidade em raio FIXO de mundo (900) ao redor do jogador.
      // Medir na viewport criava realimentação: afastar revelava mais
      // entidades e a câmera nunca voltava.
      const R2 = 900 * 900;
      const countInView = arr => {
        let n = 0;
        for (const e of arr) if (dist2(e.x, e.y, this.player.x, this.player.y) <= R2) n++;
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
  // v20: Turbo usa tempo efetivo (5 min turbo = 15 min de noite) p/ HP/dano.
  effMinutes() { return (this.time / 60) * (this.turbo ? 3 : 1); }
  hpScale() { return hpScaleAt(this.effMinutes()); }
  dmgScale() { const t = this.effMinutes(); return 1 + Math.min(t, 15) * 0.12 + Math.max(0, t - 15) * 0.06; }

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
    const firstElite = elite && !boss && (this._elitesSpawned || 0) === 0;
    const ancestral = !elite && !boss && (opts.ancestral ?? (this.time > 240 && Math.random() < 0.035));
    const hp = d.hp * this.hpScale() * this.difficulty.hp * (ancestral ? 3.2 : 1) * (elite ? eliteMul : 1) * (this.net.mode !== 'solo' ? 1.9 : 1) * (firstElite ? 0.75 : 1); // v20 coop; v21 dificuldade/ancestral
    const e = {
      id: this.enemySeq++, type, x, y, vx: 0, vy: 0, affix,
      hp, maxHp: hp, speed: d.speed * 1.24 * this.difficulty.speed * (ancestral ? 0.92 : 1) * (moon.enemySpeed || 1) * (1 + (this.stats?.curse || 0) * 0.6) * rand(0.85, 1.15) * (elite ? 0.8 : 1),
      dmg: d.dmg * this.dmgScale() * this.difficulty.dmg * (ancestral ? 1.5 : 1) * (moon.enemyDmg || 1) * (elite ? 2 : 1), xp: (boss ? 400 : d.xp * (elite ? 20 : ancestral ? 6 : 1)) * (1 + this.effMinutes() * 0.06), // v20: XP escala no fim do jogo
      r: d.radius * 1.45 * (elite ? 1.9 : boss ? 2.6 : ancestral ? 1.45 : rand(0.9, 1.1)), ancestral,
      elite, boss, flash: 0, knockX: 0, knockY: 0, phase: rand(0, TAU),
      touchCd: 0, slow: 0, dead: false, wob: rand(0.7, 1.3), poisonT: 0, poisonDps: 0, shootCd: rand(1, 2.4), summonCd: rand(3, 5), lungeCd: rand(1.5, 3), frozen: 0,
    };
    this.enemies.push(e); this.seenEnemies?.add(type); if (elite) { this.seenEnemies?.add('elite'); this._elitesSpawned = (this._elitesSpawned || 0) + 1; }
    if (boss) { this.boss = e; this.opts.onToast?.(`⚠ ${d.name} despertou! ⚠`); this.opts.onBoss?.(); this.audio.sfx('thunder'); this.shake(10); }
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
    const cap = Math.min(340, 38 + t * 0.48) * (1 + (this.stats.curse || 0)) * (this.moon.spawnMul || 1) * (this.turbo ? 1.35 : 1) * this.difficulty.spawn * (this.mode.id === 'extrema' ? 1.45 : this.mode.id === 'horda' ? 1 + Math.min(0.8, t / 1800) : 1);
    if (this.spawnTimer <= 0 && this.enemies.length < cap) {
      this.spawnTimer = Math.max(0.08, (1.5 - t * 0.0035) / this.difficulty.spawn / (this.mode.id === 'extrema' ? 1.5 : 1));
      const batch = Math.round((1 + Math.floor(t / 75)) * (this.mode.id === 'extrema' ? 1.6 : 1) * (this.difficulty.id === 'inferno' ? 1.35 : this.difficulty.id === 'pesadelo' ? 1.18 : 1));
      for (let i = 0; i < batch; i++) this.spawnEnemy(this.pickType());
    }
    this.patternTimer -= dt;
    if (this.patternTimer <= 0) {
      this.patternTimer = rand(38, 55);
      const kind = irand(0, 2), type = this.pickType();
      const view = this.viewSize();
      const patternR = Math.min(1700, Math.max(view.w, view.h) / 2 + 240);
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
    if (this.eliteTimer <= 0) { this.eliteTimer = rand(55, 80) * (this.moon.eliteMul || 1) * (this.turbo ? 0.6 : 1) * this.difficulty.elite * (this.mode.id === 'extrema' ? 0.45 : 1); this.spawnEnemy(this.time > 480 ? 'brute' : 'wolf', undefined, undefined, { elite: true }); }
    if (this.bossAt.length && t >= this.bossAt[0]) { this.bossAt.shift(); this.spawnEnemy('boss', undefined, undefined, { boss: true }); }
    this.pickupTimer -= dt;
    if (this.pickupTimer <= 0) {
      this.pickupTimer = rand(30, 55);
      const kinds = ['chicken', 'magnet', 'bomb', 'gold', 'gold', 'rosary', 'clock', 'vacuum', 'bag'];
      const a = rand(0, TAU), r = rand(300, Math.min(950, Math.max(680, Math.min(this.viewSize().w, this.viewSize().h) * 0.48)));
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
    if (t > 190) pool.push(['snake', 5]);
    if (t > 360) pool.push(['eye', 3.6]);
    if (t > 470) pool.push(['tengu', 3.4]);
    if (t > 620) pool.push(['samurai', 2.6]);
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

  shake(n) {
    const inten = this.settings.shakeIntensity ?? (this.settings.shake === false ? 0 : 100);
    if (inten > 0) this.cam.shake = Math.max(this.cam.shake, n * inten / 100);
  }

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

  // fx: { pct, burnDps, burnDur, freeze, slow, poisonDur } — v20: guest
  // transmite %maxHp (host calcula), queimadura, congelamento e lentidão.
  damageEnemy(e, dmg, knock = 0, ang = 0, color, poisonDps = 0, critPreRolled = null, fx = {}) {
    if (e.dead || !Number.isFinite(dmg)) return;
    const pct = clamp(+fx.pct || 0, 0, 0.5);
    const crit = pct > 0 ? false
      : critPreRolled !== null ? critPreRolled : Math.random() < (0.08 + (this.stats.critChance || 0)) * this.stats.luck;
    if (crit && critPreRolled === null) dmg *= (1.9 + (this.stats.critDmg || 0));
    if (this.net.mode === 'guest') {
      (this._dmgQueue ??= []).push({ id: e.id, dmg: Math.round(dmg),
        ps: poisonDps ? Math.round(poisonDps) : 0, crit: crit ? 1 : 0,
        knock: Math.round(knock), ang: +ang.toFixed(2),
        pct: pct || 0, bn: fx.burnDps ? Math.round(fx.burnDps) : 0,
        bd: fx.burnDur || 0, frz: fx.freeze || 0, slw: fx.slow || 0,
        pd: fx.poisonDur || 0 });
      if (fx.freeze) e.frozen = Math.max(e.frozen || 0, fx.freeze);
      if (fx.slow) e.slow = Math.max(e.slow || 0, fx.slow);
      e.flash = 0.1; this.dmgNumber(e.x, e.y, pct ? e.maxHp * pct : dmg, crit, color);
      this.audio.sfx('hit');
      return;
    }
    if (pct > 0) dmg = e.maxHp * pct; // host/solo: % do HP real
    if ((e.type === 'knight' || e.type === 'samurai') && !e.elite && !e.boss && !pct) dmg *= e.type === 'samurai' ? 0.55 : 0.45; // armadura
    if (e.affix === 'blindado' && !crit && !pct) dmg *= 0.3; // só crítico fere
    if (poisonDps > 0) { e.poisonT = fx.poisonDur || 3; e.poisonDps = Math.max(e.poisonDps, poisonDps); }
    if (fx.burnDps > 0) { e.burnT = fx.burnDur || 2.5; e.burnDps = Math.max(e.burnDps || 0, fx.burnDps); }
    if (fx.freeze) e.frozen = Math.max(e.frozen || 0, fx.freeze);
    if (fx.slow) e.slow = Math.max(e.slow || 0, fx.slow);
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
    if (e.elite) { this.elitesKilled++; if (this.settings.hitstop !== false) this.hitstop = Math.max(this.hitstop, 0.045); }
    if (e.boss) { this.bossesKilled++; if (this.settings.hitstop !== false) this.hitstop = Math.max(this.hitstop, 0.09); }
    if ((e.type === 'bombskull' || e.affix === 'explosivo') && !e._exploded) {
      e._exploded = true;
      const R = e.affix === 'explosivo' ? 230 : 170;
      this.fx.push({ kind: 'shockwave', x: e.x, y: e.y, r: R, life: 0.4, maxLife: 0.4 });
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
    if (this.pickups.length < 80 && Math.random() < 0.012 * this.stats.luck) this.pickups.push({ id: this.pickupSeq++, kind: 'gold', x: e.x, y: e.y, phase: 0 });
    if (Math.random() < 0.004 * this.stats.luck) this.pickups.push({ id: this.pickupSeq++, kind: 'chicken', x: e.x, y: e.y, phase: 0 });
    if (e.ancestral && Math.random() < 0.35)
      this.pickups.push({ id: this.pickupSeq++, kind: 'chest', tier: 'common', x: e.x, y: e.y, phase: 0, boss: false });
    if (e.elite || e.boss) {
      this.pickups.push({ id: this.pickupSeq++, kind: 'chest', tier: chestTierFor(e.boss ? 'boss' : 'elite'), x: e.x, y: e.y, phase: 0, boss: e.boss });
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
    this.xp += v * this.stats.xpGain * (this.moon.xpMul || 1) * (this.turbo ? 1.8 : 1) * (this.difficulty?.reward || 1); // v20: Turbo XP x1.8
    while (this.xp >= this.xpNeed) {
      this.xp -= this.xpNeed; this.level++; this.pendingLevels++;
      this.xpNeed = this.xpFor(this.level);
    }
    if (this.pendingLevels > 0 && !this.levelUpOpen && !this.chestOpen && !this.dead && !this.over) this.openLevelUp();
  }

  healPlayer(v) {
    if (this.dead || this.over) return;
    v *= (1 + (this.stats.healing || 0));
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + v);
    this.dmgNumber(this.player.x, this.player.y - 20, v, false, '#7dff8a');
  }

  // ---------- armas ----------
  // v20 helpers de armas
  distinctTargets(n, maxR = 1050) {
    const p = this.player, out = [];
    const sorted = this.enemies.filter(e => !e.dead && dist2(p.x, p.y, e.x, e.y) < maxR * maxR)
      .sort((a, b) => dist2(p.x, p.y, a.x, a.y) - dist2(p.x, p.y, b.x, b.y));
    for (let i = 0; i < n; i++) out.push(sorted.length ? sorted[i % sorted.length] : null);
    return out;
  }
  boltFx(x, y, scale = 1) {
    // pontos pré-computados: sem jitter por frame no desenho
    const pts = []; let px = x + rand(-40, 40) * scale, py = y - 560 * scale;
    pts.push([px, py]);
    while (py < y - 12) { py += rand(34, 58) * scale; px += rand(-22, 22) * scale; pts.push([px, Math.min(py, y)]); }
    pts.push([x, y]);
    return { kind: 'bolt', x, y, r: 52 * scale, life: 0.24, maxLife: 0.24, pts };
  }
  frostNova(dmg, area, freeze, slow, knock, color) {
    const p = this.player;
    this.fx.push({ kind: 'frost', x: p.x, y: p.y, r: area, life: 0.55, maxLife: 0.55, color });
    this.audio.sfx('thunder');
    this.forEachNear(p.x, p.y, area, e => {
      this.damageEnemy(e, dmg, knock, Math.atan2(e.y - p.y, e.x - p.x), '#b3e5fc', 0, null, { freeze, slow });
    });
    this.burst(p.x, p.y, '#b3e5fc', 26, 340, 0.55, 3.5);
  }
  // Caps por arma: tracer/holy no máximo não apagam projéteis/poças
  // das outras armas — expulsa primeiro os mais antigos da mesma arma.
  trimCaps() {
    const trim = (arr, totalCap, perWeapon, keyOf) => {
      const counts = {};
      for (const it of arr) counts[keyOf(it)] = (counts[keyOf(it)] || 0) + 1;
      for (let i = 0; i < arr.length;) {
        const k = keyOf(arr[i]);
        if (counts[k] > perWeapon) { counts[k]--; arr.splice(i, 1); }
        else i++;
      }
      if (arr.length > totalCap) arr.splice(0, arr.length - totalCap);
    };
    trim(this.projs, 280, 90, pr => pr.weapon || pr.kind);
    trim(this.pools, 56, 40, pl => pl.weapon || 'holy');
  }

  fireWeapons(dt) {
    if (this.dead || this.over) return; // caído não ataca (nem aura/livros)
    const p = this.player, st = this.stats;
    for (const w of this.weapons) {
      const s = weaponStats(w.id, w.lvl, w.evolved);
      const dmg = s.dmg * st.might, amount = Math.max(1, Math.round(s.amount + st.amount));
      const area = s.area * st.area * 1.85, dur = s.dur * st.duration;
      // novas de gelo em sequência (amount = repetições)
      if (w.pending?.length) {
        for (let i = w.pending.length - 1; i >= 0; i--) {
          w.pending[i].t -= dt;
          if (w.pending[i].t <= 0) {
            const n = w.pending.splice(i, 1)[0];
            this.frostNova(n.dmg, n.area, n.freeze, n.slow, n.knock, n.color);
          }
        }
      }
      if (w.id === 'garlic') { // aura contínua: tick = cd x cooldown
        const extra = Math.max(0, amount - 1);
        const radius = area * (1 + 0.12 * extra); // amount amplia o raio
        w.auraR = radius;
        w.tick = (w.tick || 0) - dt;
        if (w.tick <= 0) {
          w.tick = s.cd * st.cooldown / (1 + 0.08 * extra);
          let heal = 0, hitAny = false;
          this.forEachNear(p.x, p.y, radius, e => {
            hitAny = true;
            this.damageEnemy(e, dmg, s.knock, Math.atan2(e.y - p.y, e.x - p.x), '#b6ff7d');
            if (w.evolved) heal = Math.min(2.5, heal + 0.35);
          });
          if (hitAny && this.time - (this._garlicSfxAt ?? -9) > 0.45) {
            this._garlicSfxAt = this.time; this.audio.sfx('slash');
          }
          if (heal) this.healPlayer(heal);
        }
        continue;
      }
      if (w.id === 'books') continue; // órbita tratada abaixo
      w.timer -= dt;
      if (w.timer > 0) continue;
      w.timer = s.cd * st.cooldown;
      const def = WDEF[w.id];
      if (w.id === 'whip') {
        w.flip = !w.flip;
        const dir = (w.flip ? 1 : -1) * p.face;
        const dmgEff = dmg * (1 + 0.25 * Math.max(0, amount - 2)); // amount além de 2 vira dano
        let heal = 0; // teto 2,5 por golpe total, dos dois lados
        const swing = (d, delay) => {
          this.fx.push({ kind: 'slash', x: p.x + d * area * 0.55, y: p.y, dir: d, r: area,
            life: Math.max(0.14, dur), maxLife: Math.max(0.14, dur),
            color: w.evolved ? '#ff4d6d' : def.color, delay });
          for (const e of this.enemiesNear(p.x + d * area * 0.55, p.y, area * 0.85)) {
            if (Math.sign(e.x - p.x) === d || Math.abs(e.x - p.x) < 26) {
              this.damageEnemy(e, dmgEff, s.knock, d > 0 ? 0 : Math.PI, '#ffb3c2');
              if (w.evolved) heal = Math.min(2.5, heal + 0.6);
            }
          }
        };
        this.audio.sfx('slash');
        swing(dir, 0);
        if (amount > 1) swing(-dir, 0.12);
        if (heal) this.healPlayer(heal);
      } else if (w.id === 'missile' || w.id === 'fireball') {
        const targets = this.distinctTargets(amount, 1050); // alvos distintos
        for (let i = 0; i < amount; i++) {
          const t = targets[i];
          const a = t ? Math.atan2(t.y - p.y, t.x - p.x) + rand(-0.08, 0.08) : rand(0, TAU);
          const r = w.id === 'fireball' ? Math.max(14, s.area * 0.39 * st.area)
                                       : Math.max(10, s.area * 0.65 * st.area); // área = tamanho
          this.projs.push({ kind: w.id, weapon: w.id, x: p.x, y: p.y - 10,
            vx: Math.cos(a) * s.speed * 1.35 * st.projSpeed, vy: Math.sin(a) * s.speed * 1.35 * st.projSpeed,
            dmg, pierce: s.pierce, life: w.id === 'fireball' ? dur + 0.6 : dur, r,
            color: def.color, area, knock: s.knock, hitSet: new Set(), evolved: w.evolved,
            burnDps: (w.id === 'fireball' && w.evolved) ? dmg * 0.45 : 0 });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'knives') {
        const base = p.moving ? p.moveAng : (p.face > 0 ? 0 : Math.PI);
        if (w.evolved) w.spin = (w.spin || 0) + 0.7; // enxurrada 360° de verdade
        for (let i = 0; i < amount; i++) {
          const a = w.evolved ? w.spin + i / amount * TAU
                              : base + (i - (amount - 1) / 2) * 0.13;
          this.projs.push({ kind: 'knife', weapon: 'knives', x: p.x, y: p.y - 8,
            vx: Math.cos(a) * s.speed * 1.35 * st.projSpeed, vy: Math.sin(a) * s.speed * 1.35 * st.projSpeed,
            dmg, pierce: s.pierce, life: dur + 0.5, r: Math.max(9, s.area * st.area),
            color: def.color, knock: s.knock, hitSet: new Set(), ang: a, evolved: w.evolved });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'axe') {
        // v21: arco coerente — gravidade escala com projSpeed² (altura do
        // arco constante, ciclo mais rápido), leque determinístico e vida
        // limitada ao retorno ao nível do jogador (+0,35s de queda).
        const vy0 = (s.speed + 130) * st.projSpeed;
        const grav = 620 * st.projSpeed * st.projSpeed;
        const flight = 2 * vy0 / grav;
        for (let i = 0; i < amount; i++) {
          const spread = amount === 1 ? 0 : (i / (amount - 1) - 0.5) * 1.5;
          this.projs.push({ kind: 'axe', weapon: 'axe', x: p.x + spread * 36, y: p.y, startY: p.y,
            vx: spread * s.speed * 0.55 * st.projSpeed, vy: -vy0,
            grav, dmg, pierce: 999, life: Math.min(dur + 0.6, flight + 0.35),
            r: Math.max(16, s.area * 0.9 * st.area),
            color: def.color, knock: s.knock, hitSet: new Map(), ang: 0, evolved: w.evolved });
        }
        this.audio.sfx('slash');
      } else if (w.id === 'lightning') {
        const targets = this._targets || (this._targets = []);
        targets.length = 0;
        for (const e of this.enemies) if (!e.dead && dist2(p.x, p.y, e.x, e.y) < 1120 * 1120) targets.push(e);
        for (let i = 0; i < amount && targets.length; i++) {
          const idx = irand(0, targets.length - 1);
          const e = targets[idx]; targets[idx] = targets[targets.length - 1]; targets.pop();
          const bolt = this.boltFx(e.x, e.y); bolt.life = bolt.maxLife = Math.max(0.18, dur);
          this.fx.push(bolt);
          this.burst(e.x, e.y, '#ffe94d', 8, 200, 0.35, 2.5);
          const splashed = new Set();
          for (const n of this.enemiesNear(e.x, e.y, area)) {
            splashed.add(n.id);
            this.damageEnemy(n, n === e ? dmg : dmg * 0.5, s.knock, Math.atan2(n.y - e.y, n.x - e.x), '#ffe94d');
          }
          if (w.evolved) { // cadeia: salta p/ vizinhos com dano reduzido
            let from = e, chainDmg = dmg * 0.6;
            for (let jump = 0; jump < 3; jump++) {
              let best = null, bd = 460 * 460;
              for (const n of this.enemies) {
                if (n.dead || splashed.has(n.id)) continue;
                const d = dist2(from.x, from.y, n.x, n.y);
                if (d < bd) { bd = d; best = n; }
              }
              if (!best) break;
              splashed.add(best.id);
              this.fx.push(this.boltFx(best.x, best.y, 0.55));
              this.damageEnemy(best, chainDmg, s.knock, Math.atan2(best.y - from.y, best.x - from.x), '#fff7ae');
              from = best; chainDmg *= 0.75;
            }
          }
        }
        this.audio.sfx('thunder');
      } else if (w.id === 'holy') {
        const targets = this.distinctTargets(amount, 950);
        for (let i = 0; i < amount; i++) {
          const t = targets[i];
          const x = t ? t.x + rand(-40, 40) : p.x + rand(-240, 240);
          const y = t ? t.y + rand(-40, 40) : p.y + rand(-240, 240);
          const dist = Math.hypot(x - p.x, y - p.y);
          const flight = clamp(dist / (s.speed * 1.35 * st.projSpeed), 0.35, 0.9);
          // origem travada no lançamento: a garrafa não segue o jogador
          this.projs.push({ kind: 'holyBottle', weapon: 'holy', x: p.x, y: p.y - 14,
            sx: p.x, sy: p.y - 14, tx: x, ty: y, t: 0, dur: flight, dmg, area,
            life: flight, r: 9 * Math.sqrt(st.area), color: def.color, poolDur: dur,
            knock: s.knock, evolved: w.evolved });
        }
        this.audio.sfx('shoot'); // som do arremesso
      } else if (w.id === 'cross' || w.id === 'scythe') {
        const targets = this.distinctTargets(amount, 950);
        for (let i = 0; i < amount; i++) {
          const t = targets[i];
          const a = (t ? Math.atan2(t.y - p.y, t.x - p.x) : rand(0, TAU)) + i * (w.id === 'cross' ? 0.5 : 0.65);
          const r = w.id === 'cross' ? Math.max(14, s.area * 0.95 * st.area)
                                     : Math.max(18, s.area * 0.85 * st.area); // evo colossal via s.area
          this.projs.push({ kind: w.id, weapon: w.id, x: p.x, y: p.y - 12,
            vx: Math.cos(a) * s.speed * 1.35 * st.projSpeed, vy: Math.sin(a) * s.speed * 1.35 * st.projSpeed,
            dmg, pierce: 999, life: dur + (w.id === 'cross' ? 1.2 : 1.4), r,
            color: def.color, knock: s.knock, hitSet: new Map(), ang: 0,
            home: dur * (w.id === 'cross' ? 0.5 : 0.55), evolved: w.evolved });
        }
        this.audio.sfx(w.id === 'cross' ? 'shoot' : 'slash');
      } else if (w.id === 'tracer') {
        const targets = this.distinctTargets(amount, 1000);
        for (let i = 0; i < amount; i++) {
          const t = targets[i];
          const a = t ? Math.atan2(t.y - p.y, t.x - p.x) : rand(0, TAU);
          this.projs.push({ kind: 'tracer', weapon: 'tracer', x: p.x, y: p.y - 10,
            vx: Math.cos(a) * s.speed * 1.35 * st.projSpeed, vy: Math.sin(a) * s.speed * 1.35 * st.projSpeed,
            dmg, pierce: 999, life: dur, r: Math.max(10, s.area * st.area),
            color: def.color, knock: s.knock, hitSet: new Map(), evolved: w.evolved });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'frost') {
        const freeze = (0.7 + 0.4 * s.dur) * st.duration * (w.evolved ? 1.25 : 1);
        const slow = 1.6 * st.duration;
        this.frostNova(dmg, area, freeze, slow, s.knock, def.color);
        // amount = novas sequenciais (raio um pouco menor a cada repetição)
        w.pending = w.pending || [];
        for (let i = 1; i < amount; i++)
          w.pending.push({ t: 0.28 * i, dmg, area: area * (1 - 0.08 * i), freeze, slow, knock: s.knock, color: def.color });
      } else if (w.id === 'poison') {
        const base = p.moving ? p.moveAng : (p.face > 0 ? 0 : Math.PI);
        const targets = this.distinctTargets(amount, 900);
        for (let i = 0; i < amount; i++) {
          const t = targets[i];
          const a = t && i % 2 === 0 ? Math.atan2(t.y - p.y, t.x - p.x) + rand(-0.12, 0.12)
            : base + (i - (amount - 1) / 2) * 0.22;
          this.projs.push({ kind: 'poison', weapon: 'poison', x: p.x, y: p.y - 14,
            vx: Math.cos(a) * s.speed * 1.35 * st.projSpeed, vy: Math.sin(a) * s.speed * 1.35 * st.projSpeed,
            dmg, pierce: s.pierce, life: dur + 0.5, r: Math.max(9, s.area * st.area),
            color: def.color, knock: s.knock, hitSet: new Set(), ang: a,
            poisonDps: dmg * (w.evolved ? 0.85 : 0.55),
            poisonDur: (w.evolved ? 4 : 3) * st.duration, evolved: w.evolved });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'meteor') {
        for (let i = 0; i < amount; i++) {
          const t = this.nearestEnemy(p.x + rand(-260, 260), p.y + rand(-260, 260), 900);
          const x = t ? t.x + rand(-50, 50) : p.x + rand(-380, 380);
          const y = t ? t.y + rand(-50, 50) : p.y + rand(-380, 380);
          const fall = clamp(0.62 / st.projSpeed, 0.35, 0.95);
          this.projs.push({ kind: 'meteor', weapon: 'meteor', x: x - 340, y: y - 520, tx: x, ty: y,
            t: 0, dur: fall, dmg, area, life: fall, r: 30 * Math.sqrt(st.area),
            color: def.color, knock: s.knock, evolved: w.evolved });
          this.fx.push({ kind: 'meteorMark', x, y, r: area, life: fall, maxLife: fall });
        }
        this.audio.sfx('shoot'); // som do lançamento
      } else if (w.id === 'caltrops') {
        for (let i = 0; i < amount; i++) {
          const back = p.moving ? p.moveAng + Math.PI : (p.face > 0 ? Math.PI : 0);
          const a = back + (i - (amount - 1) / 2) * 0.55;
          this.projs.push({ kind: 'caltrop', weapon: 'caltrops',
            x: p.x + Math.cos(a) * 34, y: p.y + Math.sin(a) * 34, vx: 0, vy: 0,
            dmg, pierce: 999, life: dur, r: Math.max(22, s.area * st.area),
            color: def.color, knock: s.knock, hitSet: new Map(), evolved: w.evolved,
            poisonDps: dmg * (w.evolved ? 0.9 : 0.5), poisonDur: 2.5 * st.duration });
        }
      } else if (w.id === 'bow') {
        // mira no inimigo de maior HP no alcance (sniper)
        let best = null;
        for (const e of this.enemies) if (!e.dead && dist2(p.x, p.y, e.x, e.y) < 1150 * 1150 && (!best || e.hp > best.hp)) best = e;
        for (let i = 0; i < amount; i++) {
          const a = (best ? Math.atan2(best.y - p.y, best.x - p.x) : (p.face > 0 ? 0 : Math.PI)) + (i - (amount - 1) / 2) * 0.09;
          this.projs.push({ kind: 'arrow', weapon: 'bow', x: p.x, y: p.y - 10,
            vx: Math.cos(a) * s.speed * 1.35 * st.projSpeed, vy: Math.sin(a) * s.speed * 1.35 * st.projSpeed,
            dmg, pierce: w.evolved ? 999 : s.pierce, life: dur + 0.4,
            r: Math.max(12, s.area * st.area), area: w.evolved ? 120 * st.area : 0,
            color: def.color, knock: s.knock, hitSet: new Set(), ang: a, evolved: w.evolved });
        }
        this.audio.sfx('shoot');
      } else if (w.id === 'totem') {
        for (let i = 0; i < amount; i++) {
          const a = i / Math.max(1, amount) * TAU + (w.angle || 0);
          this.projs.push({ kind: 'totem', weapon: 'totem',
            x: p.x + Math.cos(a) * 70, y: p.y + Math.sin(a) * 70, vx: 0, vy: 0,
            dmg, pierce: 999, life: dur, r: 26, range: s.area * st.area,
            projSpeed: s.speed * st.projSpeed, shootCd: 0.2, evolved: w.evolved,
            color: def.color, knock: s.knock, hitSet: new Map() });
        }
        w.angle = (w.angle || 0) + 1.1;
        this.audio.sfx('hit');
      } else if (w.id === 'aegis') {
        // escudos persistentes reposicionados no bloco orbital abaixo
        w.aegisOn = true;
      } else if (w.id === 'familiar') {
        this._familiarWeapon = w; // entidade persistente em updateFamiliars
      } else if (w.id === 'pentagram') {
        const chance = pentagramChance(w.lvl, st.amount, this.stats.luck, w.evolved);
        const ok = Math.random() < chance;
        const radius = s.area * Math.sqrt(st.area); // raio real do card
        this.fx.push({ kind: 'pentagram', x: p.x, y: p.y, r: radius, life: Math.max(0.7, dur), maxLife: Math.max(0.7, dur), ok });
        this.audio.sfx('evolve');
        if (ok) {
          this.shake(12);
          const pct = w.evolved ? 0.35 : 0.25;
          for (const e of [...this.enemies]) {
            if (dist2(p.x, p.y, e.x, e.y) < radius * radius) {
              // %maxHp: host calcula (guest manda só a fração)
              if (e.boss || e.elite) this.damageEnemy(e, 0, 0, 0, '#c77dff', 0, false, { pct });
              else this.damageEnemy(e, 99999, 0, 0, '#c77dff', 0, false);
            }
          }
        } else this.opts.onToast?.('🔮 O pentagrama falhou...');
      }
    }
    // livros orbitais: velocidade/área/duração/recarga dos stats.
    // Ativo por `dur`, pausa por cd*0.35; evolução não pausa e orbita maior.
    const bw = this.weapons.find(w => w.id === 'books');
    if (bw) {
      const s = weaponStats('books', bw.lvl, bw.evolved);
      if (bw.bookActive === undefined) { bw.bookActive = true; bw.bookT = s.dur * st.duration; }
      bw.bookT -= dt;
      if (bw.bookT <= 0) {
        bw.bookActive = bw.evolved ? true : !bw.bookActive;
        bw.bookT = bw.bookActive ? s.dur * st.duration
                                 : Math.max(0.6, s.cd * st.cooldown * 0.35);
      }
      const n = bw.bookActive ? Math.round(s.amount + st.amount) : 0;
      const R = s.area * st.area * 1.85; // evo: s.area x1.35 -> órbita maior
      bw.orbitR = R; bw.orbitN = n;
      if (n > 0) {
        bw.angle = (bw.angle || 0) + dt * s.speed * st.projSpeed * (bw.evolved ? 1.15 : 1);
        const bookR = BOOK_RADIUS * Math.sqrt(st.area);
        bw.bookR = bookR;
        for (let i = 0; i < n; i++) {
          const a = bw.angle + i / n * TAU;
          const bx = p.x + Math.cos(a) * R, by = p.y + Math.sin(a) * R * 0.82;
          this.forEachNear(bx, by, bookR, e => {
            if (!e.bookCd || this.time > e.bookCd) {
              e.bookCd = this.time + 0.38;
              this.damageEnemy(e, s.dmg * st.might, s.knock, a + Math.PI / 2, '#9fd8ff');
            }
          });
        }
      }
    }
    // v21 égide: escudos orbitais persistentes (projéteis sincronizados)
    const aw = this.weapons.find(w => w.id === 'aegis');
    if (aw && !this.dead) {
      const s = weaponStats('aegis', aw.lvl, aw.evolved);
      const n = Math.max(1, Math.round(s.amount + st.amount));
      const R = s.area * st.area * 1.35;
      aw.angle = (aw.angle || 0) + dt * s.speed * st.projSpeed;
      let shields = this.projs.filter(pr => pr.kind === 'aegis' && pr.weapon === 'aegis');
      while (shields.length < n) {
        const pr = { kind: 'aegis', weapon: 'aegis', x: p.x, y: p.y, vx: 0, vy: 0,
          dmg: 0, pierce: 999, life: 0.3, r: 30, color: '#90caf9', knock: s.knock,
          hitSet: new Map(), evolved: aw.evolved };
        this.projs.push(pr); shields.push(pr);
      }
      shields.forEach((pr, i) => {
        if (i >= n) { pr.life = 0; return; }
        const a = aw.angle + i / n * TAU;
        pr.x = p.x + Math.cos(a) * R; pr.y = p.y + Math.sin(a) * R * 0.85;
        pr.dmg = s.dmg * st.might; pr.knock = s.knock;
        pr.r = Math.max(24, 30 * Math.sqrt(st.area) * (aw.evolved ? 1.35 : 1));
        pr.life = 0.3; pr.evolved = aw.evolved;
      });
    }
  }

  updateProjectiles(dt) {
    this.trimCaps();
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
          this.fx.push({ kind: 'shockwave', x: pr.tx, y: pr.ty, r: pr.area, life: 0.5, maxLife: 0.5 });
          this.burst(pr.tx, pr.ty, '#ff9100', 34, 380, 0.6, 4.5);
          this.audio.sfx('explosion'); this.shake(6);
          this.forEachNear(pr.tx, pr.ty, pr.area, e =>
            this.damageEnemy(e, pr.dmg, pr.knock || 380, Math.atan2(e.y - pr.ty, e.x - pr.tx), '#ffb703'));
          this.damageProps(pr.tx, pr.ty, pr.area, pr.dmg);
          this.projs[i] = this.projs[this.projs.length - 1]; this.projs.pop();
        }
        continue;
      }
      if (pr.kind === 'holyBottle') {
        pr.t += dt;
        const k = Math.min(1, pr.t / pr.dur);
        const sx = pr.sx ?? p.x, sy = pr.sy ?? (p.y - 14); // origem travada
        pr.x = sx + (pr.tx - sx) * k;
        pr.y = sy + (pr.ty - sy) * k - Math.sin(k * Math.PI) * 90;
        if (k >= 1) {
          this.pools.push({ x: pr.tx, y: pr.ty, r: pr.area, dmg: pr.dmg, life: pr.poolDur,
            maxLife: pr.poolDur, tick: 0, evolved: pr.evolved, weapon: 'holy', knock: pr.knock });
          this.burst(pr.tx, pr.ty, '#7dd7ff', 14, 160, 0.4, 3);
          this.audio.sfx('hit');
          this.projs[i] = this.projs[this.projs.length - 1]; this.projs.pop();
        }
        continue;
      }
      if (pr.kind === 'axe' && pr.vy > 0 && pr.startY !== undefined && pr.y > pr.startY + 90) pr.life = Math.min(pr.life, 0);
      if (pr.kind === 'totem' && !pr.netGhost) {
        pr.shootCd = (pr.shootCd || 0) - dt;
        if (pr.shootCd <= 0) {
          const t = this.nearestEnemy(pr.x, pr.y, pr.range || 520);
          if (t) {
            pr.shootCd = pr.evolved ? 0.42 : 0.8;
            const a = Math.atan2(t.y - pr.y, t.x - pr.x);
            this.projs.push({ kind: 'arrow', weapon: 'totem', x: pr.x, y: pr.y - 18,
              vx: Math.cos(a) * (pr.projSpeed || 520), vy: Math.sin(a) * (pr.projSpeed || 520),
              dmg: pr.dmg, pierce: pr.evolved ? 2 : 1, life: 1.4, r: 13,
              color: '#d7ccc8', knock: pr.knock, hitSet: new Set(), ang: a, evolved: pr.evolved });
          } else pr.shootCd = 0.25;
        }
      }
      if (pr.grav) pr.vy += pr.grav * dt;
      if (pr.kind === 'cross' || pr.kind === 'scythe') {
        pr.home -= dt;
        if (pr.home <= 0) {
          // cruz evoluída persegue inimigo na volta; senão volta p/ você
          const prey = (pr.kind === 'cross' && pr.evolved) ? this.nearestEnemy(pr.x, pr.y, 780) : null;
          const tx = prey ? prey.x : p.x, ty = prey ? prey.y : p.y;
          const a = Math.atan2(ty - pr.y, tx - pr.x);
          const accel = prey ? 2100 : 1500;
          pr.vx += Math.cos(a) * accel * dt; pr.vy += Math.sin(a) * accel * dt;
          const sp = Math.hypot(pr.vx, pr.vy), max = prey ? 760 : 640;
          if (sp > max) { pr.vx *= max / sp; pr.vy *= max / sp; }
          if (!prey && dist2(p.x, p.y, pr.x, pr.y) < 52 * 52 && pr.life < 1) pr.life = 0;
        }
      }
      pr.x += pr.vx * dt; pr.y += pr.vy * dt;
      if (pr.ang !== undefined) pr.ang += dt * 11;
      if (pr.kind === 'fireball' && Math.random() < 0.7)
        this.particles.push({ x: pr.x, y: pr.y, vx: rand(-25, 25), vy: rand(-45, -5), life: 0.4, maxLife: 0.4, color: Math.random() < 0.5 ? '#ff8c42' : '#ffd166', size: rand(2, 5), grav: -60 });
      if (pr.life <= 0) { this.projs[i] = this.projs[this.projs.length - 1]; this.projs.pop(); continue; }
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
        const fx = {};
        if (pr.burnDps) { fx.burnDps = pr.burnDps; fx.burnDur = 2.5; }
        if (pr.poisonDur) fx.poisonDur = pr.poisonDur;
        if (pr.kind === 'caltrop') fx.slow = 0.9;
        this.damageEnemy(e, pr.dmg, pr.knock || 100, Math.atan2(pr.vy, pr.vx),
          pr.kind === 'poison' ? '#aeea00' : undefined, pr.poisonDps || 0, null, fx);
        if (pr.kind === 'tracer') {
          // ricochete de verdade: salta p/ inimigo próximo ainda não
          // acertado (cooldown por inimigo); sem alvo, inverte com desvio.
          const speed = Math.hypot(pr.vx, pr.vy) || 500;
          let best = null, bd = 720 * 720;
          for (const n of this.enemies) {
            if (n.dead || n === e) continue;
            if ((pr.hitSet.get(n.id) || 0) > this.time) continue;
            const d = dist2(pr.x, pr.y, n.x, n.y);
            if (d < bd) { bd = d; best = n; }
          }
          const a = best ? Math.atan2(best.y - pr.y, best.x - pr.x)
                         : Math.atan2(-pr.vy, -pr.vx) + rand(-0.7, 0.7);
          pr.vx = Math.cos(a) * speed; pr.vy = Math.sin(a) * speed;
          pr.bounces = (pr.bounces || 0) + 1;
        }
        if (pr.kind === 'arrow' && pr.evolved && pr.area) {
          this.burst(pr.x, pr.y, '#ffb74d', 14, 260, 0.4, 4);
          this.forEachNear(pr.x, pr.y, pr.area, n => {
            if (n !== e) this.damageEnemy(n, pr.dmg * 0.45, 160, Math.atan2(n.y - pr.y, n.x - pr.x), '#ffb74d');
          });
        }
        if (pr.kind === 'fireball') {
          this.burst(pr.x, pr.y, '#ff8c42', 18, 240, 0.45, 4);
          this.audio.sfx('explosion'); this.shake(3);
          this.forEachNear(pr.x, pr.y, pr.area, n => {
            if (n !== e) this.damageEnemy(n, pr.dmg * 0.6, 200, Math.atan2(n.y - pr.y, n.x - pr.x), '#ffb703', 0, null, fx);
          });
        }
        if (pr.pierce !== 999) {
          pr.pierce--;
          if (pr.pierce < 0) { pr.life = 0; consumed = true; }
        }
      });
      if (pr.life <= 0) { this.projs[i] = this.projs[this.projs.length - 1]; this.projs.pop(); }
    }
    // poças de água benta: queimam e deixam lento (transmitido no coop)
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const pool = this.pools[i];
      pool.life -= dt; pool.tick -= dt;
      if (pool.tick <= 0) {
        pool.tick = 0.4;
        this.forEachNear(pool.x, pool.y, pool.r, e => {
          this.damageEnemy(e, pool.dmg, pool.knock ?? 30, Math.atan2(e.y - pool.y, e.x - pool.x),
            '#7dd7ff', 0, null, { slow: 0.5 });
        });
      }
      if (pool.life <= 0) { this.pools[i] = this.pools[this.pools.length - 1]; this.pools.pop(); }
    }
  }

  updateFamiliars(dt) {
    if (this.dead || this.over) return;
    const w = this.weapons.find(x => x.id === 'familiar');
    this.familiars = this.familiars || [];
    if (!w) { this.familiars.length = 0; return; }
    const s = weaponStats('familiar', w.lvl, w.evolved);
    // v20: sem o +2 escondido — evoluída = amount+1 (4 morcegos no nv8)
    const want = Math.round(s.amount + this.stats.amount);
    while (this.familiars.length < want)
      this.familiars.push({ x: this.player.x, y: this.player.y - 60, vx: 0, vy: 0, biteCd: 0, phase: rand(0, TAU) });
    if (this.familiars.length > want) this.familiars.length = want;
    const dmg = s.dmg * this.stats.might;
    const speed = s.speed * 1.3 * this.stats.projSpeed; // passiva projSpeed vale
    const biteR = FAMILIAR_RADIUS * Math.sqrt(s.area / 60) * Math.sqrt(this.stats.area);
    const searchR = 900 * this.stats.duration; // passiva duration = alcance de caça
    const taken = new Set(); // alvos distintos por morcego
    for (const f of this.familiars) {
      f.biteCd -= dt; f.r = biteR;
      let t = null, bd = searchR * searchR;
      for (const e of this.enemies) {
        if (e.dead || taken.has(e.id)) continue;
        const d = dist2(f.x, f.y, e.x, e.y);
        if (d < bd) { bd = d; t = e; }
      }
      if (t) taken.add(t.id);
      const tx = t ? t.x : this.player.x + Math.cos(this.time * 2 + f.phase) * 130;
      const ty = t ? t.y - 20 : this.player.y - 90 + Math.sin(this.time * 3 + f.phase) * 30;
      const a = Math.atan2(ty - f.y, tx - f.x);
      f.vx += Math.cos(a) * 2600 * dt; f.vy += Math.sin(a) * 2600 * dt;
      const sp = Math.hypot(f.vx, f.vy);
      if (sp > speed) { f.vx *= speed / sp; f.vy *= speed / sp; }
      f.x += f.vx * dt; f.y += f.vy * dt;
      f.face = f.vx >= 0 ? 1 : -1;
      if (t && f.biteCd <= 0 && dist2(f.x, f.y, t.x, t.y) < (t.r + biteR) * (t.r + biteR)) {
        f.biteCd = Math.max(0.22, s.cd * this.stats.cooldown);
        this.damageEnemy(t, dmg, s.knock, a, '#b388ff');
        this.burst(t.x, t.y, '#7c4dff', 5, 150, 0.35, 2.5);
        if (this.time - (this._famSfxAt ?? -9) > 0.18) { // sfx com throttle
          this._famSfxAt = this.time; this.audio.sfx('hit');
        }
      }
    }
  }

  // ---------- dano ao jogador / morte ----------
  hurtPlayer(dmg) {
    const p = this.player;
    if (p.iframes > 0 || this.over || this.dead || this.levelUpOpen || this.paused || this.chestOpen) return;
    if (this.dashT > 0) return; // v17: i-frames da investida
    // v20: armadura tem componente percentual (escala no fim do jogo)
    const armorPct = clamp(this.stats.armor * 0.015, -0.1, 0.35);
    dmg = Math.max(1, (dmg - this.stats.armor) * (1 - armorPct));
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
      endless: this.endless, turbo: this.turbo, mode: this.mode.id, difficulty: this.difficulty.id, coop: this.net.mode !== 'solo',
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
        const rareAmount = d.id === 'amount'; // v20: projétil extra é raro
        pool.push({ type: 'passive', id: d.id, lvl: lvl + 1, isNew: lvl === 0,
          weight: rareAmount ? 3 : evoHint ? 11 : 8,
          rarity: (rareAmount || evoHint) ? 'rare' : 'common', evoHint });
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
    this.fx.push({ kind: 'shockwave', x: this.player.x, y: this.player.y, r: 420, life: 0.55, maxLife: 0.55 });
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
      if (this._chestQueued > 0) { this._chestQueued--; this.openChest(this._chestBoss, this._chestTier || 'premium'); }
      else if (!this.chestOpen) { this.paused = false; this._last = performance.now(); } }
  }

  // ---------- baú / evolução ----------
  openChest(isBoss, tier = 'premium') {
    if (tier === 'common' && !isBoss) { this.openCommonChest(); return; }
    if (this.levelUpOpen) { this._chestQueued = (this._chestQueued || 0) + 1; this._chestBoss = this._chestBoss || isBoss; this._chestTier = 'premium'; return; }
    this.paused = true; this.chestOpen = true;
    this.audio.sfx('chest');
    const roll = Math.random() * this.stats.luck;
    const count = isBoss ? (roll > 0.8 ? 5 : 3) : (roll > 0.96 ? 3 : 1); // v21 premium raro e enxuto
    const rewards = [];
    // evolução tem prioridade (só premium; modo Sem Evolução nunca)
    while (!this.noEvolution && rewards.length < count) {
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
  openCommonChest() {
    this.audio.sfx('chest');
    const roll = Math.random();
    if (roll < 0.4) { const v = Math.round(rand(12, 35) * this.stats.greed); this.gold += v; this.opts.onToast?.(`🧰 Baú comum: +${v} de ouro`); }
    else if (roll < 0.65) { this.healPlayer(25); this.opts.onToast?.('🧰 Baú comum: +25 de vida'); }
    else if (roll < 0.85) { this.gainXp(18 + this.level * 2); this.opts.onToast?.('🧰 Baú comum: gema de XP'); }
    else { this.rerolls = (this.rerolls || 0) + 1; this.opts.onToast?.('🧰 Baú comum: +1 rerolar'); }
    this.burst(this.player.x, this.player.y - 20, '#d7ccc8', 12, 180, 0.45, 3);
  }
  closeChest() { if (!this.chestOpen) return; this.chestOpen = false;
    if (!this.levelUpOpen) { this.paused = false; this._last = performance.now(); }
    if (this.pendingLevels > 0 && !this.dead) this.openLevelUp();
    else if (this._chestQueued > 0) { this._chestQueued--; this.openChest(this._chestBoss, this._chestTier || 'premium'); } }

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
      // queimadura (bola de fogo evoluída)
      if (e.burnT > 0) {
        e.burnT -= dt; e.hp -= (e.burnDps || 0) * dt;
        if (Math.random() < dt * 6) this.dmgNumber(e.x, e.y, (e.burnDps || 0) * 0.5, false, '#ff8c42');
        if (e.hp <= 0) { this.killEnemy(e); continue; }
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
      if (e.type === 'snake') a += Math.sin(this.time * 7 * e.wob + e.phase) * 0.95; // zigue-zague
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
      else if (e.type === 'eye') {
        if (bd < 560 * 560) sp *= -0.45; else if (bd < 820 * 820) sp = 0;
        e.shootCd -= dt;
        if (e.shootCd <= 0 && bd < 900 * 900 && this.freezeT <= 0) {
          e.shootCd = rand(2.6, 3.6);
          const sa = Math.atan2(tgt.y - e.y, tgt.x - e.x);
          this.eprojs.push({ x: e.x, y: e.y - 26, vx: Math.cos(sa) * 300, vy: Math.sin(sa) * 300, dmg: e.dmg * 0.95, life: 3.4, r: 22 });
        }
      } else if (e.type === 'tengu' || e.type === 'samurai') {
        e.lungeCd -= dt;
        const range = e.type === 'tengu' ? 620 : 520;
        if (e.lungeCd <= 0 && bd < range * range && bd > 140 * 140) { e.lungeCd = rand(2.8, 4); e.lungeT = e.type === 'tengu' ? 0.5 : 0.34; }
        if (e.lungeT > 0) { e.lungeT -= dt; sp *= e.type === 'tengu' ? 2.7 : 3.4; }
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
          if (this.stats.thorns > 0 && !e.dead) this.damageEnemy(e, this.stats.thorns, 160, Math.atan2(e.y - this.player.y, e.x - this.player.x), '#aeea00');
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
    // projéteis inimigos: guest extrapola com a velocidade do snapshot
    if (this.net.mode === 'guest') {
      for (const ep of this.eprojs) { ep.x += (ep.vx || 0) * dt; ep.y += (ep.vy || 0) * dt; }
    }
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
    this.net.coop?.send('evt', { grant: pk.kind, boss: !!pk.boss, tier: pk.tier || 'premium' });
  }

  collectPickup(pk) {
    if (this.dead || this.over) return;
    const p = this.player;
    if (pk.kind === 'chicken') { this.healPlayer(30); this.opts.onToast?.('🍗 Frango do chão! +30 de vida'); this.audio.sfx('pickup'); }
    else if (pk.kind === 'gold') { const v = Math.round(rand(6, 18) * this.stats.greed); this.gold += v; this.dmgNumber(p.x, p.y - 24, v, false, '#ffd94d'); this.audio.sfx('coin'); }
    else if (pk.kind === 'magnet') { for (const g of this.gems) g.magnet = true; this.opts.onToast?.('🧲 Ímã! Todas as gemas vêm até você!'); this.audio.sfx('evolve'); }
    else if (pk.kind === 'bomb') {
      this.opts.onToast?.('💣 BOOM!'); this.audio.sfx('explosion'); this.shake(13);
      this.fx.push({ kind: 'shockwave', x: p.x, y: p.y, r: 1120, life: 0.55, maxLife: 0.55 });
      for (const e of [...this.enemies]) if (dist2(p.x, p.y, e.x, e.y) < 1120 * 1120 && !e.boss) this.damageEnemy(e, e.elite ? e.maxHp * 0.4 : 99999, 500, Math.atan2(e.y - p.y, e.x - p.x), '#ffb703');
    }
    else if (pk.kind === 'chest') this.openChest(pk.boss, pk.tier || 'premium');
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
    for (const pr of this.remoteProjs) { // movem entre snapshots (12/15 Hz)
      pr.x += (pr.vx || 0) * dt; pr.y += (pr.vy || 0) * dt;
      if (pr.ang !== undefined) pr.ang += dt * 11;
    }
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
    this.dashT = 0.18; this.dashCd = 2.2 * Math.max(0.3, 1 + (this.stats.dashCd || 0));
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
    this.pickups.push({ id: this.pickupSeq++, kind: 'chest', tier: chestTierFor('contract'), x: this.player.x + rand(-120, 120), y: this.player.y + rand(-120, 120), phase: 0, boss: false });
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
      this.fx.push({ kind: 'shockwave', x: pr.x, y: pr.y, r: 210, life: 0.4, maxLife: 0.4 });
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
        this.audio.sfx('thunder'); // v21: Lua só no HUD compacto, sem toast duplicado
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
            this.pickups.push({ id: this.pickupSeq++, kind: 'chest', tier: chestTierFor('circle'), x: poi.x, y: poi.y, phase: 0, boss: false });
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
        if (cur) { cur.dmg += d.dmg; cur.ps = Math.max(cur.ps, d.ps); cur.crit = cur.crit || d.crit;
          cur.pct = Math.max(cur.pct || 0, d.pct || 0); cur.bn = Math.max(cur.bn || 0, d.bn || 0);
          cur.bd = Math.max(cur.bd || 0, d.bd || 0); cur.frz = Math.max(cur.frz || 0, d.frz || 0);
          cur.slw = Math.max(cur.slw || 0, d.slw || 0); cur.pd = Math.max(cur.pd || 0, d.pd || 0); }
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
        seq: this._stateSeq,
        x: Math.round(p.x), y: Math.round(p.y), hp: Math.round(p.hp),
        mv: p.moving ? 1 : 0, wp: +(p.walkPhase || 0).toFixed(2),
        face: p.face, lvl: this.level, dead: this.dead ? 1 : 0, deaths: this.deaths, kills: this.kills, gold: this.gold, paused: this.paused ? 1 : 0, maxHp: p.maxHp,
        garlicR: (gw && !this.dead) ? Math.round(gw.auraR || weaponStats('garlic', gw.lvl, gw.evolved).area * this.stats.area * 1.85) : 0,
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
        coop.send('proj', { seq: (this._projSeq = (this._projSeq || 0) + 1), p: this.projs.slice(0, 64).map(pr => [kindIdx(PROJ_KINDS, pr.kind), Math.round(pr.x), Math.round(pr.y), Math.round((pr.vx || 0) / 5), Math.round((pr.vy || 0) / 5), +(pr.ang || 0).toFixed(2), Math.round(pr.r || 16)]),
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
        // distância pré-computada 1x por entidade (não 4x por comparação)
        const nearDist = e => Math.min(dist2(e.x, e.y, gx, gy), dist2(e.x, e.y, p.x, p.y));
        const sortedNear = (arr, limit, prio = () => 0) => arr
          .map(e => [prio(e), nearDist(e), e])
          .sort((a, b) => (b[0] - a[0]) || (a[1] - b[1]))
          .slice(0, limit).map(row => row[2]);
        const list = sortedNear(this.enemies, 240, e => e.boss ? 2 : e.elite ? 1 : 0).map(e => {
          const vx = e._pvx === undefined || Math.abs(e.x - e._pvx) > 200 ? 0 : Math.round(clamp((e.x - e._pvx) * 12, -900, 900) / 5);
          const vy = e._pvy === undefined || Math.abs(e.y - e._pvy) > 200 ? 0 : Math.round(clamp((e.y - e._pvy) * 12, -900, 900) / 5);
          e._pvx = e.x; e._pvy = e.y;
          const flags = (e.elite ? 1 : e.boss ? 2 : 0) | (e.flash > 0 ? 4 : 0) |
            (e.poisonT > 0 ? 8 : 0) | ((e.frozen > 0 || this.freezeT > 0) ? 16 : 0) | (e.mini ? 32 : 0) | (e.ancestral ? 64 : 0);
          return [e.id, EIDX[e.type], Math.round(e.x), Math.round(e.y),
            Math.round(100 * e.hp / e.maxHp), flags, vx, vy,
            e.affix ? AFFIX_IDX[e.affix] + 1 : 0];
        });
        coop.send('snap', {
          seq: (this._snapSeq = (this._snapSeq || 0) + 1),
          t: Math.round(this.time * 10) / 10, kills: this.kills, freeze: this.freezeT > 0 ? 1 : 0,
          e: list,
          g: sortedNear(this.gems, 140).map(g => [Math.round(g.x), Math.round(g.y), g.val]),
          pk: sortedNear(this.pickups, 40, pk => pk.kind === 'chest' ? 1 : 0).map(pk => [pk.id, pk.kind, Math.round(pk.x), Math.round(pk.y), pk.boss ? 1 : 0, pk.tier === 'common' ? 1 : 0]),
          pools: sortedNear(this.pools, 16).map(pl => [Math.round(pl.x), Math.round(pl.y), Math.round(pl.r)]),
          p: sortedNear(this.projs, 64).map(pr => [kindIdx(PROJ_KINDS, pr.kind), Math.round(pr.x), Math.round(pr.y), Math.round((pr.vx || 0) / 5), Math.round((pr.vy || 0) / 5), +(pr.ang || 0).toFixed(2), Math.round(pr.r || 16)]),
          ep: sortedNear(this.eprojs, 40).map(ep => [Math.round(ep.x), Math.round(ep.y), Math.round(ep.r || 20), Math.round((ep.vx || 0) / 5), Math.round((ep.vy || 0) / 5)]),
          moon: this.moon.idx,
          contract: this.contract ? [this.contract.kind, this.contract.label, Math.round(this.contract.progress || 0), this.contract.goal, Math.ceil(this.contract.left)] : null,
          props: sortedNear(this.props, 20).map(pr => [pr.id, pr.kind === 'barrel' ? 1 : 0, Math.round(pr.x), Math.round(pr.y)]),
          merchant: this.merchant ? [Math.round(this.merchant.x), Math.round(this.merchant.y), this.merchant.face] : null,
          poi: this.poi ? [this.poi.kind === 'circle' ? 1 : 0, Math.round(this.poi.x), Math.round(this.poi.y), Math.round(this.poi.progress * 10) / 10, this.poi.need] : null,
          fx: sortedNear(this.fx, 16).map(f => [kindIdx(FX_KINDS, f.kind), Math.round(f.x), Math.round(f.y), f.dir || 1, Math.round(f.r || 0)]),
        });
      }
    }
  }

  onNetMessage(name, data) {
    if (!data || typeof data !== 'object') return;
    // v20: descarta snap/state/proj fora de ordem (seq monotônico)
    if ((name === 'snap' || name === 'state' || name === 'proj') && Number.isFinite(data.seq)) {
      const key = '_lastSeq_' + name;
      if (data.seq <= (this[key] || 0)) return;
      this[key] = data.seq;
    }
    if (name === 'state') {
      if (!Number.isFinite(data.x) || !Number.isFinite(data.y)) return;
      data = { ...data, x: clamp(data.x, -2e6, 2e6), y: clamp(data.y, -2e6, 2e6),
        hp: clamp(+data.hp || 0, 0, 99999), maxHp: clamp(+data.maxHp || 100, 1, 99999),
        lvl: clamp(+data.lvl || 1, 1, 999), kills: clamp(+data.kills || 0, 0, 1e9),
        gold: clamp(+data.gold || 0, 0, 1e9), garlicR: clamp(+data.garlicR || 0, 0, 2000) };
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
      this.remoteProjs = arr.filter(a => Array.isArray(a) && Number.isFinite(+a[1]) && Number.isFinite(+a[2]))
        .map(([kind, x, y, vx, vy, ang, r]) =>
        ({ kind: PROJ_KINDS[kind] || 'missile', x: clamp(+x, -2e6, 2e6), y: clamp(+y, -2e6, 2e6),
           vx: clamp((+vx || 0) * 5, -3000, 3000), vy: clamp((+vy || 0) * 5, -3000, 3000),
           ang: +ang || 0, r: clamp(+r || 16, 4, 160), color: '#b388ff' }));
      this.remotePools = (Array.isArray(data.pools) ? data.pools.slice(0, 24) : [])
        .map(([x, y, r]) => ({ x: +x || 0, y: +y || 0, r: +r || 60 }));
      this.remoteFx = (Array.isArray(data.fx) ? data.fx.slice(0, 16) : [])
        .map(([kind, x, y, dir, r]) => ({ kind: FX_KINDS[kind] || 'slash', x: +x || 0, y: +y || 0, dir: dir || 1, r: +r || 0, life: 0.3, maxLife: 0.3 }));
    }
    else if (name === 'dmg' && this.net.mode === 'host' && !(this.remote && this.remote.dead) && !this.paused) {
      const batch = Array.isArray(data.batch) ? data.batch.slice(0, 200) : [data];
      // rate limit: no máximo 180 batches/s (guest manda 1/frame)
      const nowMs = performance.now();
      this._dmgBatchTimes = (this._dmgBatchTimes || []).filter(t => nowMs - t < 1000);
      if (this._dmgBatchTimes.length >= 180) return;
      this._dmgBatchTimes.push(nowMs);
      const byId = new Map(this.enemies.map(en => [en.id, en])); // id -> inimigo
      for (const d of batch) {
        if (!d || !Number.isFinite(d.id) || !Number.isFinite(d.dmg)) continue;
        const e = byId.get(d.id);
        if (e && this.remote && dist2(e.x, e.y, this.remote.x, this.remote.y) < 1800 * 1800)
          this.damageEnemy(e, clamp(d.dmg, 0, 99999), clamp(+d.knock || 60, 0, 600),
            Number.isFinite(d.ang) ? d.ang : 0, undefined, clamp(+d.ps || 0, 0, 9999), !!d.crit,
            { pct: clamp(+d.pct || 0, 0, 0.5), burnDps: clamp(+d.bn || 0, 0, 9999),
              burnDur: clamp(+d.bd || 0, 0, 10), freeze: clamp(+d.frz || 0, 0, 5),
              slow: clamp(+d.slw || 0, 0, 5), poisonDur: clamp(+d.pd || 0, 0, 10) });
      }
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
        let [id, ti, x, y, hpPct, flags, vx5, vy5, affixIdx] = row;
        if (!Number.isFinite(id) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
        x = clamp(x, -2e6, 2e6); y = clamp(y, -2e6, 2e6);
        hpPct = clamp(+hpPct || 0, 0, 100); flags = +flags || 0;
        const flag = flags & 3, flash = flags & 4, poison = flags & 8,
              frozen = flags & 16, mini = flags & 32, ancestral = flags & 64;
        const vx = (+vx5 || 0) * 5, vy = (+vy5 || 0) * 5;
        let e = byId.get(id);
        if (!e) {
          const type = ENEMIES[ti]?.id || 'bat', d = EDEF[type];
          this.seenEnemies.add(type); if (flag === 1) this._snapElites = (this._snapElites || 0);
          e = { id, type, x, y, tx: x, ty: y, vx: 0, vy: 0, hp: hpPct, maxHp: 100,
            speed: d.speed * 1.24, dmg: d.dmg, xp: d.xp, wob: 1,
            r: d.radius * 1.45 * (flag === 1 ? 1.9 : flag === 2 ? 2.6 : mini ? 0.62 : ancestral ? 1.45 : 1), ancestral: !!ancestral,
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
        .filter(row => Array.isArray(row) && Number.isFinite(+row[2]) && Number.isFinite(+row[3]))
        .map(([id, kind, x, y, boss, tier]) => {
          const old = prevPk.get(id);
          if (old) { old.x = clamp(+x, -2e6, 2e6); old.y = clamp(+y, -2e6, 2e6);
            old.kind = String(kind).slice(0, 16); old.boss = !!boss; old.tier = tier ? 'common' : 'premium'; return old; }
          return { id, kind: String(kind).slice(0, 16), x: +x || 0, y: +y || 0, boss: !!boss, tier: tier ? 'common' : 'premium', phase: id % 6.28 };
        });
      this.remotePools = (Array.isArray(data.pools) ? data.pools.slice(0, 24) : [])
        .map(([x, y, r]) => ({ x: +x || 0, y: +y || 0, r: +r || 60 }));
      this.remoteProjs = (Array.isArray(data.p) ? data.p.slice(0, 64) : [])
        .filter(row => Array.isArray(row) && Number.isFinite(+row[1]) && Number.isFinite(+row[2]))
        .map(([kind, x, y, vx, vy, ang, r]) => ({ kind: PROJ_KINDS[kind] || 'missile',
          x: clamp(+x, -2e6, 2e6), y: clamp(+y, -2e6, 2e6),
          vx: clamp((+vx || 0) * 5, -3000, 3000), vy: clamp((+vy || 0) * 5, -3000, 3000),
          ang: +ang || 0, r: clamp(+r || 16, 4, 160), color: '#b388ff' }));
      this.eprojs = (Array.isArray(data.ep) ? data.ep.slice(0, 60) : [])
        .filter(row => Array.isArray(row) && Number.isFinite(+row[0]) && Number.isFinite(+row[1]))
        .map(([x, y, r, vx, vy]) => ({ x: clamp(+x, -2e6, 2e6), y: clamp(+y, -2e6, 2e6),
          vx: clamp((+vx || 0) * 5, -2000, 2000), vy: clamp((+vy || 0) * 5, -2000, 2000),
          dmg: 0, life: 1, r: clamp(+r || 20, 4, 120) }));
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
        .filter(row => Array.isArray(row) && Number.isFinite(+row[2]) && Number.isFinite(+row[3]))
        .map(([id, kind, x, y]) => {
          const old = prevProps.get(id);
          if (old) { old.x = clamp(+x, -2e6, 2e6); old.y = clamp(+y, -2e6, 2e6);
            old.kind = kind ? 'barrel' : 'vase'; return old; }
          return { id, kind: kind ? 'barrel' : 'vase', x: +x || 0, y: +y || 0, hp: 99, r: 30, flash: 0 };
        });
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
      this.collectPickup({ kind: String(data.grant).slice(0, 16), boss: !!data.boss, tier: data.tier === 'common' ? 'common' : 'premium', x: this.player.x, y: this.player.y, phase: 0 });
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
      const s = weaponStats('garlic', gw.lvl, gw.evolved), R = gw.auraR || s.area * this.stats.area * 1.85;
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
        if (drawSprite(ctx, 'proj_book', 0, 0, hitboxDrawHeight(bw.bookR || BOOK_RADIUS))) { ctx.restore(); continue; }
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
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(4,2,12,0.65)'); // v20: vinheta mais leve
      this._vg = vg;
      const mg = ctx.createRadialGradient(this.W * 0.82, this.H * 0.1, 10, this.W * 0.82, this.H * 0.1, 340);
      mg.addColorStop(0, 'rgba(220,225,255,0.14)'); mg.addColorStop(1, 'rgba(220,225,255,0)');
      this._mg = mg;
    }
    ctx.fillStyle = this._vg; ctx.fillRect(0, 0, this.W, this.H);
    ctx.fillStyle = this._mg; ctx.fillRect(0, 0, this.W, this.H);
    if (this.freezeT > 0) { ctx.fillStyle = 'rgba(140,210,255,0.13)'; ctx.fillRect(0, 0, this.W, this.H); }
    // v17: clima da Lua + HP baixo pulsante
    const moonK = (this.settings.moonIntensity ?? 100) / 100; // settings v20
    if (this.moon.id === 'sangue') { ctx.fillStyle = `rgba(160,10,30,${0.13 * moonK})`; ctx.fillRect(0, 0, this.W, this.H); }
    if (this.moon.dark) {
      const dg = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.22, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.62);
      dg.addColorStop(0, 'rgba(0,0,10,0)'); dg.addColorStop(1, `rgba(0,0,10,${this.moon.dark * moonK})`);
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
    const flap = Math.floor(this.time * 10 + f.phase) % 2 ? '_2' : ''; // bater de asas
    if (!drawSprite(ctx, 'proj_familiar' + flap, f.x, f.y + bob, hitboxDrawHeight(f.r || FAMILIAR_RADIUS), f.face < 0)
        && !drawSprite(ctx, 'proj_familiar', f.x, f.y + bob, hitboxDrawHeight(f.r || FAMILIAR_RADIUS), f.face < 0)) {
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
    const pkName = pk.kind === 'chest' && pk.tier === 'common' ? 'pickup_chest_small' : { chicken: 'pickup_chicken', magnet: 'pickup_magnet', bomb: 'pickup_bomb', gold: 'pickup_coin', chest: 'pickup_chest', rosary: 'pickup_rosary', clock: 'pickup_clock', vacuum: 'pickup_vacuum', bag: 'pickup_bag' }[pk.kind];
    if (pkName && sprite(pkName)) {
      ctx.save();
      ctx.shadowColor = pk.kind === 'chest' ? '#ffd94d' : 'rgba(255,255,255,0.55)';
      ctx.shadowBlur = 0;
      drawSprite(ctx, pkName, pk.x, pk.y + bob, pk.kind === 'chest' ? (pk.tier === 'common' ? 54 : 76) : 56);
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
    if (e.elite || e.boss || e.ancestral) {
      ctx.shadowBlur = 0;
      ctx.strokeStyle = e.boss ? 'rgba(255,51,85,0.7)' : e.elite ? 'rgba(255,217,77,0.7)' : 'rgba(207,216,220,0.85)';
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
        if (wImg) { ctx.globalAlpha = clamp(e.flash / 0.12, 0, 1) * 0.85; ctx.drawImage(wImg, -ew / 2, -eh / 2, ew, eh); } // fade do flash
      } else if (e.poisonT > 0 || e.frozen > 0) {
        ctx.globalAlpha = 0.4;
        ctx.fillStyle = e.frozen > 0 ? '#81d4fa' : '#76ff03';
        ctx.beginPath(); ctx.ellipse(0, 0, ew * 0.42, eh * 0.42, 0, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
      if ((e.elite || e.boss || e.ancestral) && e.hp < e.maxHp) {
        const w = e.r * 2, frac = clamp(e.hp / e.maxHp, 0, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(e.x - w / 2, e.y - e.r - 18, w, 9);
        ctx.fillStyle = e.boss ? '#ff3355' : e.elite ? '#ffd94d' : '#cfd8dc'; ctx.fillRect(e.x - w / 2 + 1, e.y - e.r - 17, (w - 2) * frac, 7);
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
    if ((e.elite || e.boss || e.ancestral) && e.hp < e.maxHp) {
      const w = e.r * 2.1, frac = clamp(e.hp / e.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(e.x - w / 2, e.y - e.r - 22, w, 6);
      ctx.fillStyle = e.boss ? '#ff3355' : e.elite ? '#ffd94d' : '#cfd8dc'; ctx.fillRect(e.x - w / 2 + 1, e.y - e.r - 21, (w - 2) * frac, 4);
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
      drawSprite(ctx, 'proj_familiar' + (Math.floor(this.time * 10) % 2 ? '_2' : ''), fx2 - rx, fy2 - ry, hitboxDrawHeight(FAMILIAR_RADIUS));
    if (r.charId && sprite('player_' + r.charId)) {
      const moving = r.mv || Math.hypot(r.rvx || 0, r.rvy || 0) > 30;
      const bob = moving ? Math.abs(Math.sin(r.wp || this.time * 8)) * 4 : Math.sin(this.time * 2.4) * 2;
      const frame = moving && Math.floor((r.wp || this.time * 8) / Math.PI) % 2 ? '_2' : '';
      if (!drawSprite(ctx, 'player_' + r.charId + frame, 0, -bob, playerDrawHeight(), (r.face || 1) < 0))
        drawSprite(ctx, 'player_' + r.charId, 0, -bob, playerDrawHeight(), (r.face || 1) < 0);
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
    const projSprite = { knife: 'proj_knife', axe: 'proj_axe', cross: 'proj_cross', missile: 'proj_missile', fireball: 'proj_fireball', holyBottle: 'proj_holy', tracer: 'proj_tracer', scythe: 'proj_scythe', poison: 'proj_poison', meteor: 'proj_meteor', arrow: 'proj_arrow', caltrop: 'proj_caltrop', totem: 'proj_totem', aegis: 'proj_aegis' }[pr.kind];
    if (projSprite && sprite(projSprite)) {
      ctx.save(); ctx.translate(pr.x, pr.y);
      const spin = ['axe', 'cross', 'holyBottle', 'scythe', 'aegis'].includes(pr.kind);
      if (pr.kind === 'totem' || pr.kind === 'caltrop') { drawSprite(ctx, projSprite, 0, 0, projectileDrawHeight(pr)); ctx.restore(); return; }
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
    } else if (pr.kind === 'scythe') {
      ctx.rotate(pr.ang || this.time * 9);
      ctx.strokeStyle = '#cfd8dc'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, pr.r * 0.8, -0.4, 2.2); ctx.stroke();
      ctx.strokeStyle = '#5d3b24'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(-pr.r * 0.7, pr.r * 0.7); ctx.lineTo(pr.r * 0.5, -pr.r * 0.5); ctx.stroke();
    } else if (pr.kind === 'poison') {
      ctx.rotate(pr.ang || 0);
      ctx.fillStyle = '#76ff03';
      ctx.beginPath(); ctx.moveTo(pr.r, 0); ctx.lineTo(-pr.r * 0.6, -pr.r * 0.35); ctx.lineTo(-pr.r * 0.6, pr.r * 0.35); ctx.closePath(); ctx.fill();
    } else if (pr.kind === 'meteor') {
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, pr.r);
      g.addColorStop(0, '#fff7d6'); g.addColorStop(0.5, '#ff9100'); g.addColorStop(1, 'rgba(255,60,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, pr.r, 0, TAU); ctx.fill();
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
      if (!f.pts) f.pts = this.boltFx(f.x, f.y).pts; // gera 1x (remoto), sem jitter/frame
      ctx.beginPath();
      f.pts.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
      ctx.stroke();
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
      ctx.beginPath(); ctx.arc(0, 0, f.r, 0, TAU); ctx.stroke(); // círculo = raio real
      ctx.fillStyle = 'rgba(255,145,0,0.16)';
      ctx.beginPath(); ctx.arc(0, 0, f.r, 0, TAU); ctx.fill();
    } else if (f.kind === 'shockwave') {
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = '#ffb703'; ctx.lineWidth = 7 * (1 - k) + 1;
      ctx.shadowColor = '#ff8c42'; ctx.shadowBlur = 0;
      const finalR = f.r || 1040; // raio final por evento
      const rr = 40 + (finalR - 40) * (1 - Math.pow(1 - k, 2));
      ctx.beginPath(); ctx.arc(f.x, f.y, rr, 0, TAU); ctx.stroke();
      ctx.fillStyle = `rgba(255,183,3,${0.13 * (1 - k)})`;
      ctx.beginPath(); ctx.arc(f.x, f.y, rr, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
}
