// Marble identities: names, colors, labels (owner: C). Pure, deterministic, no DOM.
import { marbleCountFor, TEAM_MIN, TEAM_MAX, validTeamCount } from './config.js';
import { MONTHS, monthTeams } from './months.js';
import { STATES, stateTeams } from './states.js';

// Countries come from E's flags.js (so `flag` codes match paintFlag). Guarded: if flags.js is
// missing or fails to load, the fallback list below is used and nothing else breaks.
let FLAG_MOD = null;
try { FLAG_MOD = await import('./flags.js'); } catch (e) { FLAG_MOD = null; }

// 40 vivid colors, ordered so any first-N slice stays as distinguishable as possible.
const COLORS = [
  ['Red', '#ff3b3b'], ['Blue', '#2f7bff'], ['Yellow', '#ffd23f'], ['Green', '#2fd05a'],
  ['Purple', '#8a5cff'], ['Orange', '#ff8a1f'], ['Pink', '#ff4f9a'], ['Cyan', '#1fd6f0'],
  ['Lime', '#a6eb2e'], ['Brown', '#a0582d'], ['Navy', '#22338f'], ['Teal', '#0f9d8a'],
  ['Magenta', '#d63cf0'], ['Shadow', '#2d3047'], ['Snow', '#f4f7fb'], ['Coral', '#ff7f6b'],
  ['Mint', '#7cf5c4'], ['Lavender', '#c4a8ff'], ['Maroon', '#8b1e3f'], ['Gold', '#d4a017'],
  ['Sky', '#8fd3ff'], ['Olive', '#7d8f22'], ['Peach', '#ffb98f'], ['Indigo', '#4b3cc9'],
  ['Rose', '#ffa3cf'], ['Forest', '#1d6b35'], ['Tangerine', '#ff6200'], ['Grape', '#6a1b9a'],
  ['Silver', '#b4bec9'], ['Lemon', '#fff27a'], ['Turquoise', '#19e3b1'], ['Crimson', '#c1121f'],
  ['Cobalt', '#0b4fc4'], ['Bubblegum', '#ff7ae6'], ['Chocolate', '#5d3a1a'], ['Salmon', '#f98d78'],
  ['Jade', '#00a86b'], ['Plum', '#93488a'], ['Sand', '#e2c290'], ['Slate', '#5c6f84'],
];

// Fun, kid-friendly emojis with a matching marble color.
const EMOJIS = [
  ['Rocket', '🚀', '#ff3b3b'], ['Dino', '🦖', '#2fd05a'], ['Unicorn', '🦄', '#ff7ae6'], ['Shark', '🦈', '#2f7bff'],
  ['Pizza', '🍕', '#ffd23f'], ['Fox', '🦊', '#ff8a1f'], ['Octopus', '🐙', '#8a5cff'], ['Froggy', '🐸', '#a6eb2e'],
  ['Panda', '🐼', '#f4f7fb'], ['Ghost', '👻', '#2d3047'], ['Penguin', '🐧', '#1fd6f0'], ['Donut', '🍩', '#ff4f9a'],
  ['Tiger', '🐯', '#d4a017'], ['Alien', '👽', '#0f9d8a'], ['Robot', '🤖', '#b4bec9'], ['Bee', '🐝', '#fff27a'],
  ['Whale', '🐳', '#22338f'], ['Monkey', '🐵', '#a0582d'], ['Strawberry', '🍓', '#c1121f'], ['Butterfly', '🦋', '#c4a8ff'],
  ['Lion', '🦁', '#ffb98f'], ['Turtle', '🐢', '#1d6b35'], ['Ice Cream', '🍦', '#ffa3cf'], ['Owl', '🦉', '#7d8f22'],
  ['Dragon', '🐲', '#19e3b1'], ['Watermelon', '🍉', '#ff7f6b'], ['Bunny', '🐰', '#8fd3ff'], ['Taco', '🌮', '#e2c290'],
  ['Koala', '🐨', '#5c6f84'], ['Ladybug', '🐞', '#8b1e3f'], ['Star', '⭐', '#4b3cc9'], ['Rainbow', '🌈', '#7cf5c4'],
  ['Burger', '🍔', '#ff6200'], ['Kitty', '🐱', '#f98d78'], ['Puppy', '🐶', '#5d3a1a'], ['Fire', '🔥', '#6a1b9a'],
  ['Zap', '⚡', '#0b4fc4'], ['Cookie', '🍪', '#93488a'], ['Soccer', '⚽', '#00a86b'], ['Piggy', '🐷', '#d63cf0'],
  ['Pumpkin', '🎃', '#ff8a1f'], ['Banana', '🍌', '#ffd23f'], ['Clover', '🍀', '#2fd05a'], ['Hoops', '🏀', '#ff6200'],
];

// Fallback countries (only used when flags.js is unavailable). Same shape as flags.js COUNTRIES.
const FALLBACK_COUNTRIES = [
  ['JP', 'Japan', '#e60026'], ['PH', 'Philippines', '#0038a8'], ['BR', 'Brazil', '#009c3b'], ['US', 'USA', '#b22234'],
  ['CN', 'China', '#de2910'], ['SE', 'Sweden', '#006aa7'], ['DE', 'Germany', '#dd0000'], ['FR', 'France', '#0055a4'],
  ['IT', 'Italy', '#009246'], ['GB', 'United Kingdom', '#012169'], ['KR', 'South Korea', '#cd2e3a'], ['IN', 'India', '#ff9933'],
  ['CA', 'Canada', '#d52b1e'], ['MX', 'Mexico', '#006847'], ['AR', 'Argentina', '#74acdf'], ['ES', 'Spain', '#f1bf00'],
  ['PT', 'Portugal', '#da291c'], ['NL', 'Netherlands', '#ff7f00'], ['BE', 'Belgium', '#fdda24'], ['CH', 'Switzerland', '#da291c'],
  ['AT', 'Austria', '#ed2939'], ['PL', 'Poland', '#dc143c'], ['UA', 'Ukraine', '#0057b7'], ['NO', 'Norway', '#ba0c2f'],
  ['DK', 'Denmark', '#c8102e'], ['FI', 'Finland', '#002f6c'], ['IE', 'Ireland', '#169b62'], ['GR', 'Greece', '#0d5eaf'],
  ['TR', 'Türkiye', '#e30a17'], ['EG', 'Egypt', '#ce1126'], ['ZA', 'South Africa', '#007749'], ['NG', 'Nigeria', '#008751'],
  ['KE', 'Kenya', '#006600'], ['AU', 'Australia', '#00247d'], ['NZ', 'New Zealand', '#1a3a8f'], ['ID', 'Indonesia', '#ce1126'],
  ['TH', 'Thailand', '#2d2a8a'], ['VN', 'Vietnam', '#da251d'], ['SG', 'Singapore', '#ef3340'], ['CL', 'Chile', '#d52b1e'],
  ['CO', 'Colombia', '#fcd116'], ['PE', 'Peru', '#d91023'], ['JM', 'Jamaica', '#009b3a'], ['MA', 'Morocco', '#c1272d'],
].map(([code, name, trail]) => ({ code, name, trail }));

const COUNTRIES = (FLAG_MOD && Array.isArray(FLAG_MOD.COUNTRIES) && FLAG_MOD.COUNTRIES.length >= 8)
  ? FLAG_MOD.COUNTRIES : FALLBACK_COUNTRIES;
const countryOf = (code) => COUNTRIES.find((c) => c.code === code) || FALLBACK_COUNTRIES.find((c) => c.code === code) || null;

/** 'JP' -> 🇯🇵 (regional indicator pair). */
function flagEmoji(code) {
  const c = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return '🏳️';
  return String.fromCodePoint(0x1f1e6 + c.charCodeAt(0) - 65, 0x1f1e6 + c.charCodeAt(1) - 65);
}

// Teams (up to TEAM_MAX = 8): one strong, clearly different color each, plus a team emoji (emoji look)
// and a team country (flag look). Same order as ui.js's team dots: red, blue, green, yellow, purple,
// orange, pink, cyan.
const TEAMS = [
  { color: '#ff3b3b', short: 'Red', fun: 'Red Rockets', emoji: '🚀', flag: 'JP' },
  { color: '#2f7bff', short: 'Blue', fun: 'Blue Sharks', emoji: '🦈', flag: 'PH' },
  { color: '#2fd05a', short: 'Green', fun: 'Green Dinos', emoji: '🦖', flag: 'BR' },
  { color: '#ffd23f', short: 'Yellow', fun: 'Yellow Bees', emoji: '🐝', flag: 'ES' },
  { color: '#8a5cff', short: 'Purple', fun: 'Purple Octopus', emoji: '🐙', flag: 'TH' },
  { color: '#ff8a1f', short: 'Orange', fun: 'Orange Foxes', emoji: '🦊', flag: 'NL' },
  { color: '#ff4f9a', short: 'Pink', fun: 'Pink Unicorns', emoji: '🦄', flag: 'KR' },
  { color: '#1fd6f0', short: 'Cyan', fun: 'Cyan Penguins', emoji: '🐧', flag: 'AR' },
];

function teamCountOf(cfg) {
  const n = Math.round(Number(cfg && cfg.teamCount) || TEAM_MIN);
  return Math.max(TEAM_MIN, Math.min(TEAM_MAX, TEAMS.length, n));
}

/** TeamInfo[] for the config ([] in solo). Extra fields in the flags look: flag (code), trail. */
export function teamInfo(cfg) {
  if (!cfg || cfg.mode !== 'teams') return [];
  const look = cfg.look || 'colors';
  if (look === 'states') {
    // regions (4), East/West (2) or color teams (5, 10); the team disc shows its first state
    return stateTeams(validTeamCount(cfg, cfg.teamCount)).map((t, index) => ({
      index, name: t.name, color: t.color, label: '', flag: STATES[t.states[0]].code, trail: t.color,
    }));
  }
  if (look === 'months') {
    // seasons (4) or even splits of the year; the team disc shows its first month
    return monthTeams(validTeamCount(cfg, cfg.teamCount)).map((t, index) => ({
      index, name: t.name, color: t.color, label: '', flag: MONTHS[t.months[0]].code, trail: t.color,
    }));
  }
  return TEAMS.slice(0, teamCountOf(cfg)).map((t, index) => {
    const info = { index, name: t.fun, color: t.color, label: look === 'emojis' ? t.emoji : '' };
    if (look === 'flags') {
      const c = countryOf(t.flag);
      info.name = `Team ${c ? c.name : t.short}`;
      info.label = flagEmoji(t.flag);
      info.flag = t.flag;
      info.trail = t.color; // trails in the team color, so teams stay easy to tell apart
    }
    return info;
  });
}

/** MarbleInfo[] of length marbleCountFor(cfg). Deterministic for a given config. */
export function makeMarbles(cfg) {
  const n = marbleCountFor(cfg);
  const look = cfg.look || 'colors';
  const out = [];
  if (look === 'states') {
    // 50 marbles, one per state, each wearing its real flag (painted through the flag pipeline).
    // Teams: every marble keeps its state flag; the trail shows the team color.
    const teams = cfg.mode === 'teams' ? stateTeams(validTeamCount(cfg, cfg.teamCount)) : null;
    const teamOf = new Map();
    if (teams) teams.forEach((t, ti) => t.states.forEach((si) => teamOf.set(si, ti)));
    const spawnOrder = teams ? interleave(teams.map((t) => t.states)) : STATES.map((_, i) => i);
    for (let id = 0; id < n; id++) {
      const si = spawnOrder[id % spawnOrder.length];
      const st = STATES[si];
      const team = teams ? teamOf.get(si) : null;
      out.push({
        id, name: st.name, color: st.trail, label: '', team,
        flag: st.code, trail: teams ? teams[team].color : st.trail, state: st.abbr,
      });
    }
    return out;
  }
  if (look === 'months') {
    // 12 marbles, one per month, each with its own design (painted through the flag pipeline).
    // Teams: every marble keeps its month design; the trail shows the team color.
    const teams = cfg.mode === 'teams' ? monthTeams(validTeamCount(cfg, cfg.teamCount)) : null;
    const teamOf = new Map();
    if (teams) teams.forEach((t, ti) => t.months.forEach((mi) => teamOf.set(mi, ti)));
    const order = teams ? teams.flatMap((t) => t.months) : MONTHS.map((_, i) => i);
    // interleave teams in the spawn (like other looks) so they start mixed
    const spawnOrder = teams ? interleave(teams.map((t) => t.months)) : order;
    for (let id = 0; id < n; id++) {
      const mi = spawnOrder[id % spawnOrder.length];
      const mo = MONTHS[mi];
      const team = teams ? teamOf.get(mi) : null;
      out.push({
        id, name: mo.name, color: mo.color, label: '', team,
        flag: mo.code, trail: teams ? teams[team].color : mo.trail, month: mi,
      });
    }
    return out;
  }
  if (cfg.mode === 'teams') {
    const k = teamCountOf(cfg);
    const teams = teamInfo(cfg);
    for (let id = 0; id < n; id++) {
      const team = id % k; // interleaved so teams start mixed in the spawn
      const num = Math.floor(id / k) + 1;
      const T = teams[team];
      const base = look === 'flags' ? T.name.replace(/^Team /, '') : TEAMS[team].short;
      const m = { id, name: `${base} ${num}`, color: T.color, label: T.label, team };
      if (look === 'flags') { m.flag = T.flag; m.trail = T.trail; }
      out.push(m);
    }
    return out;
  }
  for (let id = 0; id < n; id++) {
    if (look === 'emojis') {
      const [name, label, color] = EMOJIS[id % EMOJIS.length];
      out.push({ id, name: id < EMOJIS.length ? name : `${name} ${Math.floor(id / EMOJIS.length) + 1}`, color, label, team: null });
    } else if (look === 'flags') {
      const c = COUNTRIES[id % COUNTRIES.length];
      const name = id < COUNTRIES.length ? c.name : `${c.name} ${Math.floor(id / COUNTRIES.length) + 1}`;
      out.push({ id, name, color: c.trail, label: flagEmoji(c.code), team: null, flag: c.code, trail: c.trail });
    } else {
      const [name, color] = COLORS[id % COLORS.length];
      out.push({ id, name: id < COLORS.length ? name : `${name} ${Math.floor(id / COLORS.length) + 1}`, color, label: '', team: null });
    }
  }
  return out;
}

function interleave(lists) {
  const out = [];
  const max = Math.max(...lists.map((l) => l.length));
  for (let i = 0; i < max; i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}
