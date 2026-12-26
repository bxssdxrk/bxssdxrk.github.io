// Pure round rules (owner: A). No DOM.

/** @returns GameState = { cfg, marbles, players, alive, round, history } */
export function newGame(cfg, marbles, players) {
  return {
    cfg,
    marbles: marbles || [],
    players: players || [],
    alive: (marbles || []).map((m) => m.id),
    round: 0,
    history: [],
  };
}

/**
 * Apply one race result. Mutates state (alive, round, history).
 * Rules:
 *  - every marble that fell into a pit is out;
 *  - the marble that finished LAST is out;
 *  - never eliminate everyone: if all fell, the one that fell last survives; if the only
 *    finisher(s) would go too, the best finisher survives.
 * Unfinished marbles (race timeout) rank behind every finisher, in the given progress order.
 */
export function resolveRound(state, doneEvent) {
  const aliveSet = new Set(state.alive);
  const seen = new Set();
  const take = (arr) => {
    const out = [];
    for (const id of arr || []) {
      if (aliveSet.has(id) && !seen.has(id)) { seen.add(id); out.push(id); }
    }
    return out;
  };
  const fallenAll = take(doneEvent && doneEvent.fallen);
  const finished = take(doneEvent && doneEvent.order);
  const unfinished = take(doneEvent && doneEvent.unfinished);
  // Safety: alive marbles missing from the event count as unfinished, at the very back.
  const missing = state.alive.filter((id) => !seen.has(id));
  const ranking = finished.concat(unfinished, missing); // best first

  const aliveCount = state.alive.length;
  let fallen = fallenAll.slice();
  const last = [];

  if (aliveCount <= 1) {
    fallen = [];
  } else {
    // last place is always out (if anyone is ranked). No quota: only real falls + last place.
    if (ranking.length > 0) last.push(ranking[ranking.length - 1]);

    // never eliminate everyone
    if (fallen.length + last.length >= aliveCount) {
      if (ranking.length > 0) {
        // spare the best-placed of the ranked marbles that were going out
        last.pop(); // last[] is ordered worst-first, so its final entry is the best placed
      } else {
        // all fell: the one that fell last survives
        fallen.pop();
      }
    }
  }

  const eliminated = fallen.concat(last);
  const out = new Set(eliminated);
  const survivors = state.alive.filter((id) => !out.has(id));
  state.alive = survivors;
  state.round += 1;
  state.history.push({ round: state.round, eliminated: eliminated.slice() });
  return {
    eliminated,
    fallen,
    last,
    survivors: survivors.slice(),
    winnerId: survivors.length === 1 ? survivors[0] : null,
  };
}

/** Alive marbles per team (index = team index). [] in solo mode. */
export function teamCounts(state) {
  const cfg = state.cfg || {};
  let teams = 0;
  if (cfg.mode === 'teams') teams = cfg.teamCount || 2;
  for (const m of state.marbles) if (m.team != null && m.team + 1 > teams) teams = m.team + 1;
  const counts = new Array(teams).fill(0);
  if (!teams) return counts;
  const byId = new Map(state.marbles.map((m) => [m.id, m]));
  for (const id of state.alive) {
    const m = byId.get(id);
    if (m && m.team != null) counts[m.team]++;
  }
  return counts;
}
