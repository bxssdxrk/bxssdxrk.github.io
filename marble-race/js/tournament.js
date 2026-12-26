// 🏆 Countries Tournament (owner: E)
//
// export startTournament({ app, onExit })  -> runs the whole tournament inside #app with its own screens,
// then calls onExit(). Returns a handle { exit() }.
// Extra (dev only): startTournament({ app, onExit, dev: { speed: 4, quick: true, noAuto: true, skipTo: 'semis'|'finale'|'champion' } })
//
// Format: 56 countries → 4 heats × 14 (top 5 go through) → 2 semis × 10 (top 4 go through)
//         → GRAND FINALE with 8: elimination rounds (pit fallers + last place out) until ONE champion.
// Other modules (tracks, race, fx, sky, game, audio) are loaded with dynamic import and every call is
// guarded, so a missing piece degrades instead of breaking the tournament.

import { COUNTRIES, paintFlag, flagEmoji, loadCountryFlags } from './flags.js';
import { STATES, loadStateFlags } from './states.js';
import { icon } from './icons.js';
import * as uisfx from './uisfx.js';

const TAU = Math.PI * 2;
const HEATS = 4, HEAT_SIZE = 14, HEAT_ADV = 5;
const SEMIS = 2, SEMI_SIZE = 10, SEMI_ADV = 4;
const TOTAL = HEATS * HEAT_SIZE; // 56
// Always in the tournament (Liam knows these); the rest is a random pick.
const FAVORITES = ['JP', 'PH', 'BR', 'US', 'CN', 'SE', 'DE', 'FR', 'IT', 'GB', 'KR', 'IN', 'CA', 'MX', 'AR', 'ES',
  'PT', 'NL', 'CH', 'NO', 'AU', 'TR', 'EG', 'ZA', 'GR', 'IE', 'UA', 'JM'];

const ABORT = { abort: true };
const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const landscape = () => window.innerWidth > window.innerHeight;
const ord = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}

// ------------------------------------------------------------------------------------ DOM helpers
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const k in props) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') { for (const sk in v) el.style.setProperty(sk, v[sk]); }
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

/** A glossy flag marble as a <canvas>. px = drawn pixel size (CSS decides the shown size). */
function flagBall(code, px = 64, cls = '') {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const s = Math.max(8, Math.round(px * dpr));
  const c = document.createElement('canvas');
  c.width = c.height = s;
  c.className = 'tny-ball ' + cls;
  const g = c.getContext('2d');
  const lw = Math.max(1.5, s * 0.045);
  const r = s / 2 - lw / 2;
  g.save();
  g.beginPath(); g.arc(s / 2, s / 2, r, 0, TAU); g.clip();
  paintFlag(g, code, 0, 0, s, s);
  const gr = g.createRadialGradient(s * 0.34, s * 0.28, s * 0.02, s * 0.4, s * 0.36, s * 0.62);
  gr.addColorStop(0, 'rgba(255,255,255,0.6)');
  gr.addColorStop(0.28, 'rgba(255,255,255,0.08)');
  gr.addColorStop(0.75, 'rgba(0,0,0,0)');
  gr.addColorStop(1, 'rgba(0,0,0,0.25)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
  g.restore();
  g.strokeStyle = '#1d2b53'; g.lineWidth = lw;
  g.beginPath(); g.arc(s / 2, s / 2, r, 0, TAU); g.stroke();
  return c;
}

/** Outlined chunky text (layered spans, like the rest of the game). */
function bigText(text, cls = '') {
  return h('span', { class: 'tny-ot ' + cls, 'data-t': text }, h('span', { class: 'tny-ot-f' }, text));
}

/** A UI icon (Phosphor fill SVG from icons.js): 1em, currentColor. */
function ic(name, cls = '') {
  const s = document.createElement('span');
  s.className = 'tny-ic' + (cls ? ' ' + cls : '');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = icon(name);
  return s;
}
/** Icon + text, for pills, tags and buttons. */
function lbl(name, text, after = false) {
  const t = h('span', { class: 'tny-lbl-t' }, text);
  return after ? [t, ic(name)] : [ic(name), t];
}

// Sports-style 3-letter codes, shown instead of a name when a leaderboard cell is too narrow for it.
const CODE3 = {
  JP: 'JPN', PH: 'PHI', BR: 'BRA', US: 'USA', CN: 'CHN', SE: 'SWE', DE: 'GER', FR: 'FRA', IT: 'ITA', GB: 'GBR', KR: 'KOR', IN: 'IND',
  CA: 'CAN', MX: 'MEX', AR: 'ARG', ES: 'ESP', PT: 'POR', NL: 'NED', BE: 'BEL', CH: 'SUI', AT: 'AUT', PL: 'POL', UA: 'UKR', RU: 'RUS',
  NO: 'NOR', DK: 'DEN', FI: 'FIN', IS: 'ISL', IE: 'IRL', GR: 'GRE', TR: 'TUR', EG: 'EGY', ZA: 'RSA', NG: 'NGR', KE: 'KEN', GH: 'GHA',
  MA: 'MAR', SA: 'KSA', IL: 'ISR', AU: 'AUS', NZ: 'NZL', ID: 'INA', TH: 'THA', VN: 'VIE', MY: 'MAS', SG: 'SGP', PK: 'PAK', BD: 'BAN',
  CL: 'CHI', CO: 'COL', PE: 'PER', UY: 'URU', JM: 'JAM', CU: 'CUB', HR: 'CRO', CZ: 'CZE', HU: 'HUN', RO: 'ROU', QA: 'QAT', AE: 'UAE',
  CR: 'CRC', ET: 'ETH', SN: 'SEN', CM: 'CMR', CI: 'CIV', EE: 'EST', LT: 'LTU', TN: 'TUN', DZ: 'ALG', BG: 'BUL', KZ: 'KAZ', GE: 'GEO',
  TT: 'TTO', PA: 'PAN',
};
const code3 = (m) => m.state || CODE3[m.flag] || m.name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();

/** A country name that never breaks mid-word: fitNames() swaps in the 3-letter code if it can't fit. */
function nameEl(m, lines = 1, cls = 'tny-nm') {
  return h('span', { class: cls + ' tny-fit', 'data-name': m.name, 'data-code': code3(m), 'data-lines': String(lines) }, m.name);
}

let measureCtx = null;
/** For every .tny-fit in root: keep the full name if each word fits the box width and it needs at most
 *  data-lines lines (1 line may end in an ellipsis); otherwise show the 3-letter code. */
function fitNames(root) {
  if (!root) return;
  const els = root.querySelectorAll('.tny-fit');
  if (!els.length) return;
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  const g = measureCtx;
  const fitsAt = (name, w, maxLines, scale) => {
    const space = g.measureText(' ').width * scale;
    let lines = 1, lineW = 0;
    for (const word of name.split(/\s+/)) {
      const ww = g.measureText(word).width * scale;
      if (ww > w + 0.5) return false;
      if (lineW === 0) lineW = ww;
      else if (lineW + space + ww <= w + 0.5) lineW += space + ww;
      else { lines++; lineW = ww; }
    }
    return maxLines === 1 || lines <= maxLines;
  };
  let lastFont = '';
  for (const el of els) {
    const name = el.dataset.name;
    el.textContent = name;
    el.classList.remove('code');
    el.style.removeProperty('font-size');
    const w = el.clientWidth;
    if (!w || el.offsetParent === null) continue;
    const cs = getComputedStyle(el);
    const font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if (font !== lastFont) { g.font = font; lastFont = font; }
    const maxLines = +el.dataset.lines || 1;
    if (fitsAt(name, w, maxLines, 1)) continue;
    // a little smaller still reads fine; past that, the 3-letter code beats a broken word
    if (fitsAt(name, w, maxLines, 0.86)) { el.style.fontSize = (parseFloat(cs.fontSize) * 0.86).toFixed(1) + 'px'; continue; }
    el.textContent = el.dataset.code;
    el.classList.add('code');
  }
}

// ------------------------------------------------------------------------------------ public
let current = null;

export function startTournament(ctx = {}) {
  if (current) current.exit(true);
  const t = new Tournament(ctx);
  current = t;
  t.run();
  return { exit: () => t.exit() };
}

class Tournament {
  constructor(ctx) {
    this.app = ctx.app || document.getElementById('app') || document.body;
    this.onExit = typeof ctx.onExit === 'function' ? ctx.onExit : () => {};
    this.dev = ctx.dev || {};
    this.speedMult = 1;
    this.dead = false;
    this.race = null;
    this.timers = new Set();
    this.cleanups = [];
    this.abortWaiters = new Set();
    this.pick = null; // marble id the viewer cheers for
    this.M = {};
    this.raceNo = 0;
    this.prevSig = '';
  }

  // ---------------------------------------------------------------- lifecycle
  mount() {
    // fonts.css (Lilita One + Nunito): index.html links it; add it only if a page forgot.
    if (!document.querySelector('link[href*="fonts.css"]')) {
      const fl = document.createElement('link');
      fl.rel = 'stylesheet';
      fl.href = new URL('../css/fonts.css', import.meta.url).href;
      document.head.insertBefore(fl, document.head.firstChild);
    }
    if (!document.querySelector('link[data-tny-css]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = new URL('../css/tournament.css', import.meta.url).href;
      link.setAttribute('data-tny-css', '');
      // names are measured against the styled layout, so remember when the sheet is in
      this.cssReady = new Promise((res) => { link.onload = res; link.onerror = res; setTimeout(res, 2500); });
      document.head.appendChild(link);
    }
    // hide the game's own screens while the tournament runs
    this.hidden = [];
    for (const el of this.app.querySelectorAll(':scope > .screen, :scope > .modal')) {
      this.hidden.push([el, el.style.display]);
      el.style.display = 'none';
    }
    this.root = h('div', { class: 'tny' + (reduced() ? ' tny-reduce' : ''), lang: 'en' });
    this.stage = h('div', { class: 'tny-stage' });
    this.exitBtn = h('button', { class: 'tny-icon tny-exit', 'aria-label': 'Exit tournament', onclick: () => this.askExit() }, ic('exit'));
    this.root.append(this.stage, this.exitBtn);
    this.app.appendChild(this.root);
    const onResize = () => {
      this.measureCorner();
      if (this.board) this.layoutBoard();
      else fitNames(this.stage);
    };
    window.addEventListener('resize', onResize);
    this.cleanups.push(() => window.removeEventListener('resize', onResize));
    // the corner grows/shrinks (⏸ shows while a race is attached): keep our padding in step
    const corner = document.getElementById('hud-corner');
    if (corner && typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => this.measureCorner());
      ro.observe(corner);
      this.cleanups.push(() => ro.disconnect());
    }
  }

  async load() {
    const imp = (p) => import(p).catch((e) => { console.warn('[tournament] module not available:', p, e && e.message); return null; });
    const [tracks, race, fx, sky, game, audio] = await Promise.all([
      imp('./tracks.js'), imp('./race.js'), imp('./fx.js'), imp('./sky.js'), imp('./game.js'), imp('./audio.js'),
    ]);
    this.M = { tracks, race, fx, sky, game, audio: audio && (audio.audio || audio.default) };
    // styles + fonts first: names are measured (fitNames) with the real layout and Nunito / Lilita One metrics
    if (this.cssReady) await this.cssReady;
    try {
      if (document.fonts) {
        await Promise.race([
          Promise.all([document.fonts.load("400 32px 'Lilita One'"), document.fonts.load("900 16px 'Nunito'"), document.fonts.load("800 16px 'Nunito'")])
            .then(() => document.fonts.ready),
          new Promise((r) => setTimeout(r, 2500)),
        ]);
      }
    } catch (e) { /* fonts are optional */ }
    this.check();
  }

  /** Call a module function safely. */
  fx(name, ...args) {
    try {
      const f = this.M.fx && this.M.fx[name];
      if (typeof f === 'function') return f(...args);
    } catch (e) { console.warn('[tournament] fx.' + name, e); }
    return undefined;
  }
  au(name, ...args) {
    try {
      const a = this.M.audio;
      if (a && typeof a[name] === 'function') return a[name](...args);
    } catch (e) { console.warn('[tournament] audio.' + name, e); }
    return undefined;
  }
  sfx(name) {
    try { const s = this.M.fx && this.M.fx.sfx; if (s) s.play(name); } catch (e) { /* optional */ }
  }
  sky(mood, round) {
    try { if (this.M.sky && this.M.sky.setSkyMood) this.M.sky.setSkyMood(mood, round); } catch (e) { /* optional */ }
  }

  exit(silent) {
    if (this.dead) return;
    this.dead = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.boardTimer) clearInterval(this.boardTimer);
    this.detachPause();
    if (this.race) { try { this.race.destroy(); } catch (e) { /* ignore */ } this.race = null; }
    for (const f of this.cleanups) { try { f(); } catch (e) { /* ignore */ } }
    for (const rej of this.abortWaiters) rej(ABORT);
    this.abortWaiters.clear();
    if (this.root) this.root.remove();
    for (const [el, d] of this.hidden || []) el.style.display = d;
    if (current === this) current = null;
    if (!silent) {
      this.au('playMusic', 'menu');
      try { this.onExit(); } catch (e) { console.error(e); }
    }
  }

  askExit() {
    if (this.dead) return;
    if (this.modal) return;
    const close = () => { if (this.modal) { this.modal.remove(); this.modal = null; } };
    this.modal = h('div', { class: 'tny-modal' },
      h('div', { class: 'tny-card tny-modal-card tny-in' },
        h('div', { class: 'tny-h2' }, bigText('Leave the tournament?')),
        h('div', { class: 'tny-row' },
          h('button', { class: 'tny-btn tny-lime', onclick: close }, lbl('play', 'Keep racing')),
          h('button', { class: 'tny-btn tny-pink', onclick: () => { close(); this.exit(); } }, lbl('home', 'Exit')))));
    this.root.appendChild(this.modal);
  }

  check() { if (this.dead) throw ABORT; }
  sleep(ms) {
    if (this.dev.quick) ms *= 0.3;
    return new Promise((res, rej) => {
      if (this.dead) { rej(ABORT); return; }
      const t = setTimeout(() => { this.timers.delete(t); this.abortWaiters.delete(rej); res(); }, ms);
      this.timers.add(t);
      this.abortWaiters.add(rej);
    });
  }
  /** Promise that rejects with ABORT when the tournament is exited. */
  guard(p) {
    return new Promise((res, rej) => {
      if (this.dead) { rej(ABORT); return; }
      this.abortWaiters.add(rej);
      Promise.resolve(p).then((v) => { this.abortWaiters.delete(rej); if (this.dead) rej(ABORT); else res(v); },
        (e) => { this.abortWaiters.delete(rej); rej(e); });
    });
  }

  show(el) {
    this.check();
    this.board = null;
    if (this.boardTimer) { clearInterval(this.boardTimer); this.boardTimer = null; }
    el.classList.add('tny-scr', 'tny-in');
    // screen whoosh (not for loading, nor the race screen: its fx.banner has its own swoosh)
    if (!el.classList.contains('tny-loading') && !el.classList.contains('tny-race')) uisfx.whoosh(false);
    this.stage.replaceChildren(el);
    this.measureCorner();
    fitNames(el);
    requestAnimationFrame(() => { if (el.isConnected && !this.board) fitNames(el); });
    return el;
  }

  /** Wait for a tap on btn, or ms (with a filling bar inside bar). */
  waitNext(btn, ms, bar) {
    return this.guard(new Promise((res) => {
      let done = false;
      const go = () => { if (done) return; done = true; res(); };
      btn.addEventListener('click', go);
      const auto = !this.dev.noAuto && ms > 0;
      if (auto) {
        const dur = this.dev.quick ? ms * 0.3 : ms;
        if (bar) {
          bar.style.transition = 'none'; bar.style.transform = 'scaleX(0)';
          void bar.offsetWidth;
          bar.style.transition = `transform ${dur}ms linear`; bar.style.transform = 'scaleX(1)';
        }
        const t = setTimeout(() => { this.timers.delete(t); go(); }, dur);
        this.timers.add(t);
      } else if (bar) bar.parentElement.style.visibility = 'hidden';
    }));
  }

  // ---------------------------------------------------------------- setup
  // Field: 'countries' (56 nations, default) or 'states' (all 50 US states). Same format either way:
  // 4 heats (14 each, or 13/13/12/12) → 2 semis → Grand Finale.
  get noun() { return this.field === 'states' ? 'states' : 'nations'; }
  setup() {
    this.field = this.field || 'countries';
    if (this.field === 'states') {
      this.marbles = shuffle(STATES.slice()).map((st, i) => ({
        id: i, name: st.name, color: st.trail, label: '', team: null, flag: st.code, trail: st.trail, state: st.abbr,
      }));
    } else {
      const fav = FAVORITES.map((c) => COUNTRIES.find((x) => x.code === c)).filter(Boolean);
      const rest = shuffle(COUNTRIES.filter((c) => !FAVORITES.includes(c.code)));
      const pool = fav.concat(rest).slice(0, TOTAL);
      shuffle(pool);
      this.marbles = pool.map((c, i) => ({
        id: i, name: c.name, color: c.trail, label: flagEmoji(c.code), team: null, flag: c.code, trail: c.trail,
      }));
    }
    this.total = this.marbles.length;
    this.byId = new Map(this.marbles.map((m) => [m.id, m]));
    const ids = shuffle(this.marbles.map((m) => m.id));
    this.heats = [];
    // split as evenly as possible (56 → 14 each, 50 → 13, 13, 12, 12)
    for (let i = 0, at = 0; i < HEATS; i++) {
      const n = Math.floor(ids.length / HEATS) + (i < ids.length % HEATS ? 1 : 0);
      this.heats.push({ ids: ids.slice(at, at + n), result: null });
      at += n;
    }
    this.semis = [];
    for (let i = 0; i < SEMIS; i++) this.semis.push({ ids: null, result: null });
    this.final = { ids: null, out: [], rounds: 0, winner: null };
    this.journey = new Map(); // id -> ['Heat 2: 1st', ...]
    this.theme = this.pickTheme();
  }

  pickTheme() {
    const T = this.M.tracks && this.M.tracks.THEMES;
    if (!T) return null;
    return T.algodoo || T.sky || Object.values(T)[0] || null;
  }

  note(id, text) {
    if (!this.journey.has(id)) this.journey.set(id, []);
    this.journey.get(id).push(text);
  }

  // ---------------------------------------------------------------- flow
  async run() {
    try {
      this.mount();
      this.show(h('div', { class: 'tny-loading' }, ic('trophy', 'tny-deco tny-gold-ic'), bigText('Loading…')));
      await this.load();
      await Promise.race([loadCountryFlags(), new Promise((r) => setTimeout(r, 4000))]);
      this.check();
      this.setup();
      this.sky((this.theme && this.theme.skyMood) || 'day', 0);
      this.au('playMusic', 'menu');
      await this.intro();
      const skip = this.dev.skipTo || '';
      const skipping = (stage) => ['semis', 'finale', 'champion'].indexOf(skip) >= ['semis', 'finale', 'champion'].indexOf(stage) && skip !== '';

      for (let i = 0; i < HEATS; i++) {
        if (skipping('semis')) { this.simulateQualify(this.heats[i], HEAT_ADV, `Heat ${i + 1}`); continue; }
        await this.bracket({ kind: 'heat', index: i });
        await this.qualifyRace({ kind: 'heat', index: i, group: this.heats[i], adv: HEAT_ADV });
      }
      this.drawSemis();
      for (let i = 0; i < SEMIS; i++) {
        if (skipping('finale')) { this.simulateQualify(this.semis[i], SEMI_ADV, `Semi ${i + 1}`); continue; }
        await this.bracket({ kind: 'semi', index: i });
        await this.qualifyRace({ kind: 'semi', index: i, group: this.semis[i], adv: SEMI_ADV });
      }
      this.final.ids = this.semis.flatMap((s) => s.result.advanced);
      if (skipping('champion')) this.simulateFinale();
      else {
        await this.bracket({ kind: 'final', index: 0 });
        await this.finaleIntro();
        await this.finale();
      }
      await this.champion();
    } catch (e) {
      if (e === ABORT) return;
      console.error('[tournament]', e);
      if (!this.dead) this.showError(e);
    }
  }

  showError(e) {
    this.board = null;
    const el = h('div', { class: 'tny-center' },
      h('div', { class: 'tny-card' },
        h('div', { class: 'tny-h2' }, bigText('Oops! The tournament tripped.')),
        h('p', { class: 'tny-p' }, String((e && e.message) || e)),
        h('button', { class: 'tny-btn tny-pink', onclick: () => this.exit() }, lbl('home', 'Exit'))));
    el.classList.add('tny-scr', 'tny-in');
    this.stage.replaceChildren(el);
  }

  drawSemis() {
    const q = shuffle(this.heats.flatMap((hh) => hh.result.advanced));
    for (let i = 0; i < SEMIS; i++) this.semis[i].ids = q.slice(i * SEMI_SIZE, (i + 1) * SEMI_SIZE);
  }

  simulateQualify(group, adv, label) {
    const ranking = shuffle(group.ids.slice());
    group.result = { ranking, advanced: ranking.slice(0, adv), out: ranking.slice(adv), fallen: new Set() };
    ranking.forEach((id, i) => this.note(id, `${label}: ${ord(i + 1)}`));
  }

  simulateFinale() {
    const r = shuffle(this.final.ids.slice());
    this.final.winner = r[0];
    this.final.out = r.slice(1).reverse();
    this.final.rounds = this.final.out.length;
  }

  // ---------------------------------------------------------------- intro
  async intro() {
    const grid = h('div', { class: 'tny-intro-grid' });
    const pickTxt = h('span', { class: 'tny-lbl-t' }, 'Tap a flag to cheer for it!');
    const pickLbl = h('div', { class: 'tny-pick-lbl' }, ic('star'), pickTxt);
    const cells = new Map();
    // Layout-stable labels: both fields' title and tag are stacked in one grid cell (only the active one is
    // visible), so switching Countries <-> US States never changes their size and nothing below them moves.
    const swapOpts = {
      countries: [bigText('COUNTRIES'), h('span', null, `${Math.min(TOTAL, COUNTRIES.length)} nations · 1 champion`)],
      states: [bigText('US STATES'), h('span', null, `${STATES.length} states · 1 champion`)],
    };
    const titleTop = h('span', { class: 'tny-swap' }, swapOpts.countries[0], swapOpts.states[0]);
    const tag = h('div', { class: 'tny-tag tny-swap' }, swapOpts.countries[1], swapOpts.states[1]);
    // Field picker: Countries (default) or US States
    const fieldBtns = [['countries', 'Countries', 'countries'], ['states', 'US States', 'states']].map(([id, text, icn]) => {
      const b = h('button', { class: 'tny-field-btn' + (this.field === id ? ' on' : ''), 'aria-pressed': String(this.field === id) }, lbl(icn, text));
      b.addEventListener('click', async () => {
        if (this.field === id || this.switching) return;
        this.switching = true;
        uisfx.toggle(true);
        if (id === 'states') await loadStateFlags();
        this.field = id;
        this.pick = null;
        this.setup();
        for (const [fid, fb] of fieldMap) { fb.classList.toggle('on', fid === id); fb.setAttribute('aria-pressed', String(fid === id)); }
        fill();
        this.switching = false;
      });
      return [id, b];
    });
    const fieldMap = new Map(fieldBtns);
    // Reserve the grid's height for the bigger field (every cell has the same height: 2 name lines are
    // always reserved), so switching fields keeps the scroll area the same size.
    const most = Math.max(Math.min(TOTAL, COUNTRIES.length), STATES.length);
    const reserveGrid = () => {
      const first = grid.firstElementChild;
      if (!first || !grid.isConnected) return;
      const cs = getComputedStyle(grid);
      const cols = cs.gridTemplateColumns.split(' ').filter(Boolean).length || 1;
      const rows = Math.ceil(most / cols);
      const rowH = parseFloat(cs.gridTemplateRows) || first.offsetHeight; // exact (fractional) track size
      grid.style.minHeight = Math.ceil(rows * rowH + (rows - 1) * (parseFloat(cs.rowGap) || 0)) + 'px';
    };
    const fill = () => {
      for (const k in swapOpts) for (const el of swapOpts[k]) el.classList.toggle('on', k === this.field);
      grid.textContent = '';
      cells.clear();
      pickTxt.textContent = 'Tap a flag to cheer for it!';
      pickLbl.classList.remove('on');
      for (const m of this.marbles.slice().sort((a, b) => a.name.localeCompare(b.name))) addCell(m);
      try { fitNames(grid); } catch (e) { /* optional */ }
      reserveGrid();
    };
    const addCell = (m) => {
      const cell = h('button', { class: 'tny-flagcell', 'aria-label': m.name },
        flagBall(m.flag, 72), nameEl(m, 2, 'tny-flagname'));
      cell.addEventListener('click', () => {
        this.pick = this.pick === m.id ? null : m.id;
        for (const [id, c] of cells) c.classList.toggle('on', id === this.pick);
        pickTxt.textContent = this.pick == null ? 'Tap a flag to cheer for it!' : `You cheer for ${m.name}!`;
        pickLbl.classList.toggle('on', this.pick != null);
        if (this.pick == null) uisfx.toggle(false); else uisfx.select();
      });
      cells.set(m.id, cell);
      grid.append(cell);
    };
    fill();
    const go = h('button', { class: 'tny-btn tny-lime tny-xl tny-go' }, lbl('play', 'START', true));
    const el = h('div', { class: 'tny-intro' },
      h('div', { class: 'tny-intro-head' },
        h('div', { class: 'tny-trophy' }, ic('trophy', 'tny-deco tny-gold-ic')),
        h('div', { class: 'tny-field' }, fieldBtns.map(([, b]) => b)),
        h('div', { class: 'tny-title' }, titleTop, bigText('TOURNAMENT', 'tny-gold')),
        tag,
        h('div', { class: 'tny-format' },
          h('span', { class: 'tny-step' }, lbl('flag-checkered', `${HEATS} Heats`)), h('span', { class: 'tny-arrow' }, ic('caret-right')),
          h('span', { class: 'tny-step' }, lbl('medal', `${SEMIS} Semis`)), h('span', { class: 'tny-arrow' }, ic('caret-right')),
          h('span', { class: 'tny-step tny-step-gold' }, lbl('crown', 'Grand Finale'))),
        pickLbl),
      h('div', { class: 'tny-intro-body' }, grid),
      h('div', { class: 'tny-bottom' }, go));
    this.show(el);
    reserveGrid();
    window.addEventListener('resize', reserveGrid);
    try { await this.waitNext(go, 0); } finally { window.removeEventListener('resize', reserveGrid); }
    this.au('unlock');
    try { this.M.fx && this.M.fx.sfx && this.M.fx.sfx.unlock(); } catch (e) { /* optional */ }
  }

  // ---------------------------------------------------------------- bracket / progress
  async bracket(next) {
    const alive = this.aliveCount(next);
    const mkFlags = (ids, opts = {}) => {
      const wrap = h('div', { class: 'tny-bflags' + (opts.cls ? ' ' + opts.cls : ''), style: { '--cols': String(opts.cols || 7) } });
      for (const id of ids) {
        const m = this.byId.get(id);
        const st = opts.status ? opts.status(id) : '';
        const ball = flagBall(m.flag, 40);
        const cell = h('span', { class: 'tny-bf ' + st, title: m.name }, ball);
        if (st === 'adv') cell.append(h('span', { class: 'tny-bf-mark' }, ic('check-fat')));
        if (id === this.pick) { cell.classList.add('picked'); cell.append(h('span', { class: 'tny-bf-star' }, ic('star'))); }
        wrap.append(cell);
      }
      return wrap;
    };
    const placeholders = (n, cols) => {
      const wrap = h('div', { class: 'tny-bflags', style: { '--cols': String(cols) } });
      for (let i = 0; i < n; i++) wrap.append(h('span', { class: 'tny-bf tny-q' }, '?'));
      return wrap;
    };
    const card = (title, body, state) => h('div', { class: 'tny-bcard ' + state },
      h('div', { class: 'tny-bcard-h' }, title, state === 'next' ? h('span', { class: 'tny-next-tag' }, 'NEXT!') : state === 'done' ? h('span', { class: 'tny-done-tag' }, ic('check-fat')) : null),
      body);
    const qStatus = (g) => (id) => (g.result ? (g.result.advanced.includes(id) ? 'adv' : 'out') : '');

    const heatCards = this.heats.map((g, i) => card(`Heat ${i + 1}`, mkFlags(g.ids, { status: qStatus(g), cols: 7 }),
      g.result ? 'done' : next.kind === 'heat' && next.index === i ? 'next' : ''));
    const semiCards = this.semis.map((g, i) => card(`Semi ${i + 1}`, g.ids ? mkFlags(g.ids, { status: qStatus(g), cols: 5 }) : placeholders(SEMI_SIZE, 5),
      g.result ? 'done' : next.kind === 'semi' && next.index === i ? 'next' : ''));
    const finalCard = card(lbl('crown', 'Grand Finale'), this.final.ids ? mkFlags(this.final.ids, { cols: 4 }) : placeholders(SEMIS * SEMI_ADV, 4),
      next.kind === 'final' ? 'next' : '');
    const champCard = h('div', { class: 'tny-bcard tny-champ-card' }, h('div', { class: 'tny-bcard-h' }, 'Champion'), h('div', { class: 'tny-champ-q' }, ic('trophy', 'tny-deco tny-gold-ic')), h('div', { class: 'tny-champ-qm' }, '?'));

    const stepIdx = next.kind === 'heat' ? 0 : next.kind === 'semi' ? 1 : 2;
    const label = next.kind === 'heat' ? `HEAT ${next.index + 1} of ${HEATS}` : next.kind === 'semi' ? `SEMI-FINAL ${next.index + 1}` : 'GRAND FINALE';
    const sub = next.kind === 'heat' ? `${this.heats[next.index].ids.length} ${this.noun} · top ${HEAT_ADV} go through`
      : next.kind === 'semi' ? `${SEMI_SIZE} ${this.noun} · top ${SEMI_ADV} go through` : `${SEMIS * SEMI_ADV} ${this.noun} · last place is out every race`;
    const goTxt = next.kind === 'heat' ? `RACE HEAT ${next.index + 1}` : next.kind === 'semi' ? `RACE SEMI ${next.index + 1}` : 'TO THE FINALE';

    const go = h('button', { class: 'tny-btn tny-lime tny-lg tny-go' }, lbl('play', goTxt, true));
    const bar = h('div', { class: 'tny-auto-fill' });
    const el = h('div', { class: 'tny-bracket' },
      h('div', { class: 'tny-top' },
        h('div', { class: 'tny-h1' }, bigText(label, stepIdx === 2 ? 'tny-gold' : '')),
        h('div', { class: 'tny-row tny-pills' },
          h('span', { class: 'tny-pill tny-pill-sun' }, sub),
          h('span', { class: 'tny-pill' }, lbl(this.field === 'states' ? 'states' : 'countries', `${alive} ${this.noun} left`)))),
      h('div', { class: 'tny-bracket-body' },
        h('div', { class: 'tny-bcol tny-bcol-heats' }, h('div', { class: 'tny-bcol-h' }, lbl('flag-checkered', 'Heats')), h('div', { class: 'tny-bcards' }, heatCards)),
        h('div', { class: 'tny-bcol tny-bcol-semis' }, h('div', { class: 'tny-bcol-h' }, lbl('medal', 'Semis')), h('div', { class: 'tny-bcards' }, semiCards)),
        h('div', { class: 'tny-bcol tny-bcol-final' }, h('div', { class: 'tny-bcol-h' }, lbl('crown', 'Finale')), h('div', { class: 'tny-bcards' }, finalCard, champCard))),
      h('div', { class: 'tny-bottom tny-bottom-col' }, h('div', { class: 'tny-auto' }, bar), go));
    this.show(el);
    this.au('playMusic', 'menu');
    // soft ticks as the bracket fills in: one per stage card that has its nations
    const filled = this.heats.length + this.semis.filter((g) => g.ids).length + (this.final.ids ? 1 : 0);
    uisfx.series((i) => { if (!this.dead) uisfx.tick(i); }, filled, 85, 260);
    await this.waitNext(go, 9000, bar);
  }

  aliveCount(next) {
    if (next.kind === 'heat') {
      return this.heats.reduce((n, g) => n + (g.result ? g.result.advanced.length : g.ids.length), 0);
    }
    if (next.kind === 'semi') return this.semis.reduce((n, g) => n + (g.result ? g.result.advanced.length : g.ids.length), 0);
    return SEMIS * SEMI_ADV;
  }

  // ---------------------------------------------------------------- race screen
  buildRaceScreen({ stageLabel, goalLabel, goalIcon, ids, cutoff, mode }) {
    const canvas = h('canvas', { class: 'tny-canvas' });
    const rows = h('div', { class: 'tny-rows' });
    const cutLine = h('div', { class: 'tny-cut' }, h('span', null, ic('arrow-right', 'tny-up'), `TOP ${cutoff} GO THROUGH`));
    rows.append(cutLine);
    const boardEl = h('div', { class: 'tny-board' },
      h('div', { class: 'tny-board-h' }, h('span', { class: 'tny-live' }, h('i', { class: 'tny-dot' }), 'LIVE'), h('span', { class: 'tny-board-goal' }, goalLabel)),
      rows);
    const fastBtn = h('button', { class: 'tny-icon tny-fast', 'aria-label': 'Fast forward' }, '2×');
    fastBtn.addEventListener('click', () => {
      this.speedMult = this.speedMult === 2 ? 1 : 2;
      fastBtn.classList.toggle('on', this.speedMult === 2);
      this.applySpeed();
    });
    fastBtn.classList.toggle('on', this.speedMult === 2);
    const right = h('div', { class: 'tny-hud-r' }, fastBtn, ...this.soundButtons());
    const el = h('div', { class: 'tny-race' },
      h('div', { class: 'tny-hud' },
        h('div', { class: 'tny-hud-c' },
          h('span', { class: 'tny-pill tny-pill-sun tny-pill-stage' }, stageLabel),
          h('span', { class: 'tny-pill tny-pill-goal' }, goalIcon ? lbl(goalIcon, goalLabel) : goalLabel)),
        right),
      h('div', { class: 'tny-race-body' }, h('div', { class: 'tny-canvas-wrap' }, canvas), boardEl));
    this.show(el);

    // leaderboard chips: fixed-height rows, moved only with transforms (see renderBoard)
    const chips = new Map();
    for (const id of ids) {
      const m = this.byId.get(id);
      const st = h('span', { class: 'tny-st' });
      const chip = h('div', { class: 'tny-chip' + (id === this.pick ? ' picked' : '') },
        h('span', { class: 'tny-pos' }, '·'),
        flagBall(m.flag, 48, 'tny-chip-ball'),
        nameEl(m, 2),
        st);
      chip._st = st; chip._stKind = '';
      chips.set(id, chip);
      rows.append(chip);
    }
    this.board = { el: boardEl, rows, chips, cutLine, ids: ids.slice(), order: ids.slice(), cutoff, mode,
      finished: [], fallen: [], finishedSet: new Set(), fallenSet: new Set(), lastKey: '', slot: new Map() };
    this.layoutBoard();
    return { canvas };
  }

  /** The game's always-visible sound/pause corner (B, #hud-corner): keep our top-right clear of it. */
  measureCorner() {
    if (!this.root) return;
    const c = document.getElementById('hud-corner');
    let r = null;
    try { r = c && getComputedStyle(c).display !== 'none' ? c.getBoundingClientRect() : null; } catch (e) { r = null; }
    if (r && r.width > 0) {
      // distance from the right edge / top edge of the screen, so paddings can use it directly
      this.root.style.setProperty('--corner-w', Math.ceil(window.innerWidth - r.left) + 10 + 'px');
      this.root.style.setProperty('--corner-h', Math.ceil(r.bottom) + 'px');
    } else {
      // no corner element: fall back to whatever :root publishes (ui.js) or 0
      this.root.style.removeProperty('--corner-w');
      this.root.style.removeProperty('--corner-h');
    }
  }

  soundButtons() {
    if (document.getElementById('hud-corner')) return []; // the game's corner already has music / SFX
    const a = this.M.audio;
    const out = [];
    if (a && 'musicOn' in a) {
      const mb = h('button', { class: 'tny-icon', 'aria-label': 'Music on/off' }, ic('music'));
      const sb = h('button', { class: 'tny-icon', 'aria-label': 'Sound effects on/off' }, ic('sfx'));
      const sync = () => {
        try {
          mb.classList.toggle('off', !a.musicOn);
          sb.classList.toggle('off', !a.sfxOn);
          mb.replaceChildren(ic(a.musicOn ? 'music' : 'music-off'));
          sb.replaceChildren(ic(a.sfxOn ? 'sfx' : 'sfx-off'));
        } catch (e) { /* ignore */ }
      };
      mb.addEventListener('click', () => { this.au('setMusicOn', !a.musicOn); sync(); });
      sb.addEventListener('click', () => {
        this.au('setSfxOn', !a.sfxOn);
        try { this.M.fx.sfx.setMuted(!a.sfxOn); } catch (e) { /* optional */ }
        sync();
      });
      sync();
      out.push(mb, sb);
    } else if (this.M.fx && this.M.fx.sfx) {
      const s = this.M.fx.sfx;
      const sb = h('button', { class: 'tny-icon', 'aria-label': 'Sound on/off' }, ic(s.muted ? 'sfx-off' : 'sfx'));
      sb.addEventListener('click', () => { try { s.setMuted(!s.muted); sb.replaceChildren(ic(s.muted ? 'sfx-off' : 'sfx')); } catch (e) { /* ignore */ } });
      out.push(sb);
    }
    return out;
  }

  applySpeed() {
    const r = this.race;
    if (!r) return;
    try { r.setSpeed(this.speedMult); } catch (e) { /* ignore */ }
    if (this.dev.speed) r.speed = this.dev.speed * (this.speedMult === 2 ? 2 : 1); // dev: beyond the 2× cap
  }

  layoutBoard() {
    const b = this.board;
    if (!b || !b.rows.isConnected) return;
    const n = b.order.length;
    const land = landscape();
    b.el.classList.toggle('grid', !land);
    b.el.classList.toggle('list', land);
    let cw, ch, cols;
    if (land) {
      const avail = b.rows.parentElement.clientHeight - b.rows.offsetTop - 6;
      cols = 1;
      cw = b.rows.clientWidth;
      ch = Math.max(16, Math.min(58, Math.floor(avail / n)));
      b.rows.style.height = ch * n + 'px';
    } else {
      // as many columns as keep a cell ≥ 64px wide (room for a flag + a 3-letter code)
      const W = b.rows.clientWidth;
      const opts = n <= 8 ? [4, 2] : n <= 10 ? [5, 4, 2] : [7, 5, 4];
      cols = opts.find((c) => W / c >= 64) || opts[opts.length - 1];
      cw = W / cols;
      ch = Math.max(36, Math.min(56, Math.round(window.innerHeight * 0.045)));
      b.rows.style.height = ch * Math.ceil(n / cols) + 'px';
    }
    b.cw = cw; b.ch = ch; b.cols = cols;
    b.el.classList.toggle('compact', !land && cw < 60);
    b.el.style.setProperty('--ch', ch + 'px');
    for (const chip of b.chips.values()) { chip.style.width = cw + 'px'; chip.style.height = ch + 'px'; }
    fitNames(b.rows);
    // jump (no slide) to the new layout
    b.rows.classList.add('tny-still');
    b.lastKey = '';
    this.renderBoard(true);
    void b.rows.offsetWidth;
    b.rows.classList.remove('tny-still');
  }

  /** Current ranking: finished (in order) → racing (by progress) → fallen (latest fall first). */
  computeOrder() {
    const b = this.board, r = this.race;
    let live = null;
    if (r && typeof r.standings === 'function') {
      try { live = r.standings(); } catch (e) { live = null; }
    }
    if (!live && r && r.world && r.idx && r.world.y) {
      // fallback (contract gap): peek at race internals for progress
      try {
        const w = r.world;
        const racing = b.ids.filter((id) => !b.finishedSet.has(id) && !b.fallenSet.has(id));
        racing.sort((a, c) => w.y[r.idx.get(c)] - w.y[r.idx.get(a)]);
        live = b.finished.concat(racing);
      } catch (e) { live = null; }
    }
    if (!live) {
      const racing = b.order.filter((id) => !b.finishedSet.has(id) && !b.fallenSet.has(id));
      live = b.finished.concat(racing);
    }
    const seen = new Set();
    const out = [];
    for (const id of b.finished) if (!seen.has(id)) { seen.add(id); out.push(id); }
    for (const id of live) if (!seen.has(id) && !b.fallenSet.has(id) && b.chips.has(id)) { seen.add(id); out.push(id); }
    for (const id of b.ids) if (!seen.has(id) && !b.fallenSet.has(id)) { seen.add(id); out.push(id); }
    for (let i = b.fallen.length - 1; i >= 0; i--) if (!seen.has(b.fallen[i])) { seen.add(b.fallen[i]); out.push(b.fallen[i]); }
    return out;
  }

  renderBoard(force) {
    const b = this.board;
    if (!b) return;
    const order = this.computeOrder();
    const key = order.join(',') + '|' + b.finished.length + '|' + b.fallen.length;
    if (!force && key === b.lastKey) return;
    b.lastKey = key;
    b.order = order;
    b.lastMove = performance.now();
    const n = order.length;
    const grid = b.cols > 1;
    const movers = [];
    order.forEach((id, i) => {
      const chip = b.chips.get(id);
      // List (landscape): FLIP-style slide of fixed-size rows, transform only. Rows climbing go on top,
      // rows dropping go underneath, so a swap never shows two rows mashed together.
      // Grid (portrait): a slide would cut diagonally across other cells, so cells jump + pop in instead.
      const prev = b.slot.has(id) ? b.slot.get(id) : i;
      if (prev !== i) { chip.style.zIndex = i < prev ? '3' : '1'; if (grid && !force) movers.push(chip); }
      else if (force) chip.style.zIndex = '2';
      b.slot.set(id, i);
      const x = Math.round((i % b.cols) * b.cw), y = Math.floor(i / b.cols) * b.ch;
      chip.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      chip.firstChild.textContent = String(i + 1);
      const fell = b.fallenSet.has(id), fin = b.finishedSet.has(id);
      let zone;
      if (b.mode === 'qualify') zone = fell ? 'out' : i < b.cutoff ? 'in' : 'out';
      else zone = fell ? 'out' : i === n - 1 - b.fallen.length ? 'danger' : 'in';
      chip.classList.toggle('in', zone === 'in');
      chip.classList.toggle('out', zone === 'out');
      chip.classList.toggle('danger', zone === 'danger');
      chip.classList.toggle('fell', fell);
      chip.classList.toggle('fin', fin);
      chip.classList.toggle('gold', i === 0 && fin);
      const kind = fell ? 'skull' : fin ? (b.mode === 'qualify' && i < b.cutoff ? 'check-fat' : 'flag-checkered') : '';
      if (chip._stKind !== kind) {
        chip._stKind = kind;
        chip._st.className = 'tny-st' + (kind ? ' st-' + kind : '');
        chip._st.replaceChildren(...(kind ? [ic(kind)] : []));
      }
    });
    if (movers.length) {
      for (const c of movers) c.classList.remove('arrive');
      void b.rows.offsetWidth;
      for (const c of movers) c.classList.add('arrive');
    }
    // cut line
    if (b.mode === 'qualify' && b.cols === 1) {
      b.cutLine.style.display = '';
      b.cutLine.style.transform = `translateY(${b.cutoff * b.ch}px)`;
    } else b.cutLine.style.display = 'none';
  }

  /** Run one race on the race screen. Resolves with { done, race } once the race reports 'done'. */
  async runRace({ ids, stageLabel, goalLabel, goalIcon, cutoff, mode, bannerText, bannerSub, round }) {
    const { canvas } = this.buildRaceScreen({ stageLabel, goalLabel, goalIcon, ids, cutoff, mode });
    const { tracks, race: RaceMod } = this.M;
    if (!tracks || !RaceMod || !RaceMod.Race) throw new Error('The race engine is not ready yet (tracks.js / race.js).');
    this.raceNo++;
    const theme = this.theme || (tracks.THEMES && tracks.THEMES.sky);
    this.sky((theme && theme.skyMood) || 'day', this.raceNo);
    const track = tracks.generateTrack({
      seed: (Math.random() * 0xffffffff) >>> 0, round: this.raceNo, themeId: theme ? theme.id : 'sky',
      aliveCount: ids.length, prevSignature: this.prevSig,
    });
    this.prevSig = track.signature || '';
    const marbles = ids.map((id) => this.byId.get(id));
    const b = this.board;
    let resolveDone;
    const donePromise = new Promise((res) => { resolveDone = res; });
    const onEvent = (e) => {
      if (this.dead || !e) return;
      if (e.type === 'finish') {
        if (!b.finishedSet.has(e.id)) { b.finishedSet.add(e.id); b.finished.push(e.id); }
        const chip = b.chips.get(e.id);
        if (chip) { chip.classList.remove('flash'); void chip.offsetWidth; chip.classList.add('flash'); }
        uisfx.blip(Math.max(0, 9 - b.finished.length));   // leaderboard counter blip (rate-limited)
        if (mode === 'qualify' && b.finished.length === cutoff) this.au('stinger', 'fill');
        this.renderBoard();
      } else if (e.type === 'fall') {
        if (!b.fallenSet.has(e.id)) { b.fallenSet.add(e.id); b.fallen.push(e.id); }
        if (e.id === this.pick) this.au('stinger', 'womp');
        this.renderBoard();
      } else if (e.type === 'done') {
        resolveDone(e);
      }
    };
    this.race = new RaceMod.Race({
      canvas, track, theme, marbles,
      highlight: { marbleId: this.pick != null && ids.includes(this.pick) ? this.pick : null, teams: [] },
      onEvent,
    });
    this.applySpeed();
    // live re-ranking: slower than the .3s slide so rows settle between updates; the portrait grid
    // reshuffles at most about once a second (finishes and falls still show at once via onEvent)
    this.boardTimer = setInterval(() => {
      const bb = this.board;
      if (bb && bb.cols > 1 && performance.now() - (bb.lastMove || 0) < 1000) return;
      this.renderBoard();
    }, 350);
    if (bannerText && !this.dev.speed) await this.guard(this.fx('banner', bannerText, bannerSub));
    this.check();
    if (this.dev.speed) await this.sleep(300);
    else await this.guard(this.fx('countdown'));
    this.check();
    this.race.start();
    this.attachPause(); // the corner's pause button drives this race while it runs…
    const done = await this.guard(donePromise);
    this.detachPause(); // …and goes away as soon as it is over
    clearInterval(this.boardTimer); this.boardTimer = null;
    this.renderBoard(true);
    return done;
  }

  /** Let the game's pause button (B: window.__smrPause) pause our race. Attached on race start, detached when it is done. */
  attachPause() {
    this.detachPause();
    const P = window.__smrPause;
    if (!P || typeof P.attach !== 'function' || !this.race) return;
    const r = this.race;
    const target = {
      pause: () => { try { r.pause ? r.pause() : (r.running = false); } catch (e) { /* ignore */ } },
      resume: () => { try { r.resume ? r.resume() : (r.running = true); } catch (e) { /* ignore */ } },
      exit: () => this.exit(),
    };
    try { this.pauseDetach = P.attach(target) || (() => P.detach(target)); } catch (e) { this.pauseDetach = null; }
    requestAnimationFrame(() => this.measureCorner());
  }
  detachPause() {
    const d = this.pauseDetach;
    this.pauseDetach = null;
    if (d) { try { d(); } catch (e) { /* ignore */ } }
  }

  /** Winner focus (race.focusWinner): camera onto the marble with a spotlight + label. The pause button
   *  drives the race again meanwhile (the focus clock waits while paused); exit aborts through guard(). */
  async focusOn(id, opts) {
    const r = this.race;
    if (!r || typeof r.focusWinner !== 'function' || id == null) return;
    this.attachPause();
    try {
      await this.guard(r.focusWinner(id, opts));
    } finally {
      if (!this.dead) this.detachPause();
    }
  }

  endRace() {
    this.detachPause();
    if (this.race) { try { this.race.destroy(); } catch (e) { /* ignore */ } this.race = null; }
    if (this.boardTimer) { clearInterval(this.boardTimer); this.boardTimer = null; }
  }

  // ---------------------------------------------------------------- heats + semis
  async qualifyRace({ kind, index, group, adv }) {
    const label = kind === 'heat' ? `Heat ${index + 1}` : `Semi ${index + 1}`;
    const big = kind === 'heat' ? `HEAT ${index + 1}` : `SEMI-FINAL ${index + 1}`;
    this.au('playMusic', 'race');
    this.au('setIntensity', kind === 'heat' ? 0.25 + index * 0.08 : 0.6 + index * 0.1);
    const done = await this.runRace({
      ids: group.ids, stageLabel: kind === 'heat' ? `HEAT ${index + 1}/${HEATS}` : `SEMI ${index + 1}/${SEMIS}`,
      goalLabel: `TOP ${adv} GO THROUGH`, cutoff: adv, mode: 'qualify',
      bannerText: big, bannerSub: `${group.ids.length} ${this.noun} · top ${adv} go through!`,
    });
    // ranking: finishers → unfinished (by progress) → fallen (fell later = better)
    const seen = new Set();
    const ranking = [];
    const add = (id) => { if (group.ids.includes(id) && !seen.has(id)) { seen.add(id); ranking.push(id); } };
    (done.order || []).forEach(add);
    (done.unfinished || []).forEach(add);
    const fallen = (done.fallen || []).slice();
    for (let i = fallen.length - 1; i >= 0; i--) add(fallen[i]);
    group.ids.forEach(add);
    group.result = { ranking, advanced: ranking.slice(0, adv), out: ranking.slice(adv), fallen: new Set(fallen) };
    ranking.forEach((id, i) => this.note(id, `${label}: ${ord(i + 1)}`));

    const winner = this.byId.get(ranking[0]);
    // the race is decided: camera onto the winner first, THEN the "<COUNTRY> WINS!" banner
    await this.focusOn(winner.id);
    this.fx('confetti', 1800, 0.8);
    this.au('stinger', 'airhorn');
    if (!this.dev.speed) await this.guard(this.fx('banner', `${winner.name.toUpperCase()} WINS!`, `${label} · top ${adv} go through`));
    else await this.sleep(400);
    this.endRace();
    await this.qualifyResults({ label, group, adv });
  }

  async qualifyResults({ label, group, adv }) {
    const { ranking, advanced, fallen } = group.result;
    const list = h('div', { class: 'tny-results' + (ranking.length > 10 ? ' many' : '') });
    ranking.forEach((id, i) => {
      const m = this.byId.get(id);
      const isIn = i < adv;
      const row = h('div', { class: 'tny-res ' + (isIn ? 'in' : 'out') + (id === this.pick ? ' picked' : ''), style: { 'animation-delay': `${i * 45}ms` } },
        h('span', { class: 'tny-pos' + (i < 3 ? ' p' + (i + 1) : '') }, String(i + 1)),
        flagBall(m.flag, 56, 'tny-res-ball'),
        nameEl(m, 2),
        h('span', { class: 'tny-tag2 ' + (isIn ? 'in' : 'out') }, isIn ? lbl('check-fat', 'THROUGH') : fallen.has(id) ? lbl('skull', 'FELL · OUT') : lbl('x', 'OUT')));
      list.append(row);
      if (i === adv - 1) list.append(h('div', { class: 'tny-divider' }, h('span', null, 'cut line')));
    });
    const go = h('button', { class: 'tny-btn tny-lime tny-lg tny-go' }, lbl('play', 'NEXT', true));
    const bar = h('div', { class: 'tny-auto-fill' });
    const pickedIn = this.pick != null && group.ids.includes(this.pick) ? advanced.includes(this.pick) : null;
    const el = h('div', { class: 'tny-resscr' },
      h('div', { class: 'tny-top' },
        h('div', { class: 'tny-h1' }, bigText(`${label.toUpperCase()} RESULTS`)),
        h('div', { class: 'tny-row tny-pills' },
          h('span', { class: 'tny-pill tny-pill-lime' }, lbl('check-fat', `${adv} go through`)),
          h('span', { class: 'tny-pill tny-pill-pink' }, lbl('x', `${ranking.length - adv} out`)),
          pickedIn === null ? null : h('span', { class: 'tny-pill tny-pill-sun' }, lbl('star', pickedIn ? `${this.byId.get(this.pick).name} made it!` : `${this.byId.get(this.pick).name} is out…`)))),
      h('div', { class: 'tny-panel' }, list),
      h('div', { class: 'tny-bottom tny-bottom-col' }, h('div', { class: 'tny-auto' }, bar), go));
    this.show(el);
    setTimeout(() => { if (!this.dead) uisfx.chime(); }, 180);
    if (pickedIn === false) this.au('stinger', 'womp');
    await this.waitNext(go, 8000, bar);
  }

  // ---------------------------------------------------------------- grand finale
  async finaleIntro() {
    const grid = h('div', { class: 'tny-finalists' });
    this.final.ids.forEach((id, i) => {
      const m = this.byId.get(id);
      grid.append(h('div', { class: 'tny-finalist' + (id === this.pick ? ' picked' : ''), style: { 'animation-delay': `${i * 90}ms` } },
        flagBall(m.flag, 140, 'tny-fin-ball'), nameEl(m, 2)));
    });
    const go = h('button', { class: 'tny-btn tny-sun tny-xl tny-go' }, lbl('play', "LET'S GO!", true));
    const bar = h('div', { class: 'tny-auto-fill' });
    const el = h('div', { class: 'tny-finintro' },
      h('div', { class: 'tny-top' },
        h('div', { class: 'tny-crown' }, ic('crown', 'tny-deco tny-gold-ic')),
        h('div', { class: 'tny-h1 tny-huge' }, bigText('GRAND FINALE', 'tny-gold')),
        h('div', { class: 'tny-row tny-pills' }, h('span', { class: 'tny-pill tny-pill-sun' }, `${this.final.ids.length} ${this.noun} · last place is OUT every race · until ONE is left!`))),
      h('div', { class: 'tny-panel tny-panel-clear' }, grid),
      h('div', { class: 'tny-bottom tny-bottom-col' }, h('div', { class: 'tny-auto' }, bar), go));
    this.show(el);
    this.au('playMusic', 'finale');
    this.au('stinger', 'riser');
    this.fx('confetti', 1500, 0.6);
    await this.waitNext(go, 9000, bar);
  }

  resolve(state, done) {
    const G = this.M.game;
    if (G && typeof G.resolveRound === 'function') return G.resolveRound(state, done);
    // fallback: same rules as game.js
    const alive = new Set(state.alive), seen = new Set();
    const take = (a) => (a || []).filter((id) => alive.has(id) && !seen.has(id) && seen.add(id));
    let fallen = take(done.fallen);
    const ranking = take(done.order).concat(take(done.unfinished), state.alive.filter((id) => !seen.has(id)));
    const last = [];
    let back = ranking.length - 1;
    if (state.alive.length > 1) {
      if (back >= 0) last.push(ranking[back--]); // last place (+ pit fallers) out: no quota
      if (fallen.length + last.length >= state.alive.length) { if (ranking.length) last.pop(); else fallen.pop(); }
    } else fallen = [];
    const eliminated = fallen.concat(last);
    const out = new Set(eliminated);
    state.alive = state.alive.filter((id) => !out.has(id));
    state.round++;
    return { eliminated, fallen, last, survivors: state.alive.slice(), winnerId: state.alive.length === 1 ? state.alive[0] : null };
  }

  async finale() {
    const cfg = { mode: 'solo', theme: this.theme ? this.theme.id : 'sky', look: 'flags' };
    const finalists = this.final.ids.map((id) => this.byId.get(id));
    const G = this.M.game;
    const state = G && G.newGame ? G.newGame(cfg, finalists, []) : { cfg, marbles: finalists, players: [], alive: this.final.ids.slice(), round: 0, history: [] };
    while (state.alive.length > 1) {
      const round = state.round + 1;
      const n = state.alive.length;
      this.au('playMusic', n <= 3 ? 'finale' : 'race');
      this.au('setIntensity', Math.min(1, 0.55 + (8 - n) * 0.07));
      const done = await this.runRace({
        ids: state.alive.slice(), stageLabel: `FINALE · ROUND ${round}`,
        goalLabel: n === 2 ? 'WINNER TAKES ALL' : 'LAST PLACE IS OUT', goalIcon: n === 2 ? 'trophy' : 'skull', cutoff: n - 1, mode: 'elim',
        bannerText: n === 2 ? 'THE FINAL RACE!' : `FINALE ROUND ${round}`, bannerSub: n === 2 ? 'winner takes the trophy!' : `${n} ${this.noun} left`,
        round,
      });
      const res = this.resolve(state, done);
      this.final.rounds = round;
      this.final.out.push(...res.eliminated);
      res.eliminated.forEach((id) => this.note(id, `Grand Finale: out in round ${round}`));
      const names = res.eliminated.map((id) => this.byId.get(id).name);
      const count = res.eliminated.length;
      if (count) {
        this.au('callout', count);
        if (this.pick != null && res.eliminated.includes(this.pick)) this.au('stinger', 'womp');
        const pops = this.race && this.race.eliminate ? this.race.eliminate(res.eliminated) : Promise.resolve();
        await this.guard(Promise.all([pops, this.fx('callout', count, names)]));
      }
      if (res.winnerId != null) {
        this.final.winner = res.winnerId;
        this.note(res.winnerId, 'Grand Finale: CHAMPION!');
        await this.sleep(250);
        // the champion: big zoom + spotlight + confetti on the race, then the champion screen
        this.au('stinger', 'airhorn');
        await this.focusOn(res.winnerId, { big: true, hold: 2.2 });
        await this.sleep(300);
        this.endRace();
        return;
      }
      await this.sleep(300);
      this.endRace();
      await this.finaleRound({ round, res, state });
    }
    if (this.final.winner == null) this.final.winner = state.alive[0];
  }

  async finaleRound({ round, res, state }) {
    const outRow = h('div', { class: 'tny-outrow' });
    res.eliminated.forEach((id, i) => {
      const m = this.byId.get(id);
      outRow.append(h('div', { class: 'tny-outcell', style: { 'animation-delay': `${i * 120}ms` } },
        h('div', { class: 'tny-outball' }, flagBall(m.flag, 120, 'tny-fin-ball'), h('span', { class: 'tny-x', 'aria-hidden': 'true' })),
        nameEl(m, 2),
        h('span', { class: 'tny-tag2 out' }, res.fallen.includes(id) ? lbl('skull', 'FELL') : lbl('hourglass-medium', 'LAST'))));
    });
    const left = h('div', { class: 'tny-finalists small' });
    state.alive.forEach((id, i) => {
      const m = this.byId.get(id);
      left.append(h('div', { class: 'tny-finalist' + (id === this.pick ? ' picked' : ''), style: { 'animation-delay': `${200 + i * 70}ms` } },
        flagBall(m.flag, 100, 'tny-fin-ball'), nameEl(m, 2)));
    });
    const n = state.alive.length;
    const go = h('button', { class: 'tny-btn tny-lime tny-lg tny-go' }, lbl('play', n === 2 ? 'FINAL RACE' : 'NEXT RACE', true));
    const bar = h('div', { class: 'tny-auto-fill' });
    const el = h('div', { class: 'tny-finround' },
      h('div', { class: 'tny-top' },
        h('div', { class: 'tny-h1' }, bigText(`FINALE · ROUND ${round}`)),
        h('div', { class: 'tny-row tny-pills' }, h('span', { class: 'tny-pill tny-pill-sun' }, n === 2 ? lbl('lightning', 'Only 2 left: the next race decides the CHAMPION!') : `${n} ${this.noun} still in`))),
      h('div', { class: 'tny-panel tny-panel-clear' },
        h('div', { class: 'tny-sec-h out' }, res.eliminated.length > 1 ? `OUT (${res.eliminated.length})` : 'OUT'), outRow,
        h('div', { class: 'tny-sec-h' }, 'STILL IN'), left),
      h('div', { class: 'tny-bottom tny-bottom-col' }, h('div', { class: 'tny-auto' }, bar), go));
    this.show(el);
    await this.waitNext(go, 5500, bar);
  }

  // ---------------------------------------------------------------- champion
  async champion() {
    const champ = this.byId.get(this.final.winner);
    const second = this.final.out.length ? this.byId.get(this.final.out[this.final.out.length - 1]) : null;
    const third = this.final.out.length > 1 ? this.byId.get(this.final.out[this.final.out.length - 2]) : null;

    // drumroll
    const roll = h('div', { class: 'tny-drumroll' }, bigText('AND THE CHAMPION IS…', 'tny-gold'));
    this.show(roll);
    this.au('playMusic', null);
    this.au('stinger', 'riser');
    await this.sleep(this.dev.speed ? 500 : 1700);

    const journey = (this.journey.get(champ.id) || []).map((t) => h('span', { class: 'tny-jstep' }, t));
    const podium = h('div', { class: 'tny-podium' },
      second ? h('div', { class: 'tny-pod p2' }, flagBall(second.flag, 90, 'tny-pod-ball'), nameEl(second, 2), h('span', { class: 'tny-medal m2' }, lbl('medal', '2nd'))) : null,
      third ? h('div', { class: 'tny-pod p3' }, flagBall(third.flag, 90, 'tny-pod-ball'), nameEl(third, 2), h('span', { class: 'tny-medal m3' }, lbl('medal', '3rd'))) : null);
    const again = h('button', { class: 'tny-btn tny-lime tny-lg' }, lbl('again', 'New tournament'));
    const home = h('button', { class: 'tny-btn tny-white tny-md' }, lbl('home', 'Exit'));
    const isPick = this.pick === champ.id;
    const el = h('div', { class: 'tny-champ' },
      h('div', { class: 'tny-rays', 'aria-hidden': 'true' }),
      h('div', { class: 'tny-champ-wrap' },
        h('div', { class: 'tny-kicker' }, ic('trophy'), h('span', { class: 'tny-lbl-t' }, 'TOURNAMENT CHAMPION'), ic('trophy')),
        h('div', { class: 'tny-champ-ball' }, flagBall(champ.flag, 360, 'tny-big-ball'), h('span', { class: 'tny-champ-crown' }, ic('crown', 'tny-deco tny-gold-ic'))),
        h('div', { class: 'tny-champ-name' }, bigText(champ.name.toUpperCase(), 'tny-gold')),
        h('div', { class: 'tny-pill tny-pill-sun tny-champ-sub' }, isPick ? lbl('star', `YOUR ${this.field === 'states' ? 'STATE' : 'COUNTRY'} WON! Beat ${this.total - 1} ${this.noun}!`) : `Beat ${this.total - 1} ${this.noun}!`),
        h('div', { class: 'tny-journey' }, journey),
        podium),
      h('div', { class: 'tny-bottom' }, home, again));
    this.show(el);
    this.fx('flash', '#ffffff', 220);
    this.fx('shake', 1.2);
    this.fx('confetti', 6000, 1.6);
    this.fx('fireworks', 6);
    if (this.M.audio && this.M.audio.fanfare) this.au('fanfare'); else this.sfx('win');
    const t = setTimeout(() => { this.timers.delete(t); this.fx('confetti', 4000, 1); this.fx('fireworks', 4); }, 3500);
    this.timers.add(t);
    const choice = await this.guard(new Promise((res) => {
      again.addEventListener('click', () => res('again'));
      home.addEventListener('click', () => res('home'));
    }));
    if (choice === 'again') {
      const ctx = { app: this.app, onExit: this.onExit, dev: this.dev };
      this.exit(true);
      startTournament(ctx);
    } else this.exit();
  }
}
