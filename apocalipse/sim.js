/* Simulação apocalipse zumbi + dois cérebros NEAT (saudáveis/zumbis).
   Itens do catálogo items.js (1323) com stats reais funcionando.
   Node: const {createSim}=require('./sim.js')
   Browser clássico: <script src="neat.js"><script src="items.js"><script src="sim.js">
     -> window.Sim.createSim (IIFE, sem colisão de nomes)
   Render: sim.step(dt), sim.agents, sim.items, sim.obstacles, sim.barricades,
           sim.traps, sim.events, sim.stats, sim.width/height */
(() => {
'use strict';
const NEAT = (typeof module !== 'undefined' && module.exports) ? require('./neat.js') : window.NEAT;
const CATALOG = (typeof module !== 'undefined' && module.exports) ? require('./items.js') : window.ApocalipseItems;
const { Population, mulberry32, clamp } = NEAT;

/* Sensores crus normalizados (27): direção (dx,dy)/dist + proximidade 100/(100+dist).
   Itens agrupados: comida=food+drink, arma=firearm+melee, útil=restante. */
const SENSOR_NAMES = [
  'bias',
  'zombieDx', 'zombieDy', 'zombieNear',
  'healthyDx', 'healthyDy', 'healthyNear',
  'foodDx', 'foodDy', 'foodNear',
  'weaponDx', 'weaponDy', 'weaponNear',
  'usefulDx', 'usefulDy', 'usefulNear',
  'wallN', 'wallS', 'wallW', 'wallE',
  'hunger', 'thirst', 'health', 'hasWeapon', 'ammo', 'speed', 'noise',
  'doorDx', 'doorDy', 'doorNear', 'energy', 'infection', 'night', 'indoors',
];
const OUTPUT_NAMES = ['moveX', 'moveY', 'pickupUse', 'attackShoot', 'dropRun'];
// dropRun: >0.3 correr, <-0.6 largar arma. pickupUse/attackShoot: >0.25 age.

/* Pesos de sorteio por categoria no chão (centenas de itens, catálogo inteiro) */
const CATEGORY_WEIGHTS = {
  food: 16, drink: 9, firearm: 7, melee: 7, ammo: 10, medicine: 8, tool: 6,
  clothing: 6, explosive: 3, electronic: 4, container: 4, survival: 6, material: 5,
};
const groupOf = cat =>
  (cat === 'food' || cat === 'drink') ? 0 :
  (cat === 'firearm' || cat === 'melee') ? 1 : 2;

function createSim(config = {}) {
  const cfg = Object.assign({
    width: 1280, height: 960, seed: 42,
    healthyCount: 20, zombieCount: 22,
    episodeTime: 0, episodesPerGen: 1, learnRate: 1,
    itemCount: 230,
    autoEvolve: true,
  }, config);
  // aliases que o render passa
  if (config.healthyCount == null && config.healthy != null) cfg.healthyCount = config.healthy;
  if (config.zombieCount == null && config.zombies != null) cfg.zombieCount = config.zombies;

  const sim = {
    width: cfg.width, height: cfg.height, config: cfg, dt: 1 / 60,
    time: 0, episode: 1, episodeClock: 0,
    agents: [], items: [], events: [], noises: [], barricades: [], traps: [],
    obstacles: [], buildings: [], roads: [], trees: [], cars: [],
    dayLength: 240, // 4 min por ciclo dia/noite
    healthyPop: new Population({ size: cfg.healthyCount, nIn: SENSOR_NAMES.length, nOut: OUTPUT_NAMES.length, seed: cfg.seed * 2 + 1, name: 'healthy', addConnRate: Math.min(0.25, 0.06 * (cfg.learnRate||1)), addNodeRate: Math.min(0.15, 0.03 * (cfg.learnRate||1)) }),
    zombiePop: new Population({ size: cfg.zombieCount, nIn: SENSOR_NAMES.length, nOut: OUTPUT_NAMES.length, seed: cfg.seed * 2 + 2, name: 'zombie', addConnRate: Math.min(0.25, 0.06 * (cfg.learnRate||1)), addNodeRate: Math.min(0.15, 0.03 * (cfg.learnRate||1)) }),
    stats: { generation: 1, healthyGeneration: 1, zombieGeneration: 1, history: [], historyH: [], historyZ: [], last: null, killsH: 0, killsZ: 0, deathsH: 0, deathsZ: 0, replacementsH: 0, replacementsZ: 0 },
  };
  const rng = mulberry32(cfg.seed);
  let itemSeq = 0, agentSeq = 0;

  /* ---------- cidade: quarteirões, prédios com paredes/portas/interior ---------- */
  const BUILDING_TYPES = {
    mercado:    { name: 'MERCADO',    floor: '#4a4234', loot: { food: 42, drink: 30, container: 6, survival: 8, medicine: 5, tool: 4, clothing: 5 } },
    hospital:   { name: 'HOSPITAL',   floor: '#44504e', loot: { medicine: 55, food: 8, drink: 10, survival: 10, electronic: 8, clothing: 9 } },
    farmacia:   { name: 'FARMÁCIA',   floor: '#3e4a44', loot: { medicine: 60, drink: 12, food: 10, survival: 10, electronic: 8 } },
    delegacia:  { name: 'DELEGACIA',  floor: '#3c4250', loot: { firearm: 30, ammo: 34, melee: 10, clothing: 12, explosive: 6, electronic: 8 } },
    base:       { name: 'BASE MILITAR', floor: '#42483a', loot: { firearm: 26, ammo: 30, explosive: 14, clothing: 12, medicine: 8, survival: 10 } },
    ferramentas:{ name: 'LOJA DE FERRAMENTAS', floor: '#4a3e32', loot: { tool: 42, material: 26, melee: 14, electronic: 10, survival: 8 } },
    posto:      { name: 'POSTO',      floor: '#47443a', loot: { drink: 26, food: 22, tool: 16, material: 14, explosive: 8, survival: 14 } },
    escola:     { name: 'ESCOLA',     floor: '#44404e', loot: { food: 24, drink: 18, container: 18, clothing: 16, medicine: 10, tool: 14 } },
    casa:       { name: 'CASA',       floor: '#4e4438', loot: { food: 30, drink: 20, medicine: 12, clothing: 14, tool: 10, melee: 7, survival: 7 } },
    praca:      { name: 'PRAÇA',      floor: '#33502e', loot: { food: 20, drink: 30, survival: 20, material: 15, tool: 15 }, open: true },
  };
  function buildCity() {
    const W = cfg.width, H = cfg.height;
    // ruas: cruz central + anel
    sim.roads = [
      { x: W/2 - 46, y: 0, w: 92, h: H }, { x: 0, y: H/2 - 46, w: W, h: 92 },
      { x: 0, y: 0, w: W, h: 34 }, { x: 0, y: H - 34, w: W, h: 34 },
      { x: 0, y: 0, w: 34, h: H }, { x: W - 34, y: 0, w: 34, h: H },
    ];
    const defs = [
      // [tipo, x, y, w, h, lado da porta]  (frações do mapa)
      ['mercado',    .045, .055, .20, .17, 'S'],
      ['casa',       .275, .055, .13, .17, 'S'],
      ['hospital',   .755, .055, .20, .17, 'S'],
      ['farmacia',   .615, .055, .11, .17, 'S'],
      ['delegacia',  .045, .275, .17, .15, 'E'],
      ['casa',       .245, .275, .16, .15, 'S'],
      ['ferramentas',.615, .275, .16, .15, 'S'],
      ['escola',     .805, .275, .15, .15, 'W'],
      ['casa',       .045, .575, .16, .15, 'E'],
      ['posto',      .235, .575, .17, .15, 'N'],
      ['casa',       .615, .575, .15, .15, 'N'],
      ['base',       .795, .575, .16, .15, 'W'],
      ['casa',       .045, .775, .18, .16, 'N'],
      ['escola',     .255, .775, .15, .16, 'N'],
      ['mercado',    .615, .775, .15, .16, 'N'],
      ['casa',       .795, .775, .16, .16, 'N'],
      ['praca',      .435, .055, .13, .17, null],
      ['praca',      .435, .775, .13, .16, null],
    ];
    const T = 11; // espessura da parede
    for (const [type, fx, fy, fw, fh, doorSide] of defs) {
      const b = { type, name: BUILDING_TYPES[type].name, floor: BUILDING_TYPES[type].floor,
        loot: BUILDING_TYPES[type].loot, open: !!BUILDING_TYPES[type].open,
        x: fx * W, y: fy * H, w: fw * W, h: fh * H, doors: [] };
      sim.buildings.push(b);
      if (b.open) continue;
      const doorW = 52;
      const wall = (x, y, w, h) => sim.obstacles.push({ x, y, w, h, x2: x + w, y2: y + h, building: b });
      // parede com vão de porta no meio do lado escolhido
      const side = (horizontal, fixed, from, len, isDoor) => {
        if (!isDoor) { horizontal ? wall(from, fixed, len, T) : wall(fixed, from, T, len); return; }
        const mid = from + len / 2, a = mid - doorW / 2, c = mid + doorW / 2;
        if (horizontal) { wall(from, fixed, a - from, T); wall(c, fixed, from + len - c, T);
          b.doors.push({ x: mid, y: fixed + T / 2 }); }
        else { wall(fixed, from, T, a - from); wall(fixed, c, T, from + len - c);
          b.doors.push({ x: fixed + T / 2, y: mid }); }
      };
      side(true, b.y, b.x, b.w, doorSide === 'N');
      side(true, b.y + b.h - T, b.x, b.w, doorSide === 'S');
      side(false, b.x, b.y, b.h, doorSide === 'W');
      side(false, b.x + b.w - T, b.y, b.h, doorSide === 'E');
      // divisória interna com vão (dois cômodos) nos prédios grandes
      if (b.w > 190) {
        const dx = b.x + b.w * 0.55, gapY = b.y + b.h * (0.3 + rng() * 0.4);
        wall(dx, b.y + T, T, Math.max(0, gapY - 26 - b.y - T));
        wall(dx, gapY + 26, T, Math.max(0, b.y + b.h - T - gapY - 26));
        b.doors.push({ x: dx + T / 2, y: gapY });
      }
    }
    // árvores na praça/calçadas e carros abandonados nas ruas (obstáculos redondos/retos)
    for (let i = 0; i < 46; i++) {
      const x = 50 + rng() * (W - 100), y = 50 + rng() * (H - 100);
      if (sim.buildings.some(b => !b.open && x > b.x - 16 && x < b.x + b.w + 16 && y > b.y - 16 && y < b.y + b.h + 16)) continue;
      sim.trees.push({ x, y, r: 13 + rng() * 9 });
    }
    for (let i = 0; i < 14; i++) {
      const vertical = rng() < 0.5;
      const car = vertical
        ? { x: W/2 + (rng() < 0.5 ? -30 : 6), y: 60 + rng() * (H - 160), w: 24, h: 52 }
        : { x: 60 + rng() * (W - 160), y: H/2 + (rng() < 0.5 ? -30 : 6), w: 52, h: 24 };
      car.x2 = car.x + car.w; car.y2 = car.y + car.h; car.color = ['#6b7280','#7f1d1d','#1e3a5f','#57534e','#365314'][i % 5];
      sim.cars.push(car); sim.obstacles.push(car);
    }
  }
  buildCity();
  const buildingAt = (x, y) => sim.buildings.find(b => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) || null;
  sim.buildingAt = buildingAt;
  sim.isNight = () => { const f = (sim.time % sim.dayLength) / sim.dayLength; return f > 0.62 && f < 0.95; };
  sim.dayFraction = () => (sim.time % sim.dayLength) / sim.dayLength;

  /* ---------- spatial hash (itens persistente, agentes por step) ---------- */
  const ICELL = 96, ACELL = 64; // ACELL: so separate() usa (3x3 cobre 24px + deslocamento do step na grade velha)
  const igw = Math.ceil(cfg.width / ICELL), igh = Math.ceil(cfg.height / ICELL);
  const agw = Math.ceil(cfg.width / ACELL), agh = Math.ceil(cfg.height / ACELL);
  const itemGrid = Array.from({ length: igw * igh }, () => []);
  const agentGrid = Array.from({ length: agw * agh }, () => []);
  const usedAgentCells = [];
  const cellOf = (x, y, cell, gw, gh) =>
    clamp((y / cell) | 0, 0, gh - 1) * gw + clamp((x / cell) | 0, 0, gw - 1);
  function itemGridAdd(it) {
    it._cell = cellOf(it.x, it.y, ICELL, igw, igh);
    it._idx = itemGrid[it._cell].length;
    itemGrid[it._cell].push(it);
  }
  function itemGridRemove(it) {
    const bucket = itemGrid[it._cell], last = bucket.pop();
    if (last !== it) { bucket[it._idx] = last; last._idx = it._idx; }
  }
  function rebuildAgentGrid() {
    for (const c of usedAgentCells) agentGrid[c].length = 0;
    usedAgentCells.length = 0;
    for (const a of sim.agents) {
      if (!a.alive) continue;
      let cx = (a.x / ACELL) | 0, cy = (a.y / ACELL) | 0;
      if (cx < 0) cx = 0; else if (cx >= agw) cx = agw - 1;
      if (cy < 0) cy = 0; else if (cy >= agh) cy = agh - 1;
      const c = cy * agw + cx, bucket = agentGrid[c];
      if (!bucket.length) usedAgentCells.push(c);
      bucket.push(a);
    }
  }
  /* Distância até a borda da área já varrida (quadrado de anéis): se o melhor
     achado está mais perto que isso, nenhum item fora da área pode ser mais perto. */
  function borderDist(x, y, cx, cy, ring, cell, gw, gh) {
    let d = Infinity;
    if (cx - ring > 0) d = Math.min(d, x - (cx - ring) * cell);
    if (cx + ring < gw - 1) d = Math.min(d, (cx + ring + 1) * cell - x);
    if (cy - ring > 0) d = Math.min(d, y - (cy - ring) * cell);
    if (cy + ring < gh - 1) d = Math.min(d, (cy + ring + 1) * cell - y);
    return d;
  }

  /* ---------- spawn ---------- */
  const inObstacle = (x, y, pad = 0) => sim.obstacles.some(o =>
    x > o.x - pad && x < o.x + o.w + pad && y > o.y - pad && y < o.y + o.h + pad);
  function freePos(x0 = 30, x1 = sim.width - 30, minAgentDist = 0) {
    let best = null, bestD = -1;
    for (let t = 0; t < 80; t++) {
      const x = x0 + rng() * (x1 - x0), y = 30 + rng() * (sim.height - 60);
      if (inObstacle(x, y, 22)) continue;
      if (minAgentDist > 0) { const b = buildingAt(x, y); if (b && !b.open) continue; }
      let d = 1e9;
      for (const a of sim.agents) if (a.alive) d = Math.min(d, Math.hypot(a.x - x, a.y - y));
      if (d > bestD) { bestD = d; best = { x, y }; }
      if (d >= minAgentDist) return { x, y };
    }
    return best || { x: sim.width / 2, y: sim.height / 2 };
  }
  function spawnItem(def) {
    // loot com lógica: sorteia o lugar, depois o item que faz sentido lá
    let p = null, place = null;
    if (!def && rng() < 0.88) {
      place = sim.buildings[(rng() * sim.buildings.length) | 0];
      def = CATALOG.randomItem(rng, place.loot);
      for (let t = 0; t < 30 && !p; t++) {
        const x = place.x + 26 + rng() * (place.w - 52), y = place.y + 26 + rng() * (place.h - 52);
        if (!inObstacle(x, y, 8)) p = { x, y };
      }
    }
    def = def || CATALOG.randomItem(rng, CATEGORY_WEIGHTS);
    p = p || freePos(24, sim.width - 24, 0);
    const it = {
      id: itemSeq++, item: def.id, catalogId: def.id, name: def.name,
      category: def.category, type: def.category, use: def.use,
      stats: def.stats, color: def.color, icon: def.icon, rarity: def.rarity,
      weight: def.weight, x: p.x, y: p.y, availableAt: 0, taken: false,
      group: groupOf(def.category), place: place ? place.name : 'rua',
    };
    sim.items.push(it); itemGridAdd(it);
    return it;
  }
  function dropItem(def, x, y, delay) { // larga exemplar específico (arma equipada etc.)
    const it = {
      id: itemSeq++, item: def.catalogId || def.id, catalogId: def.catalogId || def.id,
      name: def.name, category: def.category, type: def.category, use: def.use,
      stats: def.stats, color: def.color, icon: def.icon, rarity: def.rarity,
      weight: def.weight || 1, x, y, availableAt: sim.time + delay, taken: false,
      group: groupOf(def.category), mag: def.mag,
    };
    sim.items.push(it); itemGridAdd(it);
    return it;
  }
  function spawnAgents() {
    sim.agents = [];
    const mk = (type, genome, slot) => {
      const p = freePos(36, sim.width - 36, 64);
      const maxHealth = type === 'zombie' ? 175 : 135;
      sim.agents.push({
        id: agentSeq++, type, genome, slot, bornAt: sim.time, respawnAt: 0, x: p.x, y: p.y, vx: 0, vy: 0,
        angle: rng() * Math.PI * 2, radius: 17, alive: true,
        health: maxHealth, maxHealth, maxHp: maxHealth,
        hunger: 72 + rng() * 24, thirst: 72 + rng() * 24, energy: 75 + rng() * 25, infection: 0,
        fitness: 0, generation: type === 'healthy' ? sim.healthyPop.generation : sim.zombiePop.generation,
        inventory: { weapon: null, ammo: 0, tool: null, armor: null, container: null, explosive: null, electronic: null, survival: null },
        ammoByCaliber: {}, armorSlots: {}, defense: 0, biteResist: 0,
        carryKg: 0, maxLoadKg: 12, lightRange: 0, sensorMul: 1, drainMul: 1,
        cooldown: 0, reloadUntil: 0, dropCooldown: 0, pickupCooldown: 0,
        noise: 0, running: false, shooting: false, lastShot: -9, action: 'idle',
        kills: 0, damageDealt: 0, eaten: 0, drunkUntil: 0, boostUntil: 0,
        speedFactor: 0.9 + rng() * 0.2,
        sensorNoise: 0.02 + rng() * 0.05,
        motorNoise: 0.03 + rng() * 0.07,
        sensors: new Array(SENSOR_NAMES.length).fill(0), outputs: null,
        _nearZombie: { obj: null, dist: 1e9, dx: 0, dy: 0, d2: 1e18 },
        _nearHealthy: { obj: null, dist: 1e9, dx: 0, dy: 0, d2: 1e18 },
        _nearItem: { obj: null, dist: 1e9, dx: 0, dy: 0, d2: 1e18 },
        _nearFood: { obj: null, dist: 1e9, dx: 0, dy: 0 },
        _nearWeapon: { obj: null, dist: 1e9, dx: 0, dy: 0 },
        _pickCandidates: [], _sepStamp: 0, _sepNextStamp: 0, _nextSense: (agentSeq % 2) * (1 / 60), _pushed: false, speedMag: 0,
        _noiseSeed: (rng() * 4294967296) >>> 0,
      });
    };
    // spawn misturado: intercala os lados, todos sorteados no mapa inteiro
    const queue = [];
    sim.healthyPop.genomes.forEach((g, i) => queue.push(['healthy', g, i]));
    sim.zombiePop.genomes.forEach((g, i) => queue.push(['zombie', g, i]));
    for (let i = queue.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [queue[i], queue[j]] = [queue[j], queue[i]]; }
    queue.forEach(([t, g, slot]) => mk(t, g, slot));
    sim.agents.forEach((a, i) => a._idx = i);
  }
  function resetEpisode() {
    sim.episodeClock = 0; sim.events = []; sim.noises = [];
    sim.items = []; sim.barricades = []; sim.traps = [];
    for (const b of itemGrid) b.length = 0;
    for (let i = 0; i < cfg.itemCount; i++) spawnItem();
    spawnAgents(); rebuildAgentGrid(); separate(); // spawn aleatório nasce sobreposto (até 21px)
  }

  /* ---------- sensores (só vizinhos próximos via hash) ---------- */
  function senseAgents(a) {
    // Forca bruta: com <=200 agentes, varrer o array e mais barato que expandir
    // aneis numa grade (celulas vazias + buckets). Mesmo resultado (empate exato
    // de distancia fica com o primeiro do array em vez do primeiro da grade).
    const nz = a._nearZombie, nh = a._nearHealthy, ax = a.x, ay = a.y;
    let nzObj = null, nhObj = null, nzD2 = 1e18, nhD2 = 1e18;
    let nzDx = 0, nzDy = 0, nhDx = 0, nhDy = 0;
    const agents = sim.agents;
    for (let i = 0; i < agents.length; i++) {
      const o = agents[i];
      if (o === a || !o.alive) continue;
      const dx = o.x - ax, dy = o.y - ay, d2 = dx * dx + dy * dy;
      if (o.type === 'zombie') {
        if (d2 < nzD2) { nzObj = o; nzD2 = d2; nzDx = dx; nzDy = dy; }
      } else if (d2 < nhD2) { nhObj = o; nhD2 = d2; nhDx = dx; nhDy = dy; }
    }
    // percepção limitada: ninguém é onisciente. Zumbi enxerga/escuta perto;
    // saudável percebe zumbi um pouco mais longe de dia, menos à noite.
    const night = sim.isNight();
    const zRange = a.type === 'zombie' ? 9999 : (night && !a.lightRange ? 300 : 430);
    const hRange = a.type === 'zombie' ? (night ? 430 : 385) : 300;
    if (nzObj && nzD2 > zRange * zRange) { nzObj = null; nzD2 = 1e18; }
    if (nhObj && nhD2 > hRange * hRange) { nhObj = null; nhD2 = 1e18; }
    // memória: zumbi lembra onde viu/ouviu a presa por alguns segundos
    if (a.type === 'zombie') {
      if (nhObj) a._mem = { x: nhObj.x, y: nhObj.y, until: sim.time + 6 };
      else if (a._mem && sim.time < a._mem.until) {
        nhDx = a._mem.x - ax; nhDy = a._mem.y - ay; nhD2 = nhDx * nhDx + nhDy * nhDy;
        nhObj = { x: a._mem.x, y: a._mem.y, alive: true, memory: true };
      }
    }
    nz.obj = nzObj; nz.d2 = nzD2; nz.dx = nzDx; nz.dy = nzDy;
    nz.dist = nzObj ? Math.sqrt(nzD2) : 1e9;
    nh.obj = nhObj; nh.d2 = nhD2; nh.dx = nhDx; nh.dy = nhDy;
    nh.dist = nhObj ? Math.sqrt(nhD2) : 1e9;
  }
  const _groupBest = [0, 1, 2].map(() => ({ obj: null, dist: 1e9, dx: 0, dy: 0, d2: 1e18 }));
  const _cellBuckets = new Array(64); // buckets do anel, reusado (sem alocar por sense)
  function senseItems(a) {
    for (const g of _groupBest) { g.obj = null; g.dist = 1e9; g.d2 = 1e18; }
    const ni = a._nearItem, cand = a._pickCandidates;
    ni.obj = null; ni.dist = 1e9; ni.d2 = 1e18;
    cand.length = 0;
    const ax = a.x, ay = a.y, now = sim.time;
    let cx = (ax / ICELL) | 0, cy = (ay / ICELL) | 0;
    if (cx < 0) cx = 0; else if (cx >= igw) cx = igw - 1;
    if (cy < 0) cy = 0; else if (cy >= igh) cy = igh - 1;
    for (let ring = 0; ring <= 3; ring++) { // percepcao de item ~384px
      // so o perimetro do anel, na mesma ordem da varredura cheia (gy, depois gx)
      let nb = 0;
      const y0 = cy - ring, y1 = cy + ring, x0 = cx - ring, x1 = cx + ring;
      if (ring === 0) {
        _cellBuckets[nb++] = itemGrid[cy * igw + cx];
      } else {
        if (y0 >= 0) for (let gx = Math.max(0, x0); gx <= Math.min(igw - 1, x1); gx++) _cellBuckets[nb++] = itemGrid[y0 * igw + gx];
        for (let gy = Math.max(0, y0 + 1); gy <= Math.min(igh - 1, y1 - 1); gy++) {
          if (x0 >= 0) _cellBuckets[nb++] = itemGrid[gy * igw + x0];
          if (x1 < igw) _cellBuckets[nb++] = itemGrid[gy * igw + x1];
        }
        if (y1 < igh) for (let gx = Math.max(0, x0); gx <= Math.min(igw - 1, x1); gx++) _cellBuckets[nb++] = itemGrid[y1 * igw + gx];
      }
      for (let bi = 0; bi < nb; bi++) {
        const bucket = _cellBuckets[bi];
        for (let i = 0; i < bucket.length; i++) {
          const o = bucket[i];
          if (o.taken || now < o.availableAt) continue;
          const dx = o.x - ax, dy = o.y - ay, d2 = dx * dx + dy * dy;
          if (d2 <= 900) cand.push(o); // ao alcance da mao (30px)
          const cur = _groupBest[o.group];
          if (d2 < cur.d2) { cur.obj = o; cur.d2 = d2; cur.dx = dx; cur.dy = dy; }
          if (d2 < ni.d2) { ni.obj = o; ni.d2 = d2; ni.dx = dx; ni.dy = dy; }
        }
      }
      const bd = borderDist(ax, ay, cx, cy, ring, ICELL, igw, igh);
      const g = _groupBest;
      if (g[0].obj && g[1].obj && g[2].obj &&
          Math.sqrt(g[0].d2) < bd && Math.sqrt(g[1].d2) < bd && Math.sqrt(g[2].d2) < bd) break;
    }
    for (const g of _groupBest) if (g.obj) g.dist = Math.sqrt(g.d2);
    if (ni.obj) ni.dist = Math.sqrt(ni.d2);
    return _groupBest;
  }
  function rayWalls(a, s) { // 4 direções axiais numa passada só
    const ax = a.x, ay = a.y;
    let dn = ay, ds = sim.height - ay, dw = ax, de = sim.width - ax;
    for (const o of sim.obstacles) {
      if (ay >= o.y && ay <= o.y2) {
        if (o.x >= ax && o.x - ax < de) de = o.x - ax;
        else if (o.x2 <= ax && ax - o.x2 < dw) dw = ax - o.x2;
      }
      if (ax >= o.x && ax <= o.x2) {
        if (o.y >= ay && o.y - ay < ds) ds = o.y - ay;
        else if (o.y2 <= ay && ay - o.y2 < dn) dn = ay - o.y2;
      }
    }
    s[16] = 50 / (50 + dn); s[17] = 50 / (50 + ds);
    s[18] = 50 / (50 + dw); s[19] = 50 / (50 + de);
  }
  function putSensor(s, i, n) {
      if (!n || !n.obj) { s[i] = 0; s[i + 1] = 0; s[i + 2] = 0; return; }
      if (n.dist < 1e-6) { s[i] = 0; s[i + 1] = 0; s[i + 2] = 1; return; }
      // direção escalada por proximidade: rede (quase) linear aprende
      // fugir/perseguir sem precisar multiplicar direção×near num nó escondido
      const near = 100 / (100 + n.dist), k = (0.35 + 0.65 * near) / n.dist;
      s[i] = n.dx * k; s[i + 1] = n.dy * k; s[i + 2] = near;
  }
  function sense(a) {
    const s = a.sensors;
    senseAgents(a);
    const groups = senseItems(a);
    s[0] = 1;
    putSensor(s, 1, a._nearZombie); putSensor(s, 4, a._nearHealthy);
    putSensor(s, 7, groups[0]); putSensor(s, 10, groups[1]); putSensor(s, 13, groups[2]);
    a._nearFood.obj = groups[0].obj; a._nearFood.dist = groups[0].dist;
    a._nearFood.dx = groups[0].dx; a._nearFood.dy = groups[0].dy;
    a._nearWeapon.obj = groups[1].obj; a._nearWeapon.dist = groups[1].dist;
    a._nearWeapon.dx = groups[1].dx; a._nearWeapon.dy = groups[1].dy;
    rayWalls(a, s);
    s[20] = a.hunger / 100; s[21] = a.thirst / 100;
    s[22] = clamp(a.health / a.maxHealth, 0, 1);
    const w = a.inventory.weapon;
    s[23] = w ? 1 : 0;
    s[24] = w && w.ranged ? clamp(((w.mag || 0) + a.inventory.ammo) / 60, 0, 1) : 0;
    s[25] = clamp(a.speedMag / 145, 0, 1);
    let noise = 0;
    for (let i = 0; i < sim.noises.length; i++) {
      const n = sim.noises[i];
      const dx = n.x - a.x, dy = n.y - a.y, d2 = dx * dx + dy * dy;
      if (d2 > n.r2) continue;
      const v = n.level * n.ageF / (1 + Math.sqrt(d2) / n.scale);
      if (v > noise) noise = v;
    }
    a.noise = s[26] = clamp(noise, 0, 1);
    if (a.type === 'zombie' && noise > 0.25) {
      let bn = null, bv = 0;
      for (const n of sim.noises) { const v = n.level * n.ageF / (1 + Math.hypot(n.x - a.x, n.y - a.y) / n.scale);
        if (v > bv) { bv = v; bn = n; } }
      if (bn) a._mem = { x: bn.x, y: bn.y, until: sim.time + 7 };
    }
    // porta mais próxima (aprender a entrar/sair de prédio) + estado corporal
    let bd = null, bdD = 1e18;
    for (const b of sim.buildings) for (const d of b.doors) {
      const dx = d.x - a.x, dy = d.y - a.y, d2 = dx * dx + dy * dy;
      if (d2 < bdD) { bdD = d2; bd = { dx, dy, dist: Math.sqrt(d2) }; }
    }
    if (bd && bd.dist < 420) { const near = 100 / (100 + bd.dist), k = (0.35 + 0.65 * near) / Math.max(1, bd.dist);
      s[27] = bd.dx * k; s[28] = bd.dy * k; s[29] = near; }
    else { s[27] = s[28] = s[29] = 0; }
    s[30] = a.energy / 100; s[31] = a.infection / 100;
    s[32] = sim.isNight() ? 1 : 0;
    const inside = buildingAt(a.x, a.y);
    a.indoors = !!(inside && !inside.open);
    s[33] = a.indoors ? 1 : 0;
    // ruído sensorial individual via LCG inline (barato, sem chamada de função)
    let seed = a._noiseSeed;
    const amp = a.sensorNoise * a.sensorMul;
    for (let i = 1; i < s.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      s[i] += ((seed / 4294967296) * 2 - 1) * amp;
    }
    a._noiseSeed = seed;
    return s;
  }

  /* ---------- mundo / ações ---------- */
  function collideRect(a, o) {
    const cx = clamp(a.x, o.x, o.x + o.w), cy = clamp(a.y, o.y, o.y + o.h);
    const dx = a.x - cx, dy = a.y - cy, d2 = dx * dx + dy * dy;
    if (d2 >= a.radius * a.radius) return;
    if (d2 > 1e-6) {
      const d = Math.sqrt(d2);
      a.x = cx + (dx / d) * a.radius; a.y = cy + (dy / d) * a.radius;
    } else {
      const left = a.x - o.x, right = o.x + o.w - a.x, top = a.y - o.y, bot = o.y + o.h - a.y;
      const m = Math.min(left, right, top, bot);
      if (m === left) a.x = o.x - a.radius; else if (m === right) a.x = o.x + o.w + a.radius;
      else if (m === top) a.y = o.y - a.radius; else a.y = o.y + o.h + a.radius;
    }
  }
  function collideWalls(a) {
    const r = a.radius, maxX = sim.width - r, maxY = sim.height - r;
    if (a.x < r) a.x = r; else if (a.x > maxX) a.x = maxX;
    if (a.y < r) a.y = r; else if (a.y > maxY) a.y = maxY;
    for (const o of sim.obstacles) {
      if (a.x < o.x - r || a.x > o.x2 + r || a.y < o.y - r || a.y > o.y2 + r) continue;
      collideRect(a, o);
    }
    for (const b of sim.barricades) {
      if (Math.abs(b.x + b.w / 2 - a.x) < 70 && Math.abs(b.y + b.h / 2 - a.y) < 70) collideRect(a, b);
    }
    if (a.x < r) a.x = r; else if (a.x > maxX) a.x = maxX;
    if (a.y < r) a.y = r; else if (a.y > maxY) a.y = maxY;
  }
  function makeNoise(x, y, noiseDb) {
    const level = clamp((noiseDb - 85) / 85, 0.05, 1.1);
    const scale = 90 + Math.max(0, noiseDb - 90) * 7; // tiro ~570px, melee ~90px
    sim.noises.push({ x, y, level, t: sim.time, scale, r2: scale * scale * 9, ageF: 1 });
    if (sim.noises.length > 40) sim.noises.splice(0, sim.noises.length - 40);
  }
  function damage(src, dst, amount, melee) {
    if (!dst.alive) return;
    // roupa/colete do catálogo reduz dano (mordida usa biteResist)
    const resist = melee && src && src.type === 'zombie' ? dst.biteResist : dst.defense;
    amount *= 1 - clamp(resist, 0, 0.85);
    dst.health -= amount;
    if (melee && src && src.type === 'zombie' && dst.type === 'healthy' && rng() < 0.22)
      dst.infection = clamp(dst.infection + 25 + rng() * 30, 0, 100); // mordida infecta
    if (src) {
      src.damageDealt += amount;
      src.fitness += amount * 0.05;
      if (src.type === 'zombie') src.hunger = clamp(src.hunger + amount * 0.5, 0, 100);
    }
    sim.events.push({ type: 'hit', x: dst.x, y: dst.y, amount, t: sim.time });
    if (dst.health <= 0) {
      dst.alive = false; dst.health = 0; dst.vx = dst.vy = 0; dst.action = 'dead';
      dst.respawnAt = sim.time + Math.max(2, 6 / (cfg.learnRate || 1)) + rng() * 3;
      if (dst.type === 'healthy') sim.stats.deathsH++; else sim.stats.deathsZ++;
      if (src) { if (src.type === 'healthy') sim.stats.killsH++; else sim.stats.killsZ++; }
      dst.fitness -= 15;
      if (src) { src.kills++; src.fitness += 6; }
      sim.events.push({ type: 'death', x: dst.x, y: dst.y, agentType: dst.type, t: sim.time });
    }
  }
  function explode(src, x, y, stats, name) {
    const radius = Math.max(24, (stats.blastRadiusM || 3) * 6);
    makeNoise(x, y, stats.noiseDb || 150);
    sim.events.push({ type: 'explosion', x, y, radius, name, t: sim.time });
    for (const o of sim.agents) {
      if (!o.alive) continue;
      const d = Math.hypot(o.x - x, o.y - y);
      if (d < radius + o.radius)
        damage(o === src ? null : src, o, (stats.damage || 50) * (1 - d / (radius + o.radius) * 0.7));
    }
    for (let i = sim.barricades.length - 1; i >= 0; i--) {
      const b = sim.barricades[i];
      if (Math.hypot(b.x + b.w / 2 - x, b.y + b.h / 2 - y) < radius) sim.barricades.splice(i, 1);
    }
  }
  function recalcCarry(a) {
    const inv = a.inventory;
    a.carryKg = (inv.weapon ? inv.weapon.weight : 0) + (inv.tool ? inv.tool.weight : 0) +
      (inv.container ? inv.container.weight : 0) + (inv.explosive ? inv.explosive.weight : 0) +
      (inv.electronic ? inv.electronic.weight : 0) + (inv.survival ? inv.survival.weight : 0) +
      (inv.armor ? inv.armor.weight : 0);
    a.maxLoadKg = inv.container ? inv.container.stats.maxLoadKg : 12;
  }
  function equipWeapon(a, item) {
    const st = item.stats, wasUnarmed = !a.inventory.weapon;
    if (a.inventory.weapon) dropItem(a.inventory.weapon, a.x, a.y, 1);
    const w = {
      kind: item.name, id: item.catalogId, catalogId: item.catalogId, name: item.name,
      category: item.category, type: item.category, use: item.use, stats: st,
      color: item.color, icon: item.icon, rarity: item.rarity, weight: item.weight,
      ranged: item.category === 'firearm',
      damage: Math.min(st.damage || 10, item.category === 'firearm' ? 70 : 90),
      rate: item.category === 'firearm' ? clamp((st.rpm || 120) / 60, 0.1, 10) : (st.swingsPerSec || 1),
      range: item.category === 'firearm' ? clamp((st.rangeM || 40) * 6, 120, 460) : 30 + (st.reachM || 0.6) * 10,
      caliber: st.caliber || null, capacity: st.capacity || 0,
      mag: item.mag != null ? item.mag : (st.capacity || 0),
      spreadDeg: st.spreadDeg || 2, reloadS: st.reloadS || 1.5,
      noiseDb: st.noiseDb || 60, blastRadiusM: st.blastRadiusM || 0,
      durability: st.durability || 200,
    };
    a.inventory.weapon = w;
    a.inventory.ammo = w.caliber ? (a.ammoByCaliber[w.caliber] || 0) : 0;
    a.fitness += wasUnarmed ? (a.type === 'healthy' ? 4 : 1) : -1.5; // trocar de arma custa (anti-vacuum)
    recalcCarry(a);
  }
  function pickup(a) {
    if (a.pickupCooldown > 0 || !a._pickCandidates.length) return;
    /* Entre itens ao alcance da mão, pega o mais relevante p/ o estado dele
       (cérebro decide pegar; escolher o objeto no pé é detalhe motor). */
    let best = null, bestScore = -1;
    for (const it of a._pickCandidates) {
      if (it.taken || sim.time < it.availableAt) continue;
      const d = Math.hypot(it.x - a.x, it.y - a.y);
      if (d > a.radius + 18) continue;
      let score = 1 - d / 60;
      const cat = it.category;
      if ((cat === 'food' && a.hunger < 75) || (cat === 'drink' && a.thirst < 75)) score += 3;
      else if ((cat === 'firearm' || cat === 'melee') && !a.inventory.weapon) score += 3;
      else if (cat === 'medicine' && a.health < a.maxHealth * 0.75) score += 2.5;
      else if (cat === 'ammo' && a.inventory.weapon && a.inventory.weapon.caliber === it.stats.caliber) score += 2.5;
      else if (cat === 'clothing' || cat === 'container' || cat === 'tool') score += 1;
      if (score > bestScore) { bestScore = score; best = it; }
    }
    if (!best) return;
    const item = best, st = item.stats;
    item.taken = true; a.pickupCooldown = 0.4; a.action = 'pickup';
    itemGridRemove(item);
    sim.items.splice(sim.items.indexOf(item), 1);
    const healthy = a.type === 'healthy';
    /* Pegar duplicado/sem necessidade custa: sem isso a rede aprende a
       aspirar o mapa inteiro (centenas de pickups/episódio) em vez de sobreviver. */
    {
      const inv = a.inventory, cat = item.category;
      if ((cat === 'tool' && inv.tool) || (cat === 'container' && inv.container) ||
          (cat === 'survival' && inv.survival) || (cat === 'electronic' && inv.electronic) ||
          (cat === 'explosive' && inv.explosive) ||
          (cat === 'clothing' && a.armorSlots[item.stats.slot || 'torso'])) a.fitness -= 0.6;
      if ((cat === 'food' && a.hunger > 92) || (cat === 'drink' && a.thirst > 92)) a.fitness -= 0.4;
      if (cat === 'medicine' && a.health > a.maxHealth * 0.92) a.fitness -= 0.4;
    }
    const restore = (field, amount) => {
      const cap = field === 'health' ? a.maxHealth : 100;
      const got = clamp(a[field] + amount, 0, cap) - a[field];
      a[field] += got;
      if (healthy) a.fitness += got * 0.12; // 0.25 pagava até +17/comida = vacuum
      return got;
    };
    switch (item.category) {
      case 'food': {
        let kcal = Math.min(st.calories || 200, 1600);
        if (st.requiresCooking) kcal *= a.inventory.tool ? 0.9 : 0.5;
        restore('hunger', kcal / 11);
        if (st.hydrationMl) restore('thirst', st.hydrationMl / 22);
        if (rng() < (st.spoiledRisk || 0)) { a.health -= 8; if (healthy) a.fitness -= 3; } // estragado
        a.eaten++;
        break;
      }
      case 'drink':
        restore('thirst', Math.min(st.hydrationMl || 250, 1600) / 11);
        if (st.calories) restore('hunger', Math.min(st.calories, 1200) / 18);
        if ((st.caffeineMg || 0) > 50) a.boostUntil = sim.time + 10;
        if ((st.alcoholPct || 0) > 4) a.drunkUntil = sim.time + 8;
        a.eaten++;
        break;
      case 'medicine': {
        let heal = (st.healHp || 0) + (st.potency || 0) * 12;
        if (st.effect === 'hydration') restore('thirst', 25 * (st.potency || 0.5));
        if (st.effect === 'stamina') a.boostUntil = sim.time + 8 * (st.potency || 0.5);
        if (st.effect === 'infection' || st.effect === 'immunity' || st.effect === 'antidote') {
          heal += (st.infectionCure || st.potency || 0) * 15;
          a.infection = clamp(a.infection - 45 * (st.infectionCure || st.potency || 0.5), 0, 100);
        }
        restore('health', heal);
        if (rng() < (st.sideEffectRisk || 0)) a.drunkUntil = sim.time + 4;
        break;
      }
      case 'firearm': case 'melee': equipWeapon(a, item); break;
      case 'ammo': {
        const cal = st.caliber, before = a.ammoByCaliber[cal] || 0;
        a.ammoByCaliber[cal] = before + (st.rounds || 10);
        if (a.inventory.weapon && a.inventory.weapon.caliber === cal) {
          a.inventory.ammo = a.ammoByCaliber[cal];
          if (healthy && before < 120) a.fitness += 0.8;
        } else if (healthy && before < 60) a.fitness += 0.2;
        break;
      }
      case 'clothing': {
        const slot = st.slot || 'torso', cur = a.armorSlots[slot];
        if (cur) dropItem(cur, a.x, a.y, 1);
        a.armorSlots[slot] = item;
        if (!a.inventory.armor || (st.defense || 0) > (a.inventory.armor.stats.defense || 0))
          a.inventory.armor = item;
        let def = 0, bite = 0;
        for (const k in a.armorSlots) {
          def += (a.armorSlots[k].stats.defense || 0) * 0.55;
          bite = Math.max(bite, a.armorSlots[k].stats.biteResist || 0);
        }
        const improved = def > a.defense + 0.02;
        a.defense = clamp(def, 0, 0.8); a.biteResist = clamp(bite, 0, 0.9);
        if (healthy && improved) a.fitness += 0.8;
        recalcCarry(a);
        break;
      }
      case 'tool': {
        const cur = a.inventory.tool;
        if (!cur || (st.efficiency || 0) > (cur.stats.efficiency || 0)) {
          if (cur) dropItem(cur, a.x, a.y, 1);
          a.inventory.tool = item;
          if (healthy) a.fitness += cur ? 0.2 : 0.6;
          if (st.action === 'repair' && a.inventory.weapon)
            a.inventory.weapon.durability += 200 * (st.efficiency || 0.5);
        } else dropItem(item, a.x, a.y, 1); // pior que o atual: larga de volta
        recalcCarry(a);
        break;
      }
      case 'material': { // vira barricada de verdade no mundo
        const bx = a.x + Math.cos(a.angle) * 30, by = a.y + Math.sin(a.angle) * 30;
        if (sim.barricades.length < 30 && !inObstacle(bx, by, 4)) {
          sim.barricades.push({
            x: clamp(bx - 22, 0, sim.width - 44), y: clamp(by - 7, 0, sim.height - 14),
            w: 44, h: 14, hp: st.barricadeHp || 80, name: item.name, color: item.color,
          });
          if (healthy) a.fitness += 0.8;
        } else if (healthy) a.fitness += 0.1;
        break;
      }
      case 'explosive':
        if (a.inventory.explosive) dropItem(a.inventory.explosive, a.x, a.y, 1);
        a.inventory.explosive = item;
        if (healthy) a.fitness += 0.4;
        recalcCarry(a);
        break;
      case 'electronic':
        if (a.inventory.electronic) dropItem(a.inventory.electronic, a.x, a.y, 1);
        a.inventory.electronic = item;
        a.lightRange = st.lightRangeM || 0;
        a.sensorMul = 0.55; // lanterna/GPS/visão noturna: percebe melhor
        if (healthy) a.fitness += 0.4;
        recalcCarry(a);
        break;
      case 'container': {
        const cur = a.inventory.container;
        if (!cur || (st.maxLoadKg || 0) > (cur.stats.maxLoadKg || 0)) {
          if (cur) dropItem(cur, a.x, a.y, 1);
          a.inventory.container = item;
          if (healthy) a.fitness += cur ? 0.2 : 0.6;
        } else dropItem(item, a.x, a.y, 1);
        recalcCarry(a);
        break;
      }
      case 'survival': {
        const cur = a.inventory.survival;
        if (!cur || (st.effectiveness || 0) > (cur.stats.effectiveness || 0)) {
          if (cur) dropItem(cur, a.x, a.y, 1);
          a.inventory.survival = item;
          a.drainMul = 1 - 0.18 * (st.effectiveness || 0.5);
          if (healthy) a.fitness += 0.4;
        } else dropItem(item, a.x, a.y, 1);
        recalcCarry(a);
        break;
      }
      default: break;
    }
    sim.events.push({ type: 'pickup', x: a.x, y: a.y, itemType: item.category, name: item.name, t: sim.time });
    if (sim.items.length < cfg.itemCount) spawnItem(); // repõe do catálogo
  }
  function losBlocked(a, b) {
    for (const o of sim.obstacles) {
      if (Math.max(a.x, b.x) < o.x || Math.min(a.x, b.x) > o.x + o.w ||
          Math.max(a.y, b.y) < o.y || Math.min(a.y, b.y) > o.y + o.h) continue;
      for (let t = 0.1; t < 0.95; t += 0.12) {
        const px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t;
        if (px > o.x && px < o.x + o.w && py > o.y && py < o.y + o.h) return true;
      }
    }
    return false;
  }
  function attack(a) {
    if (a.cooldown > 0 || sim.time < a.reloadUntil) return;
    let foe = a.type === 'healthy' ? a._nearZombie : a._nearHealthy;
    if (foe.obj && foe.obj.memory) foe = { obj: null, dist: 1e9, dx: 0, dy: 0 };
    const w = a.inventory.weapon;
    // sem arma/munição mas com explosivo: arremessa ou arma armadilha
    if ((!w || (w.ranged && w.mag <= 0 && a.inventory.ammo <= 0)) && a.inventory.explosive &&
        foe.obj && foe.obj.alive && foe.dist < 300) {
      const ex = a.inventory.explosive; a.inventory.explosive = null; recalcCarry(a);
      a.cooldown = 1.2; a.action = 'throw';
      if (rng() < (ex.stats.misfireRisk || 0)) { makeNoise(a.x, a.y, 70); return; } // falhou
      const trigger = ex.stats.trigger;
      if (trigger === 'pressure' || trigger === 'proximity' || trigger === 'tripwire') {
        sim.traps.push({ x: a.x, y: a.y, ownerType: a.type, owner: a, stats: ex.stats, name: ex.name, t: sim.time });
        sim.events.push({ type: 'trap', x: a.x, y: a.y, name: ex.name, t: sim.time });
      } else {
        explode(a, foe.obj.x, foe.obj.y, ex.stats, ex.name);
      }
      return;
    }
    const ranged = w && w.ranged && w.mag > 0;
    if (w && w.ranged && w.mag <= 0) { // recarrega do calibre certo
      if (a.inventory.ammo > 0) {
        const take = Math.min(w.capacity - w.mag, a.inventory.ammo);
        w.mag += take; a.inventory.ammo -= take;
        a.ammoByCaliber[w.caliber] = a.inventory.ammo;
        a.reloadUntil = sim.time + w.reloadS; a.action = 'reload';
      }
      a.cooldown = 0.3;
      return;
    }
    const toolDmg = !w && a.inventory.tool ? 6 + (a.inventory.tool.stats.efficiency || 0.4) * 16 : 0;
    const range = ranged ? w.range : (w ? w.range : (toolDmg ? 34 : (a.type === 'zombie' ? 30 : 28)));
    a.cooldown = w ? (1 / w.rate) * (ranged && a.type === 'zombie' ? 1.4 : 1) : (a.type === 'zombie' ? 1.15 : 0.65);
    if (!foe.obj || !foe.obj.alive || foe.dist > range) {
      a.fitness -= 0.12; // atacar o vento custa: aprende a só agir com alvo no alcance
      // zumbi quebra barricada que está no caminho
      if (a.type === 'zombie') {
        for (let i = 0; i < sim.barricades.length; i++) {
          const b = sim.barricades[i];
          if (Math.hypot(b.x + b.w / 2 - a.x, b.y + b.h / 2 - a.y) < 44) {
            b.hp -= 14; a.action = 'attack';
            sim.events.push({ type: 'melee', x: a.x, y: a.y, x2: b.x + b.w / 2, y2: b.y + b.h / 2, t: sim.time });
            if (b.hp <= 0) sim.barricades.splice(i, 1);
            break;
          }
        }
      }
      return;
    }
    a.action = ranged ? 'shoot' : 'attack';
    a.angle = Math.atan2(foe.dy, foe.dx);
    if (ranged) {
      w.mag--; a.shooting = true; a.lastShot = sim.time;
      a.fitness -= 0.15; // munição não é grátis: spray de longe deixa de valer
      makeNoise(a.x, a.y, w.noiseDb); // barulho real da arma
      sim.events.push({ type: 'shot', x: a.x, y: a.y, x2: foe.obj.x, y2: foe.obj.y, t: sim.time });
      if (losBlocked(a, foe.obj)) return;
      // precisão real: dispersão da arma + distância
      const hitP = clamp(0.96 - w.spreadDeg * 0.07 - (foe.dist / w.range) * 0.35, 0.05, 0.97) * (a.type === 'zombie' ? 0.6 : 1);
      if (rng() > hitP) return; // errou
      if (w.blastRadiusM > 0) explode(a, foe.obj.x, foe.obj.y, { damage: w.damage, blastRadiusM: w.blastRadiusM, noiseDb: w.noiseDb }, w.name);
      else damage(a, foe.obj, w.damage * (0.85 + rng() * 0.3));
      if (--w.durability <= 0) { a.inventory.weapon = null; recalcCarry(a); } // quebrou
    } else {
      const dmg = w ? w.damage : (toolDmg || (a.type === 'zombie' ? 7 : 10));
      makeNoise(a.x, a.y, w ? w.noiseDb : 45);
      sim.events.push({ type: 'melee', x: a.x, y: a.y, x2: foe.obj.x, y2: foe.obj.y, t: sim.time });
      damage(a, foe.obj, dmg * (0.85 + rng() * 0.3), true);
      if (w && --w.durability <= 0) { a.inventory.weapon = null; recalcCarry(a); }
    }
  }
  function drop(a) {
    if (!a.inventory.weapon || a.dropCooldown > 0) return;
    dropItem(a.inventory.weapon, a.x, a.y, 1.5);
    a.inventory.weapon = null; a.inventory.ammo = 0; a.dropCooldown = 1.5;
    recalcCarry(a);
  }

  function stepAgent(a, dt) {
    if (!a.alive) return;
    // percepção a 30Hz escalonada entre agentes (render 60fps: metade sente por frame)
    if (sim.time >= a._nextSense) { sense(a); a._nextSense = sim.time + 1 / 30; }
    const out = a.genome.activate(a.sensors);
    a.outputs = out;
    a.cooldown -= dt; a.dropCooldown -= dt; a.pickupCooldown -= dt;
    a.shooting = false;
    a.running = out[4] > 0.3;
    if (out[4] < -0.6) drop(a);
    // velocidade: base × individual × correr × carga × café
    const loadMul = 1 - clamp(a.carryKg / Math.max(1, a.maxLoadKg), 0, 1) * 0.22;
    const base = (a.type === 'healthy' ? 98 : 94) * a.speedFactor * loadMul *
      (a.running ? (a.type === 'healthy' ? 1.45 : 1.25) : 1) *
      (sim.time < a.boostUntil ? 1.1 : 1) * (a.energy < 15 ? 0.62 : a.energy < 35 ? 0.82 : 1) * (a.type === 'zombie' && sim.isNight() ? 1.12 : 1);
    const motor = a.motorNoise * (sim.time < a.drunkUntil ? 3 : 1);
    let mx = out[0] + (rng() * 2 - 1) * motor;
    let my = out[1] + (rng() * 2 - 1) * motor;
    if (mx < -1) mx = -1; else if (mx > 1) mx = 1;
    if (my < -1) my = -1; else if (my > 1) my = 1;
    const mag = Math.hypot(mx, my);
    if (mag > 1) { mx /= mag; my /= mag; }
    a.vx = mx * base; a.vy = my * base; a.speedMag = mag * base;
    if (mag > 0.05) a.angle = Math.atan2(my, mx);
    a.x += a.vx * dt; a.y += a.vy * dt;
    collideWalls(a);
    a.action = a.running ? 'run' : (mag > 0.1 ? 'walk' : 'idle');
    if (out[2] > 0.25) pickup(a); // limiar: gen1 não age metade do tempo por acaso
    if (out[3] > 0.25) attack(a);

    const drain = (a.running ? 1.6 : 1) * a.drainMul;
    // sono: cansa acordado; descansa parado dentro de prédio (abrigo)
    const resting = a.indoors && mag < 0.12 && a.type === 'healthy';
    a.energy = clamp(a.energy + (resting ? 3.2 : -(a.running ? 0.55 : 0.34)) * dt, 0, 100);
    if (a.infection > 0) {
      a.infection = clamp(a.infection + dt * 0.55, 0, 100);
      a.health -= dt * (a.infection / 100) * 1.6;
      if (a.health <= 0 && a.alive) { damage(null, a, 9999); return; }
    }
    if (a.type === 'healthy') {
      a.hunger = clamp(a.hunger - 0.17 * drain * dt, 0, 100);
      a.thirst = clamp(a.thirst - 0.24 * drain * dt, 0, 100);
      if (a.hunger <= 0) a.health -= 2.5 * dt;
      if (a.thirst <= 0) a.health -= 2.5 * dt;
      if (a.health <= 0 && a.alive) damage(null, a, 9999);
    } else {
      a.hunger = clamp(a.hunger - 0.30 * dt, 0, 100);
      a.thirst = clamp(a.thirst - 0.08 * dt, 0, 100);
      if (a.hunger <= 0) a.health -= 1.5 * dt;
      if (a.health <= 0 && a.alive) damage(null, a, 9999);
    }
    if (!a.alive) return;

    if (a.type === 'healthy') {
      a.fitness += dt * 0.85; // sobreviver é o objetivo
      const nz = a._nearZombie;
      const dz = nz.obj && nz.obj.alive ? nz.dist : 900;
      a.fitness += dt * 2.8 * Math.max(0, dz / (dz + 120) - 0.55); // distância de zumbi
      if (a.hunger <= 0 || a.thirst <= 0) a.fitness -= dt * 1.5; // fome/sede
      a.fitness += dt * 0.35 * Math.min(a.hunger, a.thirst, a.energy) / 100; // necessidades em dia
      if (sim.isNight() && a.indoors) a.fitness += dt * 0.5; // abrigo à noite
      if (a.infection > 0) a.fitness -= dt * a.infection / 100;
      /* Shaping de direção (só recompensa; quem decide é a rede), espelho do
         chase do zumbi: sem gradiente direcional, fugir/buscar demora demais
         pra emergir e a curva fica invisível. Gate por necessidade/perigo
         pra não virar farm de andar em círculo. */
      if (nz.obj && dz > 30 && dz < 280) // fugir na direção certa com zumbi perto
        a.fitness += dt * 8.0 * Math.max(0, -((a.vx * nz.dx + a.vy * nz.dy) / (nz.dist * 95 * 1.45)) - 0.4) * (1 - dz / 280);
      const need = Math.max(a.hunger < 50 ? 1 - a.hunger / 50 : 0,
                            a.thirst < 50 ? 1 - a.thirst / 50 : 0);
      if (need > 0 && a._nearFood.obj && a._nearFood.dist > 30) // buscar comida/bebida com fome/sede
        a.fitness += dt * 10.0 * need * Math.max(0, ((a.vx * a._nearFood.dx + a.vy * a._nearFood.dy) / (a._nearFood.dist * 95 * 1.45)) - 0.4);
      if (!a.inventory.weapon && a._nearWeapon.obj && a._nearWeapon.dist > 30) // buscar arma desarmado
        a.fitness += dt * 10.0 * Math.max(0, ((a.vx * a._nearWeapon.dx + a.vy * a._nearWeapon.dy) / (a._nearWeapon.dist * 95 * 1.45)) - 0.4);
    } else {
      a.fitness += dt * 0.3; // tempo vivo
      const nh = a._nearHealthy;
      const dh = nh.obj && nh.obj.alive ? nh.dist : 900;
      const prox = Math.max(0, 1 - dh / 120);
      a.fitness += dt * 1.5 * prox * prox; // proximidade da presa
      if (nh.obj && dh > 35) { // perseguição na direção certa (acima do baseline aleatório)
        const align = (a.vx * nh.dx + a.vy * nh.dy) / (dh * 92 * 1.25);
        a.fitness += dt * 8.0 * Math.max(0, align - 0.5);
      }
      if (!a.inventory.weapon && a._nearWeapon.obj && a._nearWeapon.dist > 30 && dh > 200) {
        // sem presa perto, buscar arma (zumbi armado é o susto que aparece depois)
        const w = a._nearWeapon;
        a.fitness += dt * 3.0 * Math.max(0, (a.vx * w.dx + a.vy * w.dy) / (w.dist * 92 * 1.25) - 0.4);
      }
    }
  }
  let _sepStamp = 0;
  const _sepNext = [], _sepNext2 = [];
  function separate() { // colisao agente-agente via hash (ninguem atravessa)
    const agents = sim.agents;
    // Iteracao 0 varre todos; nas seguintes so quem foi empurrado (par sem
    // empurrado nao mudou de posicao desde a checagem anterior). Mesmo
    // criterio de parada (maxPush<0.05, teto 10) e mesmo resultado a menos
    // da ordem de resolucao dos pares.
    let active = agents, next = _sepNext;
   for (let iter = 0; iter < 10; iter++) { // pilha contra parede: correcao propaga ~1 agente/iter
    const stamp = ++_sepStamp;
    let maxPush = 0;
    next.length = 0;
    for (let ai = 0; ai < active.length; ai++) {
      const a = active[ai];
      if (!a.alive) continue;
      let ax = a.x, ay = a.y;
      const ar = a.radius, aidx = a._idx;
      let cx = (ax / ACELL) | 0, cy = (ay / ACELL) | 0;
      if (cx < 0) cx = 0; else if (cx >= agw) cx = agw - 1;
      if (cy < 0) cy = 0; else if (cy >= agh) cy = agh - 1;
      const gy0 = cy > 0 ? cy - 1 : 0, gy1 = cy < agh - 1 ? cy + 1 : agh - 1;
      const gx0 = cx > 0 ? cx - 1 : 0, gx1 = cx < agw - 1 ? cx + 1 : agw - 1;
      for (let gy = gy0; gy <= gy1; gy++) {
        const row = gy * agw;
        for (let gx = gx0; gx <= gx1; gx++) {
          const bucket = agentGrid[row + gx];
          for (let i = 0; i < bucket.length; i++) {
            const b = bucket[i];
            if (!b.alive || b === a) continue;
            // par uma vez por iteracao: na 0, idx maior; depois, se b tambem
            // esta ativo e tem idx menor, o par sai quando b for o "a"
            if (iter === 0 ? b._idx <= aidx : (b._sepStamp === stamp && b._idx < aidx)) continue;
            let dx = b.x - ax, dy = b.y - ay;
            const min = ar + b.radius, d2 = dx * dx + dy * dy;
            if (d2 >= min * min) continue;
            if (d2 < 1e-6) { dx = rng() - 0.5; dy = rng() - 0.5; }
            const d = Math.hypot(dx, dy) || 1, push = (min - d) / 2;
            const px = (dx / d) * push, py = (dy / d) * push;
            ax -= px; ay -= py;
            b.x += px; b.y += py;
            if (a._sepNextStamp !== stamp) { a._sepNextStamp = stamp; next.push(a); }
            if (b._sepNextStamp !== stamp) { b._sepNextStamp = stamp; next.push(b); }
            if (push > maxPush) maxPush = push;
          }
        }
      }
      a.x = ax; a.y = ay;
    }
    for (let i = 0; i < next.length; i++) {
      const a = next[i];
      if (a.alive) collideWalls(a);
      a._sepStamp = stamp + 1; // ativo na proxima iteracao (stamp dela)
    }
    if (maxPush < 0.05) break; // residual invisivel: nao gastar as 10 iteracoes
    active = next; next = next === _sepNext ? _sepNext2 : _sepNext;
   }
  }
  function checkTraps() {
    for (let i = sim.traps.length - 1; i >= 0; i--) {
      const trap = sim.traps[i];
      const radius = Math.max(20, (trap.stats.blastRadiusM || 1) * 4);
      for (const a of sim.agents) {
        if (!a.alive || a.type === trap.ownerType) continue;
        if (Math.hypot(a.x - trap.x, a.y - trap.y) < radius) {
          sim.traps.splice(i, 1);
          explode(trap.owner && trap.owner.alive ? trap.owner : null, trap.x, trap.y, trap.stats, trap.name);
          break;
        }
      }
    }
  }

  /* Evolução contínua (steady-state): quem morre é substituído por um filho
     dos melhores cérebros do próprio lado, sem resetar o mundo. Uma
     "geração" fecha a cada `size` substituições daquele lado. */
  const evo = {
    healthy: { scores: new Array(cfg.healthyCount).fill(null), window: [], replaced: 0 },
    zombie: { scores: new Array(cfg.zombieCount).fill(null), window: [], replaced: 0 },
  };
  function breed(type) {
    const pop = type === 'healthy' ? sim.healthyPop : sim.zombiePop;
    const ev = evo[type];
    const eff = i => {
      if (ev.scores[i] != null) return ev.scores[i];
      const a = sim.agents.find(x => x.type === type && x.slot === i);
      return a ? a.fitness : 0;
    };
    const tournament = () => {
      let best = (rng() * pop.size) | 0;
      for (let i = 0; i < 3; i++) { const c = (rng() * pop.size) | 0; if (eff(c) > eff(best)) best = c; }
      return pop.genomes[best];
    };
    const p1 = tournament(), p2 = tournament();
    let child = (p1 !== p2 && rng() < pop.crossoverRate)
      ? pop.crossover(eff(pop.genomes.indexOf(p1)) >= eff(pop.genomes.indexOf(p2)) ? p1 : p2,
                      eff(pop.genomes.indexOf(p1)) >= eff(pop.genomes.indexOf(p2)) ? p2 : p1)
      : p1.clone();
    child = pop.mutate(child);
    child.fitness = 0;
    return child;
  }
  function respawn(a) {
    const type = a.type, pop = type === 'healthy' ? sim.healthyPop : sim.zombiePop;
    const ev = evo[type];
    const life = Math.max(1, sim.time - a.bornAt);
    const score = a.fitness; // fitness da vida inteira (comparável: vidas longas pontuam mais)
    ev.scores[a.slot] = score;
    ev.window.push(score);
    ev.replaced++;
    if (type === 'healthy') sim.stats.replacementsH++; else sim.stats.replacementsZ++;
    const child = breed(type);
    pop.genomes[a.slot] = child;
    if (ev.replaced >= pop.size) {
      ev.replaced = 0;
      const avg = ev.window.reduce((x, y) => x + y, 0) / ev.window.length;
      const best = Math.max(...ev.window);
      ev.window = [];
      pop.generation++;
      const entry = { generation: pop.generation - 1, avg, best };
      (type === 'healthy' ? sim.stats.historyH : sim.stats.historyZ).push(entry);
      sim.stats.history.push({ generation: entry.generation,
        healthy: type === 'healthy' ? entry : (sim.stats.historyH[sim.stats.historyH.length-1] || {avg:0,best:0}),
        zombie: type === 'zombie' ? entry : (sim.stats.historyZ[sim.stats.historyZ.length-1] || {avg:0,best:0}) });
      sim.stats.healthyGeneration = sim.healthyPop.generation;
      sim.stats.zombieGeneration = sim.zombiePop.generation;
      sim.stats.generation = sim.healthyPop.generation;
      sim.events.push({ type: 'generation', side: type, generation: pop.generation, t: sim.time, txt: 'Nova geração ' + (type === 'healthy' ? 'de saudáveis' : 'de zumbis') + ': ' + pop.generation });
    }
    // renasce misturado no mapa, longe de multidão, corpo/inventário zerados
    const p = freePos(36, sim.width - 36, 90);
    a.genome = child; a.x = p.x; a.y = p.y; a.vx = a.vy = 0;
    a.alive = true; a.health = a.maxHealth; a.hunger = 72 + rng() * 24; a.thirst = 72 + rng() * 24; a.energy = 75 + rng() * 25; a.infection = 0;
    a.fitness = 0; a.kills = 0; a.damageDealt = 0; a.eaten = 0; a.bornAt = sim.time;
    a.generation = pop.generation;
    a.inventory = { weapon: null, ammo: 0, tool: null, armor: null, container: null, explosive: null, electronic: null, survival: null };
    a.ammoByCaliber = {}; a.armorSlots = {}; a.defense = 0; a.biteResist = 0;
    a.carryKg = 0; a.cooldown = 0; a.reloadUntil = 0; a.action = 'idle';
    a.angle = rng() * Math.PI * 2;
    collideWalls(a);
  }
  function endEpisode() { /* legado: mundo contínuo não reseta */ }

  sim.step = function (dt = 1 / 60) {
    dt = clamp(dt, 0.001, 0.1);
    sim.dt = dt; sim.time += dt; sim.episodeClock += dt;
    // poda in-place, sem alocar array novo por step
    let w = 0;
    for (let i = 0; i < sim.events.length; i++)
      if (sim.time - sim.events[i].t < 0.35) sim.events[w++] = sim.events[i];
    sim.events.length = w;
    w = 0;
    for (let i = 0; i < sim.noises.length; i++) {
      const n = sim.noises[i], age = sim.time - n.t;
      if (age < 3) { n.ageF = 1 / (1 + age * 1.5); sim.noises[w++] = n; }
    }
    sim.noises.length = w;
    for (const a of sim.agents) if (!a.alive && sim.time >= a.respawnAt) respawn(a);
    rebuildAgentGrid();
    for (const a of sim.agents) stepAgent(a, dt);
    for (let pass = 0; pass < 3; pass++) { // separar <-> parede até assentar
      rebuildAgentGrid();
      separate();
      for (const a of sim.agents) if (a.alive) collideWalls(a);
    }
    if (sim.traps.length) checkTraps();
    return sim;
  };
  sim.resetEpisode = resetEpisode;
  sim.evolveNow = function () { for (let i = 0; i < 3600; i++) sim.step(1/30); };
  resetEpisode();
  return sim;
}

const api = { createSim, SENSOR_NAMES, OUTPUT_NAMES, CATEGORY_WEIGHTS };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.Sim = api;
})();
