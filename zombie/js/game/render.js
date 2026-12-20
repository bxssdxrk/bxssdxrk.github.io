// Renderização Canvas 2D: tiles procedurais, cone de visão com raycasting,
// fog of war (memória explorada), ciclo dia/noite e lanterna.
import { TILE, MAP_W, MAP_H, T } from './world.js';
import { itemDef } from './game.js';

const hash2 = (x, y) => { let h = (x * 374761393 + y * 668265263) ^ 0x5bf03635; h = (h ^ (h >> 13)) * 1274126177; return ((h ^ (h >> 16)) >>> 0) / 4294967295; };

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dark = document.createElement('canvas');
    this.camX = 0; this.camY = 0;
    this.vis = new Uint8Array(MAP_W * MAP_H);
    this.visT = 0;
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.w = innerWidth; this.h = innerHeight;
    this.canvas.width = this.w * dpr; this.canvas.height = this.h * dpr;
    this.dpr = dpr;
    this.dark.width = this.w; this.dark.height = this.h;
  }

  computeVisibility(game, dt) {
    this.visT -= dt;
    if (this.visT > 0) return;
    this.visT = 1 / 14;
    const p = game.player, world = game.world;
    const dark = game.darkness();
    const viewR = p.vehicleId != null ? 560 : 470 - dark * 130 + (p.flashlight ? 90 : 0);
    this.viewR = viewR;
    this.coneHalf = p.aim ? 0.62 : 1.05; // radianos
    this.vis.fill(0);
    const ctx0 = Math.floor((p.x - viewR) / TILE), ctx1 = Math.floor((p.x + viewR) / TILE);
    const cty0 = Math.floor((p.y - viewR) / TILE), cty1 = Math.floor((p.y + viewR) / TILE);
    for (let ty = Math.max(0, cty0); ty <= Math.min(MAP_H - 1, cty1); ty++) {
      for (let tx = Math.max(0, ctx0); tx <= Math.min(MAP_W - 1, ctx1); tx++) {
        const cx = tx * TILE + 16, cy = ty * TILE + 16;
        const d = Math.hypot(cx - p.x, cy - p.y);
        if (d > viewR) continue;
        const near = d < 74; // percepção ao redor (ouvido/proximidade)
        if (!near) {
          const ang = Math.atan2(cy - p.y, cx - p.x);
          let diff = ang - p.angle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          if (Math.abs(diff) > this.coneHalf) continue;
        }
        if (!world.hasLOS(p.x, p.y, cx, cy)) continue;
        const i = ty * MAP_W + tx;
        this.vis[i] = 1;
        world.explored[i] = 1;
      }
    }
  }
  tileVisible(x, y) {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return false;
    return this.vis[ty * MAP_W + tx] === 1;
  }

  draw(game, dt, now) {
    const { ctx } = this;
    const p = game.player, world = game.world;
    this.computeVisibility(game, dt);
    // Câmera segue o jogador (com leve antecipação na mira)
    const lookX = p.aim ? Math.cos(p.angle) * 70 : 0;
    const lookY = p.aim ? Math.sin(p.angle) * 70 : 0;
    this.camX += (p.x + lookX - this.w / 2 - this.camX) * Math.min(1, dt * 7);
    this.camY += (p.y + lookY - this.h / 2 - this.camY) * Math.min(1, dt * 7);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#10140d';
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.save();
    ctx.translate(-Math.round(this.camX), -Math.round(this.camY));

    const x0 = Math.max(0, Math.floor(this.camX / TILE) - 1);
    const y0 = Math.max(0, Math.floor(this.camY / TILE) - 1);
    const x1 = Math.min(MAP_W - 1, Math.ceil((this.camX + this.w) / TILE) + 1);
    const y1 = Math.min(MAP_H - 1, Math.ceil((this.camY + this.h) / TILE) + 1);

    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++)
      this.drawTile(game, tx, ty, now);

    // Telhados: prédios onde o jogador NÃO está dentro
    const ptx = Math.floor(p.x / TILE), pty = Math.floor(p.y / TILE);
    for (const b of world.buildings) {
      if (b.x + b.w < x0 || b.y + b.h < y0 || b.x > x1 || b.y > y1) continue;
      const inside = ptx >= b.x && ptx < b.x + b.w && pty >= b.y && pty < b.y + b.h;
      if (!inside) this.drawRoof(b);
    }

    // Containers (só visíveis / perto)
    for (const c of world.containers) {
      if (c.x < this.camX - 40 || c.y < this.camY - 40 || c.x > this.camX + this.w + 40 || c.y > this.camY + this.h + 40) continue;
      if (!this.tileVisible(c.x, c.y)) continue;
      this.drawContainer(c, now);
    }
    // Carros
    for (const car of world.cars) {
      if (Math.abs(car.x - p.x) > this.w / 2 + 120 || Math.abs(car.y - p.y) > this.h / 2 + 120) continue;
      if (!this.tileVisible(car.x, car.y) && Math.hypot(car.x - p.x, car.y - p.y) > 90) continue;
      this.drawCar(car, now);
    }
    // Zumbis: SOMENTE em linha de visão real
    for (const z of game.zombies) {
      if (Math.abs(z.x - p.x) > this.w / 2 + 60 || Math.abs(z.y - p.y) > this.h / 2 + 60) continue;
      if (!this.tileVisible(z.x, z.y)) continue;
      this.drawZombie(z, now);
    }
    // Jogadores remotos
    for (const rp of game.remotePlayers.values()) {
      if (rp.dead) continue;
      if (!this.tileVisible(rp.x, rp.y) && Math.hypot(rp.x - p.x, rp.y - p.y) > 90) continue;
      this.drawSurvivor(rp.x, rp.y, rp.angle, { name: rp.name, hp: rp.hp, crouch: rp.crouch, weapon: rp.weapon, flash: rp.flash, color: '#7a9cc4' });
    }
    // Jogador local (se não estiver dirigindo)
    if (p.vehicleId == null && !p.dead) {
      const w = game.equippedWeapon();
      this.drawSurvivor(p.x, p.y, p.angle, {
        crouch: p.crouch, weapon: w ? w.id : 'punho', swing: p.swingAnim,
        flash: p.flashlight, color: '#c4a35a', hurt: p.hurtCd > .35,
      });
    }
    // Tracers / partículas / textos
    ctx.strokeStyle = 'rgba(255,220,120,.85)'; ctx.lineWidth = 2;
    for (const t of game.tracers) { ctx.beginPath(); ctx.moveTo(t.x0, t.y0); ctx.lineTo(t.x1, t.y1); ctx.stroke(); }
    for (const pt of game.particles) { ctx.fillStyle = pt.color; ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 7); ctx.fill(); }
    ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center';
    for (const f of game.floaters) { ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y); }
    // Indicadores de barulho próximo (percepção)
    for (const n of game.noises) {
      if (n.radius < 200) continue;
      ctx.strokeStyle = `rgba(255,200,80,${.35 * (1 - n.t / 1.2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(n.x, n.y, 30 + n.t * 160, 0, 7); ctx.stroke();
    }
    ctx.restore();

    this.drawFogAndDarkness(game, x0, y0, x1, y1);
    if (game.raining) this.drawRain(now);
    // Vinheta de dano / pânico
    if (p.hurtCd > .3 || p.hp < 30) {
      const a = p.hurtCd > .3 ? .34 : .2 + Math.sin(now / 300) * .07;
      const g = ctx.createRadialGradient(this.w / 2, this.h / 2, this.h * .32, this.w / 2, this.h / 2, this.h * .75);
      g.addColorStop(0, 'rgba(160,0,0,0)'); g.addColorStop(1, `rgba(160,0,0,${a})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, this.w, this.h);
    }
  }

  drawTile(game, tx, ty, now) {
    const { ctx } = this;
    const world = game.world;
    const t = world.tileAt(tx, ty);
    const x = tx * TILE, y = ty * TILE;
    const h = hash2(tx, ty);
    switch (t) {
      case T.GRASS:
        ctx.fillStyle = h < .5 ? '#3d5a2e' : '#426131';
        ctx.fillRect(x, y, TILE, TILE);
        if (h > .82) { ctx.fillStyle = '#4d7038'; ctx.fillRect(x + h * 22, y + h * 18, 3, 6); ctx.fillRect(x + h * 10, y + h * 24, 3, 5); }
        if (h < .04) { ctx.fillStyle = '#c9c2a0'; ctx.beginPath(); ctx.arc(x + 16, y + 16, 2.2, 0, 7); ctx.fill(); }
        break;
      case T.DIRT:
        ctx.fillStyle = '#6b5636'; ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = 'rgba(0,0,0,.15)'; ctx.fillRect(x + h * 24, y + h * 20, 5, 3);
        break;
      case T.ROAD: {
        ctx.fillStyle = '#33363a'; ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = 'rgba(255,255,255,.05)'; ctx.fillRect(x + h * 26, y + h * 26, 4, 2);
        const horiz = world.tileAt(tx + 1, ty) === T.ROAD && world.tileAt(tx, ty + 2) !== T.ROAD;
        ctx.fillStyle = 'rgba(230,210,110,.55)';
        if (horiz && tx % 2 === 0) ctx.fillRect(x + 4, y + 15, 16, 2.5);
        if (!horiz && ty % 2 === 0) ctx.fillRect(x + 15, y + 4, 2.5, 16);
        break;
      }
      case T.SIDEWALK:
        ctx.fillStyle = '#7c7f7a'; ctx.fillRect(x, y, TILE, TILE);
        ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.strokeRect(x + .5, y + .5, TILE - 1, TILE - 1);
        break;
      case T.FLOOR:
        ctx.fillStyle = ty % 2 ? '#8a6b45' : '#83653f'; ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(x, y + 30, TILE, 2);
        break;
      case T.FLOOR_TILE:
        ctx.fillStyle = (tx + ty) % 2 ? '#b9bcb4' : '#9aa092'; ctx.fillRect(x, y, TILE, TILE);
        break;
      case T.WATER: {
        ctx.fillStyle = '#24506e'; ctx.fillRect(x, y, TILE, TILE);
        ctx.strokeStyle = 'rgba(160,210,240,.35)'; ctx.beginPath();
        ctx.moveTo(x + 4, y + 12 + Math.sin(now / 700 + tx) * 2); ctx.lineTo(x + 20, y + 12 + Math.sin(now / 700 + tx + 1) * 2); ctx.stroke();
        break;
      }
      case T.FENCE:
        ctx.fillStyle = '#3d5a2e'; ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = '#7a5c38'; ctx.fillRect(x, y + 10, TILE, 5); ctx.fillRect(x + 4, y + 4, 5, 24); ctx.fillRect(x + 23, y + 4, 5, 24);
        break;
      case T.TREE: {
        ctx.fillStyle = '#37512a'; ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = '#4a3620'; ctx.fillRect(x + 13, y + 16, 6, 12);
        const r = 15 + h * 6;
        ctx.fillStyle = '#2c4d22'; ctx.beginPath(); ctx.arc(x + 16, y + 14, r, 0, 7); ctx.fill();
        ctx.fillStyle = '#38602c'; ctx.beginPath(); ctx.arc(x + 11, y + 9, r * .62, 0, 7); ctx.fill();
        ctx.fillStyle = '#477a38'; ctx.beginPath(); ctx.arc(x + 19, y + 8, r * .4, 0, 7); ctx.fill();
        break;
      }
      case T.WALL: {
        // Parede com face superior (leve 3/4)
        ctx.fillStyle = '#5d5348'; ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = '#7d7160'; ctx.fillRect(x, y - 9, TILE, TILE - 6);
        ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(x, y + TILE - 8, TILE, 8);
        if (h > .7) { ctx.fillStyle = 'rgba(0,0,0,.14)'; ctx.fillRect(x + h * 20, y - 4, 8, 5); }
        break;
      }
      case T.DOOR: {
        const d = world.doors.get(world.key(tx, ty));
        ctx.fillStyle = '#83653f'; ctx.fillRect(x, y, TILE, TILE);
        ctx.save();
        ctx.translate(x + 3, y + TILE / 2);
        ctx.rotate(d && d.open ? -1.25 : 0);
        ctx.fillStyle = '#6e4a26'; ctx.fillRect(0, -3.5, TILE - 5, 7);
        ctx.fillStyle = '#c9a227'; ctx.beginPath(); ctx.arc(TILE - 10, 0, 2.4, 0, 7); ctx.fill();
        ctx.restore();
        if (d && d.barricade > 0) this.drawBarricade(x, y, d.barricade);
        if (d && d.hp <= 0) { ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fillRect(x, y, TILE, TILE); }
        break;
      }
      case T.WINDOW: {
        const w = world.windows.get(world.key(tx, ty));
        ctx.fillStyle = '#7d7160'; ctx.fillRect(x, y - 9, TILE, TILE - 6);
        ctx.fillStyle = w && w.broken ? '#2a3438' : 'rgba(150,200,230,.75)';
        ctx.fillRect(x + 5, y - 4, TILE - 10, TILE - 16);
        ctx.strokeStyle = '#4a4034'; ctx.lineWidth = 2;
        ctx.strokeRect(x + 5, y - 4, TILE - 10, TILE - 16);
        ctx.beginPath(); ctx.moveTo(x + 16, y - 4); ctx.lineTo(x + 16, y + TILE - 20); ctx.stroke();
        if (w && w.broken) {
          ctx.strokeStyle = 'rgba(220,240,255,.8)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x + 8, y); ctx.lineTo(x + 16, y + 10); ctx.lineTo(x + 24, y + 2); ctx.stroke();
        }
        if (w && w.barricade > 0) this.drawBarricade(x, y, w.barricade);
        break;
      }
    }
  }
  drawBarricade(x, y, n) {
    const { ctx } = this;
    ctx.fillStyle = '#9a7648';
    for (let i = 0; i < n; i++) {
      ctx.save();
      ctx.translate(x + 16, y + 6 + i * 7);
      ctx.rotate((i % 2 ? 1 : -1) * .06);
      ctx.fillRect(-17, -3, 34, 6);
      ctx.restore();
    }
  }
  drawRoof(b) {
    const { ctx } = this;
    const x = b.x * TILE, y = b.y * TILE, w = b.w * TILE, h = b.h * TILE;
    const colors = { casa: '#6e3b30', mercado: '#3e5a6e', farmacia: '#3e6e52', loja_ferramentas: '#6e5a2e', deposito: '#555a60' };
    ctx.fillStyle = colors[b.kind] || '#6e3b30';
    ctx.fillRect(x + 2, y - 8, w - 4, h - 2);
    ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 3;
    ctx.strokeRect(x + 2, y - 8, w - 4, h - 2);
    ctx.strokeStyle = 'rgba(255,255,255,.09)'; ctx.lineWidth = 1;
    for (let i = 1; i < b.h; i++) { ctx.beginPath(); ctx.moveTo(x + 4, y - 8 + i * TILE); ctx.lineTo(x + w - 4, y - 8 + i * TILE); ctx.stroke(); }
    // Placa dos comércios
    if (b.kind !== 'casa') {
      ctx.fillStyle = 'rgba(10,14,9,.82)';
      const label = { mercado: '🛒 MERCADINHO', farmacia: '💊 FARMÁCIA', loja_ferramentas: '🔧 FERRAMENTAS', deposito: '📦 DEPÓSITO' }[b.kind];
      ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center';
      const tw = ctx.measureText(label).width + 18;
      ctx.fillRect(x + w / 2 - tw / 2, y + h / 2 - 13, tw, 26);
      ctx.fillStyle = '#e8e6da'; ctx.fillText(label, x + w / 2, y + h / 2 + 5);
    }
  }
  drawContainer(c, now) {
    const { ctx } = this;
    const icons = { geladeira: '🧊', armario_cozinha: '🗄️', guarda_roupa: '🚪', banheiro: '🪥', farmacia: '💊',
      mercado: '🛒', garagem: '🧰', deposito: '📦', armas: '🔐', porta_malas: '🧳', zumbi: '🧟', esconderijo: '⭐' };
    if (c.kind === 'porta_malas') return; // desenhado no carro
    const bob = Math.sin(now / 500 + c.x) * 1.5;
    ctx.font = '19px system-ui'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(c.x, c.y + 9, 13, 5, 0, 0, 7); ctx.fill();
    ctx.fillText(icons[c.kind] || '📦', c.x, c.y + 6 + bob);
    if (c.items.length === 0) { ctx.font = '10px system-ui'; ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillText('vazio', c.x, c.y + 20); }
  }
  drawCar(car, now) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    ctx.fillStyle = 'rgba(0,0,0,.4)';
    ctx.beginPath(); ctx.ellipse(2, 4, 36, 18, 0, 0, 7); ctx.fill();
    // Rodas (pneu furado = roda menor/torta)
    ctx.fillStyle = '#151515';
    const wheel = (x, y) => { const r = car.tires < 18 ? 4.5 : 6.5; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
    wheel(22, -16); wheel(22, 16); wheel(-22, -16); wheel(-22, 16);
    // Carroceria
    ctx.fillStyle = car.color;
    ctx.beginPath(); ctx.roundRect(-34, -16, 68, 32, 9); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.13)';
    ctx.beginPath(); ctx.roundRect(-34, -16, 68, 11, 9); ctx.fill();
    // Cabine/vidros
    ctx.fillStyle = '#1c2a33';
    ctx.beginPath(); ctx.roundRect(-13, -13, 30, 26, 6); ctx.fill();
    ctx.fillStyle = 'rgba(160,210,240,.5)';
    ctx.fillRect(11, -12, 5, 24); ctx.fillRect(-12, -12, 4, 24);
    // Faróis acesos se dirigindo à noite
    if (car.driverId) {
      ctx.fillStyle = 'rgba(255,240,170,.9)';
      ctx.beginPath(); ctx.arc(34, -10, 3.4, 0, 7); ctx.arc(34, 10, 3.4, 0, 7); ctx.fill();
    }
    // Dano visual
    if (car.engine < 35) {
      ctx.fillStyle = 'rgba(40,40,40,.55)';
      ctx.beginPath(); ctx.arc(24 + Math.sin(now / 240) * 3, -6 - (now / 90) % 14, 5 + (now / 90) % 6, 0, 7); ctx.fill();
    }
    ctx.restore();
  }
  drawSurvivor(x, y, angle, { name, hp, crouch, weapon, swing = 0, flash, color, hurt } = {}) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,.4)';
    ctx.beginPath(); ctx.ellipse(0, 10, 13, 5.5, 0, 0, 7); ctx.fill();
    ctx.rotate(angle);
    const s = crouch ? .82 : 1;
    ctx.scale(s, s);
    // Braços + arma
    const swingA = swing > 0 ? Math.sin((1 - swing) * Math.PI) * 1.5 - .7 : .25;
    ctx.strokeStyle = '#c9a37a'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(4, -8); ctx.lineTo(15, -6); ctx.stroke();
    ctx.save();
    ctx.translate(10, 7); ctx.rotate(swingA);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(11, 2); ctx.stroke();
    const def = itemDef(weapon || 'punho');
    ctx.font = '15px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(def.icon, 17, 6);
    ctx.restore();
    // Corpo e cabeça
    ctx.fillStyle = hurt ? '#c44a3a' : color;
    ctx.beginPath(); ctx.arc(0, 0, 12.5, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    ctx.beginPath(); ctx.arc(-3, 0, 12.5, Math.PI * .55, Math.PI * 1.45); ctx.fill();
    ctx.fillStyle = '#d9b48c';
    ctx.beginPath(); ctx.arc(2, 0, 7.2, 0, 7); ctx.fill();
    ctx.fillStyle = '#3a2c1c';
    ctx.beginPath(); ctx.arc(-1, 0, 7.2, Math.PI * .5, Math.PI * 1.5); ctx.fill();
    if (flash) { ctx.font = '12px system-ui'; ctx.fillText('🔦', 16, -9); }
    ctx.restore();
    if (name) {
      ctx.font = 'bold 11.5px system-ui'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      const tw = ctx.measureText(name).width + 10;
      ctx.fillRect(x - tw / 2, y - 34, tw, 15);
      ctx.fillStyle = '#fff'; ctx.fillText(name, x, y - 23);
      if (hp != null && hp < 100) {
        ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(x - 16, y - 18, 32, 4);
        ctx.fillStyle = hp > 40 ? '#7ec850' : '#e0453a'; ctx.fillRect(x - 16, y - 18, 32 * hp / 100, 4);
      }
    }
  }
  drawZombie(z, now) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(z.x, z.y);
    if (z.state === 'dead') {
      ctx.rotate(z.angle);
      ctx.fillStyle = 'rgba(60,10,14,.65)';
      ctx.beginPath(); ctx.ellipse(0, 0, 22, 13, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#4a5540';
      ctx.beginPath(); ctx.ellipse(0, 0, 16, 9, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#7a8a68';
      ctx.beginPath(); ctx.arc(15, 0, 6.5, 0, 7); ctx.fill();
      ctx.restore();
      return;
    }
    ctx.fillStyle = 'rgba(0,0,0,.4)';
    ctx.beginPath(); ctx.ellipse(0, 10, 13, 5.5, 0, 0, 7); ctx.fill();
    ctx.rotate(z.angle);
    const big = z.kind === 'brutamontes' ? 1.35 : 1;
    ctx.scale(big, big);
    if (z.state === 'down') {
      ctx.fillStyle = z.shirt;
      ctx.beginPath(); ctx.ellipse(0, 0, 17, 10, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#8a9a72';
      ctx.beginPath(); ctx.arc(15, 0, 7, 0, 7); ctx.fill();
      ctx.strokeStyle = '#8a9a72'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
      const flail = Math.sin(now / 160 + z.id) * 6;
      ctx.beginPath(); ctx.moveTo(6, -8); ctx.lineTo(18, -13 + flail); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(6, 8); ctx.lineTo(18, 13 - flail); ctx.stroke();
      ctx.restore();
      return;
    }
    // Braços esticados para frente, balançando
    const sway = Math.sin(z.anim) * 3.5;
    ctx.strokeStyle = '#8a9a72'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(5, -8); ctx.lineTo(21, -9 + sway); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(5, 8); ctx.lineTo(21, 9 - sway); ctx.stroke();
    ctx.fillStyle = z.shirt;
    ctx.beginPath(); ctx.arc(0, 0, 12.5, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(90,16,20,.5)';
    ctx.beginPath(); ctx.arc(4, 3, 6, 0, 7); ctx.fill();
    ctx.fillStyle = '#93a67c';
    ctx.beginPath(); ctx.arc(2, 0, 7.2, 0, 7); ctx.fill();
    ctx.fillStyle = '#5a6b4a';
    ctx.beginPath(); ctx.arc(-1, 0, 7.2, Math.PI * .5, Math.PI * 1.5); ctx.fill();
    // Olhos vermelhos quando perseguindo
    if (z.state === 'chase') {
      ctx.fillStyle = '#ff3b30';
      ctx.beginPath(); ctx.arc(7.5, -2.6, 1.5, 0, 7); ctx.arc(7.5, 2.6, 1.5, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  drawFogAndDarkness(game, x0, y0, x1, y1) {
    const { ctx } = this;
    const p = game.player, world = game.world;
    // Fog of war: inexplorado = preto; explorado fora de visão = dessaturado/escuro
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const i = ty * MAP_W + tx;
      if (this.vis[i]) continue;
      const sx = tx * TILE - this.camX, sy = ty * TILE - this.camY;
      if (!world.explored[i]) {
        ctx.fillStyle = '#05070a';
        ctx.fillRect(sx, sy, TILE + 1, TILE + 1);
      } else {
        ctx.fillStyle = 'rgba(18,24,38,.62)';
        ctx.fillRect(sx, sy, TILE + 1, TILE + 1);
      }
    }
    // Escuridão da noite com cone de visão recortado
    const dark = game.darkness();
    if (dark <= .02) return;
    const dctx = this.dark.getContext('2d');
    dctx.clearRect(0, 0, this.w, this.h);
    dctx.fillStyle = `rgba(3,5,14,${.93 * dark})`;
    dctx.fillRect(0, 0, this.w, this.h);
    dctx.globalCompositeOperation = 'destination-out';
    const px = p.x - this.camX, py = p.y - this.camY;
    // Halo ao redor do jogador
    let g = dctx.createRadialGradient(px, py, 8, px, py, p.flashlight ? 120 : 86);
    g.addColorStop(0, 'rgba(0,0,0,.96)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    dctx.fillStyle = g;
    dctx.beginPath(); dctx.arc(px, py, p.flashlight ? 120 : 86, 0, 7); dctx.fill();
    // Cone de visão (polígono de raycasting)
    const range = p.flashlight ? 520 : 300;
    const half = p.flashlight ? .48 : this.coneHalf || 1.05;
    dctx.beginPath();
    dctx.moveTo(px, py);
    const rays = 42;
    for (let i = 0; i <= rays; i++) {
      const a = p.angle - half + (2 * half * i) / rays;
      const d = world.rayDist(p.x, p.y, a, range);
      dctx.lineTo(px + Math.cos(a) * d, py + Math.sin(a) * d);
    }
    dctx.closePath();
    const cg = dctx.createRadialGradient(px, py, 30, px, py, range);
    cg.addColorStop(0, `rgba(0,0,0,${p.flashlight ? .97 : .8})`);
    cg.addColorStop(1, 'rgba(0,0,0,0)');
    dctx.fillStyle = cg;
    dctx.fill();
    // Faróis do carro
    if (p.vehicleId != null) {
      dctx.beginPath();
      dctx.moveTo(px, py);
      for (let i = 0; i <= 24; i++) {
        const a = p.angle - .42 + (.84 * i) / 24;
        const d = world.rayDist(p.x, p.y, a, 560);
        dctx.lineTo(px + Math.cos(a) * d, py + Math.sin(a) * d);
      }
      dctx.closePath();
      dctx.fillStyle = 'rgba(0,0,0,.92)';
      dctx.fill();
    }
    dctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.dark, 0, 0);
    // Tom quente da lanterna
    if (p.flashlight) {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      const wg = ctx.createRadialGradient(px, py, 20, px, py, 420);
      wg.addColorStop(0, 'rgba(255,214,140,.5)');
      wg.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = wg;
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.restore();
    }
  }
  drawRain(now) {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(170,200,235,.4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < 130; i++) {
      const x = (hash2(i, Math.floor(now / 90)) * (this.w + 80) + now * .35) % (this.w + 80) - 40;
      const y = (hash2(Math.floor(now / 90), i) * this.h + now * .9) % this.h;
      ctx.moveTo(x, y); ctx.lineTo(x - 4, y + 13);
    }
    ctx.stroke();
  }

  drawMinimap(canvas, game) {
    const ctx = canvas.getContext('2d');
    const S = canvas.width, scale = S / MAP_W;
    ctx.fillStyle = '#0a0d08'; ctx.fillRect(0, 0, S, S);
    const world = game.world;
    for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
      if (!world.explored[ty * MAP_W + tx]) continue;
      const t = world.tileAt(tx, ty);
      ctx.fillStyle = t === T.ROAD ? '#4a4e52' : t === T.WALL || t === T.DOOR || t === T.WINDOW ? '#8a7a5e'
        : t === T.TREE ? '#27401e' : t === T.WATER ? '#24506e' : t === T.FLOOR || t === T.FLOOR_TILE ? '#6e5a3e' : '#33502a';
      ctx.fillRect(tx * scale, ty * scale, scale + .6, scale + .6);
    }
    // Jogador + remotos
    ctx.fillStyle = '#ffd24a';
    ctx.beginPath(); ctx.arc(game.player.x / TILE * scale, game.player.y / TILE * scale, 3, 0, 7); ctx.fill();
    ctx.fillStyle = '#7ec8ff';
    for (const rp of game.remotePlayers.values()) {
      ctx.beginPath(); ctx.arc(rp.x / TILE * scale, rp.y / TILE * scale, 2.6, 0, 7); ctx.fill();
    }
  }
}
