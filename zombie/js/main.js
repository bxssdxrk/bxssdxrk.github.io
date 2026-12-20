// Terra Morta — ponto de entrada: menu, loop do jogo, interações e
// sincronização multiplayer (host simula zumbis; convidados enviam ações).
import { Game, itemDef } from './game/game.js';
import { Renderer } from './game/render.js';
import { Input } from './game/input.js';
import { UI } from './game/ui.js';
import { Sfx } from './game/audio.js';
import { TILE, hashSeed } from './game/world.js';
import { createMultiplayer, SyncChannel, RemoteEntity } from './multiplayer/index.js';
import { Room } from './multiplayer/room.js';

const $ = id => document.getElementById(id);
const canvas = $('game');
const renderer = new Renderer(canvas);

let game = null;
let ui = null;
let mp = null;
let hostId = null;          // userId do host conhecido (null = eu sou host/solo)
let started = false;
let lastT = performance.now();
let groanT = 4;

const playerName = () => ($('player-name').value || 'Sobrevivente').trim().slice(0, 16) || 'Sobrevivente';

// ---------------- Interações ----------------
function nearestContainer(maxD = 58) {
  const p = game.player;
  let best = null, bd = maxD;
  for (const c of game.world.containers) {
    if (c.kind === 'porta_malas') continue;
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
function facingTile() {
  const p = game.player;
  const tx = Math.floor((p.x + Math.cos(p.angle) * 42) / TILE);
  const ty = Math.floor((p.y + Math.sin(p.angle) * 42) / TILE);
  return { tx, ty, key: game.world.key(tx, ty) };
}
function interact() {
  if (!game || game.player.dead) return;
  const p = game.player;
  if (p.vehicleId != null) { game.tryEnterCar(null); return; }
  const car = game.nearestCar(76);
  const cont = nearestContainer();
  const { key } = facingTile();
  const door = game.world.doors.get(key);
  const win = game.world.windows.get(key);
  if (door && door.barricade === 0 && door.hp > 0) {
    door.open = !door.open;
    Sfx.door();
    game.makeNoise(p.x, p.y, door.open ? 90 : 150);
    sendAct({ kind: 'door', key, open: door.open, barricade: door.barricade, hp: door.hp });
    return;
  }
  if (win && win.broken && win.barricade === 0) {
    // Pular pela janela quebrada (corta se não tiver luva/calça boa)
    const tx = Math.floor((p.x + Math.cos(p.angle) * 78) / TILE);
    const ty = Math.floor((p.y + Math.sin(p.angle) * 78) / TILE);
    if (!game.world.isSolidTile(tx, ty)) {
      p.x = tx * TILE + 16; p.y = ty * TILE + 16;
      if (Math.random() < .3) {
        p.wounds.push({ part: 'mão direita', kind: 'arranhão', bleeding: true, bandaged: false, disinfected: false, infectedWound: false, heal: 0 });
        ui.toast('🩸 Você se cortou no vidro da janela!', 'bad');
      } else ui.toast('Você pulou pela janela.');
      game.makeNoise(p.x, p.y, 130);
    }
    return;
  }
  if (win && !win.broken) {
    // Quebrar janela com a arma equipada
    win.broken = true; win.hp = 0;
    Sfx.glass();
    game.makeNoise(p.x, p.y, 430);
    ui.toast('💥 Janela quebrada! (muito barulho)');
    sendAct({ kind: 'window', key, broken: true, barricade: win.barricade, hp: 0 });
    return;
  }
  if (cont && (!car || Math.hypot(cont.x - p.x, cont.y - p.y) < Math.hypot(car.x - p.x, car.y - p.y))) {
    ui.openContainer(cont);
    return;
  }
  if (car) ui.openCar(car);
}
function currentPrompt() {
  if (!game || game.player.dead || ui.panelOpen) return '';
  const p = game.player;
  if (p.busy > 0) return `⏳ ${p.busyLabel}`;
  if (p.vehicleId != null) {
    const car = game.world.cars[p.vehicleId];
    return `🚗 WASD dirige · H buzina · E sai · ⛽${car.fuel.toFixed(0)}L`;
  }
  const { key } = facingTile();
  const door = game.world.doors.get(key);
  const win = game.world.windows.get(key);
  if (door) return door.barricade > 0 ? `🪵 Porta barricada (${door.barricade}/4) · B adiciona tábua` : `[E] ${door.open ? 'Fechar' : 'Abrir'} porta · [B] barricar`;
  if (win) return win.broken ? '[E] Pular pela janela · [B] barricar' : '[E] Quebrar janela (barulho!) · [B] barricar';
  const cont = nearestContainer();
  if (cont) return `[E] Saquear: ${cont.label}${cont.items.length ? '' : ' (vazio)'}`;
  const car = game.nearestCar(76);
  if (car) return `[E] Veículo · ⛽${car.fuel.toFixed(0)}L · condição ${game.carCond(car)}%`;
  return '';
}

// ---------------- Rede ----------------
function sendAct(data) { if (mp?.connected) mp.send('act', data); }
const numIn = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
function handleAct(d, from) {
  if (!game || !d || typeof d.kind !== 'string') return;
  const w = game.world;
  switch (d.kind) {
    case 'attack': // convidado atacou um zumbi (host aplica)
      if (game.isHost && numIn(d.zid, 0, 1e9) && numIn(d.dmg, 0, 400)) {
        const z = game.zombies.find(z => z.id === d.zid);
        if (z) game.applyZombieDamage(z, d.dmg, numIn(d.knock, 0, 1) ? d.knock : 0);
      }
      break;
    case 'noise':
      if (game.isHost && numIn(d.x, 0, 10000) && numIn(d.y, 0, 10000) && numIn(d.r, 0, 2000))
        game.alertZombies(d.x, d.y, d.r);
      break;
    case 'take': { // item removido de um container
      const cont = typeof d.cid === 'string' ? w.containerById(d.cid) : null;
      if (cont && typeof d.iid === 'string') {
        const i = cont.items.findIndex(it => it.id === d.iid);
        if (i >= 0) cont.items.splice(i, 1);
      }
      break;
    }
    case 'door': {
      const door = typeof d.key === 'string' ? w.doors.get(d.key) : null;
      if (door && typeof d.open === 'boolean') {
        door.open = d.open;
        if (numIn(d.barricade, 0, 4)) door.barricade = d.barricade;
        if (numIn(d.hp, 0, 200)) door.hp = d.hp;
      }
      break;
    }
    case 'window': {
      const win = typeof d.key === 'string' ? w.windows.get(d.key) : null;
      if (win && typeof d.broken === 'boolean') {
        win.broken = d.broken;
        if (numIn(d.barricade, 0, 4)) win.barricade = d.barricade;
        if (numIn(d.hp, 0, 200)) win.hp = d.hp;
      }
      break;
    }
    case 'car': {
      if (d.car && numIn(d.car.id, 0, 999)) {
        const car = w.cars[d.car.id];
        if (car) for (const f of ['x', 'y', 'angle', 'fuel', 'engine', 'tires', 'battery', 'speed'])
          if (numIn(d.car[f], -10000, 10000)) car[f] = d.car[f];
        if (car) { car.unlocked = !!d.car.unlocked; car.driverId = d.car.driverId ? from : null; }
      }
      break;
    }
    case 'hurt': // host avisa que um zumbi acertou VOCÊ
      if (d.target === mp.selfId) game.zombieAttackPlayer({ x: game.player.x, y: game.player.y });
      break;
    case 'corpse': {
      const c = d.container;
      if (c && typeof c.id === 'string' && numIn(c.x, 0, 10000) && numIn(c.y, 0, 10000) &&
          Array.isArray(c.items) && !w.containerById(c.id)) {
        w.containers.push({ id: c.id, x: c.x, y: c.y, kind: 'zumbi', label: 'Corpo de zumbi',
          items: c.items.filter(it => it && typeof it.id === 'string' && numIn(it.qty, 1, 99)).slice(0, 8), looted: false });
      }
      break;
    }
    case 'event':
      if (typeof d.name === 'string') ui.toast(`🎲 ${d.name}: ${String(d.desc || '').slice(0, 120)}`, 'bad');
      break;
  }
}

function wireGameEvents() {
  game.on('toast', ({ msg, kind }) => ui.toast(msg, kind));
  game.on('hurt', () => Sfx.hurt());
  game.on('shot', () => Sfx.shot());
  game.on('noise', ({ x, y, radius }) => {
    if (!game.isHost) sendAct({ kind: 'noise', x: Math.round(x), y: Math.round(y), r: Math.round(radius) });
  });
  game.on('guestAttack', ({ zombieId, dmg, knock }) =>
    sendAct({ kind: 'attack', zid: zombieId, dmg: Math.round(dmg), knock }));
  game.on('remoteHurt', ({ id }) => sendAct({ kind: 'hurt', target: id }));
  game.on('zombieDied', ({ container }) => {
    if (game.isHost) sendAct({ kind: 'corpse', container: { id: container.id, x: Math.round(container.x), y: Math.round(container.y), items: container.items } });
  });
  game.on('doorChanged', ({ key, door }) => sendAct({ kind: 'door', key, open: door.open, barricade: door.barricade, hp: door.hp }));
  game.on('windowChanged', ({ key, win }) => sendAct({ kind: 'window', key, broken: win.broken, barricade: win.barricade, hp: win.hp }));
  game.on('carChanged', ({ car }) => sendAct({ kind: 'car', car: {
    id: car.id, x: Math.round(car.x), y: Math.round(car.y), angle: car.angle, fuel: car.fuel,
    engine: car.engine, tires: car.tires, battery: car.battery, speed: car.speed,
    unlocked: car.unlocked, driverId: car.driverId ? 1 : 0 } }));
  game.on('randomEvent', ev => { Sfx.event(); if (game.isHost) sendAct({ kind: 'event', ...ev }); });
  game.on('died', ({ cause, day, kills }) => {
    Sfx.death();
    $('death-stats').innerHTML =
      `Causa da morte: <b>${cause}</b><br>Sobreviveu até o <b>dia ${day}</b><br>Zumbis mortos: <b>${kills}</b>`;
    $('death').classList.remove('hidden');
    input.enabled = false;
  });
}

let pstateSync = null, zstateSync = null, worldSync = null;
function setupNetHandlers() {
  mp.onMessage('pstate', (d, from) => {
    let rp = game.remotePlayers.get(from);
    if (!rp) {
      rp = { id: from, x: d.x, y: d.y, angle: d.a, ent: new RemoteEntity() };
      game.remotePlayers.set(from, rp);
    }
    Object.assign(rp, { hp: d.hp, dead: d.dead, name: d.name, weapon: d.weapon, crouch: d.crouch, aim: d.aim, flash: d.flash });
    rp.ent.setTarget(d.x, d.y, d.a);
    mp.players.setName(from, d.name);
  });
  mp.onMessage('zstate', (d, from) => {
    if (game.isHost) return;
    hostId = from;
    game.applyZombieSnapshot(d.z);
  });
  mp.onMessage('world', (d, from) => {
    if (game.isHost) return;
    hostId = from;
    game.time = d.time; game.day = d.day; game.power = d.power; game.raining = d.raining;
  });
  mp.onMessage('act', handleAct);
  mp.onMessage('chat', (d, from) => ui.chat(d.name, d.text));
  mp.onMessage('hello', (d, from) => {
    mp.players.setName(from, d.name);
    if (game.isHost) mp.send('seed', { seed: game.seed, hostName: game.player.name }, from);
  });
  mp.on('playerJoin', p => {
    ui.toast(`👋 ${p.name || 'Um sobrevivente'} entrou na sala.`, 'good');
    updateRoomBox();
  });
  mp.on('playerLeave', p => {
    ui.toast(`🚪 ${p.name || 'Um sobrevivente'} saiu da sala.`);
    game.remotePlayers.delete(p.id);
    updateRoomBox();
    // Migração de host: se o host saiu, o menor userId restante assume.
    if (!game.isHost && p.id === hostId) {
      const ids = [mp.selfId, ...mp.players.list().map(x => x.id)].sort();
      if (ids[0] === mp.selfId) {
        game.isHost = true;
        hostId = null;
        for (const z of game.zombies) if (z.state !== 'dead') { z.hp = z.kind === 'brutamontes' ? 200 : 90; z.tx = z.x; z.ty = z.y; }
        ui.toast('👑 Você virou o host da sala (zumbis agora são simulados por você).', 'good');
      }
    }
  });
  mp.on('error', ({ message }) => ui.toast('⚠️ ' + message, 'bad'));
  pstateSync = new SyncChannel(s => mp.send('pstate', s), 12);
  zstateSync = new SyncChannel(s => mp.send('zstate', s), 10);
  worldSync = new SyncChannel(s => mp.send('world', s), 1);
}

// ---------------- Entrada ----------------
const input = new Input(canvas, {
  onAttack: () => { if (game && !ui.panelOpen) { Sfx.swing(); game.playerAttack(); } },
  onPush: () => game?.player && game.push(),
  onInteract: () => interact(),
  onReload: () => game?.reloadOrUnjam(),
  onFlashlight: () => game?.toggleFlashlight(),
  onBarricade: () => game?.barricade(),
  onHonk: () => { if (game?.player.vehicleId != null) { Sfx.honk(); game.honk(); } },
  onSlot: i => { if (game) game.player.selSlot = i; },
  onInventory: () => { if (!game) return; ui.panelOpen ? ui.closePanel() : ui.openInventory(); },
  onChat: () => {
    if (!mp?.connected) return;
    const el = $('chat-input');
    el.classList.remove('hidden');
    el.focus();
  },
});
$('chat-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    const text = e.target.value.trim().slice(0, 120);
    if (text && mp?.connected) {
      mp.send('chat', { text, name: game.player.name });
      ui.chat(game.player.name, text, true);
    }
    e.target.value = '';
    e.target.classList.add('hidden');
    canvas.focus?.();
  } else if (e.key === 'Escape') {
    e.target.value = '';
    e.target.classList.add('hidden');
  }
  e.stopPropagation();
});

// ---------------- UI callbacks ----------------
function makeUI() {
  return new UI(game, {
    onSlot: i => { game.player.selSlot = i; },
    onUse: id => { const inst = game.invFind(id); if (inst) { game.useItem(inst); Sfx.eat(); } },
    onCook: id => { const inst = game.invFind(id); if (inst) game.cookItem(inst); },
    onRepair: id => { const inst = game.invFind(id); if (inst) game.repairItem(inst); },
    onDrop: id => {
      game.removeItem(id, 1);
      ui.toast(`Largou ${itemDef(id).name}.`);
    },
    onTake: (cont, i) => {
      const inst = cont.items[i];
      if (!inst) return;
      if (game.carryWeight() + itemDef(inst.id).weight * inst.qty > game.carryCapacity() + 6) {
        ui.toast('🏋️ Pesado demais! Largue algo ou ache uma mochila maior.', 'bad');
        return;
      }
      cont.items.splice(i, 1);
      game.addItem(inst.id, inst.qty, { ...inst });
      Sfx.pickup();
      ui.toast(`${itemDef(inst.id).icon} Pegou ${itemDef(inst.id).name}${inst.qty > 1 ? ' ×' + inst.qty : ''}.`, 'good');
      sendAct({ kind: 'take', cid: cont.id, iid: inst.id });
    },
    onTakeAll: cont => {
      while (cont.items.length) {
        const before = cont.items.length;
        makeUITake(cont, 0);
        if (cont.items.length === before) break;
      }
    },
    onCarAction: (car, action) => {
      if (action === 'enter') { ui.closePanel(); Sfx.engine(); game.tryEnterCar(car); }
      else if (action === 'trunk') {
        const cont = game.world.containerById(car.containerId);
        if (cont) ui.openContainer(cont);
      }
      else if (action === 'refuel') game.refuelCar(car);
      else if (action === 'siphon') game.siphonCar(car);
      else game.repairCar(car, action);
      if (ui.panelOpen && action !== 'enter') ui.renderPanel();
    },
    onSleep: () => game.sleep(),
  });
}
function makeUITake(cont, i) { ui.cb.onTake(cont, i); }

// ---------------- Início de partida ----------------
function startGame(seed, isHost) {
  game = new Game(seed, { isHost, playerName: playerName() });
  ui = makeUI();
  wireGameEvents();
  $('menu').classList.add('hidden');
  $('death').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (input.isTouch) $('touch').classList.remove('hidden');
  if (mp?.connected) $('netstatus').classList.remove('hidden');
  input.enabled = true;
  started = true;
  lastT = performance.now();
  ui.toast(isHost && mp?.connected
    ? `🏠 Sala ${mp.code} criada. Compartilhe o código!`
    : '🧟 Sobreviva. Saqueie casas, evite barulho, ache abrigo antes da noite.');
  if (mp?.connected) mp.send('hello', { name: game.player.name, seed });
}
function menuStatus(msg) { $('menu-status').textContent = msg; }
function updateRoomBox() {
  if (!mp?.code) return;
  $('room-box').classList.remove('hidden');
  $('room-code').textContent = mp.code;
  const others = mp.players.list();
  $('room-players').innerHTML =
    `<div>🟢 ${playerName()} (você)${mp.isHost ? ' 👑 host' : ''}<span class="st st-connected">conectado</span></div>` +
    others.map(p => `<div>🟢 ${p.name}<span class="st st-${p.state}">${p.state === 'connected' ? 'conectado' : p.state}</span></div>`).join('') +
    (others.length === 0 ? '<div style="color:#8f8d7a">Aguardando outros jogadores entrarem com o código…</div>' : '');
}

$('btn-solo').onclick = () => {
  mp = null; hostId = null;
  startGame((Math.random() * 2 ** 31) | 0, true);
};
$('btn-create').onclick = async () => {
  try {
    menuStatus('Criando sala P2P…');
    mp = createMultiplayer();
    const code = await mp.createRoom();
    hostId = null;
    updateRoomBox();
    menuStatus('Sala criada! O jogo já começou — compartilhe o código.');
    startGame(hashSeed('terra-morta-' + code), true);
    setupNetHandlers();
    updateRoomBox();
  } catch (e) {
    console.error(e);
    menuStatus('Falha ao criar sala (sem internet?). Você ainda pode jogar sozinho.');
  }
};
$('btn-join').onclick = async () => {
  const code = $('join-code').value.trim();
  if (code.length < 4) { menuStatus('Digite o código da sala.'); return; }
  try {
    menuStatus('Entrando na sala…');
    mp = createMultiplayer();
    await mp.joinRoom(code);
    updateRoomBox();
    menuStatus('Conectado! Entrando no mundo…');
    startGame(hashSeed('terra-morta-' + mp.code), false);
    setupNetHandlers();
    updateRoomBox();
  } catch (e) {
    console.error(e);
    menuStatus('Não foi possível entrar. Confira o código e a internet.');
  }
};
$('btn-copy').onclick = async () => {
  try { await mp.copyInvite(); menuStatus('📋 Convite copiado!'); }
  catch { menuStatus('Não consegui copiar; anote o código: ' + mp.code); }
};
$('btn-share').onclick = async () => {
  try { const r = await mp.shareInvite(); menuStatus(r === 'shared' ? 'Convite compartilhado!' : '📋 Convite copiado!'); }
  catch { /* usuário cancelou */ }
};
$('btn-leave').onclick = async () => {
  if (mp) await mp.leaveRoom();
  mp = null;
  $('room-box').classList.add('hidden');
  menuStatus('Você saiu da sala.');
};
$('btn-respawn').onclick = () => {
  const name = game.player.name;
  game.player = game.freshPlayer(name);
  $('death').classList.add('hidden');
  input.enabled = true;
  ui.toast('🔁 Novo sobrevivente, mesma cidade maldita.');
};
$('btn-tomenu').onclick = async () => {
  if (mp) { await mp.leaveRoom(); mp = null; }
  started = false;
  $('death').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('touch').classList.add('hidden');
  $('menu').classList.remove('hidden');
};

// Convite pela URL (#sala=XXXXXX)
const urlCode = Room.codeFromUrl();
if (urlCode) { $('join-code').value = urlCode; menuStatus(`Convite detectado: sala ${urlCode}. Clique em Entrar.`); }

// ---------------- Loop ----------------
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - lastT) / 1000);
  lastT = now;
  if (!started || !game) return;
  const st = input.state();
  // Ângulo de mira: mouse na tela -> mundo
  const px = game.player.x - renderer.camX, py = game.player.y - renderer.camY;
  st.aimAngle = Math.atan2(input.mouseY - py, input.mouseX - px);
  if (input.mouseDown && !ui.panelOpen && game.player.attackCd <= 0) {
    Sfx.swing();
    game.playerAttack();
  }
  game.update(dt, st);
  if (!game.isHost) game.interpolateRemoteZombies(dt);
  for (const rp of game.remotePlayers.values()) {
    rp.ent.update(dt);
    rp.x = rp.ent.x; rp.y = rp.ent.y; rp.angle = rp.ent.angle;
  }
  // Gemidos de zumbis próximos (atmosfera)
  groanT -= dt;
  if (groanT <= 0) {
    groanT = 2.5 + Math.random() * 4;
    const near = game.zombies.some(z => z.state !== 'dead' &&
      Math.hypot(z.x - game.player.x, z.y - game.player.y) < 330 && renderer.tileVisible(z.x, z.y));
    if (near) Sfx.zombieGroan();
  }
  renderer.draw(game, dt, now);
  ui.update(dt);
  ui.prompt(currentPrompt());
  renderer.drawMinimap($('minimap'), game);
  // Sincronização de rede
  if (mp?.connected) {
    const p = game.player;
    const w = game.equippedWeapon();
    pstateSync.push({
      x: Math.round(p.x), y: Math.round(p.y), a: Math.round(p.angle * 100) / 100,
      hp: Math.round(p.hp), dead: p.dead, name: p.name, weapon: w ? w.id : 'punho',
      crouch: p.crouch, aim: p.aim, flash: p.flashlight,
    });
    if (game.isHost) {
      zstateSync.push({ z: game.zombieSnapshot() });
      worldSync.push({ time: game.time, day: game.day, power: game.power, raining: game.raining });
    }
    const ns = $('netstatus');
    ns.textContent = `🌐 ${mp.code} · ${mp.peerCount() + 1} jogador(es)${game.isHost ? ' · host' : ''}`;
  }
}
requestAnimationFrame(frame);

// Fundo animado do menu: prévia do mundo atrás do card
(function menuBackdrop() {
  const seed = hashSeed('terra-morta-menu');
  game = new Game(seed, { isHost: true, playerName: 'Sobrevivente' });
  ui = makeUI();
  game.time = 17.4;
  const tick = now => {
    if (started) return;
    game.player.angle = Math.sin(now / 4000) * .8 - Math.PI / 2;
    renderer.draw(game, .016, now);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();
