// Screens, HUD, round results and winner view (owner: B).
// Pure view code: main.js owns the flow and passes data + callbacks in.

import { SOLO_COUNTS, LOOKS, teamSizeFor, validTeamCount, teamCountRange, FIXED_LOOKS } from './config.js';
import { monthTeams } from './months.js';
import { stateTeams } from './states.js';
import { icon } from './icons.js';
import * as uisfx from './uisfx.js';

let juice = null;
let sfx = null;

const PLAYER_COLORS = ['#ff4f9a', '#8a5cff', '#ff9a1f'];
const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function initUI({ juice: j, sfx: s }) {
  juice = j;
  sfx = s;
  applyIcons(document);
  installPress();
  uisfx.install(document);   // press/release clicks + toggle blips by event delegation (js/uisfx.js)
}

// ---------- icons (js/icons.js; no emojis as UI icons) ----------
/** <span class="ic"> holding an inline SVG icon. */
export function ic(name, cls = '') {
  const el = document.createElement('span');
  el.className = 'ic' + (cls ? ' ' + cls : '');
  el.innerHTML = icon(name);
  return el;
}
/** Fills every [data-icon] placeholder under root. */
export function applyIcons(root) {
  root.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = icon(el.dataset.icon); });
}
function setIcon(el, name) {
  if (!el || el.dataset.icon === name) return;
  el.dataset.icon = name;
  el.innerHTML = icon(name);
}
const OPT_ICON = { flags: 'countries' };

// ---------- tiny DOM helper ----------
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const k in props) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const sk in v) el.style.setProperty(sk, v[sk]);
      } else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const $ = (id) => document.getElementById(id);

// ---------- press animation (the press/release sounds are js/uisfx.js, by delegation) ----------
const PRESSABLE = '.btn, .btn-icon, .opt, .chip, .player-btn, .team-card, .step-btn';
function installPress() {
  let pressed = null;
  let downAt = 0;
  const release = () => {
    if (!pressed) return;
    const el = pressed;
    pressed = null;
    const left = Math.max(0, 90 - (performance.now() - downAt));
    setTimeout(() => el.classList.remove('pressed'), left);
  };
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest(PRESSABLE);
    if (!el || el.disabled) return;
    release();
    pressed = el;
    downAt = performance.now();
    el.classList.add('pressed');
  }, { passive: true });
  window.addEventListener('pointerup', release, { passive: true });
  window.addEventListener('pointercancel', release, { passive: true });
}
export function playSfx(name) {
  try { sfx && sfx.play(name); } catch (err) { /* sound is optional */ }
}

// ---------- screens ----------
let current = null;
let shownOnce = false;   // no whoosh for the very first screen at boot
/** dir: 'fwd' | 'back' | 'zoom' */
export function showScreen(name, dir = 'fwd') {
  const next = $('screen-' + name);
  if (!next || current === next) return;
  // the race screen opens with fx.banner's own swoosh: don't stack a second one
  if (shownOnce && name !== 'race') uisfx.whoosh(dir === 'back');
  shownOnce = true;
  if (current) {
    const old = current;
    old.classList.remove('active', 'back-in', 'zoom');
    old.classList.add(dir === 'back' ? 'back-leaving' : 'leaving');
    setTimeout(() => {
      if (!old.classList.contains('active')) {
        old.style.transition = 'none';
        old.classList.remove('leaving', 'back-leaving');
        void old.offsetWidth;
        old.style.transition = '';
      }
    }, 520);
  }
  next.style.transition = 'none';
  next.classList.remove('leaving', 'back-leaving', 'back-in', 'zoom');
  if (dir === 'back') next.classList.add('back-in');
  if (dir === 'zoom') next.classList.add('zoom');
  void next.offsetWidth;
  next.style.transition = '';
  next.classList.add('active');
  current = next;
  const scroller = next.querySelector('.panel-scroll');
  if (scroller) scroller.scrollTop = 0;
}
export function currentScreen() {
  return current ? current.id.replace('screen-', '') : null;
}

// ---------- marbles ----------
/** A marble as a DOM element. Uses Juice.drawMarble on a canvas; CSS fallback. */
export function marbleEl(info, size, opts = {}) {
  const wrap = h('span', { class: 'marble', style: { '--sz': size + 'px', '--mc': info.color || '#4fc3ff' } });
  if (juice) {
    try {
      const pad = opts.pad != null ? opts.pad : Math.round(size * 0.25);
      const css = size + pad * 2;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const c = document.createElement('canvas');
      c.width = Math.round(css * dpr);
      c.height = Math.round(css * dpr);
      c.style.width = css + 'px';
      c.style.height = css + 'px';
      c.style.left = -pad + 'px';
      c.style.top = -pad + 'px';
      const ctx = c.getContext('2d');
      ctx.scale(dpr, dpr);
      juice.drawMarble(ctx, info, {
        x: css / 2, y: css / 2, r: size / 2 - 1, vx: 0, vy: 0,
        rot: opts.rot || 0, highlighted: !!opts.highlighted, alpha: 1, scale: 1,
      });
      wrap.append(c);
      return wrap;
    } catch (err) {
      console.warn('[ui] drawMarble failed, using CSS marble', err);
    }
  }
  wrap.append(h('span', { class: 'marble-css', text: info.label || '' }));
  return wrap;
}

// ---------- start ----------
export function renderStart() {
  const title = $('title');
  if (title.childElementCount) return;
  const lines = [['SKY', ''], ['MARBLE', 'big'], ['RACE!', '']];
  const colors = ['#ffd23f', '#ff4f9a', '#7ce35b', '#4fc3ff', '#8a5cff', '#ffffff', '#ff9a1f'];
  let i = 0;
  for (const [word, cls] of lines) {
    const line = h('span', { class: 'line ' + cls });
    for (const ch of word) {
      line.append(h('span', { class: 'ch', text: ch, style: { '--i': i, '--c': colors[i % colors.length] } }));
      i++;
    }
    title.append(line);
  }
  const parade = $('marble-parade');
  const demo = [
    { color: '#ff4f5e', label: '' }, { color: '#ffd23f', label: '😀' }, { color: '#7ce35b', label: '' },
    { color: '#4fc3ff', label: '🚀' }, { color: '#8a5cff', label: '' }, { color: '#ff4f9a', label: '🦄' },
    { color: '#ff9a1f', label: '' },
  ];
  const n = demo.length;
  const vmin = Math.min(innerWidth, innerHeight);
  const pw = Math.min(innerWidth * 0.92, 620);
  const msz = Math.round(Math.max(30, Math.min(64, vmin * 0.07, pw / n - 8)));
  parade.style.setProperty('--msz', msz + 'px');
  demo.forEach((m, k) => {
    const x = (k + 0.5) / n;
    parade.append(h('span', { class: 'parade-shadow', style: { '--x': x, '--i': k } }));
    const holder = h('span', { class: 'parade-m', style: { '--x': x, '--i': k } });
    holder.append(marbleEl({ id: 1000 + k, name: '', team: null, ...m }, msz, { rot: k * 0.4 }));
    parade.append(holder);
  });
}

// ---------- setup ----------
/**
 * customs: saved custom courses (CustomDoc[], newest first). When there are some, a scrollable
 * "My tracks" row (thumbnail + name) follows "Where to play"; picking one sets cfg.theme = 'custom:<id>'.
 */
export function renderSetup(cfg, themes, onChange, customs = []) {
  const root = $('setup-rows');
  root.textContent = '';
  const clampTeams = (n, dir = 0) => validTeamCount(cfg, n, dir);
  cfg.teamCount = clampTeams(cfg.teamCount);
  const groups = [];   // { key, btns } option groups kept in sync with cfg
  const syncs = [];    // extra sync functions (stepper, count pane)
  const refresh = () => {
    for (const { key, btns } of groups) {
      for (const b of btns) {
        const on = b.dataset.val === String(cfg[key]);
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }
    for (const f of syncs) f();
  };
  const pick = (key, id) => {
    if (cfg[key] === id) return;
    uisfx.toggle(true);
    cfg[key] = id;
    // Months / US States split a fixed field, so teams default to seasons / regions (4)
    if (key === 'look' && FIXED_LOOKS[id]) cfg.teamCount = FIXED_LOOKS[id].def;
    else if (key === 'look') cfg.teamCount = validTeamCount(cfg, cfg.teamCount);
    refresh();
    onChange(cfg);
  };
  const optRow = (key, label, opts, { num = false, cls = '' } = {}) => {
    const btns = opts.map((o) => h('button', {
      class: 'opt' + (num ? ' num' : ''),
      'data-val': String(o.id),
      'aria-pressed': 'false',
      onclick: () => pick(key, o.id),
    }, num ? null : h('span', { class: 'opt-emoji' }, ic(OPT_ICON[o.id] || String(o.id))), h('span', { class: 'opt-label', text: o.label })));
    groups.push({ key, btns });
    return { btns, seg: h('div', { class: 'seg' + (cls ? ' ' + cls : '') }, btns), label: h('div', { class: 'row-label', text: label }) };
  };

  // 1. Solo / Teams
  const mode = optRow('mode', 'How to play', [{ id: 'solo', label: 'Solo' }, { id: 'teams', label: 'Teams' }], { cls: 'seg-mode' });
  root.append(h('div', { class: 'setup-row', 'data-row': 'mode' }, mode.label, mode.seg));

  // 2. "How many": the solo marble count and the team stepper share ONE fixed slot (stacked in a grid
  //    cell, crossfaded), so switching Solo/Teams never moves the rows below. Months / US States keep
  //    the count buttons in place but dimmed, with a short reason on top.
  const count = optRow('soloCount', 'How many marbles', SOLO_COUNTS.map((n) => ({ id: n, label: String(n) })), { num: true, cls: 'seg-count' });
  const note = h('div', { class: 'row-note', 'aria-live': 'polite', text: FIXED_LOOKS.months.count + ' marbles in Months' });
  const cnum = h('span', { class: 'step-num' });
  const cword = h('span', { class: 'step-word' });
  const cbig = h('div', { class: 'step-big' }, cnum, cword);
  const soloPane = h('div', { class: 'swap-pane pane-solo count-card' }, cbig, h('div', { class: 'count-opts' }, count.seg, note));
  let lastCount = null;
  const stepper = teamStepper(cfg, (n) => {
    n = clampTeams(n, Math.sign(n - cfg.teamCount));
    if (cfg.teamCount === n) return;
    uisfx.step(Math.sign(n - cfg.teamCount), n);
    cfg.teamCount = n;
    refresh();
    onChange(cfg);
  });
  const teamPane = h('div', { class: 'swap-pane pane-teams' }, stepper.el);
  const lblSolo = h('span', { class: 'swap-pane', text: 'How many marbles' });
  const lblTeams = h('span', { class: 'swap-pane', text: 'How many teams' });
  const countRow = h('div', { class: 'setup-row', 'data-row': 'count' },
    h('div', { class: 'row-label swap' }, lblSolo, lblTeams),
    h('div', { class: 'swap' }, soloPane, teamPane));
  root.append(countRow);
  syncs.push(() => {
    const teams = cfg.mode === 'teams';
    const fx = FIXED_LOOKS[cfg.look];
    const lookName = (LOOKS.find((l) => l.id === cfg.look) || {}).label || '';
    for (const [el, on] of [[soloPane, !teams], [lblSolo, !teams], [teamPane, teams], [lblTeams, teams]]) {
      el.classList.toggle('on', on);
      el.setAttribute('aria-hidden', on ? 'false' : 'true');
      el.inert = !on;
    }
    soloPane.classList.toggle('fixed', !!fx);
    for (const b of count.btns) b.disabled = !!fx;
    if (fx) note.textContent = fx.count + ' marbles in ' + lookName;   // kept (hidden) otherwise: same box
    const c = fx ? fx.count : cfg.soloCount;
    cnum.textContent = String(c);
    cword.textContent = cfg.look === 'months' ? 'months' : cfg.look === 'states' ? 'states' : 'marbles';
    if (lastCount != null && lastCount !== c && !teams) { cbig.classList.remove('bump'); void cbig.offsetWidth; cbig.classList.add('bump'); }
    lastCount = c;
    stepper.sync();
  });

  // 3. look, 4. where to play
  const look = optRow('look', 'Marble look', LOOKS, { cls: 'seg-look' });
  root.append(h('div', { class: 'setup-row', 'data-row': 'look' }, look.label, look.seg));
  const theme = optRow('theme', 'Where to play', Object.values(themes).map((t) => ({ id: t.id, label: t.name })), { cls: 'seg-theme' });
  root.append(h('div', { class: 'setup-row', 'data-row': 'theme' }, theme.label, theme.seg));

  // 5. My tracks: always there (same height), with a "make one" tile when there are none yet
  const tbtns = customs.map((d) => {
    const id = 'custom:' + d.id;
    const name = d.name || 'My track';
    return h('button', { class: 'opt track-opt', 'data-val': id, 'aria-label': name, 'aria-pressed': 'false', onclick: () => pick('theme', id) },
      trackThumb(d, themes), h('span', { class: 'track-name', text: name }));
  });
  groups.push({ key: 'theme', btns: tbtns });
  const strip = h('div', { class: 'seg seg-tracks' }, tbtns,
    h('button', { class: 'opt track-opt track-new', 'data-action': 'create', 'aria-label': 'Make a new track' },
      h('span', { class: 'track-thumb track-thumb-new' }, ic('create')),
      h('span', { class: 'track-name', text: customs.length ? 'Make another' : 'Make your own!' })));
  const tracksRow = h('div', { class: 'setup-row row-wide', 'data-row': 'tracks' }, h('div', { class: 'row-label', text: 'My tracks' }), strip);
  root.append(tracksRow);

  refresh();

  // Came from Create → "Race it!" (or a course was picked before): bring the picked course into view,
  // inside the strip and inside the scrolling panel. Scrolling only, nothing moves.
  const on = tbtns.find((b) => b.dataset.val === String(cfg.theme));
  if (on) {
    requestAnimationFrame(() => {
      strip.scrollLeft = Math.max(0, on.offsetLeft - strip.offsetLeft - 8);
      const panel = root.closest('.panel-scroll');
      setTimeout(() => {
        if (!panel) return;
        const pr = panel.getBoundingClientRect();
        const rr = tracksRow.getBoundingClientRect();
        if (rr.bottom > pr.bottom - 4) panel.scrollTo({ top: panel.scrollTop + rr.bottom - pr.bottom + 16, behavior: reduceMotion() ? 'auto' : 'smooth' });
      }, 420);
    });
  }
}

/** Thumbnail of a custom course: the editor's saved JPEG, else a tiny sketch of the top of the course. */
const THUMB_BG = { sky: '#bfe9ff', space: '#24145e', candy: '#ffe3f2', algodoo: '#d7dde3' };
function trackThumb(doc, themes) {
  if (doc && typeof doc.thumb === 'string' && doc.thumb.startsWith('data:image/')) {
    return h('img', { class: 'track-thumb', src: doc.thumb, alt: '', draggable: 'false', width: '64', height: '106', decoding: 'async' });
  }
  const W = 64, H = 106;
  const c = h('canvas', { class: 'track-thumb', 'aria-hidden': 'true', width: String(W), height: String(H) });
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = W * dpr; c.height = H * dpr;
  try {
    const th = (themes && doc && themes[doc.themeId]) || (themes && themes.sky) || {};
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.fillStyle = THUMB_BG[th.id] || THUMB_BG.sky;
    g.fillRect(0, 0, W, H);
    const k = W / 1000;
    g.scale(k, k);
    g.translate(0, -260);
    const ink = th.ink || '#1d2b53';
    g.fillStyle = th.wall || '#ffffff';
    g.fillRect(0, 0, 25, 3000); g.fillRect(975, 0, 25, 3000);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const p of (doc && Array.isArray(doc.pieces) ? doc.pieces : [])) {
      if (!p || !(p.y < 260 + H / k + 400)) continue;
      const x = Number(p.x) || 0, y = Number(p.y) || 0, rot = Number(p.rot) || 0;
      g.save(); g.translate(x, y);
      g.strokeStyle = ink; g.lineWidth = 22;
      if (p.type === 'block') {
        g.rotate(rot); g.fillStyle = th.wall || '#fff';
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.lineWidth = 14; g.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h);
      } else if (p.type === 'ramp' || p.type === 'spinner') {
        g.rotate(rot); g.beginPath(); g.moveTo(-p.len / 2, 0); g.lineTo(p.len / 2, 0);
        g.stroke(); g.strokeStyle = p.type === 'spinner' ? (th.spinner || '#ffc928') : (th.wall || '#fff'); g.lineWidth = 12; g.stroke();
      } else if (p.type === 'peg' || p.type === 'bumper') {
        g.beginPath(); g.arc(0, 0, Math.max(14, p.r || 14), 0, 7);
        g.fillStyle = p.type === 'bumper' ? (th.bumper || '#ff8a1f') : (th.peg || '#ffd23f'); g.fill(); g.lineWidth = 8; g.stroke();
      } else if (p.type === 'funnel') {
        g.beginPath(); g.moveTo(-p.w / 2, -p.depth / 2); g.lineTo(-p.gap / 2, p.depth / 2);
        g.moveTo(p.w / 2, -p.depth / 2); g.lineTo(p.gap / 2, p.depth / 2);
        g.stroke(); g.strokeStyle = th.wall || '#fff'; g.lineWidth = 12; g.stroke();
      } else if (p.type === 'hole') {
        g.fillStyle = th.pitDeep || '#0f1a4a'; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      g.restore();
    }
  } catch (err) { /* a blank tile is fine */ }
  return c;
}

const TEAM_DOT_COLORS = ['#ff4f5e', '#3d8bff', '#3ccf4e', '#ffd23f', '#a259ff', '#ff9a1f', '#ff6ec7', '#2ad4d4'];
/** Big −/+ stepper for the number of teams, with a live "4 teams × 10 marbles" label. */
function teamStepper(cfg, set) {
  const num = h('span', { class: 'step-num' });
  const word = h('span', { class: 'step-word' });
  const splitTxt = h('span', { class: 'step-split-txt' });
  const split = h('div', { class: 'step-split' }, splitTxt);
  const dots = h('div', { class: 'step-dots', 'aria-hidden': 'true' });
  const minus = h('button', { class: 'step-btn', 'aria-label': 'Fewer teams', onclick: () => set(cfg.teamCount - 1) }, h('span', { class: 'step-sign step-minus' }));
  const plus = h('button', { class: 'step-btn', 'aria-label': 'More teams', onclick: () => set(cfg.teamCount + 1) }, h('span', { class: 'step-sign step-plus' }));
  const mid = h('div', { class: 'step-mid', 'aria-live': 'polite' }, h('div', { class: 'step-big' }, num, word), split, dots);
  const el = h('div', { class: 'stepper' }, minus, mid, plus);
  let last = null;
  let lastKey = '';
  const sync = () => {
    const n = cfg.teamCount;
    // the number and the word sit in fixed-width boxes (css), so "4 seasons" → "6 teams" doesn't reflow
    num.textContent = String(n);
    word.textContent = n === 1 ? 'team' : 'teams';
    const months = cfg.look === 'months', states = cfg.look === 'states';
    const mt = months ? monthTeams(n) : states ? stateTeams(n) : null;
    if (months) word.textContent = n === 4 ? 'seasons' : 'teams';
    if (states) word.textContent = n === 4 ? 'regions' : 'teams';
    // at most 2 lines (css clamps it), in a box that always reserves 2 lines
    splitTxt.textContent = months
      ? (n === 4 ? 'Winter, Spring, Summer, Autumn' : n + ' teams × ' + teamSizeFor(cfg, n) + ' months')
      : states
        ? (n === 4 ? 'Northeast, Midwest, South, West' : n === 2 ? 'East vs West × 25 states' : n + ' teams × ' + teamSizeFor(cfg, n) + ' states')
        : n + ' teams × ' + teamSizeFor(cfg, n) + ' marbles';
    const [lo, hi] = teamCountRange(cfg);
    minus.disabled = n <= lo;
    plus.disabled = n >= hi;
    const key = n + ':' + cfg.look;
    if (key !== lastKey) {   // only rebuild (and pop) the dots when they actually change
      lastKey = key;
      dots.textContent = '';
      for (let i = 0; i < n; i++) dots.append(h('i', { style: { '--tc': mt ? mt[i].color : TEAM_DOT_COLORS[i % TEAM_DOT_COLORS.length], '--i': i } }));
    }
    if (last != null && last !== n) { mid.classList.remove('bump'); void mid.offsetWidth; mid.classList.add('bump'); }
    last = n;
  };
  sync();
  return { el, sync };
}

// ---------- get ready ----------
/**
 * ready = { cheer: id|null, players: [{ slot, name, team|null }], activeSlot }
 */
export function renderReady({ cfg, marbles, teams }, ready, onChange) {
  const body = $('ready-body');
  const hint = $('ready-hint');
  body.textContent = '';
  const panel = body.closest('.panel');
  panel.classList.toggle('solo', cfg.mode !== 'teams');
  panel.classList.toggle('teams', cfg.mode === 'teams');
  const title = $('ready-title');
  if (title) title.textContent = cfg.mode === 'teams' ? 'Pick your teams!' : 'Pick your marble!';
  if (cfg.mode !== 'teams') {
    hint.textContent = 'Tap a marble to cheer for it (or just press PLAY)';
    const chipSize = marbles.length > 30 ? 46 : 54;
    const chips = marbles.map((m) => {
      const chip = h('button', { class: 'chip', 'data-id': m.id, onclick: () => {
        ready.cheer = ready.cheer === m.id ? null : m.id;
        if (ready.cheer == null) uisfx.toggle(false); else uisfx.select();
        sync();
        onChange(ready);
      } }, marbleEl(m, chipSize, { pad: 4 }), h('span', {
        // one long word ("Massachusetts") gets a smaller size instead of breaking mid-word
        class: 'chip-name' + (Math.max(...String(m.name || '').split(/\s+/).map((w) => w.length)) > 10 ? ' long' : ''),
        text: m.name,
      }));
      return chip;
    });
    const sync = () => {
      for (const c of chips) {
        const on = Number(c.dataset.id) === ready.cheer;
        c.classList.toggle('on', on);
        c.classList.toggle('dim', ready.cheer != null && !on);
      }
    };
    body.append(h('div', { class: 'chip-grid' }, chips));
    sync();
    return;
  }

  // Teams: local head-to-head
  hint.textContent = 'Pick a player, then tap the team they cheer for!';
  const slots = ready.players;
  const playersRow = h('div', { class: 'players' });
  const nameInput = h('input', {
    class: 'name-input', type: 'text', maxlength: '12', autocomplete: 'off', autocorrect: 'off',
    autocapitalize: 'words', spellcheck: 'false', enterkeyhint: 'done',
  });
  const nameLabel = h('label', { text: 'Name:' });
  const nameRow = h('div', { class: 'name-row' }, nameLabel, nameInput);
  const nT = teams.length;
  const cards = h('div', { class: 'team-cards' + (nT >= 5 ? ' many' : nT === 4 ? ' four' : ''), 'data-n': String(nT) });
  panel.classList.toggle('wide', nT >= 4);

  const activeP = () => slots.find((p) => p.slot === ready.activeSlot) || slots[0];
  const displayName = (p) => (p.name && p.name.trim()) || 'Player ' + p.slot;

  nameInput.addEventListener('input', () => {
    activeP().name = nameInput.value.slice(0, 12);
    syncPlayers();
    syncCards();
    onChange(ready);
  });
  nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') nameInput.blur(); });

  // Everything is built ONCE and then updated in place: same elements, same sizes, so claiming,
  // switching players or typing a name never makes anything jump (and badges only pop when new).
  playersRow.style.setProperty('--np', String(slots.length));
  const playerEls = slots.map((p) => {
    const name = h('span', { class: 'pname' });
    const tag = h('span', { class: 'ptag', 'aria-hidden': 'true' });
    const btn = h('button', {
      class: 'player-btn',
      style: { '--pc': PLAYER_COLORS[(p.slot - 1) % 3] },
      onclick: () => {
        ready.activeSlot = p.slot;
        syncPlayers();
        syncInput();
        onChange(ready);
      },
    }, h('span', { class: 'pdot', text: String(p.slot) }), name, tag);
    playersRow.append(btn);
    return { p, btn, name, tag };
  });
  function syncPlayers() {
    for (const { p, btn, name, tag } of playerEls) {
      const t = p.team != null ? teams[p.team] : null;
      btn.classList.toggle('on', p.slot === ready.activeSlot);
      btn.setAttribute('aria-pressed', p.slot === ready.activeSlot ? 'true' : 'false');
      name.textContent = displayName(p);
      tag.classList.toggle('set', !!t);
      tag.style.setProperty('--tc', t ? t.color : 'transparent');
    }
  }
  function syncInput() {
    const p = activeP();
    nameInput.value = p.name || '';
    nameInput.placeholder = 'Player ' + p.slot;
    nameLabel.textContent = 'Player ' + p.slot + ' name:';
  }
  const unit = cfg.look === 'months' ? ' months' : cfg.look === 'states' ? ' states' : ' marbles';
  const cardEls = teams.map((t, idx) => {
    const all = marbles.filter((m) => m.team === idx);
    const teamMarbles = all.slice(0, nT >= 5 ? 3 : nT === 4 ? 4 : 5);
    const msz = nT >= 5 ? 34 : 42;
    const badgeName = h('span', { class: 'badge-name' });
    const badge = h('span', { class: 'badge', 'aria-hidden': 'true' }, ic('crown', 'crown'), badgeName);
    const card = h('button', {
      class: 'team-card',
      style: { '--tc': t.color },
      onclick: () => {
        const me = activeP();
        const owner = slots.find((p) => p.team === idx);
        if (me.team === idx) { me.team = null; uisfx.toggle(false); }
        else {
          if (owner) owner.team = null;
          me.team = idx;
          uisfx.claim();
          // hop to the next player without a team
          const nextFree = slots.find((p) => p.team == null);
          if (nextFree) ready.activeSlot = nextFree.slot;
        }
        syncPlayers();
        syncInput();
        syncCards();
        onChange(ready);
      },
    },
    badge,
    t.label ? h('span', { class: 'team-label', text: t.label }) : null,
    h('span', { class: 'team-name', text: t.name }),
    h('span', { class: 'team-marbles' }, teamMarbles.map((m) => marbleEl(m, msz, { pad: 3 }))),
    h('span', { class: 'team-sub', text: all.length + unit }),
    h('span', { class: 'free-tag', text: 'Tap to claim' }));
    cards.append(card);
    return { card, badge, badgeName, owner: null };
  });
  function syncCards() {
    cardEls.forEach((c, idx) => {
      const owner = slots.find((p) => p.team === idx) || null;
      c.card.classList.toggle('claimed', !!owner);
      c.card.setAttribute('aria-label', teams[idx].name + (owner ? ', claimed by ' + displayName(owner) : ', tap to claim'));
      if (owner) {
        c.badgeName.textContent = displayName(owner);
        c.badge.style.setProperty('--pc', PLAYER_COLORS[(owner.slot - 1) % 3]);
      }
      if (owner && owner !== c.owner) {   // pop the badge in only when the owner changes
        c.badge.classList.remove('pop'); void c.badge.offsetWidth; c.badge.classList.add('pop');
      }
      c.owner = owner;
    });
  }
  syncPlayers();
  syncInput();
  syncCards();
  body.append(playersRow, nameRow, cards);
}

// ---------- HUD ----------
export const hud = {
  _left: 0,
  _teamLeft: [],
  _teamEls: [],
  _cheer: null,
  setup({ round, aliveCount, isFinal, teams, counts, players, cheer }) {
    $('hud-round').textContent = isFinal ? 'FINAL!' : 'ROUND ' + round;
    this._left = aliveCount;
    this._setLeft(false);
    const wrap = $('hud-teams');
    wrap.textContent = '';
    this._teamLeft = (counts || []).slice();
    this._teamEls = [];
    (teams || []).forEach((t, i) => {
      const p = (players || []).find((pl) => pl.team === i);
      const num = h('span', { class: 'tnum', text: String(this._teamLeft[i] || 0) });
      const pill = h('div', { class: 'pill team-pill' + (this._teamLeft[i] ? '' : ' out'), style: { '--tc': t.color } },
        h('span', { class: 'tdot', text: t.label || '' }), num,
        p ? h('span', { class: 'tplayer', text: p.name, title: p.name }) : null);
      this._teamEls.push({ pill, num });
      wrap.append(pill);
    });
    this._cheer = cheer || null;
    const ch = $('hud-cheer');
    if (cheer) {
      ch.hidden = false;
      this._setCheer(cheer.name + ' is racing!', '', 'star');
    } else {
      ch.hidden = true;
    }
  },
  _setLeft(bump) {
    const el = $('hud-left');
    el.textContent = '';
    el.append(ic('circles-three'), h('span', { class: 'tnum', text: this._left + ' left' }));
    if (bump) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  },
  _setCheer(text, mood, iconName) {
    const ch = $('hud-cheer');
    ch.textContent = '';
    if (this._cheer) ch.append(marbleEl(this._cheer, 30, { pad: 2 }));
    if (iconName) ch.append(ic(iconName));
    ch.append(h('span', { text }));
    ch.className = 'pill pill-cheer' + (mood ? ' ' + mood : '');
    ch.classList.remove('bump'); void ch.offsetWidth; ch.classList.add('bump');
  },
  fall(info) {
    this._left = Math.max(0, this._left - 1);
    this._setLeft(true);
    uisfx.blip(Math.min(9, Math.round(this._left / 4)));   // counter blip, lower as fewer are left (rate-limited)
    if (info && info.team != null && this._teamEls[info.team]) {
      const i = info.team;
      this._teamLeft[i] = Math.max(0, this._teamLeft[i] - 1);
      const { pill, num } = this._teamEls[i];
      num.textContent = String(this._teamLeft[i]);
      pill.classList.toggle('out', this._teamLeft[i] === 0);
      pill.classList.remove('bump'); void pill.offsetWidth; pill.classList.add('bump');
    }
    if (this._cheer && info && info.id === this._cheer.id) this._setCheer(info.name + ' fell in a pit!', 'bad', 'skull');
  },
  finish(info, place) {
    if (this._cheer && info && info.id === this._cheer.id) {
      this._setCheer(info.name + ' finished ' + ordinal(place) + '!', place <= 3 ? 'good' : '', place <= 3 ? 'medal' : 'flag-checkered');
    }
  },
  eliminated(infos) {
    if (!this._cheer) return;
    if (infos.some((m) => m.id === this._cheer.id)) this._setCheer(this._cheer.name + ' is OUT!', 'bad', 'skull');
    else this._setCheer(this._cheer.name + ' is safe!', 'good', 'check-fat');
  },
  setFast(on) {
    document.querySelectorAll('[data-action="fast"]').forEach((b) => {
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  },
};

// ---------- corner controls (music / sfx always, pause / 2x during a race) ----------
/** Updates the always-visible corner layer. Any field left out keeps its value. */
export function setCorner({ music, sfx: sfxOn, race, fast, paused } = {}) {
  const root = $('hud-corner');
  if (!root) return;
  const set = (act, on, onIcon, offIcon, label) => {
    const b = root.querySelector('[data-action="' + act + '"]');
    if (!b) return;
    b.classList.toggle('off', !on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    setIcon(b.querySelector('.ic'), on ? onIcon : offIcon);
    b.setAttribute('aria-label', label + (on ? ' (on)' : ' (off)'));
  };
  if (music != null) set('music', music, 'music', 'music-off', 'Music');
  if (sfxOn != null) set('sfx', sfxOn, 'sfx', 'sfx-off', 'Sound effects');
  if (race != null) {
    root.classList.toggle('in-race', !!race.pause || !!race.fast);
    root.querySelector('[data-action="pause"]').hidden = !race.pause;
    root.querySelector('[data-action="fast"]').hidden = !race.fast;
  }
  if (fast != null) hud.setFast(fast);
  if (paused != null) {
    const b = root.querySelector('[data-action="pause"]');
    setIcon(b.querySelector('.ic'), paused ? 'play' : 'pause');
    b.classList.toggle('on', !!paused);
  }
  measureCorner();
}
/** Publishes the corner's size as --corner-w / --corner-h on :root so screens can keep clear of it. */
export function measureCorner() {
  const root = $('hud-corner');
  if (!root) return;
  const r = root.getBoundingClientRect();
  const st = document.documentElement.style;
  st.setProperty('--corner-w', Math.ceil(r.width) + 'px');
  st.setProperty('--corner-h', Math.ceil(r.height) + 'px');
}

// ---------- popups (outside #app, above #fx) ----------
function openModal(id, onAction) {
  const modal = $(id);
  modal.hidden = false;
  return new Promise((resolve) => {
    const onClick = (e) => {
      const a = e.target.closest('[data-action]');
      const act = a ? a.dataset.action : e.target === modal ? 'backdrop' : null;
      if (!act) return;
      const res = onAction(act);
      if (res === undefined) return;
      modal.removeEventListener('click', onClick);
      modal.hidden = true;
      resolve(res);
    };
    modal.addEventListener('click', onClick);
  });
}
export function isModalOpen() {
  return [...document.querySelectorAll('body > .modal')].some((m) => !m.hidden);
}

/** Pause overlay. Resolves 'resume' | 'restart' | 'exit'. */
let pauseClose = null;
export function showPause({ canRestart = true, canExit = true } = {}) {
  const modal = $('modal-pause');
  modal.querySelector('[data-action="restart"]').hidden = !canRestart;
  modal.querySelector('[data-action="quit"]').hidden = !canExit;
  let forced = null;
  const p = openModal('modal-pause', (act) => {
    if (act === 'resume' || act === 'backdrop') return 'resume';
    if (act === 'restart') return 'restart';
    if (act === 'quit') return 'exit';
    return undefined;
  });
  pauseClose = (val) => { forced = val; modal.dispatchEvent(new MouseEvent('click')); };
  // the synthetic click above has target === modal ('backdrop'); `forced` wins over it
  return p.then((v) => { pauseClose = null; return forced || v; });
}
/** Closes the pause overlay from code (e.g. resume() called by another module). */
export function closePause(val = 'resume') {
  if (pauseClose) pauseClose(val);
}
export function isPauseOpen() { return !$('modal-pause').hidden; }

/**
 * Settings panel. s = { music, sfx, musicVol, sfxVol }, on = { music(b), sfx(b), musicVol(v), sfxVol(v) }.
 * Returns a refresh(s) function while open; the promise of close is on .closed.
 */
export function openSettings(s, on) {
  const rows = $('settings-rows');
  rows.textContent = '';
  const mk = (key, onIcon, offIcon, label, volKey) => {
    const tog = h('button', { class: 'btn-icon corner-btn snd set-tog', 'aria-label': label + ' on/off', onclick: () => on[key](!s[key]) }, h('span', { class: 'ic' }));
    const slider = h('input', { class: 'vol', type: 'range', min: '0', max: '100', step: '1', 'aria-label': label + ' volume' });
    slider.addEventListener('input', () => {
      s[volKey] = Number(slider.value) / 100;
      paint();
      on[volKey](s[volKey]);
    });
    const pct = h('span', { class: 'vol-pct' });
    const paint = () => {
      tog.classList.toggle('off', !s[key]);
      tog.setAttribute('aria-pressed', s[key] ? 'true' : 'false');
      setIcon(tog.firstElementChild, s[key] ? onIcon : offIcon);
      slider.value = String(Math.round((s[volKey] ?? 0.8) * 100));
      slider.style.setProperty('--v', slider.value + '%');
      pct.textContent = slider.value + '%';
      row.classList.toggle('muted', !s[key]);
    };
    const row = h('div', { class: 'set-row' }, tog, h('div', { class: 'set-mid' }, h('div', { class: 'set-label' }, h('span', { text: label }), pct), slider));
    rows.append(row);
    return paint;
  };
  const painters = [mk('music', 'music', 'music-off', 'Music', 'musicVol'), mk('sfx', 'sfx', 'sfx-off', 'Sounds', 'sfxVol')];
  const refresh = (next) => { if (next) Object.assign(s, next); painters.forEach((f) => f()); };
  refresh();
  const closed = openModal('modal-settings', (act) => (act === 'close' || act === 'backdrop' ? true : undefined));
  return { refresh, closed };
}

// ---------- GET READY button over the lined-up race ----------
export function showGetReady(sub) {
  const el = $('getready');
  $('getready-sub').textContent = sub || 'Tap when everyone is ready!';
  el.hidden = false;
  el.classList.remove('go');
  void el.offsetWidth;
  el.classList.add('in');
}
export function hideGetReady() {
  const el = $('getready');
  el.classList.remove('in');
  el.hidden = true;
}

/** Hides every screen of ours (the tournament draws its own screens in #app). */
export function hideScreens() {
  if (!current) return;
  current.classList.remove('active', 'back-in', 'zoom');
  current.classList.add('leaving');
  const old = current;
  setTimeout(() => { if (!old.classList.contains('active')) old.classList.remove('leaving'); }, 520);
  current = null;
}

let toastT = 0;
export function toast(text, ms = 2200, iconName = null) {
  const el = $('toast');
  el.textContent = '';
  if (iconName) el.append(ic(iconName));
  el.append(h('span', { text }));
  el.hidden = false;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => { el.hidden = true; }, ms);
}

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// ---------- exit confirm ----------
export function confirmExit() {
  return openModal('modal-exit', (act) => (act === 'leave' ? true : act === 'stay' || act === 'backdrop' ? false : undefined));
}

// ---------- round result ----------
/**
 * data = { round, eliminated: MarbleInfo[], alive: MarbleInfo[], isTeams, teams, counts, players, cheer: MarbleInfo|null }
 */
export function renderRound(data) {
  const root = $('round-body');
  root.textContent = '';
  const { round, eliminated, alive, isTeams, teams, counts, players, cheer } = data;
  root.append(h('h2', { class: 'screen-title outlined', text: 'Round ' + round + ' done!' }));

  root.append(h('div', { class: 'sec-label', text: eliminated.length === 1 ? 'Knocked out' : eliminated.length + ' knocked out' }));
  const outSize = eliminated.length > 10 ? 40 : eliminated.length > 5 ? 50 : 64;
  root.append(h('div', { class: 'out-row' }, eliminated.map((m, i) => h('div', {
    class: 'out-chip' + (cheer && m.id === cheer.id ? ' mine' : ''), style: { '--i': i },
  }, marbleEl(m, outSize, { pad: 3 }), h('span', { class: 'chip-name', text: m.name })))));

  if (cheer) {
    const out = eliminated.some((m) => m.id === cheer.id);
    const stillIn = alive.some((m) => m.id === cheer.id);
    const text = out ? cheer.name + ' is out!' : stillIn ? cheer.name + ' is still in!' : '';
    if (text) root.append(h('div', { class: 'cheer-line' + (out ? ' bad' : '') }, ic(out ? 'skull' : 'star'), h('span', { text })));
  }

  if (isTeams) {
    root.append(h('div', { class: 'sec-label', text: 'Standings' }));
    const max = Math.max(1, ...counts);
    const order = teams.map((t, i) => i).sort((a, b) => counts[b] - counts[a]);
    const list = h('div', { class: 'standings' });
    order.forEach((i, rank) => {
      const t = teams[i];
      const p = players.find((pl) => pl.team === i);
      const bar = h('i');
      list.append(h('div', {
        class: 'stand-row' + (rank === 0 && counts[i] > 0 ? ' leader' : '') + (counts[i] === 0 ? ' dead' : ''),
        style: { '--tc': t.color },
      }, h('span', { class: 'tdot', text: t.label || '' }),
      h('div', { class: 'stand-mid' },
        h('div', { class: 'stand-name' }, h('span', { text: t.name }), p ? h('span', { class: 'tplayer', text: p.name }) : null),
        h('div', { class: 'stand-bar' }, bar)),
      h('span', { class: 'stand-count', text: String(counts[i]) })));
      requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = (counts[i] / max) * 100 + '%'; }));
    });
    root.append(list);
    root.append(h('div', { class: 'big-left outlined', text: alive.length + ' marbles left' }));
    // standings blips as the bars fill in (leader highest)
    uisfx.series((k) => uisfx.blip(order.length - k + 1), order.length, 95, 260);
  } else {
    root.append(h('div', { class: 'big-left outlined', text: alive.length + (alive.length === 1 ? ' marble left' : ' marbles left') }));
    setTimeout(() => uisfx.blip(4), 260);
    const sz = alive.length > 24 ? 30 : 38;
    root.append(h('div', { class: 'alive-grid' }, alive.map((m) => {
      const el = marbleEl(m, sz, { pad: 2 });
      if (cheer && m.id === cheer.id) el.classList.add('cheer');
      return el;
    })));
  }
  if (alive.length === 2) root.append(h('div', { class: 'final-tag' }, ic('fire'), h('span', { text: 'FINAL RACE NEXT!' }), ic('fire')));
}

/** Starts the auto-continue bar; returns a cancel function. */
export function startAutoBar(ms, onDone) {
  const fill = $('auto-fill');
  fill.classList.remove('run');
  fill.style.setProperty('--dur', ms + 'ms');
  void fill.offsetWidth;
  fill.classList.add('run');
  const t = setTimeout(onDone, ms);
  return () => { clearTimeout(t); fill.classList.remove('run'); };
}

// ---------- winner ----------
/** data = { marble, team: TeamInfo|null, player: Player|null, cheered: bool } */
export function renderWinner({ marble, team, player, cheered }) {
  const root = $('winner-body');
  root.textContent = '';
  const big = Math.round(Math.min(290, Math.max(130, Math.min(innerWidth, innerHeight) * (innerHeight < 560 ? 0.26 : 0.3))));
  const m = marbleEl(marble, big, { pad: Math.round(big * 0.25) });
  m.classList.add('winner-marble');
  m.style.setProperty('--sz', big + 'px');
  root.append(
    h('div', { class: 'trophy' }, ic('trophy')),
    h('div', { class: 'winner-label outlined', text: 'WINNER!' }),
    m,
    h('div', { class: 'winner-name outlined', text: marble.month != null || marble.state ? marble.name.toUpperCase() + ' WINS!' : marble.name }),
  );
  if (team) {
    root.append(h('div', { class: 'winner-team', style: { '--tc': team.color } },
      team.label ? h('span', { text: team.label }) : null, h('span', { text: team.name })));
  }
  if (player) root.append(h('div', { class: 'winner-cheer', text: player.name.toUpperCase() + "'S TEAM WINS!" }));
  else if (cheered) root.append(h('div', { class: 'winner-cheer', text: 'YOUR MARBLE WON!' }));
  positionRays();
}

/** Centers the spotlight rays on the winning marble (layout offsets, so screen transforms don't matter). */
export function positionRays() {
  const rays = document.querySelector('#screen-winner .rays');
  const m = document.querySelector('#winner-body .winner-marble');
  const wrap = $('winner-body');
  if (!rays || !m || !wrap) return;
  const x = wrap.offsetLeft + m.offsetLeft + m.offsetWidth / 2;
  const y = wrap.offsetTop + m.offsetTop + m.offsetHeight / 2;
  rays.style.left = x + 'px';
  rays.style.top = y + 'px';
}

export { reduceMotion };
