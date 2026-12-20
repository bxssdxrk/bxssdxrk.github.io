// Noite Eterna — menus, HUD, meta-progressão e fluxo de telas
import { Game, DAWN_TIME, TURBO_TIME } from './game.js?v=18';
import { AudioEngine } from './audio.js?v=18';
import { WEAPONS, PASSIVES, EVOLUTIONS, CHARACTERS, STAGES, META_UPGRADES, ACHIEVEMENTS, ENEMIES, CURSED_CARDS } from './data.js?v=18';
import { Coop, Lobby, makeRoomCode, GAME_VERSION } from './multiplayer.js?v=18';
import { loadSprites, sprite, spriteUrl } from './sprites.js?v=18';

// Ícone real (sprite) com fallback pro emoji se a imagem falhar.
const pxIcon = (name, emoji, cls = 'px-icon') =>
  `<img class="${cls}" src="${spriteUrl(name)}" alt="" draggable="false" onerror="this.outerHTML='<span class=\'${cls} px-fallback\'>${emoji}</span>'">`;
const weaponIcon = (id, emoji, cls) => pxIcon('icon_' + id, emoji, cls);
const passiveIcon = (id, emoji, cls) => pxIcon('icon_' + id, emoji, cls);

const $ = id => document.getElementById(id);
const WDEF = Object.fromEntries(WEAPONS.map(w => [w.id, w]));
const PDEF = Object.fromEntries(PASSIVES.map(p => [p.id, p]));
const fmtTime = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const SAVE_KEY = 'noite-eterna-save-v1';
let save = { gold: 0, chars: ['hunter'], meta: {}, nick: '', achievements: {}, lifetime: {}, seen: { weapons: [], evos: [], enemies: [] }, settings: { music: 50, sfx: 80, dmgnum: true, shake: true, fps: false, zoom: 1, dynamicZoom: true }, best: {} };
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) {
    const parsed = JSON.parse(raw);
    save = { ...save, ...parsed, settings: { ...save.settings, ...(parsed.settings || {}) },
      achievements: parsed.achievements || {}, lifetime: parsed.lifetime || {},
      seen: { weapons: [], evos: [], enemies: [], ...(parsed.seen || {}) } };
  }
} catch (e) {}
// v18: sanitiza save (corrompido/legado nao crasha nem minta ouro)
{
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  const num = (v, lo, hi, dflt=0) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : dflt;
  save.gold = Math.floor(num(save.gold, 0, 1e9));
  save.chars = Array.isArray(save.chars) ? [...new Set(save.chars.filter(id => CHARACTERS.some(c => c.id === id)))] : [];
  if (!save.chars.includes('hunter')) save.chars.unshift('hunter');
  save.meta = obj(save.meta);
  for (const k of Object.keys(save.meta)) {
    const def = META_UPGRADES.find(u => u.id === k);
    if (!def) delete save.meta[k]; else save.meta[k] = Math.floor(num(save.meta[k], 0, def.max));
  }
  save.lifetime = obj(save.lifetime); save.achievements = obj(save.achievements); save.best = obj(save.best);
  for (const k of Object.keys(save.lifetime)) save.lifetime[k] = num(save.lifetime[k], 0, 1e12);
  for (const k of Object.keys(save.best)) save.best[k] = num(save.best[k], 0, 1e9);
  save.seen = obj(save.seen);
  for (const k of ['weapons','evos','enemies']) save.seen[k] = Array.isArray(save.seen[k]) ? save.seen[k].filter(x => typeof x === 'string') : [];
  save.nick = typeof save.nick === 'string' ? save.nick.slice(0, 16) : '';
  save.settings.music = num(save.settings.music, 0, 100, 50);
  save.settings.sfx = num(save.settings.sfx, 0, 100, 80);
}
save.settings.zoom = Math.min(1.5, Math.max(0.5, Number(save.settings.zoom) || 1));
save.settings.dynamicZoom = save.settings.dynamicZoom !== false;
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} };

// Nick: sanitizado (sem HTML/controle), máx 16, persistido. Nunca vai
// pra innerHTML — só textContent/canvas fillText.
export function sanitizeNick(raw) {
  const clean = String(raw ?? '').replace(/[<>&"'`\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return clean || 'Caçador';
}
const playerNick = () => sanitizeNick(save.nick);
function syncNickInputs() {
  for (const id of ['nick-input', 'nick-input-coop']) {
    const el = document.getElementById(id);
    if (el && document.activeElement !== el) el.value = save.nick || '';
  }
}
for (const id of ['nick-input', 'nick-input-coop']) {
  const el = document.getElementById(id);
  el?.addEventListener('input', () => {
    save.nick = sanitizeNick(el.value) === 'Caçador' && !el.value.trim() ? '' : el.value.slice(0, 16);
    persist(); syncNickInputs();
  });
  el?.addEventListener('blur', () => { save.nick = playerNick() === 'Caçador' && !save.nick ? '' : sanitizeNick(save.nick); persist(); syncNickInputs(); });
}
syncNickInputs();

const audio = new AudioEngine();
audio.setVolumes(save.settings.music / 100, save.settings.sfx / 100);
let game = null, selectedChar = CHARACTERS[0], selectedStage = STAGES[0];
// Pré-carrega sprites reais (fallback procedural se falhar).
// A caixa de loading some de qualquer jeito: fim do preload, erro, ou
// watchdog de 4s — nunca fica travada na tela (bug reportado pelo bx).
{
  const hideLoading = () => {
    const box = document.getElementById('loading-box');
    if (box) box.classList.add('hidden');
  };
  const watchdog = setTimeout(hideLoading, 4000);
  loadSprites((done, total) => {
    const bar = document.getElementById('loading-bar');
    if (bar) bar.style.width = Math.round(done / total * 100) + '%';
  }).then(() => { clearTimeout(watchdog); setTimeout(hideLoading, 250); })
    .catch(() => { clearTimeout(watchdog); hideLoading(); });
}
// Favicon e baú vêm do sprite embutido (sem depender de assets/ no servidor)
try {
  const fav = document.getElementById('favicon'); if (fav) fav.href = spriteUrl('enemy_bat');
  const chest = document.getElementById('chest-img'); if (chest) chest.src = spriteUrl('pickup_chest');
} catch (e) {}
let coop = null, coopRole = null, banishMode = false, toastTimer = null;
function syncZoomOptions() {
  const slider = $('opt-zoom'), value = $('opt-zoom-value'), dyn = $('opt-dynamic-zoom');
  if (slider) slider.value = Math.round(save.settings.zoom * 100);
  if (value) value.textContent = Math.round(save.settings.zoom * 100) + '%';
  if (dyn) dyn.checked = save.settings.dynamicZoom !== false;
}
function setManualZoom(value) {
  save.settings.zoom = Math.min(1.5, Math.max(0.5, Number(value) || 1));
  persist(); syncZoomOptions();
  game?.setZoomSettings({ zoom: save.settings.zoom, dynamicZoom: save.settings.dynamicZoom });
}

function metaPer() {
  const per = {}; let rerolls = 0, revives = 0;
  for (const m of META_UPGRADES) {
    const lvl = save.meta[m.id] || 0;
    if (!lvl) continue;
    for (const k in m.per) {
      if (k === 'rerolls') rerolls += m.per[k] * lvl;
      else if (k === 'revives') revives += m.per[k] * lvl;
      else per[k] = (per[k] || 0) + m.per[k] * lvl;
    }
  }
  return { per, rerolls, revives };
}

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.add('hidden');
  if (id) $(id).classList.remove('hidden');
}
function toast(msg, ms = 3200) {
  const t = $('toast');
  t.textContent = msg; t.classList.remove('hidden'); t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.add('hidden'); t.classList.remove('show'); }, ms);
}
function refreshGold() {
  $('title-gold').textContent = `🪙 ${save.gold}`;
  $('shop-gold').textContent = `🪙 ${save.gold}`;
}

// ---------- fundo animado do título ----------
const cv = $('game'), ctx = cv.getContext('2d');
let titleAnim = true;
function drawTitleBg(t) {
  if (!titleAnim) return;
  const W = innerWidth, H = innerHeight;
  if (cv.width !== W) { cv.width = W; cv.height = H; }
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0a0618'); g.addColorStop(0.55, '#180b2e'); g.addColorStop(1, '#0d1a12');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // estrelas
  for (let i = 0; i < 130; i++) {
    const x = (i * 197.3) % W, y = (i * 89.7) % (H * 0.7);
    ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t / 900 + i));
    ctx.fillStyle = '#e8ecff'; ctx.fillRect(x, y, 2, 2);
  }
  ctx.globalAlpha = 1;
  // lua cheia com brilho
  const mx = W * 0.8, my = H * 0.18, mr = Math.min(W, H) * 0.09;
  const mg = ctx.createRadialGradient(mx, my, mr * 0.4, mx, my, mr * 4.2);
  mg.addColorStop(0, 'rgba(235,238,255,0.5)'); mg.addColorStop(1, 'rgba(235,238,255,0)');
  ctx.fillStyle = mg; ctx.fillRect(mx - mr * 4.2, my - mr * 4.2, mr * 8.4, mr * 8.4);
  ctx.fillStyle = '#f2f0e2'; ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(190,190,175,0.5)';
  for (const [dx, dy, r] of [[-0.3, -0.2, 0.18], [0.25, 0.3, 0.14], [0.1, -0.45, 0.1]]) {
    ctx.beginPath(); ctx.arc(mx + dx * mr, my + dy * mr, r * mr, 0, Math.PI * 2); ctx.fill();
  }
  // morcegos voando
  ctx.fillStyle = '#120a24';
  for (let i = 0; i < 7; i++) {
    const bx = ((t / 28 + i * 260) % (W + 160)) - 80;
    const by = H * 0.16 + Math.sin(t / 480 + i * 2.1) * 42 + i * 17;
    const flap = Math.sin(t / 90 + i * 3) * 9;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx - 16, by - 10 - flap, bx - 30, by + 2);
    ctx.quadraticCurveTo(bx - 14, by + 3, bx, by + 6);
    ctx.quadraticCurveTo(bx + 14, by + 3, bx + 30, by + 2);
    ctx.quadraticCurveTo(bx + 16, by - 10 - flap, bx, by);
    ctx.fill();
  }
  // silhueta de pinheiros
  ctx.fillStyle = '#060d09';
  for (let x = -30; x < W + 30; x += 54) {
    const h = 90 + ((x * 37) % 70 + 70) % 70;
    ctx.beginPath();
    ctx.moveTo(x, H); ctx.lineTo(x + 27, H - h); ctx.lineTo(x + 54, H); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + 8, H - h * 0.45); ctx.lineTo(x + 27, H - h * 1.22); ctx.lineTo(x + 46, H - h * 0.45); ctx.closePath(); ctx.fill();
  }
  const moonArt = sprite('title_moon');
  if (moonArt) {
    ctx.imageSmoothingEnabled = false; // pixel art crisp
    const aw = Math.min(W * 0.4, 240), ah = aw * (moonArt.naturalHeight / moonArt.naturalWidth);
    ctx.globalAlpha = 0.85;
    ctx.drawImage(moonArt, (W - aw) / 2, H - ah * 0.92, aw, ah);
    ctx.globalAlpha = 1;
  }
  requestAnimationFrame(drawTitleBg);
}
requestAnimationFrame(drawTitleBg);

// ---------- seleção ----------
function renderSelect() {
  const cg = $('char-grid'); cg.innerHTML = '';
  for (const ch of CHARACTERS) {
    const owned = save.chars.includes(ch.id);
    const el = document.createElement('button');
    el.className = 'card' + (selectedChar.id === ch.id ? ' selected' : '') + (owned ? '' : ' locked');
    el.innerHTML = `<div class="card-icon">${pxIcon('player_' + ch.id, ch.icon, 'px-icon px-char')}</div><div class="card-name">${ch.name}</div>
      <div class="card-desc">${ch.desc}</div>
      <div class="card-tag">${weaponIcon(ch.weapon, WDEF[ch.weapon].icon, 'px-icon px-inline')} ${WDEF[ch.weapon].name}</div>
      ${owned ? '' : `<div class="card-cost gold-text">🪙 ${ch.cost}</div>`}`;
    el.onclick = () => {
      audio.unlock(); audio.sfx('select');
      if (!owned) {
        if (save.gold >= ch.cost) {
          save.gold -= ch.cost; save.chars.push(ch.id); persist(); refreshGold();
          toast(`🎉 ${ch.name} desbloqueado!`);
        } else { toast(`🪙 Faltam ${ch.cost - save.gold} de ouro para ${ch.name}`); return; }
      }
      selectedChar = ch; renderSelect();
    };
    cg.appendChild(el);
  }
  const sg = $('stage-grid'); sg.innerHTML = '';
  for (const st of STAGES) {
    const el = document.createElement('button');
    el.className = 'card' + (selectedStage.id === st.id ? ' selected' : '');
    el.innerHTML = `<div class="card-icon">${pxIcon(st.decor === 'shelves' ? 'decor_shelf' : 'decor_tree', st.decor === 'shelves' ? '📚' : '🌲', 'px-icon px-char')}</div>
      <div class="card-name">${st.name}</div><div class="card-desc">${st.desc}</div>
      ${save.best[st.id] ? `<div class="card-tag">🏆 Recorde: ${fmtTime(save.best[st.id])}</div>` : ''}`;
    el.onclick = () => { audio.unlock(); audio.sfx('select'); selectedStage = st; renderSelect(); };
    sg.appendChild(el);
  }
}

// ---------- loja ----------
const metaCost = (m, lvl) => Math.round(m.costBase * Math.pow(lvl + 1, 1.55) / 10) * 10;
function renderShop() {
  refreshGold();
  const grid = $('shop-grid'); grid.innerHTML = '';
  for (const m of META_UPGRADES) {
    const lvl = save.meta[m.id] || 0, maxed = lvl >= m.max;
    const cost = maxed ? null : metaCost(m, lvl);
    const el = document.createElement('button');
    el.className = 'card' + (maxed ? ' maxed' : '');
    const metaIcon = { might: 'might', armor: 'armor', hp: 'heart', regen: 'regen', cooldown: 'cooldown', amount: 'amount', speed: 'speed', magnet: 'magnet', xp: 'xp', reroll: 'luck', revive: 'heart' }[m.id];
    el.innerHTML = `<div class="card-icon">${metaIcon ? passiveIcon(metaIcon, m.icon, 'px-icon px-char') : m.icon}</div><div class="card-name">${m.name}</div>
      <div class="card-desc">${m.desc}</div>
      <div class="card-pips">${'●'.repeat(lvl)}${'○'.repeat(m.max - lvl)}</div>
      <div class="card-cost ${maxed ? '' : 'gold-text'}">${maxed ? 'MÁXIMO' : `🪙 ${cost}`}</div>`;
    el.onclick = () => {
      audio.unlock();
      if (maxed) return;
      if (save.gold >= cost) {
        save.gold -= cost; save.meta[m.id] = lvl + 1; persist();
        audio.sfx('coin'); renderShop();
      } else { audio.sfx('hurt'); toast(`🪙 Faltam ${cost - save.gold} de ouro`); }
    };
    grid.appendChild(el);
  }
}

// ---------- partida ----------
function startRun(netMode = 'solo', turbo = $('turbo-toggle')?.checked || false) {
  titleAnim = false;
  if (game) game.destroy();
  show(null);
  $('hud').classList.remove('hidden');
  $('hud-stage').textContent = selectedStage.name + (netMode !== 'solo' ? ' · Coop' : '') + (turbo ? ' · ⚡Turbo' : '');
  $('emote-bar').classList.toggle('hidden', netMode === 'solo');
  game = new Game(cv, audio, {
    character: selectedChar, stage: selectedStage, meta: metaPer(),
    settings: save.settings, playerName: playerNick(), turbo,
    net: { mode: netMode, coop },
    onToast: msg => toast(msg),
    onZoomChange: value => setManualZoom(value),
    onHurt: () => {
      const v = $('damage-vignette');
      v.classList.add('active');
      setTimeout(() => v.classList.remove('active'), 180);
    },
    onLevelUp: (choices, info) => renderLevelUp(choices, info),
    onLevelUpDone: () => show(null),
    onChest: rewards => renderChest(rewards),
    onGameOver: stats => endRun(stats, false),
    onVictory: stats => endRun(stats, true),
  });
  game.start();
  audio.unlock(); audio.startMusic();
  if (!updateHud._running) { updateHud._running = true; updateHud(); }
}

function endRun(stats, victory) {
  // v18: banca so o delta desde o ultimo endRun (vitoria->infinito->morte nao conta 2x)
  const prev = game?._bankedStats || { gold:0, kills:0, evolutions:0, contracts:0, elites:0, bosses:0, cursed:0 };
  const dGold = Math.max(0, stats.gold - prev.gold);
  if (game) game._bankedStats = { gold: stats.gold, kills: stats.kills, evolutions: stats.evolutions||0,
    contracts: stats.contracts||0, elites: stats.elites||0, bosses: stats.bosses||0, cursed: stats.cursed||0 };
  save.gold += dGold;
  // v17: lifetime + conquistas + grimório
  const lt = save.lifetime;
  lt.kills = (lt.kills || 0) + Math.max(0, stats.kills - prev.kills);
  if (!prev.gold && !prev.kills) lt.runs = (lt.runs || 0) + 1;
  if (victory) lt.wins = (lt.wins || 0) + 1;
  if (victory && stats.coop) lt.coopWins = (lt.coopWins || 0) + 1;
  if (victory && stats.turbo) lt.turboWins = (lt.turboWins || 0) + 1;
  lt.bestLevel = Math.max(lt.bestLevel || 0, stats.level);
  lt.evolutions = (lt.evolutions || 0) + Math.max(0, (stats.evolutions||0) - prev.evolutions);
  lt.contracts = (lt.contracts || 0) + Math.max(0, (stats.contracts||0) - prev.contracts);
  lt.elites = (lt.elites || 0) + Math.max(0, (stats.elites||0) - prev.elites);
  lt.bosses = (lt.bosses || 0) + Math.max(0, (stats.bosses||0) - prev.bosses);
  lt.cursed = (lt.cursed || 0) + Math.max(0, (stats.cursed||0) - prev.cursed);
  lt.goldTotal = (lt.goldTotal || 0) + dGold;
  for (const w of stats.weapons) {
    if (!save.seen.weapons.includes(w.id)) save.seen.weapons.push(w.id);
    if (w.evolved && w.evoId && !save.seen.evos.includes(w.evoId)) save.seen.evos.push(w.evoId);
  }
  for (const id of stats.enemyTypes || []) if (!save.seen.enemies.includes(id)) save.seen.enemies.push(id);
  const newly = [];
  for (const a of ACHIEVEMENTS) {
    if (!save.achievements[a.id] && (lt[a.stat] || 0) >= a.goal) {
      save.achievements[a.id] = Date.now();
      save.gold += a.gold;
      newly.push(`${a.icon} ${a.name} (+🪙${a.gold})`);
    }
  }
  if (newly.length) setTimeout(() => toast(`🏆 Conquista: ${newly.join(' · ')}`, 5200), 600);
  const prevBest = save.best[selectedStage.id] || 0;
  if (stats.time > prevBest) save.best[selectedStage.id] = Math.floor(stats.time);
  persist(); refreshGold();
  $('gameover-title').textContent = victory ? '🌅 O AMANHECER CHEGOU!' : '💀 Você morreu';
  $('gameover-sub').textContent = (victory ? '' : `${playerNick()}, `) + (victory
    ? 'Você sobreviveu à Noite Eterna. A horda recua... por enquanto.'
    : `a noite venceu aos ${fmtTime(stats.time)}. O ouro coletado foi guardado.`);
  $('gameover-stats').innerHTML = statsHtml(stats);
  $('btn-go-again').textContent = victory ? '♾ Continuar no infinito' : '🌙 De novo!';
  $('btn-go-again').onclick = () => {
    audio.sfx('select');
    if (victory && game) { show(null); game.continueEndless(); }
    else startRun(coop && coop.connected ? coopRole : 'solo');
  };
  show('screen-gameover');
  if (!victory) audio.stopMusic();
}

function statsHtml(stats) {
  const wIcons = stats.weapons.map(w => {
    const evo = w.evolved ? EVOLUTIONS.find(e => e.id === w.evoId) : null;
    return `<span title="${evo ? evo.name : WDEF[w.id].name}">${weaponIcon(w.id, evo ? evo.icon : WDEF[w.id].icon, 'px-icon px-inline')}${w.evolved ? '✦' : ' ' + w.lvl}</span>`;
  }).join(' ');
  const pIcons = Object.entries(stats.passives).map(([id, lvl]) => `<span title="${PDEF[id].name}">${passiveIcon(id, PDEF[id].icon, 'px-icon px-inline')} ${lvl}</span>`).join(' ');
  return `
    <div class="stat-line"><span>⏱ Tempo</span><b>${fmtTime(stats.time)}${stats.endless ? ' (infinito)' : ''}</b></div>
    <div class="stat-line"><span>💀 Abates</span><b>${stats.kills}</b></div>
    <div class="stat-line"><span>⭐ Nível</span><b>${stats.level}</b></div>
    <div class="stat-line"><span>🪙 Ouro</span><b>${stats.gold}</b></div>
    ${stats.contracts ? `<div class="stat-line"><span>📜 Contratos</span><b>${stats.contracts}</b></div>` : ''}
    ${stats.bestCombo >= 10 ? `<div class="stat-line"><span>🔥 Melhor combo</span><b>${stats.bestCombo}</b></div>` : ''}
    <div class="stat-line"><span>🗡 Armas</span><b>${wIcons || '—'}</b></div>
    <div class="stat-line"><span>🛡 Passivas</span><b>${pIcons || '—'}</b></div>`;
}


// v18: painel de jogadores no HUD (online, nome, vida; toque abre detalhes)
let playersCollapsed = false, playerDetailIdx = -1, _playersAt = 0;
const escHtml = t => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function renderPlayersPanel() {
  const btn = $('btn-players');
  if (btn && !btn._wired) { btn._wired = true; btn.addEventListener('click', () => { playersCollapsed = !playersCollapsed; renderPlayersPanel(); }); }
  const box = $('hud-players'); if (!box || !game) return;
  const list = game.playersInfo();
  $('players-count').textContent = list.length;
  const listEl = $('players-list');
  listEl.classList.toggle('hidden', playersCollapsed);
  listEl.innerHTML = list.map((pl, i) => {
    const pct = Math.max(0, Math.min(100, pl.maxHp ? pl.hp / pl.maxHp * 100 : 0));
    return `<button class="player-row ${pl.dead ? 'down' : ''}" data-player="${i}">
      <span class="player-name">${pl.dead ? '⚰' : '🧛'} ${escHtml(pl.name)}${pl.self ? ' (você)' : ''}</span>
      <span class="player-hpbar"><span style="width:${pct}%"></span></span>
      <span class="player-hp">${pl.hp}/${pl.maxHp}</span></button>`;
  }).join('');
  listEl.querySelectorAll('[data-player]').forEach(el =>
    el.addEventListener('click', () => { playerDetailIdx = +el.dataset.player; renderPlayerDetail(); }));
  if (playerDetailIdx >= 0) renderPlayerDetail();
}
function renderPlayerDetail() {
  const el = $('player-detail'); if (!el || !game) return;
  const pl = game.playersInfo()[playerDetailIdx];
  if (!pl) { el.classList.add('hidden'); playerDetailIdx = -1; return; }
  const wHtml = pl.weapons.length ? pl.weapons.map(w =>
    `<div class="stat-line"><span>${escHtml(WDEF[w.id]?.name || w.id)}</span><b>${w.evolved ? '✦ evoluída' : 'Nv ' + w.lvl}</b></div>`).join('') : '<div class="stat-line"><span>—</span></div>';
  const pHtml = Object.entries(pl.passives || {}).length ? Object.entries(pl.passives).map(([id, lvl]) =>
    `<div class="stat-line"><span>${escHtml(PDEF[id]?.name || id)}</span><b>Nv ${lvl}</b></div>`).join('') : '<div class="stat-line"><span>—</span></div>';
  el.innerHTML = `<button id="player-detail-close" aria-label="Fechar">✕</button>
    <h3>${pl.dead ? '⚰' : '🧛'} ${escHtml(pl.name)}${pl.self ? ' (você)' : ''}</h3>
    <div class="stat-line"><span>Estado</span><b>${pl.dead ? 'Caído' : 'Vivo'}</b></div>
    <div class="stat-line"><span>Caçador</span><b>${escHtml(pl.hunter || '—')}</b></div>
    <div class="stat-line"><span>❤️ Vida</span><b>${pl.hp}/${pl.maxHp}</b></div>
    <div class="stat-line"><span>⭐ Nível</span><b>${pl.level}</b></div>
    <div class="stat-line"><span>💀 Abates</span><b>${pl.kills}</b></div>
    <div class="stat-line"><span>⚰ Mortes</span><b>${pl.deaths}</b></div>
    <div class="stat-line"><span>🪙 Ouro</span><b>${pl.gold}</b></div>
    <h4>🗡 Armas</h4>${wHtml}<h4>🛡 Passivas</h4>${pHtml}`;
  el.classList.remove('hidden');
  $('player-detail-close').addEventListener('click', () => { playerDetailIdx = -1; el.classList.add('hidden'); });
}

function updateHud() {
  if (!game) return;
  const g = game;
  $('xpbar').style.width = `${Math.min(100, g.xp / g.xpNeed * 100)}%`;
  $('hud-level').textContent = `Nv ${g.level}`;
  $('hud-timer').textContent = fmtTime(g.time) + (g.endless ? ' ♾' : ` / ${fmtTime(g.dawnTime || DAWN_TIME)}`);
  $('hud-kills').textContent = `💀 ${g.kills}`;
  $('hud-gold').textContent = `🪙 ${g.gold}`;
  const wSig = g.weapons.map(w => w.id + w.lvl + (w.evolved ? 1 : 0)).join(',');
  if (wSig !== updateHud._wSig) { updateHud._wSig = wSig;
  $('hud-weapons').innerHTML = g.weapons.map(w => {
    const evo = w.evolved ? EVOLUTIONS.find(e => e.id === w.evoId) : null;
    return `<div class="icon-slot ${w.evolved ? 'evolved' : ''}" title="${evo ? evo.name : WDEF[w.id].name}">${weaponIcon(w.id, evo ? evo.icon : WDEF[w.id].icon, 'px-icon px-hud')}<small>${w.evolved ? '✦' : w.lvl}</small></div>`;
  }).join('') + '<div class="icon-slot empty"></div>'.repeat(Math.max(0, 6 - g.weapons.length));
  }
  const pSig = JSON.stringify(g.passives);
  if (pSig !== updateHud._pSig) { updateHud._pSig = pSig;
  $('hud-passives').innerHTML = Object.entries(g.passives).map(([id, lvl]) =>
    `<div class="icon-slot" title="${PDEF[id].name}">${passiveIcon(id, PDEF[id].icon, 'px-icon px-hud')}<small>${lvl}</small></div>`).join('')
    + '<div class="icon-slot empty"></div>'.repeat(Math.max(0, 6 - Object.keys(g.passives).length));
  }
  const bossBox = $('hud-boss');
  if (g.boss && !g.boss.dead) {
    bossBox.classList.remove('hidden');
    $('hud-boss-name').textContent = '👑 Senhor da Noite';
    $('hud-boss-bar').style.width = `${Math.max(0, g.boss.hp / g.boss.maxHp * 100)}%`;
  } else bossBox.classList.add('hidden');
  const moonEl = $('hud-moon');
  if (moonEl && g.moon) moonEl.textContent = `${g.moon.icon} ${g.moon.name} · ${Math.ceil(g.moon.left || 0)}s`;
  const contractEl = $('hud-contract');
  if (contractEl) {
    if (g.contract) {
      contractEl.classList.remove('hidden');
      contractEl.textContent = `📜 ${g.contract.label}: ${Math.min(g.contract.progress || 0, g.contract.goal)}/${g.contract.goal} · ${Math.ceil(g.contract.left)}s`;
    } else contractEl.classList.add('hidden');
  }
  const comboEl = $('hud-combo');
  if (comboEl) {
    if (g.killCombo >= 8) { comboEl.classList.remove('hidden'); comboEl.textContent = `🔥 Combo x${g.killCombo}`; }
    else comboEl.classList.add('hidden');
  }
  const dashBtn = $('btn-dash');
  if (dashBtn) {
    dashBtn.classList.toggle('cooling', g.dashCd > 0);
    dashBtn.textContent = g.dashCd > 0 ? Math.ceil(g.dashCd * 10) / 10 : '💨';
  }
  // mercador: abre negociação ao encostar (fecha ao afastar)
  const mBox = $('merchant-box');
  if (mBox) {
    const nearMerchant = g.merchant && !g.merchant.used && !g.dead &&
      Math.hypot(g.merchant.x - g.player.x, g.merchant.y - g.player.y) < 150;
    mBox.classList.toggle('hidden', !nearMerchant);
  }
  if (performance.now() - _playersAt > 250) { _playersAt = performance.now(); renderPlayersPanel(); }
  const zoomEl = $('hud-zoom');
  if (zoomEl) zoomEl.textContent = `🔍 ${Math.round(g.zoom * 100)}%`;
  const fpsEl = $('fps-meter');
  if (save.settings.fps) {
    fpsEl.classList.remove('hidden');
    fpsEl.textContent = `${Math.round(g.fps)} FPS · ${g.enemies.length} monstros`;
  } else fpsEl.classList.add('hidden');
  requestAnimationFrame(updateHud);
}

// ---------- level up / baú ----------
function choiceCard(c) {
  const el = document.createElement('button');
  el.className = `choice-card rarity-${c.rarity || 'common'}`;
  if (c.type === 'cursed') {
    const def = CURSED_CARDS.find(x => x.id === c.id);
    el.classList.add('choice-cursed');
    el.innerHTML = `<div class="choice-icon">${def.icon}</div><div class="choice-name">${def.name}</div>
      <div class="choice-level">🔴 CARTA AMALDIÇOADA</div>
      <div class="choice-desc">${def.desc}</div><div class="choice-tag">Pacto — sem volta</div>`;
    return el;
  }
  if (c.type === 'gold') {
    el.innerHTML = `<div class="choice-icon">${pxIcon('pickup_coin', '🪙', 'px-icon px-choice')}</div><div class="choice-name">Saco de Ouro</div>
      <div class="choice-desc">+25 de ouro (a ganância agradece).</div><div class="choice-tag">Bônus</div>`;
    return el;
  }
  const def = c.type === 'weapon' ? WDEF[c.id] : PDEF[c.id];
  const evo = c.type === 'weapon' ? EVOLUTIONS.find(e => e.from === c.id) : null;
  const evoReady = evo && game && game.weapons.some(w => w.id === c.id && w.lvl >= 7) && (game.passives[evo.requires] || 0) > 0;
  el.innerHTML = `<div class="choice-icon">${pxIcon('icon_' + c.id, def.icon, 'px-icon px-choice')}</div>
    <div class="choice-name">${def.name}</div>
    <div class="choice-level">${c.isNew ? '✨ NOVO!' : `Nível ${c.lvl}`}</div>
    <div class="choice-desc">${def.desc}</div>
    ${c.evoHint ? '<div class="choice-tag evo-hint">🔮 Combina para evolução!</div>' : ''}
    ${evoReady ? '<div class="choice-tag evo-hint">🔮 Evolução pronta no próximo baú!</div>' : ''}
    <div class="choice-tag">${c.type === 'weapon' ? '🗡 Arma' : '🛡 Passiva'}</div>`;
  return el;
}
function renderLevelUp(choices, info) {
  banishMode = false;
  $('banish-hint').classList.add('hidden');
  $('levelup-num').textContent = game ? game.level : info.level;
  $('reroll-count').textContent = info.rerolls;
  $('banish-count').textContent = info.banishes;
  $('btn-reroll').disabled = info.rerolls <= 0;
  $('btn-banish').disabled = info.banishes <= 0;
  const box = $('levelup-choices'); box.innerHTML = '';
  for (const c of choices) {
    const el = choiceCard(c);
    el.onclick = () => {
      if (banishMode) {
        const next = game.banishChoice(c);
        if (next) renderLevelUp(next, { level: game.level, rerolls: game.rerolls, banishes: game.banishes, skips: game.skips });
      } else game.applyChoice(c);
    };
    box.appendChild(el);
  }
  show('screen-levelup');
}
$('btn-reroll').onclick = () => {
  const next = game?.rerollChoices();
  if (next) { audio.sfx('select'); renderLevelUp(next, { level: game.level, rerolls: game.rerolls, banishes: game.banishes, skips: game.skips }); }
};
$('btn-skip').onclick = () => game?.skipChoice();
$('btn-banish').onclick = () => {
  banishMode = !banishMode;
  $('banish-hint').classList.toggle('hidden', !banishMode);
};

function renderChest(rewards) {
  $('chest-anim').innerHTML = pxIcon('pickup_chest', '🎁', 'px-icon px-chest');
  $('chest-anim').classList.remove('open');
  $('chest-title').textContent = 'Baú do tesouro!';
  $('chest-rewards').innerHTML = '';
  $('btn-chest-ok').classList.add('hidden');
  show('screen-chest');
  setTimeout(() => {
    $('chest-anim').innerHTML = '✨' + pxIcon('pickup_chest', '🎁', 'px-icon px-chest') + '✨';
    $('chest-anim').classList.add('open');
    $('chest-title').textContent = rewards.length >= 5 ? '🌟 TESOURO LENDÁRIO! 🌟' : rewards.length >= 3 ? '🎉 Tesouro triplo!' : 'Tesouro!';
    $('chest-rewards').innerHTML = rewards.map(r => {
      if (r.type === 'evolution') return `<div class="chest-reward evolution"><span>${weaponIcon(r.evo.from, r.evo.icon, 'px-icon px-choice')}</span><div><b>EVOLUÇÃO: ${r.evo.name}</b><small>${r.evo.desc}</small></div></div>`;
      if (r.type === 'gold') return `<div class="chest-reward"><span>${pxIcon('pickup_coin', '🪙', 'px-icon px-choice')}</span><div><b>+${r.amount} de ouro</b></div></div>`;
      const def = r.choice.type === 'weapon' ? WDEF[r.choice.id] : PDEF[r.choice.id];
      return `<div class="chest-reward"><span>${pxIcon('icon_' + r.choice.id, def.icon, 'px-icon px-choice')}</span><div><b>${def.name}</b><small>${r.choice.isNew ? 'Novo!' : 'Nível ' + r.choice.lvl}</small></div></div>`;
    }).join('');
    $('btn-chest-ok').classList.remove('hidden');
    audio.sfx('levelup');
  }, 850);
}
$('btn-chest-ok').onclick = () => { show(null); game?.closeChest(); };

// ---------- pausa ----------
function togglePause(force) {
  if (!game || game.over || game.levelUpOpen || game.chestOpen) return;
  const toPause = force !== undefined ? force : !game.paused;
  game.setPaused(toPause);
  if (toPause) { $('pause-stats').innerHTML = statsHtml(game.runStats()); show('screen-pause'); }
  else show(null);
}
$('btn-pause').onclick = () => togglePause();
$('btn-resume').onclick = () => togglePause(false);
$('btn-quit').onclick = () => {
  if (game) { save.gold += Math.max(0, game.gold - (game._bankedStats?.gold || 0)); persist(); refreshGold(); game.destroy(); game = null; }
  cancelCoopAttempt(); stopLobby();
  audio.stopMusic();
  $('hud').classList.add('hidden');
  titleAnim = true; requestAnimationFrame(drawTitleBg);
  show('screen-title');
};
$('btn-go-menu').onclick = () => $('btn-quit').onclick();

// ---------- entrada: teclado ----------
addEventListener('keydown', e => {
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
    if (e.key === 'Escape') e.target.blur();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (e.repeat && (k === 'escape' || k === 'p' || k === ' ' || k === 'shift')) return;
  if (game) game.keys[k] = true;
  if (k === '+' || k === '=') { if (game) game.adjustManualZoom(0.1); else setManualZoom(save.settings.zoom + 0.1); }
  if (k === '-' || k === '_') { if (game) game.adjustManualZoom(-0.1); else setManualZoom(save.settings.zoom - 0.1); }
  if (k === 'escape' || k === 'p') togglePause();
  if ((k === ' ' || k === 'shift') && game && !game.paused) game.tryDash();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
});
addEventListener('keyup', e => { if (game) game.keys[e.key.toLowerCase()] = false; });

// ---------- entrada: joystick touch ----------
const joy = $('joystick'), joyBase = joy.querySelector('.joystick-base'), joyKnob = joy.querySelector('.joystick-knob');
let joyId = null, joyCx = 0, joyCy = 0;
let pinch = null; // { ids:[a,b], startDist, startZoom }
const touchDist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
function cancelJoystick() {
  joyId = null;
  joy.classList.add('hidden');
  if (game) { game.inputVec.x = 0; game.inputVec.y = 0; }
}
addEventListener('touchstart', e => {
  audio.unlock();
  if (!game || game.over) return;
  // Pinça com dois dedos ajusta o zoom manual; um dedo continua joystick.
  if (e.touches.length >= 2 && ![...e.touches].some(t => t.target.closest('button, input, .screen'))) {
    const [a, b] = e.touches;
    pinch = { ids: [a.identifier, b.identifier], startDist: Math.max(24, touchDist(a, b)), startZoom: save.settings.zoom };
    cancelJoystick();
    return;
  }
  if (pinch || game.paused) return;
  for (const t of e.changedTouches) {
    if (joyId !== null) continue;
    if (t.target.closest('button, input, .screen')) continue;
    // duplo toque rápido = investida na direção do joystick
    const nowT = performance.now();
    if (game._lastTapEnd && nowT - game._lastTapEnd < 320 && game._lastTapDir) game.tryDash(game._lastTapDir.x, game._lastTapDir.y);
    game._lastTap = nowT;
    joyId = t.identifier; joyCx = t.clientX; joyCy = t.clientY;
    joy.classList.remove('hidden');
    joyBase.style.left = (joyCx - 62) + 'px';
    joyBase.style.top = (joyCy - 62) + 'px';
    joyKnob.style.transform = 'translate(-50%,-50%)';
  }
}, { passive: true });
addEventListener('touchmove', e => {
  if (pinch && game) {
    const a = [...e.touches].find(t => t.identifier === pinch.ids[0]);
    const b = [...e.touches].find(t => t.identifier === pinch.ids[1]);
    if (a && b) {
      setManualZoom(pinch.startZoom * touchDist(a, b) / pinch.startDist);
      e.preventDefault();
    }
    return;
  }
  if (joyId === null || !game) return;
  for (const t of e.changedTouches) {
    if (t.identifier !== joyId) continue;
    let dx = t.clientX - joyCx, dy = t.clientY - joyCy;
    const m = Math.hypot(dx, dy), max = 52;
    if (m > max) { dx *= max / m; dy *= max / m; }
    joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    const mag = Math.hypot(dx, dy) / max, dz = 0.12;
    const scaled = mag <= dz ? 0 : Math.min(1, (mag - dz) / (1 - dz));
    const ang = Math.atan2(dy, dx);
    game.inputVec.x = Math.cos(ang) * scaled; game.inputVec.y = Math.sin(ang) * scaled;
  }
  e.preventDefault();
}, { passive: false });
const joyEnd = e => {
  if (pinch && e.touches.length < 2) {
    pinch = null;
    const rest = e.touches[0];
    if (rest && game && !game.over && !game.paused && joyId === null &&
        !rest.target.closest('button, input, .screen')) {
      joyId = rest.identifier; joyCx = rest.clientX; joyCy = rest.clientY;
      joy.classList.remove('hidden');
      joyBase.style.left = (joyCx - 62) + 'px'; joyBase.style.top = (joyCy - 62) + 'px';
      joyKnob.style.transform = 'translate(-50%,-50%)';
    }
  }
  for (const t of e.changedTouches) {
    if (t.identifier !== joyId) continue;
    joyId = null;
    joy.classList.add('hidden');
    if (game) {
      if (game.inputVec.x || game.inputVec.y) game._lastTapDir = { ...game.inputVec };
      game._lastTapEnd = performance.now();
      game.inputVec.x = 0; game.inputVec.y = 0;
    }
  }
};
addEventListener('touchend', joyEnd);
addEventListener('touchcancel', joyEnd);
addEventListener('pointerdown', () => audio.unlock(), { once: true });
// v18: nada de tecla/joystick preso ao trocar de app/aba
function resetInput() {
  pinch = null; cancelJoystick();
  if (game) { game.keys = {}; game.inputVec.x = 0; game.inputVec.y = 0; }
}
addEventListener('blur', resetInput);
document.addEventListener('visibilitychange', () => { if (document.hidden) resetInput(); });

// ---------- menus ----------
const click = (id, fn) => $(id).onclick = () => { audio.unlock(); audio.sfx('select'); fn(); };
click('btn-play', () => { renderSelect(); show('screen-select'); });
click('btn-select-back', () => show('screen-title'));
click('btn-start', () => startRun('solo'));
click('btn-shop', () => { renderShop(); show('screen-shop'); });
click('btn-shop-back', () => { refreshGold(); show('screen-title'); });
$('btn-shop-refund').onclick = () => {
  let total = 0;
  for (const m of META_UPGRADES) {
    const lvl = save.meta[m.id] || 0;
    for (let i = 0; i < lvl; i++) total += metaCost(m, i);
  }
  save.gold += total; save.meta = {}; persist();
  audio.sfx('coin'); toast(`↩ Reembolsado: 🪙 ${total}`);
  renderShop();
};
click('btn-options', () => {
  $('opt-music').value = save.settings.music;
  $('opt-sfx').value = save.settings.sfx;
  $('opt-dmgnum').checked = save.settings.dmgnum;
  $('opt-shake').checked = save.settings.shake;
  $('opt-fps').checked = !!save.settings.fps;
  syncZoomOptions();
  show('screen-options');
});
click('btn-options-back', () => show('screen-title'));
$('opt-music').oninput = e => { save.settings.music = +e.target.value; audio.setVolumes(save.settings.music / 100, save.settings.sfx / 100); persist(); };
$('opt-sfx').oninput = e => { save.settings.sfx = +e.target.value; audio.setVolumes(save.settings.music / 100, save.settings.sfx / 100); persist(); };
$('opt-dmgnum').onchange = e => { save.settings.dmgnum = e.target.checked; persist(); };
$('opt-shake').onchange = e => { save.settings.shake = e.target.checked; persist(); };
$('opt-fps').onchange = e => { save.settings.fps = e.target.checked; persist(); };
$('opt-zoom').oninput = e => setManualZoom(+e.target.value / 100);
$('opt-dynamic-zoom').onchange = e => {
  save.settings.dynamicZoom = e.target.checked; persist(); syncZoomOptions();
  game?.setZoomSettings({ zoom: save.settings.zoom, dynamicZoom: save.settings.dynamicZoom });
};
syncZoomOptions();
$('btn-reset-save').onclick = () => {
  if (confirm('Apagar todo o progresso (ouro, personagens e melhorias)?')) {
    save = { gold: 0, chars: ['hunter'], meta: {}, nick: save.nick, achievements: {}, lifetime: {}, seen: { weapons: [], evos: [], enemies: [] }, settings: save.settings, best: {} };
    selectedChar = CHARACTERS[0]; persist(); refreshGold(); toast('🗑 Progresso apagado. Nova noite, nova chance.');
    show('screen-title');
  }
};

// ---------- v17: dash, emotes, mercador, grimório ----------
$('btn-dash').addEventListener('touchstart', e => { e.preventDefault(); game?.tryDash(); }, { passive: false });
$('btn-dash').onclick = () => game?.tryDash();
for (const btn of document.querySelectorAll('#emote-bar button'))
  btn.onclick = () => { audio.unlock(); game?.sendEmote(btn.dataset.emote); };
for (const btn of document.querySelectorAll('#merchant-box [data-buy]'))
  btn.onclick = () => {
    if (!game) return;
    const kind = btn.dataset.buy;
    if (kind === 'leave') { $('merchant-box').classList.add('hidden'); if (game.merchant) game.merchant.used = true; return; }
    if (game.merchantBuy(kind)) { audio.sfx('coin'); $('merchant-box').classList.add('hidden'); }
    else toast('🪙 Ouro insuficiente para isso.');
  };
function renderGrimorio() {
  const lt = save.lifetime || {};
  const done = ACHIEVEMENTS.filter(a => save.achievements[a.id]).length;
  $('grimorio-summary').textContent =
    `${done}/${ACHIEVEMENTS.length} conquistas · 💀 ${lt.kills || 0} abates · 🌙 ${lt.runs || 0} partidas · 🌅 ${lt.wins || 0} amanheceres`;
  const grid = $('achievements-grid'); grid.innerHTML = '';
  for (const a of ACHIEVEMENTS) {
    const unlocked = !!save.achievements[a.id];
    const prog = Math.min(lt[a.stat] || 0, a.goal);
    const el = document.createElement('div');
    el.className = 'card' + (unlocked ? ' selected' : ' locked');
    el.innerHTML = `<div class="card-icon">${a.icon}</div><div class="card-name">${a.name}</div>
      <div class="card-desc">${a.desc}</div>
      <div class="card-tag">${unlocked ? '✅ Desbloqueada' : `${prog}/${a.goal}`} · 🪙 ${a.gold}</div>`;
    grid.appendChild(el);
  }
  $('grimorio-weapons').innerHTML = WEAPONS.map(w =>
    `<span class="grimorio-item ${save.seen.weapons.includes(w.id) ? '' : 'unseen'}" title="${save.seen.weapons.includes(w.id) ? w.name : '???'}">${weaponIcon(w.id, w.icon, 'px-icon px-inline')}</span>`).join('');
  $('grimorio-evos').innerHTML = EVOLUTIONS.map(e =>
    `<span class="grimorio-item ${save.seen.evos.includes(e.id) ? '' : 'unseen'}" title="${save.seen.evos.includes(e.id) ? e.name : '???'}">${weaponIcon(e.from, e.icon, 'px-icon px-inline')}</span>`).join('');
  $('grimorio-enemies').innerHTML = ENEMIES.map(e =>
    `<span class="grimorio-item ${save.seen.enemies.includes(e.id) ? '' : 'unseen'}" title="${save.seen.enemies.includes(e.id) ? e.name : '???'}">${pxIcon('enemy_' + e.id, '👾', 'px-icon px-inline')}</span>`).join('');
}
click('btn-grimorio', () => { renderGrimorio(); show('screen-grimorio'); });
click('btn-grimorio-back', () => show('screen-title'));

// ---------- coop ----------
let lobbyBrowser = null, lobbyAnnouncer = null, ownRoomCode = null;
let coopAttempt = null; // { token, code, isHost } enquanto conecta
let coopAttemptSeq = 0;
function cancelCoopAttempt(message) {
  coopAttemptSeq++;
  coopAttempt = null;
  coop?.leave(); coop = null; coopRole = null; ownRoomCode = null;
  lobbyAnnouncer?.stop(); lobbyAnnouncer = null;
  if (message) $('coop-status').textContent = message;
}
const diagLines = [];
function renderDiag(line) {
  if (line) diagLines.push(line);
  while (diagLines.length > 240) diagLines.shift();
  const el = $('coop-diag-log');
  if (el) { el.textContent = diagLines.join('\n'); el.scrollTop = el.scrollHeight; }
}
function stopLobby() {
  lobbyBrowser?.stop(); lobbyBrowser = null;
  lobbyAnnouncer?.stop(); lobbyAnnouncer = null;
}
function renderPublicRooms(entries) {
  const box = $('public-rooms');
  if (!box) return;
  box.textContent = '';
  const visible = (entries || []).filter(e => e.code !== ownRoomCode);
  if (!visible.length) {
    const empty = document.createElement('div');
    empty.className = 'public-rooms-empty';
    empty.textContent = 'Nenhuma sala pública agora. Crie a sua ou entre com um código.';
    box.appendChild(empty);
    return;
  }
  for (const entry of visible) {
    const row = document.createElement('div');
    row.className = 'public-room';
    const info = document.createElement('div');
    info.className = 'public-room-info';
    const title = document.createElement('b');
    title.textContent = `🧛 ${entry.nick}`;
    const meta = document.createElement('small');
    const ageS = Math.max(0, Math.round((Date.now() - entry.createdAt) / 1000));
    meta.textContent = `${entry.stage}${entry.character ? ' · ' + entry.character : ''} · ${entry.players}/2 · há ${ageS}s · código ${entry.code}`
      + (entry.compatible ? '' : ` · ⚠ versão ${entry.version || 'antiga'} (recarregue a página)`);
    info.append(title, meta);
    const btn = document.createElement('button');
    btn.className = 'btn btn-small btn-primary';
    btn.textContent = 'Entrar';
    btn.disabled = !entry.compatible;
    btn.onclick = () => {
      audio.unlock(); audio.sfx('select');
      $('join-code').value = entry.code;
      coopConnect(entry.code, false);
    };
    row.append(info, btn);
    box.appendChild(row);
  }
}
function startLobbyBrowser() {
  if (lobbyBrowser) return;
  lobbyBrowser = new Lobby({ onDiag: renderDiag }); lobbyBrowser.ownCode = ownRoomCode;
  lobbyBrowser.startBrowser(renderPublicRooms);
  renderPublicRooms([]);
}
click('btn-coop', () => {
  $('coop-status').textContent = '';
  show('screen-coop');
  startLobbyBrowser();
});
click('btn-coop-back', () => {
  // VOLTAR cancela de verdade uma tentativa em andamento (a promise antiga
  // é invalidada por token e não sobrescreve a tela depois).
  cancelCoopAttempt('Tentativa cancelada.');
  stopLobby();
  show('screen-title');
});

function updateCoopPlayers(remoteState) {
  const box = $('coop-players');
  if (!box) return;
  box.classList.remove('hidden');
  box.textContent = '';
  const me = document.createElement('div');
  me.textContent = `🧛 ${playerNick()} (você)`;
  box.appendChild(me);
  const partnerNick = remoteState?.name || coop?.peerNick;
  if (partnerNick) {
    const other = document.createElement('div');
    other.textContent = `🧛 ${sanitizeNick(partnerNick)} (parceiro)`;
    box.appendChild(other);
  }
}
function wireCoop() {
  coop.on('state', ({ data }) => { game?.onNetMessage('state', data); updateCoopPlayers(data); });
  coop.on('snap', ({ data }) => game?.onNetMessage('snap', data));
  coop.on('dmg', ({ data }) => game?.onNetMessage('dmg', data));
  coop.on('evt', ({ data }) => game?.onNetMessage('evt', data));
  coop.on('proj', ({ data }) => game?.onNetMessage('proj', data));
  coop.on('status', ({ message, relays }) => { $('coop-status').textContent = message; const el = $('coop-relays'); if (el) el.textContent = relays?.length ? 'Relays: ' + relays.map(r => `${r.name} ${r.open}/${r.total}`).join(' · ') : ''; });
  coop.on('diag', line => renderDiag(line));
  coop.on('peerLeave', () => {
    toast('👋 Seu parceiro desconectou. A noite continua solo.', 5000);
    if (game) game.onPartnerLeave(); // v18: solo + auto-revive se caido
  });
}
async function coopConnect(code, isHost) {
  const status = $('coop-status');
  if (coopAttempt) {
    status.textContent = '⏳ Já estou tentando entrar nesta sala... aguarde ou toque em VOLTAR para cancelar.';
    return;
  }
  const attempt = { token: ++coopAttemptSeq, code, isHost };
  coopAttempt = attempt;
  diagLines.length = 0; renderDiag();
  coop?.leave();
  coop = new Coop({ nick: playerNick() }); coopRole = isHost ? 'host' : 'guest';
  ownRoomCode = isHost ? code : null;
  wireCoop();
  if (!isHost) { lobbyBrowser?.stop(); lobbyBrowser = null; }
  if (isHost && $('public-room-toggle')?.checked) {
    lobbyAnnouncer?.stop();
    lobbyAnnouncer = new Lobby({ onDiag: renderDiag }); if (lobbyBrowser) lobbyBrowser.ownCode = code;
    lobbyAnnouncer.announce({
      code, nick: playerNick(),
      stage: selectedStage.name, stageId: selectedStage.id,
      character: selectedChar.name, players: 1, createdAt: Date.now(),
    });
  }
  try {
    await coop.connect(code, isHost);
    if (coopAttempt !== attempt) { coop?.leave(); return; } // cancelado no meio
    // Sala encheu: sai da lista pública.
    lobbyAnnouncer?.stop(); lobbyAnnouncer = null;
    lobbyBrowser?.stop(); lobbyBrowser = null;
    status.textContent = `✅ Conectado com ${coop.peerNick || 'parceiro'}! Escolham os caçadores...`;
    updateCoopPlayers(null);
    audio.sfx('evolve');
    renderSelect();
    show('screen-select');
    $('btn-start').textContent = isHost ? '🌙 Começar coop (anfitrião)' : '🌙 Entrar na noite (convidado)';
    $('btn-start').onclick = () => {
      audio.unlock(); audio.sfx('select');
      coop.send('evt', { start: true, stage: selectedStage.id, turbo: $('turbo-toggle')?.checked || false });
      startRun(coopRole);
      $('btn-start').textContent = '🌙 Começar a noite';
    };
    if (!isHost) {
      coop.on('evt', ({ data }) => {
        if (data.start) {
          const st = STAGES.find(s => s.id === data.stage);
          if (st) selectedStage = st;
          startRun('guest', !!data.turbo);
        } else game?.onNetMessage('evt', data);
      });
      status.textContent = '✅ Conectado! Escolha seu caçador e aguarde o anfitrião começar (ou toque em começar).';
    }
  } catch (err) {
    if (coopAttempt !== attempt) return; // cancelado: VOLTAR já cuidou da tela
    lobbyAnnouncer?.stop(); lobbyAnnouncer = null;
    ownRoomCode = null;
    const raw = String(err?.message || err || '');
    const friendly = /iterable|Symbol|undefined is not|not a function/i.test(raw)
      ? 'Algo deu errado ao conectar. Recarregue a página (pode ser versão antiga em cache) e tente de novo.'
      : raw || 'Não foi possível conectar. Tente de novo.';
    status.textContent = '❌ ' + friendly;
    coop = null;
    startLobbyBrowser();
  } finally {
    if (coopAttempt === attempt) coopAttempt = null;
  }
}
$('btn-create-room').onclick = () => {
  audio.unlock(); audio.sfx('select');
  const code = makeRoomCode();
  $('room-code').textContent = code;
  $('room-code-box').classList.remove('hidden');
  coopConnect(code, true);
};
$('btn-copy-code').onclick = async () => {
  try { await navigator.clipboard.writeText($('room-code').textContent); toast('📋 Código copiado!'); }
  catch (e) { toast('Código: ' + $('room-code').textContent); }
};
$('btn-share-code').onclick = async () => {
  const code = $('room-code').textContent;
  const url = location.href.split('#')[0] + '#sala=' + code;
  try {
    if (navigator.share) await navigator.share({ title: 'Noite Eterna — Coop', text: `Entra na minha sala da Noite Eterna! Código: ${code}`, url });
    else { await navigator.clipboard.writeText(url); toast('📋 Link da sala copiado!'); }
  } catch (e) {}
};
$('btn-join-room').onclick = () => {
  const code = $('join-code').value.trim().toUpperCase();
  if (code.length < 4) { $('coop-status').textContent = '❌ Digite o código de 6 caracteres da sala.'; return; }
  audio.unlock(); audio.sfx('select');
  coopConnect(code, false);
};
// Link direto #sala=CODIGO — inclusive quando só o hash muda sem reload
// (bug: campo ficava com código velho). Atualiza campo/tela e, se havia
// uma conexão para outro código, encerra para não entrar na sala errada.
function applyHashRoom() {
  if (!location.hash.startsWith('#sala=')) return false;
  const code = location.hash.slice(6).trim().toUpperCase().slice(0, 6);
  if (!code) return false;
  const changed = $('join-code').value.trim().toUpperCase() !== code;
  $('join-code').value = code;
  if ((coop && coop.code && coop.code !== code) || (coopAttempt && coopAttempt.code !== code)) {
    cancelCoopAttempt();
  }
  if (!game) {
    show('screen-coop');
    startLobbyBrowser();
    $('coop-status').textContent = changed
      ? `Código ${code} preenchido pelo link. Toque em Entrar!`
      : 'Código preenchido pelo link. Toque em Entrar!';
  }
  return true;
}
addEventListener('hashchange', applyHashRoom);
applyHashRoom();

refreshGold();
show(location.hash.startsWith('#sala=') ? 'screen-coop' : 'screen-title');
// v18: avisa parceiro ao fechar aba/app (bye imediato, sem fantasma)
addEventListener('pagehide', () => { try { coop?.leave(); lobbyAnnouncer?.stop(); } catch (e) {} });
