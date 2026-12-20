// Mundo: geração determinística (mesma seed = mesmo mapa para todos os
// jogadores), tiles, colisão e linha de visão.
import { LOOT } from './data.js';

export const TILE = 32;
export const MAP_W = 110, MAP_H = 110;

// Tipos de tile
export const T = {
  GRASS: 0, ROAD: 1, SIDEWALK: 2, FLOOR: 3, WALL: 4, DOOR: 5, WINDOW: 6,
  TREE: 7, FENCE: 8, WATER: 9, FLOOR_TILE: 10, DIRT: 11,
};
export const SOLID = new Set([T.WALL, T.TREE, T.FENCE, T.WATER]);
export const BLOCKS_VISION = new Set([T.WALL, T.TREE]);

// RNG determinístico (mulberry32) — essencial p/ multiplayer sem servidor.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export const hashSeed = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

export class World {
  constructor(seed) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.tiles = new Uint8Array(MAP_W * MAP_H);
    this.doors = new Map();      // "x,y" -> {x,y,open,hp,barricade}
    this.windows = new Map();    // "x,y" -> {x,y,broken,hp,barricade}
    this.containers = [];        // {id,x,y,kind,label,items:[{id,qty,dur?,mag?}],looted}
    this.cars = [];              // {id,x,y,angle,color,fuel,hp,alarm,containerId}
    this.buildings = [];         // {x,y,w,h,kind,name}
    this.explored = new Uint8Array(MAP_W * MAP_H);
    this.generate();
  }

  idx(x, y) { return y * MAP_W + x; }
  inBounds(x, y) { return x >= 0 && y >= 0 && x < MAP_W && y < MAP_H; }
  tileAt(x, y) { return this.inBounds(x, y) ? this.tiles[this.idx(x, y)] : T.TREE; }
  set(x, y, t) { if (this.inBounds(x, y)) this.tiles[this.idx(x, y)] = t; }
  key(x, y) { return x + ',' + y; }

  isSolidTile(x, y) {
    const t = this.tileAt(x, y);
    if (SOLID.has(t)) return true;
    if (t === T.DOOR) { const d = this.doors.get(this.key(x, y)); return !d || !d.open || d.barricade > 0; }
    if (t === T.WINDOW) { const w = this.windows.get(this.key(x, y)); return !w || (!w.broken && w.barricade >= 0) || w.barricade > 0; }
    return false;
  }
  blocksVisionTile(x, y) {
    const t = this.tileAt(x, y);
    if (BLOCKS_VISION.has(t)) return true;
    if (t === T.DOOR) { const d = this.doors.get(this.key(x, y)); return !d || !d.open; }
    if (t === T.WINDOW) { const w = this.windows.get(this.key(x, y)); return w && w.barricade > 1; }
    return false;
  }

  // Colisão círculo vs tiles sólidos (com deslize por eixo).
  collide(px, py, r) {
    const x0 = Math.floor((px - r) / TILE), x1 = Math.floor((px + r) / TILE);
    const y0 = Math.floor((py - r) / TILE), y1 = Math.floor((py + r) / TILE);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (!this.isSolidTile(tx, ty)) continue;
      const cx = Math.max(tx * TILE, Math.min(px, tx * TILE + TILE));
      const cy = Math.max(ty * TILE, Math.min(py, ty * TILE + TILE));
      if ((px - cx) ** 2 + (py - cy) ** 2 < r * r) return true;
    }
    // Carros também bloqueiam (exceto para quem está dirigindo — tratado fora).
    for (const car of this.cars) {
      if (Math.abs(car.x - px) > 70 || Math.abs(car.y - py) > 70) continue;
      const cos = Math.cos(-car.angle), sin = Math.sin(-car.angle);
      const dx = px - car.x, dy = py - car.y;
      const lx = dx * cos - dy * sin, ly = dx * sin + dy * cos;
      if (Math.abs(lx) < 34 + r * .6 && Math.abs(ly) < 17 + r * .6) return true;
    }
    return false;
  }
  tryMove(ent, dx, dy, r) {
    if (!this.collide(ent.x + dx, ent.y, r)) ent.x += dx;
    if (!this.collide(ent.x, ent.y + dy, r)) ent.y += dy;
  }

  // Linha de visão (DDA de Amanatides & Woo).
  hasLOS(x0, y0, x1, y1) {
    let tx = Math.floor(x0 / TILE), ty = Math.floor(y0 / TILE);
    const ex = Math.floor(x1 / TILE), ey = Math.floor(y1 / TILE);
    const dx = x1 - x0, dy = y1 - y0;
    const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(TILE / dx) : Infinity;
    const tdy = dy !== 0 ? Math.abs(TILE / dy) : Infinity;
    let tmx = dx !== 0 ? ((dx > 0 ? (tx + 1) * TILE - x0 : x0 - tx * TILE) / Math.abs(dx)) : Infinity;
    let tmy = dy !== 0 ? ((dy > 0 ? (ty + 1) * TILE - y0 : y0 - ty * TILE) / Math.abs(dy)) : Infinity;
    let guard = 0;
    while ((tx !== ex || ty !== ey) && guard++ < 200) {
      if (tmx < tmy) { tx += stepX; tmx += tdx; } else { ty += stepY; tmy += tdy; }
      if (tx === ex && ty === ey) break;
      if (this.blocksVisionTile(tx, ty)) return false;
    }
    return true;
  }
  // Distância até a primeira parede numa direção (p/ cone de visão).
  rayDist(x, y, angle, maxDist) {
    const step = 8;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    for (let d = step; d < maxDist; d += step) {
      const tx = Math.floor((x + cos * d) / TILE), ty = Math.floor((y + sin * d) / TILE);
      if (this.blocksVisionTile(tx, ty)) return d;
    }
    return maxDist;
  }

  // ---------- Geração ----------
  generate() {
    const R = this.rng;
    // Base: grama + floresta nas bordas
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const edge = Math.min(x, y, MAP_W - 1 - x, MAP_H - 1 - y);
      let t = T.GRASS;
      if (edge < 3 || (edge < 7 && R() < .55)) t = T.TREE;
      else if (R() < .012) t = T.TREE;
      this.set(x, y, t);
    }
    // Lago no canto
    for (let y = 88; y < 102; y++) for (let x = 6; x < 22; x++) {
      if (Math.hypot(x - 14, y - 95) < 7 + R() * 2) this.set(x, y, T.WATER);
    }
    // Ruas: cruz principal + ruas secundárias
    const roads = [];
    const roadH = (y, x0, x1) => { for (let x = x0; x <= x1; x++) for (let dy = -1; dy <= 1; dy++) { this.set(x, y + dy, T.ROAD); } roads.push({ horiz: true, at: y, from: x0, to: x1 }); };
    const roadV = (x, y0, y1) => { for (let y = y0; y <= y1; y++) for (let dx = -1; dx <= 1; dx++) { this.set(x + dx, y, T.ROAD); } roads.push({ horiz: false, at: x, from: y0, to: y1 }); };
    roadH(54, 6, 103); roadV(54, 6, 103);
    roadH(28, 14, 94); roadH(80, 14, 94);
    roadV(28, 14, 94); roadV(80, 14, 94);
    // Calçadas ao redor das ruas
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      if (this.tileAt(x, y) !== T.GRASS) continue;
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]])
        if (this.tileAt(x + dx, y + dy) === T.ROAD) { this.set(x, y, T.SIDEWALK); break; }
    }

    // Prédios em quadras entre as ruas
    const blocks = [
      [10, 10], [34, 10], [60, 10], [86, 10],
      [10, 34], [34, 34], [60, 34], [86, 34],
      [10, 60], [34, 60], [60, 60], [86, 60],
      [34, 86], [60, 86], [86, 86],
    ];
    const kinds = ['casa','casa','casa','mercado','casa','farmacia','casa','casa',
                   'casa','casa','loja_ferramentas','casa','casa','casa','deposito'];
    // Embaralha tipos especiais mantendo determinismo
    let cid = 0;
    blocks.forEach(([bx, by], i) => {
      const kind = kinds[i % kinds.length];
      const w = kind === 'casa' ? 11 + Math.floor(R() * 3) : 14;
      const h = kind === 'casa' ? 9 + Math.floor(R() * 3) : 11;
      this.buildBuilding(bx, by, w, h, kind, () => cid++);
    });
    // Casa-esconderijo de sobrevivente (loot bom, muitos zumbis perto)
    this.stashHouse = this.buildings[Math.floor(R() * this.buildings.length)];
    const stash = this.containers.find(c => Math.abs(c.x / TILE - (this.stashHouse.x + 2)) < 4 && Math.abs(c.y / TILE - (this.stashHouse.y + 2)) < 4);
    if (stash) { stash.kind = 'esconderijo'; stash.label = 'Esconderijo de sobrevivente'; stash.items = this.rollLoot('esconderijo'); }

    // Carros estacionados nas ruas
    const carColors = ['#7a2e2e', '#2e4a7a', '#5a5a5a', '#2e6b3a', '#8a7a2e', '#4a2e6b', '#a0a0a0', '#333'];
    for (let i = 0; i < 26; i++) {
      const road = roads[Math.floor(R() * roads.length)];
      const along = road.from + 3 + R() * (road.to - road.from - 6);
      const lane = (R() < .5 ? -1 : 1) * TILE * .85;
      const x = road.horiz ? along * TILE : road.at * TILE + lane;
      const y = road.horiz ? road.at * TILE + lane : along * TILE;
      const angle = road.horiz ? (lane > 0 ? 0 : Math.PI) : (lane > 0 ? Math.PI / 2 : -Math.PI / 2);
      const cont = { id: 'car' + i, x, y, kind: 'porta_malas', label: 'Porta-malas', items: this.rollLoot('porta_malas'), looted: false };
      this.containers.push(cont);
      this.cars.push({
        id: i, x, y, angle, color: carColors[Math.floor(R() * carColors.length)],
        fuel: R() < .18 ? 0 : 6 + R() * 34, // litros (tanque 40L)
        engine: 25 + R() * 70, tires: 30 + R() * 70, battery: R() < .15 ? R() * 4 : 35 + R() * 65,
        alarm: R() < .18, unlocked: R() < .3, containerId: cont.id,
        speed: 0, driverId: null, honkCd: 0,
      });
    }
    // Spawn: cruzamento central
    this.spawn = { x: 54.5 * TILE, y: 50.5 * TILE };
  }

  buildBuilding(x, y, w, h, kind, nextId) {
    const R = this.rng;
    const names = { casa: 'Casa', mercado: 'Mercadinho', farmacia: 'Farmácia', loja_ferramentas: 'Loja de ferramentas', deposito: 'Depósito' };
    this.buildings.push({ x, y, w, h, kind, name: names[kind] || 'Casa' });
    const floor = (kind === 'mercado' || kind === 'farmacia') ? T.FLOOR_TILE : T.FLOOR;
    for (let ty = y; ty < y + h; ty++) for (let tx = x; tx < x + w; tx++) {
      const border = tx === x || ty === y || tx === x + w - 1 || ty === y + h - 1;
      this.set(tx, ty, border ? T.WALL : floor);
    }
    // Parede interna dividindo cômodos (casas)
    if (kind === 'casa') {
      const midX = x + Math.floor(w / 2);
      for (let ty = y + 1; ty < y + h - 1; ty++) if (ty !== y + Math.floor(h / 2)) this.set(midX, ty, T.WALL);
    }
    // Porta da frente (sul) + porta dos fundos (norte)
    const doorX = x + 2 + Math.floor(R() * (w - 4));
    this.addDoor(doorX, y + h - 1);
    this.addDoor(x + 2 + Math.floor(R() * (w - 4)), y);
    // Janelas nas laterais
    for (let ty = y + 2; ty < y + h - 2; ty += 3) { this.addWindow(x, ty); this.addWindow(x + w - 1, ty); }
    for (let tx = x + 2; tx < x + w - 2; tx += 4) if (tx !== doorX) this.addWindow(tx, y + h - 1);
    // Caminho de terra até a porta
    for (let ty = y + h; ty < Math.min(y + h + 4, MAP_H); ty++)
      if (this.tileAt(doorX, ty) === T.GRASS) this.set(doorX, ty, T.DIRT);

    // Containers por tipo de prédio
    const spots = [];
    for (let ty = y + 1; ty < y + h - 1; ty++) for (let tx = x + 1; tx < x + w - 1; tx++)
      if (this.tileAt(tx, ty) === floor) spots.push([tx, ty]);
    const pick = () => spots.splice(Math.floor(R() * spots.length), 1)[0];
    const addCont = (kind2, label) => {
      if (!spots.length) return;
      const [tx, ty] = pick();
      this.containers.push({
        id: 'c' + nextId(), x: tx * TILE + 16, y: ty * TILE + 16, kind: kind2, label,
        items: this.rollLoot(kind2), looted: false,
      });
    };
    if (kind === 'casa') {
      addCont('geladeira', 'Geladeira'); addCont('armario_cozinha', 'Armário da cozinha');
      addCont('guarda_roupa', 'Guarda-roupa'); addCont('banheiro', 'Armário do banheiro');
      if (R() < .55) addCont('garagem', 'Caixas da garagem');
      if (R() < .18) addCont('armas', 'Cofre de armas');
    } else if (kind === 'mercado') {
      for (let i = 0; i < 6; i++) addCont('mercado', 'Prateleira do mercado');
      addCont('geladeira', 'Freezer');
    } else if (kind === 'farmacia') {
      for (let i = 0; i < 5; i++) addCont('farmacia', 'Prateleira da farmácia');
    } else if (kind === 'loja_ferramentas') {
      for (let i = 0; i < 5; i++) addCont('garagem', 'Prateleira de ferramentas');
    } else if (kind === 'deposito') {
      for (let i = 0; i < 5; i++) addCont('deposito', 'Caixote do depósito');
      addCont('armas', 'Caixa militar');
    }
  }

  addDoor(x, y) {
    this.set(x, y, T.DOOR);
    this.doors.set(this.key(x, y), { x, y, open: false, hp: 120, barricade: 0 });
  }
  addWindow(x, y) {
    if (this.tileAt(x, y) !== T.WALL) return;
    this.set(x, y, T.WINDOW);
    this.windows.set(this.key(x, y), { x, y, broken: false, hp: 40, barricade: 0 });
  }

  rollLoot(kind) {
    const table = LOOT[kind] || LOOT.zumbi;
    const R = this.rng;
    const items = [];
    const rolls = 2 + Math.floor(R() * 4);
    const totalWeight = table.reduce((s, e) => s + e[1], 0);
    for (let i = 0; i < rolls; i++) {
      let r = R() * totalWeight, chosen = table[0];
      for (const e of table) { r -= e[1]; if (r <= 0) { chosen = e; break; } }
      const qty = chosen[2] + Math.floor(R() * (chosen[3] - chosen[2] + 1));
      const existing = items.find(it => it.id === chosen[0]);
      if (existing) existing.qty += qty;
      else items.push({ id: chosen[0], qty });
    }
    return items;
  }

  containerById(id) { return this.containers.find(c => c.id === id); }
}
