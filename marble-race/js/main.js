// App flow (owner: B). See CONTRACT.md "Flow".
// start → (Play | Custom race → pick) → loop { generateTrack → Race (lined up behind the gate)
//   → GET READY! → countdown → start → 'done' → resolveRound → race.eliminate + callout → round screen } → winner
// start → Countries Tournament → tournament.js (its own screens in #app) → onExit → start
// start → Create → editor.js (its own screen in #app) → onExit → start | onRace(doc) → setup with 'custom:<id>'
//   A custom course (cfg.theme = 'custom:<id>', js/custom.js) replaces generateTrack: same course every round.
//
// Hooks for other modules (see the end of boot()):
//   window.__smrPause = { pause(), resume(), attach(target) → detach(), detach(target?), paused }
//     target = a Race (pause/resume) or { pause(), resume(), restart?(), exit?() }. While a target is
//     attached the corner shows the pause button and the pause overlay drives it (Restart / Exit only if provided).

import { DEFAULT_CONFIG, marbleCountFor, TEAM_MIN, TEAM_MAX, validTeamCount } from './config.js';
import { loadStateFlags } from './states.js';
import { loadCountryFlags } from './flags.js';
import * as ui from './ui.js';
import * as uisfx from './uisfx.js';

const params = new URLSearchParams(location.search);
// ?stub          → every other module is mocked (see STUBS section at the bottom)
// ?stub=race,fx  → only those modules are mocked
const STUB = params.has('stub')
  ? new Set((params.get('stub') || 'game,tracks,looks,race,fx,sky,juice').split(',').map((s) => s.trim()).filter(Boolean))
  : null;

const CFG_KEY = 'smr.cfg';
const VOL_KEY = 'smr.vol';  // only used if audio.js has no volume getters
const AUTO_NEXT_MS = 3200;
const MAX_PLAYERS = 3;

let M = null;              // loaded modules (real or stub)
let juice = null;
let audio = null;          // audio.js API (F), or null if it isn't there
const raceCanvas = document.getElementById('race');

// ---------- state ----------
let setupCfg = loadCfg();  // what the setup screen edits
let cfg = null;            // config of the game being played
let marbles = [];          // MarbleInfo[] for the current game
let byId = new Map();
let teams = [];            // TeamInfo[]
let ready = freshReady(setupCfg);
let players = [];          // Player[] (teams mode, claimed only)
let cheerId = null;
let state = null;          // GameState
let race = null;
let prevSignature = null;
let fast = false;
let session = 0;           // bumps on exit/new game/restart; stale async flows check it
let pendingDone = null;
let cancelAuto = null;
let getReadyResolve = null;
let roundSnap = null;      // { alive, round, histLen, track } → Restart replays this round
let startCount = 0;        // marbles at the start of the game (music intensity)
let liveAlive = 0;         // marbles still in during the current race
let inRace = false;        // main-game race on screen
let holds = 0;             // >0 while the race is paused (pause overlay and/or exit confirm)
let pauseOpen = false;
let externalPause = null;  // attached by another module (tournament) via window.__smrPause
let inTournament = false;
let inEditor = false;
let gameDoc = null;        // CustomDoc of the game being played when cfg.theme is 'custom:<id>'
let unlocked = false;
let wantMusic = null;
let settingsCtl = null;

function loadCfg() {
  let c = null;
  try { c = JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch (e) { /* ignore */ }
  const out = c && typeof c === 'object' ? { ...DEFAULT_CONFIG, ...c } : { ...DEFAULT_CONFIG };
  // v2: Countries became the default look; settings saved before that switch to it once.
  if (!c || c.cfgV !== 2) { out.look = DEFAULT_CONFIG.look; out.cfgV = 2; }
  out.teamCount = validTeamCount(out, out.teamCount);
  return out;
}
function saveCfg(c) {
  try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch (e) { /* ignore */ }
}
function freshReady(c) {
  const n = c.mode === 'teams' ? Math.min(MAX_PLAYERS, c.teamCount) : 0;
  const ps = [];
  for (let i = 1; i <= n; i++) ps.push({ slot: i, name: '', team: null });
  return { cheer: null, players: ps, activeSlot: 1 };
}

// ---------- helpers ----------
const isHeld = () => holds > 0;
/** setTimeout that doesn't count time while the game is paused. */
function pwait(ms) {
  return new Promise((resolve) => {
    let left = ms;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      if (!isHeld()) left -= now - last;
      last = now;
      if (left <= 0) resolve();
      else setTimeout(tick, Math.min(100, left));
    };
    setTimeout(tick, Math.min(100, ms));
  });
}
function untilUnpaused() {
  if (!isHeld()) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setInterval(() => { if (!isHeld()) { clearInterval(t); resolve(); } }, 60);
  });
}
/** Await a module promise but never hang the game on it. */
function safe(fn, timeoutMs) {
  let p;
  try { p = Promise.resolve(fn()); } catch (err) { console.error(err); return Promise.resolve(); }
  p = p.catch((err) => console.error(err));
  return timeoutMs ? Promise.race([p, pwait(timeoutMs)]) : p;
}
function cloneTrack(t) {
  try { return structuredClone(t); } catch (e) { /* fall through */ }
  try { return JSON.parse(JSON.stringify(t)); } catch (e) { /* fall through */ }
  return t;
}

function sizeRaceCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(raceCanvas.clientWidth * dpr));
  const hgt = Math.max(1, Math.round(raceCanvas.clientHeight * dpr));
  if (raceCanvas.width !== w || raceCanvas.height !== hgt) {
    raceCanvas.width = w;
    raceCanvas.height = hgt;
  }
  if (race && typeof race.resize === 'function') {
    try { race.resize(); } catch (e) { console.error(e); }
  }
}

function destroyRace() {
  if (!race) return;
  try { race.destroy(); } catch (e) { console.error(e); }
  race = null;
}

// ---------- audio (F's audio.js, all guarded) ----------
function au(name, ...args) {
  if (!audio || typeof audio[name] !== 'function') return undefined;
  try { return audio[name](...args); } catch (e) { console.error('[main] audio.' + name, e); }
  return undefined;
}
let fallbackMusicOn = true;
try { fallbackMusicOn = localStorage.getItem('mr.music') !== '0'; } catch (e) { /* ignore */ }
function musicOn() { return audio && typeof audio.musicOn === 'boolean' ? audio.musicOn : fallbackMusicOn; }
function sfxOn() {
  if (audio && typeof audio.sfxOn === 'boolean') return audio.sfxOn;
  return !(M && M.sfx && M.sfx.muted);
}
function setMusicOn(on) {
  if (audio && typeof audio.setMusicOn === 'function') au('setMusicOn', on);
  else {
    fallbackMusicOn = on;
    try { localStorage.setItem('mr.music', on ? '1' : '0'); } catch (e) { /* ignore */ }
  }
  syncSound();
}
function setSfxOn(on) {
  au('setSfxOn', on);
  try { if (M && M.sfx && !!M.sfx.muted === on) M.sfx.setMuted(!on); } catch (e) { console.error(e); }
  syncSound();
}
function syncSound() {
  ui.setCorner({ music: musicOn(), sfx: sfxOn() });
  if (settingsCtl) settingsCtl.refresh({ music: musicOn(), sfx: sfxOn() });
}
function music(name) {
  if (wantMusic === name) return;
  wantMusic = name;
  if (unlocked) au('playMusic', name);
}
function raceMusic(alive) {
  music(alive <= 3 ? 'finale' : 'race');
  if (startCount > 1) au('setIntensity', Math.max(0, Math.min(1, 1 - alive / startCount)));
}
function readVols() {
  let fb = {};
  try { fb = JSON.parse(localStorage.getItem(VOL_KEY) || '{}') || {}; } catch (e) { /* ignore */ }
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  return {
    musicVol: num(audio && audio.musicVolume, num(fb.music, 0.8)),
    sfxVol: num(audio && audio.sfxVolume, num(fb.sfx, 0.8)),
  };
}
function setVol(kind, v) {
  au(kind === 'music' ? 'setMusicVolume' : 'setSfxVolume', v);
  try {
    const fb = JSON.parse(localStorage.getItem(VOL_KEY) || '{}') || {};
    fb[kind] = v;
    localStorage.setItem(VOL_KEY, JSON.stringify(fb));
  } catch (e) { /* ignore */ }
}
let lastVolBeep = 0;
function openSettings() {
  if (settingsCtl) return;
  const s = { music: musicOn(), sfx: sfxOn(), ...readVols() };
  settingsCtl = ui.openSettings(s, {
    music: (b) => setMusicOn(b),
    sfx: (b) => setSfxOn(b),
    musicVol: (v) => setVol('music', v),
    sfxVol: (v) => {
      setVol('sfx', v);
      const now = performance.now();
      if (now - lastVolBeep > 140) { lastVolBeep = now; uisfx.blip(Math.round(v * 9)); }
    },
  });
  settingsCtl.closed.then(() => { settingsCtl = null; });
}

// ---------- pause ----------
const mainPause = {
  pause: () => racePause(race),
  resume: () => raceResume(race),
  restart: () => restartRound(),
  exit: () => goStart('back'),
};
function pauseTarget() {
  if (externalPause) return externalPause;
  if (race && inRace) return mainPause;
  return null;
}
function racePause(r) {
  if (!r) return;
  if (typeof r.pause === 'function') { r.pause(); return; }
  // fallback for a Race without pause(): stop the sim clock (rendering keeps going)
  if (!r.__b2held) { r.__b2held = true; r.__b2wasRunning = !!r.running; r.running = false; }
}
function raceResume(r) {
  if (!r) return;
  if (typeof r.resume === 'function') { r.resume(); return; }
  if (r.__b2held) { r.__b2held = false; if (r.__b2wasRunning) { r.running = true; r._last = 0; } }
}
function holdRace() {
  holds++;
  if (holds !== 1) return;
  const t = pauseTarget();
  try { if (t && t.pause) t.pause(); } catch (e) { console.error(e); }
  au('pauseMusic');
}
function releaseRace() {
  if (holds === 0) return;
  holds--;
  if (holds !== 0) return;
  const t = pauseTarget();
  try { if (t && t.resume) t.resume(); } catch (e) { console.error(e); }
  au('resumeMusic');
}
function clearHolds() {
  if (holds) au('resumeMusic');
  holds = 0;
}
async function openPause() {
  const t = pauseTarget();
  if (!t || pauseOpen) return;
  pauseOpen = true;
  holdRace();
  ui.setCorner({ paused: true });
  const choice = await ui.showPause({ canRestart: typeof t.restart === 'function', canExit: typeof t.exit === 'function' });
  pauseOpen = false;
  ui.setCorner({ paused: false });
  if (choice === 'restart' && typeof t.restart === 'function') { clearHolds(); t.restart(); }
  else if (choice === 'exit' && typeof t.exit === 'function') { clearHolds(); t.exit(); }
  else if (choice !== 'stale') releaseRace();
}
function refreshRaceCorner() {
  ui.setCorner({ race: { pause: !!pauseTarget(), fast: inRace && !externalPause } });
}
function setInRace(v) {
  inRace = v;
  refreshRaceCorner();
}

// ---------- flow ----------
function stopFlow() {
  session++;
  if (pendingDone) { const r = pendingDone; pendingDone = null; r(null); }
  if (cancelAuto) { cancelAuto(); cancelAuto = null; }
  if (getReadyResolve) { const r = getReadyResolve; getReadyResolve = null; r(false); }
  ui.hideGetReady();
  if (pauseOpen) ui.closePause('stale');
  clearHolds();
  destroyRace();
  setInRace(false);
}

function goStart(dir = 'back') {
  stopFlow();
  safe(() => M.setSkyMood('day', 0));
  ui.showScreen('start', dir);
  music('menu');
}

function goSetup(dir = 'fwd') {
  if (!checkTheme(setupCfg, false)) saveCfg(setupCfg);
  ui.renderSetup(setupCfg, M.THEMES, (c) => {
    saveCfg(c);
    const theme = themeFor(c);
    if (theme) safe(() => M.setSkyMood(theme.skyMood, 0));
  }, listDocs());
  const theme = themeFor(setupCfg);
  if (theme) safe(() => M.setSkyMood(theme.skyMood, 0));
  ui.showScreen('setup', dir);
  music('menu');
}

async function goReady() {
  checkTheme(setupCfg, true);
  cfg = { ...setupCfg };
  saveCfg(cfg);
  // US States: the 50 flag images must be decoded before the marbles are drawn (cached sprites)
  if (cfg.look === 'states' || cfg.look === 'flags') {
    const s0 = session;
    await safe(() => (cfg.look === 'states' ? loadStateFlags() : loadCountryFlags()), 4000);
    if (s0 !== session) return;
  }
  marbles = M.makeMarbles(cfg);
  teams = cfg.mode === 'teams' ? M.teamInfo(cfg) : [];
  const want = cfg.mode === 'teams' ? Math.min(MAX_PLAYERS, cfg.teamCount) : 0;
  const keep = ready.players.length === want ? ready.players : null;
  ready = freshReady(cfg);
  if (keep) ready.players = keep.map((p) => ({ ...p, team: p.team != null && p.team < teams.length ? p.team : null }));
  ui.renderReady({ cfg, marbles, teams }, ready, () => {});
  ui.showScreen('ready', 'fwd');
}

function playInstant() {
  cfg = { ...DEFAULT_CONFIG };
  marbles = M.makeMarbles(cfg);
  teams = cfg.mode === 'teams' ? M.teamInfo(cfg) : [];
  startGame([], null);
}

function playFromReady() {
  const ps = ready.players
    .filter((p) => p.team != null)
    .map((p) => ({ slot: p.slot, name: (p.name || '').trim() || 'Player ' + p.slot, team: p.team }));
  startGame(ps, cfg.mode === 'teams' ? null : ready.cheer);
}

function startGame(ps, cheer) {
  stopFlow();
  players = ps;
  cheerId = cheer;
  byId = new Map(marbles.map((m) => [m.id, m]));
  if (marbles.length !== marbleCountFor(cfg)) console.warn('[main] makeMarbles returned', marbles.length, 'expected', marbleCountFor(cfg));
  checkTheme(cfg, true);
  gameDoc = getDoc(customIdOf(cfg.theme));
  state = M.newGame(cfg, marbles, players);
  startCount = state.alive.length;
  prevSignature = null;
  runRound(session);
}

async function goTournament() {
  stopFlow();
  let mod = null;
  try { mod = await import('./tournament.js'); } catch (e) { console.warn('[main] tournament.js not available yet', e); }
  if (!mod || typeof mod.startTournament !== 'function') {
    ui.toast('The tournament is coming soon!', 2200, 'trophy');
    return;
  }
  ui.hideScreens();
  inTournament = true;
  wantMusic = null; // the tournament drives the music itself
  let exited = false;
  const onExit = () => {
    if (exited) return;
    exited = true;
    inTournament = false;
    externalPause = null;
    if (pauseOpen) ui.closePause('stale');
    clearHolds();
    refreshRaceCorner();
    goStart('back');
  };
  try {
    await mod.startTournament({ app: document.getElementById('app'), onExit });
  } catch (e) {
    console.error('[main] tournament crashed', e);
    onExit();
  }
}

// ---------- custom courses (js/custom.js, all guarded) ----------
const CUSTOM = 'custom:';
const customIdOf = (theme) => (typeof theme === 'string' && theme.startsWith(CUSTOM) ? theme.slice(CUSTOM.length) : null);
function getDoc(id) {
  if (!id || !M.custom) return null;
  try { return M.custom.getCustom(id); } catch (e) { console.error(e); return null; }
}
function listDocs() {
  if (!M.custom) return [];
  try { return M.custom.listCustom(); } catch (e) { console.error(e); return []; }
}
/** Fixes c.theme in place when it points at a course that is gone (or an unknown theme). True if it was fine. */
function checkTheme(c, tell) {
  const id = customIdOf(c.theme);
  if (id ? getDoc(id) : M.THEMES[c.theme]) return true;
  c.theme = M.THEMES.sky ? 'sky' : Object.keys(M.THEMES)[0];
  if (id && tell) ui.toast('That track is gone, so we race in the Sky!', 2800, 'sky');
  return false;
}

/** Create mode: X's editor (js/editor.js) runs its own screen in #app. */
function loadEditorCss() {
  if (document.querySelector('link[href$="css/editor.css"]')) return Promise.resolve();
  return new Promise((resolve) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = 'css/editor.css';
    l.onload = l.onerror = () => resolve();
    document.head.append(l);
    setTimeout(resolve, 1500);
  });
}
async function goCreate(docId) {
  stopFlow();
  let mod = null;
  try {
    [mod] = await Promise.all([import('./editor.js'), loadEditorCss()]);
  } catch (e) { console.warn('[main] editor.js not available yet', e); }
  if (!mod || typeof mod.openEditor !== 'function') {
    ui.toast('Create mode is coming soon!', 2200, 'create');
    return;
  }
  ui.hideScreens();
  inEditor = true;
  music('menu');
  let left = false;
  const leave = () => {
    if (left) return false;
    left = true;
    inEditor = false;
    externalPause = null;
    if (pauseOpen) ui.closePause('stale');
    clearHolds();
    refreshRaceCorner();
    return true;
  };
  const onExit = () => { if (leave()) goStart('back'); };
  const onRace = (doc) => {
    if (!leave()) return;
    if (doc && typeof doc.id === 'string' && getDoc(doc.id)) {
      setupCfg.theme = CUSTOM + doc.id;
      saveCfg(setupCfg);
    }
    goSetup('fwd');
  };
  try {
    await mod.openEditor({ app: document.getElementById('app'), docId, onExit, onRace });
  } catch (e) {
    console.error('[main] editor crashed', e);
    onExit();
  }
}

function themeFor(c) {
  const id = customIdOf(c.theme);
  const doc = id ? (gameDoc && gameDoc.id === id ? gameDoc : getDoc(id)) : null;
  return (doc && M.THEMES[doc.themeId]) || M.THEMES[c.theme] || M.THEMES.sky || Object.values(M.THEMES)[0];
}

function liveTeamCounts() {
  if (cfg.mode !== 'teams') return [];
  try { return M.teamCounts(state); } catch (e) { console.error(e); }
  const counts = teams.map(() => 0);
  for (const id of state.alive) { const m = byId.get(id); if (m && m.team != null) counts[m.team]++; }
  return counts;
}

/** A marble the viewer cares about: the cheered one, or one of a claimed team. */
function isMine(m) {
  if (!m) return false;
  if (cheerId != null && m.id === cheerId) return true;
  return m.team != null && players.some((p) => p.team === m.team);
}

function waitGetReady(sub) {
  return new Promise((resolve) => {
    getReadyResolve = (v) => { getReadyResolve = null; resolve(v); };
    ui.showGetReady(sub);
  });
}

/** One round. reuseTrack (pristine copy) replays the same course (pause → Restart). */
async function runRound(s, reuseTrack) {
  const ok = () => s === session;
  const aliveIds = state.alive.slice();
  const aliveInfos = aliveIds.map((id) => byId.get(id));
  const roundNo = state.round + 1;
  const theme = themeFor(cfg);
  const isFinal = aliveIds.length === 2;
  safe(() => M.setSkyMood(theme.skyMood, roundNo));

  let pristine = reuseTrack;
  if (!pristine && gameDoc) {
    // custom course: the same course every round (re-read, so an edit made meanwhile shows up)
    try {
      gameDoc = getDoc(gameDoc.id) || gameDoc;
      pristine = cloneTrack(M.custom.compileCustom(gameDoc, { aliveCount: aliveIds.length, seed: (Math.random() * 2147483647) | 0 }));
    } catch (e) { console.error('[main] custom course failed, using a generated one', e); }
  }
  if (!pristine) {
    const t = M.generateTrack({
      seed: (Math.random() * 2147483647) | 0,
      round: roundNo,
      themeId: theme.id,
      aliveCount: aliveIds.length,
      prevSignature,
    });
    prevSignature = t.signature;
    pristine = cloneTrack(t);
  }
  const track = cloneTrack(pristine);
  roundSnap = { alive: aliveIds.slice(), round: state.round, histLen: state.history.length, track: pristine };

  destroyRace();
  const cheer = cheerId != null && state.alive.includes(cheerId) ? byId.get(cheerId) : null;
  ui.hud.setup({ round: roundNo, aliveCount: aliveIds.length, isFinal, teams, counts: liveTeamCounts(), players, cheer });
  ui.hud.setFast(fast);
  ui.hideGetReady();
  ui.showScreen('race', 'zoom');
  sizeRaceCanvas();
  liveAlive = aliveIds.length;
  raceMusic(liveAlive);

  const donePromise = new Promise((resolve) => { pendingDone = resolve; });
  race = new M.Race({
    canvas: raceCanvas,
    track,
    theme,
    marbles: aliveInfos,
    highlight: { marbleId: cheer ? cheer.id : null, teams: players.map((p) => p.team) },
    onEvent: (e) => {
      if (!ok()) return;
      if (e.type === 'finish') ui.hud.finish(byId.get(e.id), e.place);
      else if (e.type === 'fall') {
        ui.hud.fall(byId.get(e.id));
        liveAlive = Math.max(1, liveAlive - 1);
        raceMusic(liveAlive);
      } else if (e.type === 'done' && pendingDone) { const r = pendingDone; pendingDone = null; r(e); }
    },
  });
  try { race.setSpeed(fast ? 2 : 1); } catch (e) { console.error(e); }
  setInRace(true);

  const title = reuseTrack ? 'RESTART!' : isFinal ? 'FINAL RACE!' : 'ROUND ' + roundNo;
  await safe(() => M.fx.banner(title, isFinal ? 'Last 2 marbles!' : aliveIds.length + ' marbles left'), 5000);
  if (!ok()) return;
  await untilUnpaused();
  if (!ok()) return;
  // Marbles sit lined up behind the gate until someone presses GET READY!
  const go = await waitGetReady(isFinal ? 'The FINAL race!' : cheer ? 'Go ' + cheer.name + '!' : 'Tap when everyone is ready!');
  if (!ok() || !go) return;
  await safe(() => M.fx.countdown(), 6000);
  if (!ok()) return;
  await untilUnpaused();
  if (!ok()) return;
  race.start();

  const done = await donePromise;
  if (!ok() || !done) return;

  const res = M.resolveRound(state, done);
  const outInfos = res.eliminated.map((id) => byId.get(id));
  ui.hud.eliminated(outInfos);
  const names = outInfos.map((m) => m.name);
  liveAlive = state.alive.length;
  raceMusic(liveAlive);
  if (outInfos.some(isMine)) pwait(1100).then(() => ok() && au('stinger', 'womp'));
  const r = race;
  await Promise.all([
    safe(() => r.eliminate(res.eliminated), 20000),
    pwait(250).then(() => ok() && res.eliminated.length && safe(() => M.fx.callout(res.eliminated.length, names), 8000)),
  ]);
  if (!ok()) return;
  await pwait(500);
  if (!ok()) return;
  await untilUnpaused();
  if (!ok()) return;
  // the final winner is decided: camera onto it (spotlight, label, confetti) before the winner screen
  if (res.winnerId != null && typeof r.focusWinner === 'function') {
    await safe(() => r.focusWinner(res.winnerId, { big: true }), 12000);
    if (!ok()) return;
    await untilUnpaused();
    if (!ok()) return;
  }
  destroyRace();
  setInRace(false);
  roundSnap = null;

  if (res.winnerId != null || state.alive.length <= 1) {
    showWinner(res.winnerId != null ? res.winnerId : state.alive[0]);
    return;
  }
  ui.renderRound({
    round: roundNo,
    eliminated: outInfos,
    alive: state.alive.map((id) => byId.get(id)),
    isTeams: cfg.mode === 'teams',
    teams,
    counts: liveTeamCounts(),
    players,
    cheer: cheerId != null ? byId.get(cheerId) : null,
  });
  ui.showScreen('round', 'fwd');
  cancelAuto = ui.startAutoBar(AUTO_NEXT_MS, () => nextRound(s));
}

function restartRound() {
  if (!roundSnap || !state) return;
  const snap = roundSnap;
  stopFlow();
  state.alive = snap.alive.slice();
  state.round = snap.round;
  if (Array.isArray(state.history)) state.history.length = snap.histLen;
  runRound(session, snap.track);
}

function nextRound(s) {
  if (s !== session || ui.currentScreen() !== 'round') return;
  if (cancelAuto) { cancelAuto(); cancelAuto = null; }
  runRound(s);
}

function showWinner(id) {
  const marble = byId.get(id);
  const team = cfg.mode === 'teams' && marble.team != null ? teams[marble.team] : null;
  const player = team ? players.find((p) => p.team === marble.team) || null : null;
  ui.renderWinner({ marble, team, player, cheered: cheerId === id });
  ui.showScreen('winner', 'zoom');
  music('menu');
  if (audio && typeof audio.fanfare === 'function') au('fanfare');
  else ui.playSfx('win');
  safe(() => M.fx.confetti(5000, 1.3));
  setTimeout(() => { if (ui.currentScreen() === 'winner') safe(() => M.fx.confetti(3500, 0.8)); }, 4200);
}

function playAgain() {
  // same config, same marbles, same players / cheered marble
  startGame(players, cheerId);
}

// ---------- input ----------
function onAction(action) {
  switch (action) {
    case 'play': playInstant(); break;
    case 'custom': goSetup('fwd'); break;
    case 'tournament': goTournament(); break;
    case 'create': goCreate(); break;
    case 'settings': openSettings(); break;
    case 'back':
      if (ui.currentScreen() === 'setup') goStart('back');
      else if (ui.currentScreen() === 'ready') goSetup('back');
      break;
    case 'next':
      if (ui.currentScreen() === 'setup') goReady();
      else if (ui.currentScreen() === 'round') nextRound(session);
      break;
    case 'go': playFromReady(); break;
    case 'getready':
      if (getReadyResolve && !isHeld()) { ui.hideGetReady(); getReadyResolve(true); }
      break;
    case 'exit': {
      const scr = ui.currentScreen();
      const wasRound = scr === 'round';
      if (wasRound && cancelAuto) { cancelAuto(); cancelAuto = null; }
      const holding = scr === 'race' && !!pauseTarget();
      if (holding) holdRace();
      const s = session;
      ui.confirmExit().then((leave) => {
        if (s !== session) return;
        if (leave) { goStart('back'); return; }
        if (holding) releaseRace();
        if (wasRound && ui.currentScreen() === 'round') cancelAuto = ui.startAutoBar(AUTO_NEXT_MS, () => nextRound(s));
      });
      break;
    }
    case 'pause':
      if (pauseOpen) ui.closePause('resume');
      else openPause();
      break;
    case 'fast':
      fast = !fast;
      ui.hud.setFast(fast);
      if (race) { try { race.setSpeed(fast ? 2 : 1); } catch (e) { console.error(e); } }
      break;
    case 'music': setMusicOn(!musicOn()); break;
    case 'sfx': setSfxOn(!sfxOn()); break;
    case 'home': goStart('back'); break;
    case 'again': playAgain(); break;
    default: break;
  }
}

function installInput() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || el.closest('.modal')) return;
    const screen = el.closest('.screen');
    if (screen && !screen.classList.contains('active')) return;
    onAction(el.dataset.action);
  });

  // Audio unlock on the first user gestures (iOS needs a real tap).
  const unlock = (e) => {
    try { M.sfx.unlock(); } catch (err) { /* ignore */ }
    if (e.type === 'click' || e.type === 'touchend') {
      au('unlock');
      if (!unlocked) {
        unlocked = true;
        if (wantMusic) au('playMusic', wantMusic);
      }
      ['pointerdown', 'touchend', 'click'].forEach((t) => document.removeEventListener(t, unlock, true));
    }
  };
  ['pointerdown', 'touchend', 'click'].forEach((t) => document.addEventListener(t, unlock, true));

  // Leaving the app mid-race (home button, app switch) pauses it.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && pauseTarget() && !pauseOpen) openPause();
  });

  // No pinch zoom on iOS.
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  let rq = 0;
  const onResize = () => {
    cancelAnimationFrame(rq);
    rq = requestAnimationFrame(() => { sizeRaceCanvas(); ui.positionRays(); ui.measureCorner(); });
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => setTimeout(onResize, 120));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
}

// ---------- boot ----------
async function loadModules() {
  const want = (name) => !STUB || !STUB.has(name);
  const stubs = STUB ? makeStubs() : null;
  const imp = (name) => (want(name) ? import('./' + name + '.js') : Promise.resolve(stubs[name]));
  const [game, tracks, looks, raceMod, fx, sky, juiceMod] = await Promise.all(
    ['game', 'tracks', 'looks', 'race', 'fx', 'sky', 'juice'].map(imp),
  );
  // custom courses are optional: without custom.js the game just has no My tracks / Create races
  let custom = null;
  if (!STUB || !STUB.has('tracks')) {
    try { custom = await import('./custom.js'); } catch (e) { console.warn('[main] custom.js not available', e); }
  }
  return {
    custom,
    newGame: game.newGame, resolveRound: game.resolveRound, teamCounts: game.teamCounts,
    THEMES: tracks.THEMES, generateTrack: tracks.generateTrack,
    makeMarbles: looks.makeMarbles, teamInfo: looks.teamInfo,
    Race: raceMod.Race,
    fx: { initFx: fx.initFx, callout: fx.callout, countdown: fx.countdown, banner: fx.banner, confetti: fx.confetti, flash: fx.flash, shake: fx.shake },
    sfx: fx.sfx,
    initSky: sky.initSky, setSkyMood: sky.setSkyMood,
    Juice: juiceMod.Juice,
  };
}
async function loadAudio() {
  if (STUB && STUB.has('audio')) return null;
  try {
    const mod = await import('./audio.js');
    const a = mod && (mod.audio || (mod.default && mod.default.audio) || mod.default);
    return a && typeof a === 'object' ? a : null;
  } catch (e) {
    console.warn('[main] audio.js not available (music off)', e && e.message);
    return null;
  }
}

/** Contract (Fonts): canvas text and cached sprites must never fall back, so wait for both families
 *  before anything draws or caches. Capped so a missing font file can never block the game. */
function fontsReady(maxMs = 3000) {
  const f = document.fonts;
  if (!f) return Promise.resolve();
  const loads = Promise.all([
    f.ready,
    f.load('40px "Lilita One"'),
    f.load('800 20px Nunito'),
    f.load('900 20px Nunito'),
  ]).then(() => f.ready).catch((e) => console.warn('[main] font load failed', e));
  return Promise.race([loads, new Promise((r) => setTimeout(r, maxMs))]);
}

async function boot() {
  let audioP = loadAudio();
  const fontsP = fontsReady();
  try {
    M = await loadModules();
  } catch (err) {
    console.error(err);
    const box = document.getElementById('boot-error');
    box.hidden = false;
    box.textContent = 'Oops, the game could not load.\n' + (err && err.message ? err.message : err);
    return;
  }
  audio = await audioP;
  audioP = null;
  await fontsP;
  try { M.initSky(document.getElementById('sky')); } catch (e) { console.error(e); }
  try { M.fx.initFx(document.getElementById('fx')); } catch (e) { console.error(e); }
  try { juice = new M.Juice(); } catch (e) { console.error(e); juice = null; }
  // keep fx.sfx in step with audio's SFX switch
  try { if (audio && typeof audio.sfxOn === 'boolean' && !!M.sfx.muted === audio.sfxOn) M.sfx.setMuted(!audio.sfxOn); } catch (e) { /* ignore */ }
  if (audio && typeof audio.onChange === 'function') { try { audio.onChange(() => syncSound()); } catch (e) { console.error(e); } }
  // the remembered setup may point at a custom course that was deleted since
  if (!checkTheme(setupCfg, false)) saveCfg(setupCfg);
  ui.initUI({ juice, sfx: M.sfx });
  syncSound();
  refreshRaceCorner();
  ui.renderStart();
  installInput();
  safe(() => M.setSkyMood('day', 0));
  ui.showScreen('start');
  music('menu');

  window.__smrPause = {
    /** Opens the pause overlay for whatever is attached (or the main race). */
    pause: () => openPause(),
    /** Closes the pause overlay and resumes. */
    resume: () => { if (pauseOpen) ui.closePause('resume'); },
    /** target: a Race or { pause(), resume(), restart?(), exit?() }. Shows ⏸ while attached. Returns detach(). */
    attach(target) {
      externalPause = target && typeof target.pause === 'function' ? target : null;
      refreshRaceCorner();
      return () => window.__smrPause.detach(target);
    },
    detach(target) {
      if (target && externalPause !== target) return;
      if (pauseOpen && externalPause) ui.closePause('stale');
      externalPause = null;
      clearHolds();
      refreshRaceCorner();
    },
    get paused() { return pauseOpen || isHeld(); },
  };

  if (STUB || params.has('dev')) {
    window.__smr = {
      M,
      get audio() { return audio; },
      showWinner: (id) => { cfg = cfg || { ...setupCfg }; showWinner(id); },
      getReady: () => onAction('getready'),
      restart: () => restartRound(),
      get state() { return state; },
      get race() { return race; },
      get screen() { return inTournament ? 'tournament' : inEditor ? 'editor' : ui.currentScreen(); },
      goSetup: () => goSetup('fwd'),
      goCreate: (id) => goCreate(id),
      get gameDoc() { return gameDoc; },
    };
  }
}

boot();

// =====================================================================
// ===== STUBS — only used with ?stub in the URL (dev without the other
// ===== modules). Tiny mocks that follow CONTRACT.md interfaces.
// =====================================================================
function makeStubs() {
  const rnd = (a, b) => a + Math.random() * (b - a);
  const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

  // ---- tracks ----
  const THEMES = {
    sky: { id: 'sky', name: 'Sky', emoji: '☁️', skyMood: 'day', wall: '#fff', accent: '#4fc3ff' },
    space: { id: 'space', name: 'Space', emoji: '🚀', skyMood: 'night', wall: '#8a5cff', accent: '#ffd23f' },
    candy: { id: 'candy', name: 'Candy', emoji: '🍭', skyMood: 'candy', wall: '#ff4f9a', accent: '#7ce35b' },
  };
  const tracks = {
    THEMES,
    generateTrack: ({ round }) => ({ width: 1000, height: 4000, signature: 'stub-' + round + '-' + Math.random() }),
  };

  // ---- looks ----
  const TEAM_DEF = [
    { name: 'Red Team', color: '#ff4f5e', emoji: '🔥', flag: '🇯🇵', short: 'Red' },
    { name: 'Blue Team', color: '#3d8bff', emoji: '💧', flag: '🇧🇷', short: 'Blue' },
    { name: 'Green Team', color: '#3ccf4e', emoji: '🍀', flag: '🇮🇹', short: 'Green' },
    { name: 'Yellow Team', color: '#ffd23f', emoji: '⭐', flag: '🇸🇪', short: 'Yellow' },
    { name: 'Purple Team', color: '#a259ff', emoji: '🦄', flag: '🇫🇷', short: 'Purple' },
    { name: 'Orange Team', color: '#ff9a1f', emoji: '🦊', flag: '🇳🇱', short: 'Orange' },
    { name: 'Pink Team', color: '#ff6ec7', emoji: '🌸', flag: '🇯🇲', short: 'Pink' },
    { name: 'Teal Team', color: '#2ad4d4', emoji: '🐬', flag: '🇬🇷', short: 'Teal' },
  ];
  const EMOJIS = ['😀', '🚀', '🦄', '🐸', '🍕', '⚽', '🐶', '🐱', '🦊', '🐼', '🐵', '🦁', '🐯', '🐷', '🐙', '🦖', '🍩', '🍉', '⭐', '🌈', '🎸', '🏀', '🍔', '🐳', '🦋', '🐢', '🍓', '🌵', '👾', '🤖', '👻', '🎃', '🐧', '🐨', '🦀', '🍒', '🚗', '✈️', '🌻', '🍦'];
  const FLAGS = [['🇯🇵', 'Japan'], ['🇧🇷', 'Brazil'], ['🇫🇷', 'France'], ['🇺🇸', 'USA'], ['🇩🇪', 'Germany'], ['🇮🇹', 'Italy'], ['🇪🇸', 'Spain'], ['🇬🇧', 'UK'], ['🇨🇦', 'Canada'], ['🇲🇽', 'Mexico'], ['🇦🇷', 'Argentina'], ['🇰🇷', 'Korea'], ['🇳🇱', 'Netherlands'], ['🇸🇪', 'Sweden'], ['🇳🇴', 'Norway'], ['🇦🇺', 'Australia'], ['🇮🇳', 'India'], ['🇨🇳', 'China'], ['🇵🇹', 'Portugal'], ['🇧🇪', 'Belgium'], ['🇨🇭', 'Switzerland'], ['🇬🇷', 'Greece'], ['🇹🇷', 'Türkiye'], ['🇪🇬', 'Egypt'], ['🇿🇦', 'South Africa'], ['🇳🇬', 'Nigeria'], ['🇰🇪', 'Kenya'], ['🇵🇭', 'Philippines'], ['🇮🇩', 'Indonesia'], ['🇹🇭', 'Thailand'], ['🇻🇳', 'Vietnam'], ['🇳🇿', 'New Zealand'], ['🇮🇪', 'Ireland'], ['🇵🇱', 'Poland'], ['🇺🇦', 'Ukraine'], ['🇫🇮', 'Finland'], ['🇩🇰', 'Denmark'], ['🇨🇱', 'Chile'], ['🇨🇴', 'Colombia'], ['🇵🇪', 'Peru']];
  const COLOR_NAMES = ['Red', 'Orange', 'Yellow', 'Lime', 'Green', 'Teal', 'Sky', 'Blue', 'Indigo', 'Purple', 'Pink', 'Rose'];
  const hsl = (h, s, l) => {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, '0');
    return '#' + f(0) + f(8) + f(4);
  };
  const looks = {
    teamInfo(c) {
      if (c.mode !== 'teams') return [];
      return TEAM_DEF.slice(0, c.teamCount).map((t, i) => ({
        index: i, name: t.name, color: t.color,
        label: c.look === 'emojis' ? t.emoji : c.look === 'flags' ? t.flag : '',
      }));
    },
    makeMarbles(c) {
      const n = marbleCountFor(c);
      const out = [];
      if (c.mode === 'teams') {
        const tc = c.teamCount;
        const per = n / tc;
        const ti = looks.teamInfo(c);
        for (let i = 0; i < n; i++) {
          const team = Math.floor(i / per);
          out.push({ id: i, name: TEAM_DEF[team].short + ' ' + (i % per + 1), color: ti[team].color, label: ti[team].label, team });
        }
        return out;
      }
      const flags = shuffle(FLAGS.slice());
      const emojis = shuffle(EMOJIS.slice());
      for (let i = 0; i < n; i++) {
        const hue = (i * 360 / n + (i % 2) * 17) % 360;
        const color = hsl(hue, 85, i % 3 === 0 ? 55 : i % 3 === 1 ? 62 : 48);
        if (c.look === 'flags') out.push({ id: i, name: flags[i][1], color, label: flags[i][0], team: null });
        else if (c.look === 'emojis') out.push({ id: i, name: 'Marble ' + (i + 1), color, label: emojis[i], team: null });
        else out.push({ id: i, name: COLOR_NAMES[Math.floor(hue / 30) % 12] + ' ' + (i + 1), color, label: '', team: null });
      }
      return out;
    },
  };

  // ---- game (rules, simplified) ----
  const game = {
    newGame: (c, ms, ps) => ({ cfg: c, marbles: ms, players: ps, alive: ms.map((m) => m.id), round: 0, history: [] }),
    resolveRound(st, done) {
      const fallen = done.fallen.slice();
      const order = done.order.concat(done.unfinished);
      const out = fallen.slice();
      const last = [];
      let i = order.length - 1;
      if (i >= 0 && order.length > 1) { last.push(order[i]); out.push(order[i]); i--; }
      if (out.length >= st.alive.length) out.splice(out.indexOf(fallen[fallen.length - 1]), 1);
      st.alive = st.alive.filter((id) => !out.includes(id));
      st.round++;
      st.history.push({ round: st.round, eliminated: out });
      return { eliminated: out, fallen, last, survivors: st.alive.slice(), winnerId: st.alive.length === 1 ? st.alive[0] : null };
    },
    teamCounts(st) {
      const n = st.cfg.mode === 'teams' ? st.cfg.teamCount : 0;
      const c = new Array(n).fill(0);
      for (const id of st.alive) { const m = st.marbles[id]; if (m.team != null) c[m.team]++; }
      return c;
    },
  };

  // ---- juice ----
  class Juice {
    drawMarble(ctx, info, s) {
      const r = s.r * (s.scale || 1);
      ctx.save();
      ctx.globalAlpha = s.alpha == null ? 1 : s.alpha;
      if (s.highlighted) { ctx.shadowColor = '#ffd23f'; ctx.shadowBlur = r * 0.6; }
      const g = ctx.createRadialGradient(s.x - r * 0.35, s.y - r * 0.4, r * 0.1, s.x, s.y, r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.25, info.color);
      g.addColorStop(1, shade(info.color, -0.45));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = Math.max(1.5, r * 0.08); ctx.strokeStyle = '#1d2b53'; ctx.stroke();
      if (info.label) {
        ctx.translate(s.x, s.y); ctx.rotate(s.rot || 0);
        ctx.font = Math.round(r * 1.05) + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(info.label, 0, r * 0.06);
      }
      ctx.restore();
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      ctx.beginPath(); ctx.ellipse(s.x - r * 0.38, s.y - r * 0.45, r * 0.26, r * 0.16, -0.6, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    impact() {} pop() {} update() {} drawEffects() {} clear() {}
  }
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const f = (v) => Math.max(0, Math.min(255, Math.round(v + (amt < 0 ? v * amt : (255 - v) * amt))));
    return 'rgb(' + f(n >> 16) + ',' + f((n >> 8) & 255) + ',' + f(n & 255) + ')';
  }

  // ---- race: marbles drop down the screen for ~2 s ----
  class Race {
    constructor({ canvas, marbles: ms, highlight, onEvent }) {
      this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.onEvent = onEvent;
      this.hl = highlight; this.speed = 1; this.t = 0; this.running = false; this.dead = false; this.popping = new Set();
      this.juice = new Juice();
      this.ms = ms.map((m) => ({ info: m, x: rnd(0.1, 0.9), y: rnd(0.02, 0.12), v: rnd(0.3, 0.55), fall: false, done: false, gone: false }));
      const fallers = shuffle(this.ms.slice()).slice(0, Math.max(0, Math.min(this.ms.length - 2, Math.floor(this.ms.length / 6))));
      fallers.forEach((m) => { m.fall = true; m.fallAt = rnd(0.35, 0.8); });
      this.order = []; this.fallen = [];
      this.last = performance.now();
      const loop = (now) => {
        if (this.dead) return;
        const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
        if (this.running) this.step(dt * this.speed);
        this.draw();
        this.raf = requestAnimationFrame(loop);
      };
      this.raf = requestAnimationFrame(loop);
    }
    start() { this.running = true; }
    setSpeed(m) { this.speed = m; }
    step(dt) {
      this.t += dt;
      for (const m of this.ms) {
        if (m.done || m.gone) continue;
        m.y += m.v * dt; m.x += Math.sin(this.t * 3 + m.info.id) * 0.002;
        if (m.fall && m.y > m.fallAt) { m.gone = true; this.fallen.push(m.info.id); this.onEvent({ type: 'fall', id: m.info.id }); continue; }
        if (m.y > 0.92) { m.done = true; this.order.push(m.info.id); this.onEvent({ type: 'finish', id: m.info.id, place: this.order.length }); }
      }
      if (this.t > 2.6 && !this.sentDone) {
        this.sentDone = true;
        const unfinished = this.ms.filter((m) => !m.done && !m.gone).sort((a, b) => b.y - a.y).map((m) => m.info.id);
        this.onEvent({ type: 'done', order: this.order.slice(), fallen: this.fallen.slice(), unfinished });
      }
    }
    draw() {
      const c = this.canvas, ctx = this.ctx, W = c.width, H = c.height;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(W * 0.05, 0, W * 0.9, H);
      ctx.fillStyle = '#1d2b53'; for (let i = 0; i < 20; i++) ctx.fillRect(W * 0.05 + i * W * 0.045, H * 0.92, W * 0.0225, 6);
      const r = Math.min(W, H) * 0.022;
      for (const m of this.ms) {
        if (m.gone || this.popping.has(m.info.id)) continue;
        this.juice.drawMarble(ctx, m.info, { x: W * (0.05 + m.x * 0.9), y: H * m.y, r, rot: this.t * 3, highlighted: this.hl.marbleId === m.info.id || this.hl.teams.includes(m.info.team) });
      }
    }
    eliminate(ids) {
      return new Promise((res) => {
        let i = 0;
        const next = () => { if (this.dead || i >= ids.length) { res(); return; } this.popping.add(ids[i++]); setTimeout(next, 250); };
        next();
      });
    }
    destroy() { this.dead = true; cancelAnimationFrame(this.raf); }
  }

  // ---- fx ----
  let fxEl = null;
  let muted = false;
  try { muted = localStorage.getItem('smr.stub.muted') === '1'; } catch (e) { /* ignore */ }
  const big = (text, sub, ms, size = 14) => new Promise((res) => {
    const d = document.createElement('div');
    d.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;font-family:var(--font-display);font-weight:400;color:#fff;-webkit-text-stroke:.14em #1d2b53;paint-order:stroke fill;font-size:' + size + 'vmin;transition:transform .3s,opacity .3s;transform:scale(.3);opacity:0';
    d.textContent = text;
    if (sub) { const s = document.createElement('div'); s.textContent = sub; s.style.fontSize = '.35em'; d.append(s); }
    fxEl.append(d);
    requestAnimationFrame(() => { d.style.transform = 'scale(1)'; d.style.opacity = '1'; });
    setTimeout(() => { d.style.opacity = '0'; setTimeout(() => { d.remove(); res(); }, 300); }, ms);
  });
  const fx = {
    initFx(el) { fxEl = el; },
    banner: (t, s) => big(t, s, 700),
    async countdown() { for (const t of ['3', '2', '1', 'GO!']) await big(t, '', 250, 26); },
    callout(count, names) {
      const words = ['', 'ELIMINATED!', 'DOUBLE ELIMINATION!', 'TRIPLE ELIMINATION!', 'QUADRUPLE ELIMINATION!', 'QUINTUPLE ELIMINATION!'];
      return big(count >= 6 ? 'MEGA ELIMINATION! ×' + count : words[count], names.slice(0, 4).join(', '), 1000, 9);
    },
    confetti(ms = 2500, intensity = 1) {
      const colors = ['#ffd23f', '#ff4f9a', '#7ce35b', '#4fc3ff', '#8a5cff', '#fff'];
      for (let i = 0; i < 80 * intensity; i++) {
        const p = document.createElement('div');
        p.style.cssText = 'position:absolute;top:-20px;width:12px;height:18px;border-radius:3px;left:' + rnd(0, 100) + '%;background:' + colors[i % colors.length];
        fxEl.append(p);
        p.animate([{ transform: 'translateY(0) rotate(0)' }, { transform: 'translate(' + rnd(-80, 80) + 'px,' + (innerHeight + 60) + 'px) rotate(' + rnd(360, 1080) + 'deg)' }], { duration: rnd(1800, 3200), delay: rnd(0, ms * 0.6), easing: 'linear', fill: 'both' }).onfinish = () => p.remove();
      }
    },
    flash() {}, shake() {},
    sfx: {
      unlock() {},
      play(name) { if (!muted) console.debug('[stub sfx]', name); },
      get muted() { return muted; },
      setMuted(b) { muted = !!b; try { localStorage.setItem('smr.stub.muted', muted ? '1' : '0'); } catch (e) { /* ignore */ } },
    },
  };

  // ---- sky ----
  let skyCanvas = null;
  let mood = 'day';
  const MOODS = { day: ['#4fc3ff', '#bfe9ff'], night: ['#120f3a', '#4b2a8a'], candy: ['#ff9ad5', '#ffe3a3'] };
  function paintSky() {
    if (!skyCanvas) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    skyCanvas.width = innerWidth * dpr; skyCanvas.height = innerHeight * dpr;
    const ctx = skyCanvas.getContext('2d');
    const [a, b] = MOODS[mood] || MOODS.day;
    const g = ctx.createLinearGradient(0, 0, 0, skyCanvas.height);
    g.addColorStop(0, a); g.addColorStop(1, b);
    ctx.fillStyle = g; ctx.fillRect(0, 0, skyCanvas.width, skyCanvas.height);
    ctx.fillStyle = mood === 'night' ? 'rgba(255,255,255,.12)' : 'rgba(255,255,255,.8)';
    const W = skyCanvas.width, H = skyCanvas.height;
    [[0.15, 0.15], [0.75, 0.3], [0.35, 0.62], [0.85, 0.82], [0.1, 0.9]].forEach(([x, y]) => {
      ctx.beginPath();
      ctx.ellipse(W * x, H * y, W * 0.12, H * 0.035, 0, 0, Math.PI * 2);
      ctx.ellipse(W * x + W * 0.06, H * y - H * 0.025, W * 0.07, H * 0.04, 0, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  const sky = {
    initSky(c) { skyCanvas = c; paintSky(); addEventListener('resize', paintSky); },
    setSkyMood(m) { mood = m; paintSky(); },
  };

  return { game, tracks, looks, race: { Race }, fx, sky, juice: { Juice } };
}
