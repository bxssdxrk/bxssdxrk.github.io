// Interface: HUD, moodles, hotbar, painel de mochila/saque/carro, toasts, chat.
import { itemDef, condOf } from './game.js';
import { WEAPONS, ITEMS, CLOTHING, BACKPACKS, isGun } from './data.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class UI {
  constructor(game, callbacks) {
    this.game = game;
    this.cb = callbacks; // {onTake,onTakeAll,onUse,onCook,onRepair,onDrop,onCarAction,onSleep}
    this.panelMode = null; // 'inventory' | container | car
    this.hudT = 0;
    $('panel-close').onclick = () => this.closePanel();
    // Painel do carro (dashboard) criado dinamicamente
    const dash = document.createElement('div');
    dash.id = 'dashboard';
    dash.className = 'hidden';
    dash.style.cssText = 'position:fixed;left:50%;bottom:76px;transform:translateX(-50%);z-index:6;' +
      'background:rgba(10,14,9,.85);border:1px solid rgba(255,255,255,.16);border-radius:14px;' +
      'padding:8px 18px;font-size:14px;display:flex;gap:16px;pointer-events:none;white-space:nowrap';
    document.body.appendChild(dash);
    this.dash = dash;
  }

  toast(msg, kind = '') {
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.textContent = msg;
    const box = $('toasts');
    box.appendChild(el);
    while (box.children.length > 6) box.firstChild.remove();
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .5s'; setTimeout(() => el.remove(), 520); }, 5200);
  }
  chat(name, text, self = false) {
    const el = document.createElement('div');
    el.innerHTML = `<b style="color:${self ? '#ffd24a' : '#7ec8ff'}">${esc(name)}:</b> ${esc(text)}`;
    const box = $('chatlog');
    box.appendChild(el);
    while (box.children.length > 6) box.firstChild.remove();
    setTimeout(() => el.remove(), 12000);
  }
  prompt(text) {
    const el = $('prompt');
    if (!text) { el.classList.add('hidden'); return; }
    el.textContent = text;
    el.classList.remove('hidden');
  }

  update(dt) {
    this.hudT -= dt;
    if (this.hudT > 0) return;
    this.hudT = .12;
    const g = this.game, p = g.player;
    const hh = String(Math.floor(g.time)).padStart(2, '0');
    const mm = String(Math.floor((g.time % 1) * 60)).padStart(2, '0');
    const icon = g.raining ? '🌧️' : g.darkness() > .7 ? '🌙' : g.darkness() > .1 ? '🌆' : '☀️';
    $('clock').textContent = `${icon} Dia ${g.day} · ${hh}:${mm}${g.power ? '' : ' · ⚡sem energia'}`;
    $('kills').textContent = `🧟 ${g.kills}`;
    const setBar = (id, v) => { $(id).style.width = Math.max(0, Math.min(100, v)) + '%'; };
    setBar('bar-hp', p.hp); setBar('bar-st', p.stamina); setBar('bar-food', p.hunger);
    setBar('bar-water', p.thirst); setBar('bar-sleep', p.sleep);
    // Moodles
    $('moodles').innerHTML = g.moodles().map(m =>
      `<div class="moodle ${m.good ? 'good' : 'bad'}" title="${esc(m.desc)}">${m.icon} ${esc(m.name)}</div>`).join('');
    // Hotbar
    $('hotbar').innerHTML = p.hotbar.map((wid, i) => {
      if (!wid) return `<div class="slot"><span class="num">${i + 1}</span></div>`;
      const inst = g.invFind(wid);
      const def = WEAPONS[wid];
      const cond = inst ? condOf(inst) : 0;
      const extra = inst && isGun(wid) ? `${inst.mag}/${def.mag}${inst.jammed ? ' ⚠️' : ''}` : def.name;
      return `<div class="slot ${i === p.selSlot ? 'sel' : ''}" data-slot="${i}">
        <span class="num">${i + 1}</span>${def.icon}<small>${esc(extra)}</small>
        <span class="dur"><i style="width:${cond}%;background:${cond > 45 ? '#7ec850' : cond > 20 ? '#e8b93c' : '#e0453a'}"></i></span></div>`;
    }).join('');
    document.querySelectorAll('#hotbar .slot').forEach(el => {
      el.onclick = () => { if (el.dataset.slot != null) this.cb.onSlot?.(+el.dataset.slot); };
    });
    // Dashboard do carro
    if (p.vehicleId != null) {
      const car = g.world.cars[p.vehicleId];
      const kmh = Math.round(Math.abs(car.speed) * .36);
      const bar = (label, v, max = 100) =>
        `${label} <b style="color:${v / max > .45 ? '#7ec850' : v / max > .2 ? '#e8b93c' : '#e0453a'}">${Math.round(v)}${max === 40 ? 'L' : '%'}</b>`;
      this.dash.innerHTML = `<span>🚗 <b>${kmh} km/h</b></span><span>${bar('⛽', car.fuel, 40)}</span>` +
        `<span>${bar('⚙️ motor', car.engine)}</span><span>${bar('🛞 pneus', car.tires)}</span><span>${bar('🔋', car.battery)}</span>`;
      this.dash.classList.remove('hidden');
    } else this.dash.classList.add('hidden');
    // Lista de jogadores
    const list = $('players-list');
    if (g.remotePlayers.size) {
      list.innerHTML = `<b>👥 Na sala</b><br>🟢 ${esc(p.name)} (você)` +
        [...g.remotePlayers.values()].map(rp => `<br>${rp.dead ? '☠️' : '🟢'} ${esc(rp.name)}`).join('');
      list.classList.remove('hidden');
    } else list.classList.add('hidden');
    if (this.panelMode) this.renderPanel();
  }

  // ---------- Painéis ----------
  openInventory() { this.panelMode = 'inventory'; $('panel').classList.remove('hidden'); this.renderPanel(); }
  openContainer(cont) { this.panelMode = cont; $('panel').classList.remove('hidden'); this.renderPanel(); }
  openCar(car) { this.panelMode = { car }; $('panel').classList.remove('hidden'); this.renderPanel(); }
  closePanel() { this.panelMode = null; $('panel').classList.add('hidden'); }
  get panelOpen() { return !!this.panelMode; }

  itemRow(inst, buttons) {
    const def = itemDef(inst.id);
    const cond = condOf(inst);
    const bits = [];
    if (WEAPONS[inst.id]) {
      bits.push(isGun(inst.id) ? `munição ${inst.mag}/${def.mag}${inst.jammed ? ' · EMPERRADA' : ''}` : `dano ${def.dmg}`);
      bits.push(`condição ${Math.round(cond)}%`);
    }
    if (CLOTHING[inst.id]) bits.push(`proteção ${def.armor} · condição ${Math.round(cond)}%`);
    if (BACKPACKS[inst.id]) bits.push(`+${def.capacity}kg · condição ${Math.round(cond)}%`);
    if (inst.id === 'lanterna') bits.push(`bateria ${Math.round(inst.battery)}%`);
    if (inst.id === 'galao') bits.push(`${(inst.fuel || 0).toFixed(0)}L de gasolina`);
    if (inst.fresh != null) bits.push(inst.fresh <= 0 ? '🤢 ESTRAGADO' : `fresco por ~${inst.fresh.toFixed(0)}d`);
    bits.push(`${(def.weight * inst.qty).toFixed(1)}kg`);
    return `<div class="inv-row"><span class="ic">${def.icon}</span>
      <span class="nm">${esc(def.name)}${inst.qty > 1 ? ' ×' + inst.qty : ''}<small>${bits.join(' · ')}</small></span>
      ${buttons}</div>`;
  }

  renderPanel() {
    const g = this.game, p = g.player;
    const body = $('panel-body');
    if (this.panelMode === 'inventory') {
      $('panel-title').textContent = `🎒 Mochila de ${p.name}`;
      const w = g.carryWeight(), cap = g.carryCapacity();
      let html = `<div>Peso: <b>${w.toFixed(1)} / ${cap.toFixed(1)} kg</b>${p.backpack ? ` · ${itemDef(p.backpack.id).icon} ${itemDef(p.backpack.id).name} (${Math.round(p.backpack.cond)}%)` : ' · sem mochila'}</div>
        <div class="weightbar"><i class="${w > cap ? 'over' : ''}" style="width:${Math.min(100, w / cap * 100)}%"></i></div>`;
      // Roupas vestidas
      const worn = Object.entries(p.clothing).filter(([, c]) => c);
      if (worn.length) {
        html += `<div class="inv-sec"><h3>Vestindo</h3>` + worn.map(([slot, c]) =>
          this.itemRow({ id: c.id, qty: 1, cond: c.cond }, `<span style="color:#9a9884;font-size:12px">${slot}</span>`)).join('') + `</div>`;
      }
      // Ferimentos
      if (p.wounds.length) {
        html += `<div class="inv-sec"><h3>🩸 Ferimentos</h3>` + p.wounds.map(w =>
          `<div class="wound">${w.kind} — ${w.part}${w.bleeding ? ' · sangrando' : ''}${w.bandaged ? ' · enfaixado' : ''}${w.disinfected ? ' · desinfetado' : ''}${w.infectedWound ? ' · ⚠️ infeccionado' : ''}</div>`).join('') + `</div>`;
      }
      if (p.infected > 6) html += `<div class="wound">☣️ Sintomas estranhos: febre, fome e sede aumentando…</div>`;
      const groups = [
        ['Armas', i => WEAPONS[i.id]],
        ['Comida e bebida', i => ['food', 'drink'].includes(itemDef(i.id).type)],
        ['Medicina', i => itemDef(i.id).type === 'med'],
        ['Roupas e mochilas', i => CLOTHING[i.id] || BACKPACKS[i.id]],
        ['Ferramentas e materiais', () => true],
      ];
      const shown = new Set();
      for (const [title, filter] of groups) {
        const items = p.inventory.filter(i => !shown.has(i) && filter(i));
        if (!items.length) continue;
        items.forEach(i => shown.add(i));
        html += `<div class="inv-sec"><h3>${title}</h3>` + items.map(inst => {
          const def = itemDef(inst.id);
          let btns = `<button data-use="${inst.id}">Usar</button>`;
          if (def.cookTo) btns += `<button data-cook="${inst.id}">🍳 Cozinhar</button>`;
          if (condOf(inst) < 98 && (WEAPONS[inst.id] || CLOTHING[inst.id] || BACKPACKS[inst.id] || def.type === 'tool'))
            btns += `<button data-repair="${inst.id}">🔧 Reparar</button>`;
          btns += `<button data-drop="${inst.id}">Largar</button>`;
          return this.itemRow(inst, btns);
        }).join('') + `</div>`;
      }
      if (g.insideBuilding())
        html += `<button id="btn-sleep" style="width:100%;padding:11px">😴 Dormir (7h) — dentro de casa</button>`;
      body.innerHTML = html;
      body.querySelectorAll('[data-use]').forEach(b => b.onclick = () => { this.cb.onUse?.(b.dataset.use); this.renderPanel(); });
      body.querySelectorAll('[data-cook]').forEach(b => b.onclick = () => { this.cb.onCook?.(b.dataset.cook); });
      body.querySelectorAll('[data-repair]').forEach(b => b.onclick = () => { this.cb.onRepair?.(b.dataset.repair); this.renderPanel(); });
      body.querySelectorAll('[data-drop]').forEach(b => b.onclick = () => { this.cb.onDrop?.(b.dataset.drop); this.renderPanel(); });
      const sb = $('btn-sleep'); if (sb) sb.onclick = () => { this.closePanel(); this.cb.onSleep?.(); };
      return;
    }
    if (this.panelMode?.car) {
      const car = this.panelMode.car;
      $('panel-title').textContent = '🚗 Veículo';
      const row = (icon, label, v, max, action, need) =>
        `<div class="inv-row"><span class="ic">${icon}</span><span class="nm">${label}
          <small>${Math.round(v)}${max === 40 ? 'L' : '%'}${need ? ' · precisa: ' + need : ''}</small></span>
          <button data-car="${action}">${action === 'enter' ? 'Dirigir' : action === 'trunk' ? 'Porta-malas' : 'Reparar/Abastecer'}</button></div>`;
      body.innerHTML =
        row('⛽', 'Combustível', car.fuel, 40, 'refuel', 'galão de gasolina') +
        row('⚙️', 'Motor', car.engine, 100, 'engine', 'chave inglesa + peças de motor') +
        row('🛞', 'Pneus', car.tires, 100, 'tires', 'pneu reserva') +
        row('🔋', 'Bateria', car.battery, 100, 'battery', 'chave inglesa + bateria') +
        `<div class="inv-row"><span class="ic">🧳</span><span class="nm">Porta-malas</span><button data-car="trunk">Abrir</button></div>
         <div class="inv-row"><span class="ic">⛽</span><span class="nm">Sifonar gasolina<small>para o seu galão</small></span><button data-car="siphon">Sifonar</button></div>
         <button data-car="enter" style="width:100%;padding:12px;margin-top:8px">🚗 ${car.unlocked ? 'Entrar e dirigir' : 'Entrar (sem chave: ligação direta)'}</button>`;
      body.querySelectorAll('[data-car]').forEach(b => b.onclick = () => this.cb.onCarAction?.(car, b.dataset.car));
      return;
    }
    // Container de saque
    const cont = this.panelMode;
    $('panel-title').textContent = `${cont.label}`;
    if (!cont.items.length) {
      body.innerHTML = '<p style="color:#9a9884">Nada aqui. Já foi saqueado.</p>';
      return;
    }
    body.innerHTML = cont.items.map((inst, i) =>
      this.itemRow(inst, `<button data-take="${i}">Pegar</button>`)).join('') +
      `<button id="btn-takeall" style="width:100%;padding:11px;margin-top:8px">Pegar tudo</button>`;
    body.querySelectorAll('[data-take]').forEach(b => b.onclick = () => { this.cb.onTake?.(cont, +b.dataset.take); this.renderPanel(); });
    $('btn-takeall').onclick = () => { this.cb.onTakeAll?.(cont); this.renderPanel(); };
  }
}
