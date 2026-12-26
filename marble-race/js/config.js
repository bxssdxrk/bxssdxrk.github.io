// Shared settings and rules. Owned by the integrator; every module may import it.

export const DEFAULT_CONFIG = Object.freeze({
  mode: 'solo',        // 'solo' | 'teams'
  teamCount: 2,        // 2 | 3 (teams only)
  soloCount: 20,       // 6..40 (solo only)
  look: 'flags',       // 'colors' | 'emojis' | 'flags' | 'months' | 'states'  (Countries is the default)
  theme: 'sky',        // 'sky' | 'space' | 'candy'
});

export const SOLO_COUNTS = [6, 10, 15, 20, 30, 40];

export const LOOKS = [
  { id: 'colors', label: 'Colors', emoji: '🎨' },
  { id: 'emojis', label: 'Emojis', emoji: '😀' },
  { id: 'flags', label: 'Countries', emoji: '🌍' },
  { id: 'months', label: 'Months', emoji: '📅' },
  { id: 'states', label: 'US States', emoji: '🇺🇸' },
];

// Months look: always 12 marbles (one per month). Teams split the 12 evenly, so only these counts.
export const MONTH_COUNT = 12;
export const MONTH_TEAM_COUNTS = [2, 3, 4, 6];
export const MONTH_TEAM_DEFAULT = 4;   // the 4 seasons

// US States look: always 50 marbles (one per state, real flags). Teams: 2 (East/West), 4 (census
// regions, uneven: 9/12/16/13), 5 (×10) or 10 (×5).
export const STATE_COUNT = 50;
export const STATE_TEAM_COUNTS = [2, 4, 5, 10];
export const STATE_TEAM_DEFAULT = 4;   // the 4 regions

// Looks with a fixed field: how many marbles, which team counts split them, and the default.
export const FIXED_LOOKS = {
  months: { count: MONTH_COUNT, teams: MONTH_TEAM_COUNTS, def: MONTH_TEAM_DEFAULT },
  states: { count: STATE_COUNT, teams: STATE_TEAM_COUNTS, def: STATE_TEAM_DEFAULT },
};

// Elimination rule (Liam's): each round, LAST PLACE plus every marble that actually falls into a
// hole/pit is out. No quota. The tracks get more dangerous when many marbles are alive
// (tracks.js pitBudget), so early rounds knock out several on their own.
// The game ALWAYS continues until exactly one marble is left.

// Teams: 2..8 teams, split evenly with a total close to 40.
export const TEAM_MIN = 2;
export const TEAM_MAX = 8;
export const TEAM_SIZES = { 2: 20, 3: 13, 4: 10, 5: 8, 6: 7, 7: 6, 8: 5 };

export function teamSize(teamCount) {
  return TEAM_SIZES[teamCount] || TEAM_SIZES[2];
}

/** Marbles per team for this config (Months splits its 12 marbles). */
export function teamSizeFor(cfg, teamCount = cfg.teamCount) {
  const fx = FIXED_LOOKS[cfg.look];
  if (fx) return Math.round(fx.count / (fx.teams.includes(teamCount) ? teamCount : fx.def));
  return teamSize(teamCount);
}

/** Nearest valid team count for the look (Months: 2, 3, 4 or 6). dir = -1/+1 when stepping. */
export function validTeamCount(cfg, n, dir = 0) {
  const fx = FIXED_LOOKS[cfg.look];
  if (!fx) return Math.max(TEAM_MIN, Math.min(TEAM_MAX, Math.round(Number(n)) || TEAM_MIN));
  const T = fx.teams;
  n = Math.round(Number(n)) || fx.def;
  if (T.includes(n)) return n;
  if (dir > 0) return T.find((k) => k > n) || T[T.length - 1];
  if (dir < 0) return [...T].reverse().find((k) => k < n) || T[0];
  return fx.def;
}

/** Smallest and largest team count for the look (for the stepper's −/+). */
export function teamCountRange(cfg) {
  const fx = FIXED_LOOKS[cfg.look];
  return fx ? [fx.teams[0], fx.teams[fx.teams.length - 1]] : [TEAM_MIN, TEAM_MAX];
}

export function marbleCountFor(cfg) {
  if (FIXED_LOOKS[cfg.look]) return FIXED_LOOKS[cfg.look].count;
  if (cfg.mode === 'teams') return cfg.teamCount * teamSize(cfg.teamCount);
  return cfg.soloCount;
}

export const MARBLE_RADIUS = 14;   // world units
export const WORLD_WIDTH = 1000;   // world units; y grows downward
export const SEG_RADIUS = 7;       // half-thickness of static segments
export const SPINNER_RADIUS = 8;   // half-thickness of spinner bars
