// Corrida das Bolinhas — integração: menu fullscreen, torneio, editor, API.
// Física/render/sprites pré-renderizados nos módulos; aqui só regras e telas.
import { createWorld, stepWorld } from './physics.js';
import { BUILTIN_STAGES, validateStage, cloneStage } from './stages.js';
import { createRenderer } from './render.js';
import { defaultRoster, makeBallSprite, fileToDataURL, isSafeImageSrc, clearBallSpriteCache } from './balls.js';
import { createEffects } from './effects.js';
import { createSound } from './sound.js';
import { openEditor } from './editor.js';
import * as storage from './storage.js';
import { installAPI } from './api.js';
import { bindInput, toggleFullscreen, requestWakeLock, releaseWakeLock } from './input.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
if (params.get('vertical') === '1') document.body.classList.add('vertical');

let settings = storage.loadSettings();
settings.maps = settings.maps || 'builtin';
settings.preset = settings.preset || 'paises';
let customBalls = [];           // {id,name,img,color,custom:true}
let speed = 1, paused = false, racing = false, testMode = false;
let world = null, renderer = null, stageQueue = [], stageIdx = 0, stageNo = 0;
let alive = [], placements = [], quota = 1, stageStartAlive = 0, eliminatedThisStage = [];
let raf = 0, lastTs = 0, accum = 0, hudTimer = 0, nudgeAt = 0, stageTime = 0;
let editorHandle = null, pendingSpawn = [], listeners = new Map(), finished = false;
let cardState = null, cardUntil = 0, afterCard = null, endingStage = false;
let slideCard = null, slideUntil = 0; // transição: card sobe revelando o spawn (vídeo)
const fx = createEffects();
const sound = createSound({ volume: settings.volume, muted: !settings.sound });
const canvas = $('#game'), fxCanvas = $('#fx'), fxCtx = fxCanvas.getContext('2d');

function emit(ev, data) { (listeners.get(ev) || []).forEach((cb) => { try { cb(data); } catch {} }); }
function toast(msg, kind = '') {
  const t = document.createElement('div'); t.className = 'toast show ' + kind; t.textContent = msg;
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), 3200);
}
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  $('#hud').classList.toggle('hidden', id !== null);
  if (id) { stopRace(); }
}

// ---------- elenco ----------
const PALETTE = ['#ea3323','#f5821f','#ffd23a','#76fc4d','#1db954','#2ab7ff','#2a5fff','#b02aff','#ff2a9d','#ffffff','#9a9a9a','#00c2a8'];
function roster() {
  const n = settings.count;
  let list;
  if (settings.preset === 'custom' && customBalls.length) list = customBalls.slice();
  else if (settings.preset === 'numeros') list = Array.from({length:100},(_,i)=>({id:'num'+(i+1),name:String(i+1),color:PALETTE[i%PALETTE.length]}));
  else if (settings.preset === 'cores') list = Array.from({length:100},(_,i)=>({id:'cor'+i,name:'Bolinha '+(i+1),color:PALETTE[i%PALETTE.length]}));
  else list = defaultRoster(100);
  if (settings.preset === 'custom' && customBalls.length && customBalls.length < n) {
    // completa com países sem repetir nome
    const names = new Set(list.map(b=>b.name));
    for (const c of defaultRoster(100)) { if (list.length >= n) break; if (!names.has(c.name)) list.push(c); }
  }
  return list.slice(0, Math.min(n, 100));
}
function ballRadius(count) { return count > 60 ? 24 : count > 30 ? 27 : 31; }

// ---------- torneio ----------
function stagePool() {
  const custom = storage.listCustomStages().filter((s) => validateStage(s).ok);
  if (settings.maps === 'custom' && custom.length) return custom;
  if (settings.maps === 'mix' && custom.length) return BUILTIN_STAGES.concat(custom);
  return BUILTIN_STAGES;
}
function shuffled(a) { a = a.slice(); for (let i=a.length-1;i>0;i--){const j=(Math.random()*(i+1))|0;[a[i],a[j]]=[a[j],a[i]];} return a; }

function startTournament(singleStage = null) {
  sound.unlock();
  finished = false; alive = shuffled(roster().concat(pendingSpawn)); pendingSpawn = [];
  if (alive.length < 2) { toast('Precisa de pelo menos 2 bolinhas', 'error'); return; }
  placements = []; stageNo = 0; testMode = !!singleStage;
  stageQueue = singleStage ? [singleStage] : shuffled(stagePool());
  stageIdx = 0;
  show(null); racing = true; paused = false;
  requestWakeLock();
  emit('tournament-start', { count: alive.length, mode: settings.mode });
  nextStage();
}
function quotaFor(n) {
  if (testMode) return Math.max(1, n - 1);
  if (settings.mode === 'rapido') return Math.max(1, Math.floor(n / 2));
  if (settings.mode === 'sprint') return Math.max(1, Math.ceil(n * 0.1));
  return 1;
}
function nextStage() {
  if (alive.length === 1) return champion();
  if (stageIdx >= stageQueue.length) { stageQueue = shuffled(stagePool()); stageIdx = 0; }
  const stage = stageQueue[stageIdx++];
  stageNo++; stageStartAlive = alive.length; quota = Math.min(quotaFor(alive.length), alive.length - 1);
  eliminatedThisStage = []; stageTime = 0; nudgeAt = 0; accum = 0;
  const r = ballRadius(alive.length);
  world = createWorld(cloneStage(stage), alive, { ballRadius: r, seed: (Math.random()*1e9)|0 });
  const byId = new Map(alive.map((e) => [e.id, e]));
  for (const b of world.balls) {
    const e = byId.get(b.id); b.entry = e; b.color = e.color; b.name = e.name;
    b.sprite = makeBallSprite(e, r);
  }
  if (!renderer) renderer = createRenderer(canvas, { quality: settings.quality });
  renderer.setStage(stage);
  resize();
  $('#hud-info').textContent = alive.length + ' bolinhas';
  emit('stage-start', { stage: stageNo, name: stage.name, alive: alive.length });
  lastTs = performance.now();
  cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
}
function finishCenters() {
  return world.stage.objects.filter(o=>o.type==='zone'&&o.kind==='finish')
    .map(o=>({x:o.x+o.w/2, y:o.y+o.h/2}));
}
function frame(ts) {
  if (!racing) return;
  raf = requestAnimationFrame(frame);
  let dt = Math.min(0.05, (ts - lastTs) / 1000); lastTs = ts;
  if (cardState) {
    if (ts < cardUntil) { fx.update(dt); renderer.drawCard(cardState); drawFx(); return; }
    const cb = afterCard, card = cardState; cardState = null; afterCard = null;
    if (cb) cb();
    // card de eliminação desliza p/ cima revelando a grade de spawn
    if (card && card.kind === 'eliminated' && world && racing) {
      slideCard = card; slideUntil = performance.now() + 450;
    }
    if (!racing) return;
  }
  if (finished) { fx.update(dt); drawFx(); return; }
  if (!paused && world) {
    accum += dt * speed;
    const step = 1 / 120; let n = 0;
    while (accum >= step && n < 16) { stepWorld(world, step); accum -= step; n++; stageTime += step; drainEvents(); if (!world) return; }
    if (n === 16) accum = 0;
    // empurrão escalando p/ ninguém ficar preso em tigela (stage sempre termina)
    if (stageTime > 10 && stageTime - nudgeAt >= 2.5) {
      nudgeAt = stageTime;
      const fins = finishCenters(), p = 120 + (stageTime - 10) * 25;
      for (const b of world.balls) {
        if (b.state !== 'run') continue;
        let f = fins[0], bd = 1e18;
        for (const c of fins) { const d=(c.x-b.x)**2+(c.y-b.y)**2; if(d<bd){bd=d;f=c;} }
        const dx=f.x-b.x, dy=f.y-b.y, m=Math.hypot(dx,dy)||1;
        b.vx += dx/m*p; b.vy += dy/m*p - 80;
      }
    }
    if (stageTime > 60) return endStageByTimeout();
    fx.update(dt);
  }
  draw();
  if (slideCard) {
    const left = slideUntil - performance.now();
    if (left <= 0) slideCard = null;
    else renderer.drawCard(slideCard, 1 - left / 450);
  }
}
function draw() {
  if (!world || !renderer) return;
  const running = world.balls.filter(b=>b.state==='run');
  let highlight = null;
  if (running.length > 1 && stageTime > 0.8) {
    const fins = finishCenters(); let bd = -1;
    for (const b of running) { const d = distTo(b, fins); if (d > bd) { bd = d; highlight = b.id; } }
  }
  renderer.draw(world, { stageLabel: 'STAGE ' + stageNo, showNames: settings.labels, highlightId: highlight });
  drawFx();
}
function drawFx() {
  // overlay de efeitos alinhado ao letterbox 16:9
  const w = fxCanvas.clientWidth, h = fxCanvas.clientHeight;
  const scale = Math.min(w/1600, h/900), ox = (w-1600*scale)/2, oy = (h-900*scale)/2;
  fxCtx.setTransform(fxCanvas.width/w,0,0,fxCanvas.height/h,0,0);
  fxCtx.clearRect(0,0,w,h);
  fxCtx.translate(ox,oy); fx.draw(fxCtx, scale);
}
function drainEvents() {
  const w = world;
  for (const ev of w.events) {
    if (world !== w) return;
    const b = world.balls.find(x=>x.id===ev.id); if (!b) continue;
    if (ev.type === 'finish') { sound.finish(ev.order||1); emit('finished',{id:b.id,name:b.name,order:ev.order}); }
  }
  if (world === w) { w.events.length = 0; checkStageEnd(); }
}
function eliminate(b, cause) {
  if (b.state === 'out') return;
  b.state = 'out'; eliminatedThisStage.push({ entry: b.entry, cause });
  fx.explode(b.x, b.y, '#ea3323', 36); sound.elimination();
  if (settings.vibrate && navigator.vibrate) navigator.vibrate(60);
  emit('eliminated', { id: b.id, name: b.name, cause, stage: stageNo });
  checkStageEnd();
}
function checkStageEnd() {
  if (!world || !racing || endingStage) return;
  const running = world.balls.filter(b=>b.state==='run');
  const falta = quota - eliminatedThisStage.length;
  if (falta <= 0 || running.length === 0) return endStage();
  if (running.length <= falta) {
    // últimos correndo são os eliminados (clássico: sobrou 1 = eliminado)
    endingStage = true;
    for (const b of running) eliminate(b, 'ultimo');
    endingStage = false;
    endStage();
  }
}
function endStageByTimeout() {
  // elimina os mais longe da chegada até fechar a cota
  const fins = finishCenters();
  const running = world.balls.filter(b=>b.state==='run')
    .sort((a,b)=>distTo(a,fins)-distTo(b,fins));
  while (eliminatedThisStage.length < quota && running.length) eliminate(running.pop(), 'tempo');
  if (world) endStage();
}
function distTo(b, fins) { let m=1e18; for(const c of fins) m=Math.min(m,(c.x-b.x)**2+(c.y-b.y)**2); return m; }
function endStage() {
  if (!world) return;
  const w = world;
  // todos chegaram e a cota não fechou: últimos a chegar são eliminados
  if (eliminatedThisStage.length < quota) {
    const finishers = w.balls.filter(b=>b.state==='finished')
      .sort((a,b)=>(b.finishOrder||0)-(a.finishOrder||0));
    for (const b of finishers) {
      if (eliminatedThisStage.length >= quota) break;
      b.state='out'; eliminatedThisStage.push({entry:b.entry,cause:'ultimo'});
      sound.elimination();
      emit('eliminated',{id:b.id,name:b.name,cause:'ultimo',stage:stageNo});
    }
  }
  world = null;
  const outIds = new Set(eliminatedThisStage.map(e=>e.entry.id));
  const survivors = alive.filter(e=>!outIds.has(e.id));
  eliminatedThisStage.forEach((e,i)=> placements.unshift({ entry:e.entry, place: survivors.length + eliminatedThisStage.length - i }));
  alive = survivors;
  emit('stage-end', { stage: stageNo, eliminated: eliminatedThisStage.map(e=>e.entry.name), alive: alive.length });
  // card do eliminado (pior colocação da stage), 1-3s, corte seco
  const first = eliminatedThisStage[0];
  const cardBall = first ? w.balls.find(b=>b.entry===first.entry) : null;
  const place = survivors.length + eliminatedThisStage.length;
  const next = () => {
    if (testMode) { racing=false; releaseWakeLock(); show('menu'); toast('Teste do mapa concluído'); return; }
    if (alive.length === 1) return champion();
    if (racing) nextStage();
  };
  if (cardBall && renderer) {
    cardState = { kind:'eliminated', ball: cardBall, place, stageLabel: 'STAGE ' + stageNo };
    cardUntil = performance.now() + Math.max(800, 2000 / Math.min(speed, 2));
    afterCard = next;
    lastTs = performance.now();
    cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
  } else next();
}
function champion() {
  finished = true; releaseWakeLock();
  const champ = alive[0];
  placements.unshift({ entry: champ, place: 1 });
  sound.champion(); fx.confetti(1600,900,220); setTimeout(()=>fx.confetti(1600,900,160),700); setTimeout(()=>fx.confetti(1600,900,160),1400);
  const champBall = { name: champ.name, color: champ.color, sprite: makeBallSprite(champ, 120) };
  if (renderer) {
    cardState = { kind:'champion', ball: champBall, place: 1, stageLabel: 'STAGE ' + stageNo };
    cardUntil = performance.now() + 3400;
    afterCard = null;
    lastTs = performance.now();
    cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
  }
  storage.addHistory({ champion:{name:champ.name,color:champ.color}, mode:settings.mode, count:placements.length, stages:stageNo,
    podium: placements.slice(0,3).map(p=>p.entry.name) });
  emit('champion', { id: champ.id, name: champ.name });
  const body = $('#podium-body'); body.innerHTML = '';
  const list = document.createElement('div'); list.className='podium-list';
  placements.slice(0,10).forEach((p)=>{
    const d=document.createElement('div'); d.className='podium-item'+(p.place===1?' first':p.place===2?' second':p.place===3?' third':'');
    const img=document.createElement('img'); img.alt=''; if(p.entry.img) img.src=p.entry.img;
    const s=document.createElement('span'); s.textContent = p.place+'º — '+p.entry.name;
    d.append(img,s); list.appendChild(d);
  });
  body.appendChild(list);
  setTimeout(()=>{ cardState=null; show('podium'); }, 3600);
}
function stopRace() { racing=false; world=null; cardState=null; afterCard=null; slideCard=null; cancelAnimationFrame(raf); releaseWakeLock(); }

// ---------- resize / qualidade ----------
function resize() {
  const w = innerWidth, h = innerHeight;
  const dprCap = settings.quality==='alta'?2:settings.quality==='baixa'?1:1.5;
  if (renderer) renderer.resize(w,h,dprCap);
  const dpr = Math.min(devicePixelRatio||1, dprCap);
  fxCanvas.width = Math.round(w*dpr); fxCanvas.height = Math.round(h*dpr);
  if (world) draw();
}
addEventListener('resize', resize);

// ---------- telas / opções ----------
function seg(id, value, cb) {
  const el = $(id);
  el.querySelectorAll('button').forEach(b=>{
    b.setAttribute('aria-pressed', String(b.dataset.v===value));
    b.onclick = ()=>{ sound.unlock(); sound.click(); el.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x===b))); cb(b.dataset.v); };
  });
}
function saveSettings() { storage.saveSettings(settings); }
function refreshMenu() {
  $('#menu-sub').textContent = settings.count+' bolinhas · '+
    ({classico:'Clássico: 1 eliminado por stage',sprint:'Sprint: 10% por stage',rapido:'Rápido: metade por stage'}[settings.mode]);
  const champs = storage.listChampions();
  $('#menu-foot').textContent = champs.length ? 'Último campeão: '+storage.loadHistory()[0]?.champion?.name : '';
}
function initOptions() {
  seg('#opt-mode', settings.mode, v=>{settings.mode=v;saveSettings();refreshMenu();});
  seg('#opt-maps', settings.maps, v=>{settings.maps=v;saveSettings();});
  seg('#opt-quality', settings.quality, v=>{settings.quality=v;saveSettings();renderer=null;resize();});
  const count=$('#opt-count'); count.value=settings.count; $('#opt-count-out').textContent=settings.count;
  count.oninput=()=>{settings.count=+count.value;$('#opt-count-out').textContent=count.value;saveSettings();refreshMenu();};
  const vol=$('#opt-volume'); vol.value=Math.round(settings.volume*100); $('#opt-volume-out').textContent=vol.value;
  vol.oninput=()=>{settings.volume=vol.value/100;$('#opt-volume-out').textContent=vol.value;sound.setVolume(settings.volume);saveSettings();};
  const snd=$('#opt-sound'); snd.checked=settings.sound;
  snd.onchange=()=>{settings.sound=snd.checked;sound.setMuted(!snd.checked);saveSettings();};
  const lab=$('#opt-labels'); lab.checked=settings.labels;
  lab.onchange=()=>{settings.labels=lab.checked;saveSettings();};
  const vib=$('#opt-vibrate'); vib.checked=settings.vibrate;
  vib.onchange=()=>{settings.vibrate=vib.checked;saveSettings();};
  $('#opt-fullscreen').onclick=()=>toggleFullscreen(document.documentElement);
  $('#opt-history').onclick=()=>{
    const h=storage.loadHistory();
    toast(h.length? h.slice(0,5).map(x=>x.champion?.name).join(' · ') : 'Sem histórico ainda');
  };
}

// ---------- bolinhas ----------
function renderBallGrid() {
  const grid=$('#ball-grid'); grid.innerHTML='';
  for (const e of roster()) {
    const card=document.createElement('button'); card.className='ball-card';
    const img=document.createElement('img'); img.alt=''; img.loading='lazy';
    if (e.img) img.src=e.img; else { img.style.background=e.color||'#666'; }
    const s=document.createElement('span'); s.textContent=e.name;
    card.append(img,s);
    if (e.custom) card.onclick=()=>{
      const name=prompt('Nome da bolinha (vazio remove):', e.name);
      if (name===null) return;
      if (!name.trim()) { customBalls=customBalls.filter(b=>b.id!==e.id); storage.deleteCustomBall(e.id); }
      else { e.name=name.trim().slice(0,32); persistCustom(); }
      clearBallSpriteCache(); renderBallGrid();
    };
    grid.appendChild(card);
  }
}
async function persistCustom() {
  await storage.saveCustomRosterWithImages(customBalls.map(b=>({...b,image:b.img})));
}
async function addFiles(files) {
  let added=0;
  for (const f of files) {
    try {
      const img=await fileToDataURL(f);
      customBalls.push({id:'custom-'+Date.now()+'-'+added, name:f.name.replace(/\.[^.]+$/,'').slice(0,32)||'Bolinha', img, color:'#666666', custom:true});
      added++;
    } catch(err){ toast(err.message||'Imagem inválida','error'); }
  }
  if (added) { settings.preset='custom'; saveSettings(); seg('#balls-preset','custom',presetCb); await persistCustom(); renderBallGrid(); toast(added+' bolinha(s) adicionada(s)','success'); }
}
function presetCb(v){ settings.preset=v; saveSettings(); renderBallGrid(); }
function initBalls() {
  seg('#balls-preset', settings.preset, presetCb);
  $('#balls-add').onclick=()=>$('#balls-file').click();
  $('#balls-file').onchange=(e)=>{ addFiles([...e.target.files]); e.target.value=''; };
  $('#balls-shuffle').onclick=()=>{ customBalls=shuffled(customBalls); renderBallGrid(); };
  $('#balls-url-add').onclick=()=>{
    const url=$('#balls-url').value.trim();
    if (!isSafeImageSrc(url)) return toast('URL inválida (use https)','error');
    customBalls.push({id:'custom-'+Date.now(), name:'Bolinha '+(customBalls.length+1), img:url, color:'#666666', custom:true});
    settings.preset='custom'; saveSettings(); persistCustom(); renderBallGrid(); $('#balls-url').value='';
  };
  addEventListener('paste',(e)=>{
    if (!$('#balls-screen').classList.contains('active')) return;
    const files=[...(e.clipboardData?.files||[])].filter(f=>f.type.startsWith('image/'));
    if (files.length) addFiles(files);
  });
  addEventListener('dragover',(e)=>e.preventDefault());
  addEventListener('drop',(e)=>{ e.preventDefault();
    const files=[...(e.dataTransfer?.files||[])].filter(f=>f.type.startsWith('image/'));
    if (files.length) addFiles(files);
  });
}

// ---------- editor ----------
function openEditorScreen(initial=null) {
  show('editor-screen');
  editorHandle = openEditor($('#editor-root'), {
    initial, storage,
    onTest: (stage)=>{ const v=validateStage(stage); if(!v.ok) return toast(v.errors[0]||'Mapa inválido','error'); startTournament(stage); },
    onClose: ()=>{ editorHandle=null; show('menu'); refreshMenu(); },
  });
}

// ---------- HUD / input ----------
function pokeHud() {
  const hud=$('#hud'); hud.classList.remove('auto-hidden');
  clearTimeout(hudTimer); hudTimer=setTimeout(()=>hud.classList.add('auto-hidden'),2600);
}
function setSpeed(v) {
  speed=v;
  document.querySelectorAll('.speed-bar button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.speed===v)));
}
function initHud() {
  $('#hud-pause').onclick=()=>{ paused=!paused; toast(paused?'Pausado':'Continuando'); pokeHud(); };
  $('#hud-menu').onclick=()=>{ show('menu'); refreshMenu(); };
  document.querySelectorAll('.speed-bar button').forEach(b=>b.onclick=()=>{setSpeed(+b.dataset.speed);pokeHud();});
  bindInput(canvas, {
    onTap: ()=>pokeHud(),
    onKey: (action)=>{
      if (!racing) return;
      if (action==='pause') paused=!paused;
      else if (action==='speed-1') setSpeed(1);
      else if (action==='speed-2') setSpeed(2);
      else if (action==='speed-3') setSpeed(4);
      else if (action==='speed-up') setSpeed(speed>=4?4:speed*2);
      else if (action==='speed-down') setSpeed(Math.max(1,speed/2));
      else if (action==='menu') { show('menu'); refreshMenu(); }
      else if (action==='fullscreen') toggleFullscreen(document.documentElement);
      else if (action==='mute') { settings.sound=!settings.sound; sound.setMuted(!settings.sound); saveSettings(); }
      pokeHud();
    },
  });
}

// ---------- API (TikTok-ready) ----------
const appApi = {
  start: ()=>startTournament(),
  pause: ()=>{paused=true; emit('paused',{});},
  resume: ()=>{paused=false; emit('resumed',{});},
  reset: ()=>{ show('menu'); refreshMenu(); emit('reset',{}); },
  spawn: (entry)=>{
    const e={id:entry.id||'api-'+Date.now(), name:entry.name, img:entry.img||null, color:entry.color||'#666666', custom:true};
    if (racing && world) { pendingSpawn.push(e); toast(e.name+' entra no próximo torneio'); }
    else { customBalls.push(e); persistCustom(); }
    emit('spawn',{name:e.name}); return e.id;
  },
  eliminate: (name)=>{
    const b=world?.balls.find(x=>x.state==='run'&&x.name.toLowerCase()===String(name).toLowerCase());
    if (!b) return false; eliminate(b,'api'); return true;
  },
  boost: (name)=>{
    const b=world?.balls.find(x=>x.state==='run'&&x.name.toLowerCase()===String(name).toLowerCase());
    if (!b) return false; b.vy-=520; b.vx+=(Math.random()-0.5)*240; fx.burst(b.x,b.y,'#ffd23a',16);
    emit('boost',{name:b.name}); return true;
  },
  setStage: (stage)=>{
    const v=validateStage(stage); if(!v.ok) return false;
    startTournament(stage); return true;
  },
  getState: ()=>({ racing, paused, stage:stageNo, alive:alive.length, mode:settings.mode,
    balls: world? world.balls.map(b=>({name:b.name,state:b.state,x:Math.round(b.x),y:Math.round(b.y)})) : [] }),
  on: (ev,cb)=>{ if(!listeners.has(ev)) listeners.set(ev,[]); listeners.get(ev).push(cb);
    return ()=>listeners.set(ev,listeners.get(ev).filter(f=>f!==cb)); },
};

// ---------- boot ----------
async function boot() {
  try {
    const saved = await storage.loadCustomRosterWithImages();
    customBalls = (saved||[]).map(b=>({id:b.id,name:b.name,img:b.image||b.img||null,color:b.color,custom:true}));
  } catch { customBalls=[]; }
  initOptions(); initBalls(); initHud(); refreshMenu(); resize();
  $('#btn-play').onclick=()=>{ sound.unlock(); startTournament(); pokeHud(); };
  $('#btn-editor').onclick=()=>openEditorScreen();
  $('#btn-balls').onclick=()=>{ renderBallGrid(); show('balls-screen'); };
  $('#btn-options').onclick=()=>show('options');
  $('#podium-again').onclick=()=>{ startTournament(); pokeHud(); };
  document.querySelectorAll('[data-back]').forEach(b=>b.onclick=()=>{ show('menu'); refreshMenu(); });
  installAPI(appApi);
  // mapa compartilhado por link: abre no editor p/ confirmar (não joga sozinho)
  if (location.hash.startsWith('#stage=')) {
    try {
      const json=decodeURIComponent(escape(atob(location.hash.slice(7).replace(/-/g,'+').replace(/_/g,'/'))));
      const stage=JSON.parse(json);
      if (validateStage(stage).ok) { openEditorScreen(stage); toast('Mapa recebido — confira e toque em Testar ou Salvar'); }
    } catch { toast('Link de mapa inválido','error'); }
    history.replaceState(null,'',location.pathname+location.search);
  }
  if (params.get('autoplay')==='1') startTournament();
}
boot();
