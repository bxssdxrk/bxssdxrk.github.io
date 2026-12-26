// js/uisfx.js — U. Synthesized interface sounds (no files). Everything goes through audio.sfxBus,
// so the SFX toggle, the SFX volume, the shared reverb send and the master limiter all apply.
//
//   install(root = document)   event delegation: pointerdown → press, pointerup → release tick, click on a
//                              toggle → on/off blip. Kind comes from data-sfx="primary|secondary|back|toggle|
//                              step|select|none", else it is guessed from the button (see kindOf()).
//   press(kind) / release(kind)   kind 'primary' (deeper) | 'secondary' (lighter) | 'back' (lower, falling)
//   toggle(on)                 rising blip for on, falling for off
//   step(dir, n)               stepper −/+ (dir -1 | 1); pitch rises with n (teams 2..8)
//   whoosh(back)               screen transition (filtered-noise sweep); back = reverse sweep
//   select()                   sparkly ding (marble / flag picked)
//   claim()                    two-note jingle (a player claims a team)
//   tick(i)                    soft progress tick, pitch walks up with i (bracket filling in)
//   chime()                    rising chime (heat result appears)
//   blip(i)                    tiny counter blip, pitch by i (standings / counters / volume slider)
//
// Every sound function also takes an explicit (ctx, dest, t) after its own arguments, e.g.
// press('primary', offlineCtx, offlineCtx.destination, 0.5): that path renders straight into dest at time t,
// with no rate limit (used by dev/U-ui.html to render previews offline).
//
// Live path: rate-limited per sound, deduped (one voice per sound, a new one chokes the old), capped at
// MAX_VOICES concurrent UI voices, skipped while SFX is off or the AudioContext is not running.
// Nodes are disconnected when their last source ends; the noise buffer is shared per context.

let A = null;   // audio.js facade (shared AudioContext + sfxBus); loaded lazily, optional
import('./audio.js').then((m) => { A = m.audio || m.default || null; }).catch(() => { A = null; });

const UI_GAIN = 0.65;      // whole UI layer, into sfxBus (tuned with the offline meter in dev/U-ui.html)
const MAX_VOICES = 6;
const PENT = [0, 2, 4, 7, 9];   // major pentatonic
// Music keys (mirror of audio.js KEYS: menu F major, race A minor, finale D minor); minor themes use
// their relative major so the pentatonic always sits inside the scale. Tonic pitch class.
const KEY_TONIC = { menu: 5, race: 0, finale: 5 };
const DEFAULT_TONIC = 5;

function tonic() {
  try { const k = A && A.playing; if (k && KEY_TONIC[k] != null) return KEY_TONIC[k]; } catch (_) { /* ignore */ }
  return DEFAULT_TONIC;
}
/** Frequency of pentatonic degree deg (0 = tonic, 5 = tonic an octave up, negative ok) in octave oct. */
function pn(deg, oct = 5, tn = tonic()) {
  const o = Math.floor(deg / 5), d = ((deg % 5) + 5) % 5;
  const m = 12 * (oct + 1) + tn + 12 * o + PENT[d];
  return 440 * Math.pow(2, (m - 69) / 12);
}

// ------------------------------------------------------------------ per-context shared bits

const perCtx = new WeakMap();   // ctx → { noise: AudioBuffer, buses: Map(dest → input GainNode) }
function shared(ctx) {
  let s = perCtx.get(ctx);
  if (!s) {
    const n = Math.floor(ctx.sampleRate * 1);
    const noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    s = { noise, buses: new Map() };
    perCtx.set(ctx, s);
  }
  return s;
}
// UI bus: level → gentle high-pass (keeps small speakers clean) → gentle low-pass (no harsh edges) → dest
function busFor(ctx, dest) {
  const s = shared(ctx);
  let b = s.buses.get(dest);
  if (!b) {
    b = ctx.createGain(); b.gain.value = UI_GAIN;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 140; hp.Q.value = 0.6;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6500; lp.Q.value = 0.5;
    b.connect(hp); hp.connect(lp); lp.connect(dest);
    s.buses.set(dest, b);
  }
  return b;
}

// ------------------------------------------------------------------ voice: owns its nodes, cleans up after itself

class Voice {
  constructor(ctx, dest, t, level = 1) {
    this.c = ctx; this.t = t; this.nodes = []; this.last = null; this.end = t;
    this.out = this.gain(level);
    this.out.connect(busFor(ctx, dest));
  }
  gain(v = 0) { const g = this.c.createGain(); g.gain.value = v; this.nodes.push(g); return g; }
  filt(type, f, q = 0.7) {
    const b = this.c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q;
    this.nodes.push(b); return b;
  }
  pan(p) {
    if (!this.c.createStereoPanner) return null;
    const s = this.c.createStereoPanner(); s.pan.value = p; this.nodes.push(s); return s;
  }
  osc(type, f) { const o = this.c.createOscillator(); o.type = type; o.frequency.value = f; this.nodes.push(o); return o; }
  noise() { const s = this.c.createBufferSource(); s.buffer = shared(this.c).noise; s.loop = true; this.nodes.push(s); return s; }
  run(src, t0, t1) {
    src.start(t0, src.buffer ? Math.random() * 0.5 : undefined);
    src.stop(t1);
    if (t1 >= this.end) { this.end = t1; this.last = src; }
  }
  /** Rounded attack (a s, linear) to peak, then a smooth exponential decay (time constant tau). Returns the end time. */
  env(param, t, a, peak, tau) {
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + a);
    param.setTargetAtTime(0, t + a, tau);
    return t + a + tau * 7;
  }
  /** One enveloped oscillator into `to` (default: the voice out). glide: [fromRatio, seconds] or [fromRatio, seconds, toRatio]. */
  tone(type, f, t, { a = 0.004, peak = 0.3, tau = 0.03, glide = null, to = null } = {}) {
    const o = this.osc(type, f), g = this.gain(0);
    if (glide) {
      const [r0, gs, r1 = 1] = glide;
      o.frequency.setValueAtTime(f * r0, t);
      o.frequency.exponentialRampToValueAtTime(f * r1, t + gs);
    }
    o.connect(g); g.connect(to || this.out);
    const end = this.env(g.gain, t, a, peak, tau);
    this.run(o, t, end);
    return o;
  }
  /** Short band-passed noise transient (the "tk" of a click). */
  click(t, f, { q = 0.9, peak = 0.2, tau = 0.006, a = 0.002 } = {}) {
    const n = this.noise(), bp = this.filt('bandpass', f, q), g = this.gain(0);
    n.connect(bp); bp.connect(g); g.connect(this.out);
    this.run(n, t, this.env(g.gain, t, a, peak, tau));
  }
  done() {
    const nodes = this.nodes, out = this.out;
    if (this.last) {
      this.last.onended = () => {
        for (const n of nodes) { try { n.disconnect(); } catch (_) { /* already */ } }
        try { out.disconnect(); } catch (_) { /* already */ }
      };
    }
    return this;
  }
  /** Quick fade (no click) when a newer voice of the same sound takes over. */
  choke(now) {
    const g = this.out.gain;
    try { g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.setTargetAtTime(0, now, 0.01); } catch (_) { /* ignore */ }
  }
}

// ------------------------------------------------------------------ the sounds (pure synths: ctx, dest, t)

// press: a soft pop (sine with a quick downward pitch settle) + a body overtone + a tiny noise "tk"
const PRESS = {
  primary: { deg: 0, oct: 4, peak: 0.55, body: 0.18, tau: 0.019, tk: 1800 },
  secondary: { deg: 2, oct: 5, peak: 0.36, body: 0.1, tau: 0.018, tk: 3000 },
  back: { deg: 3, oct: 3, peak: 0.5, body: 0.14, tau: 0.021, tk: 1300 },
};
function synthPress(ctx, dest, t, kind) {
  const p = PRESS[kind] || PRESS.secondary;
  const v = new Voice(ctx, dest, t), f = pn(p.deg, p.oct);
  if (kind === 'back') {
    // lower and descending: settles from a step above down to a step below
    v.tone('sine', f, t, { a: 0.004, peak: p.peak, tau: p.tau, glide: [1.35, 0.08, 0.84] });
    v.tone('triangle', f * 2, t, { a: 0.004, peak: p.body, tau: p.tau * 0.6, glide: [1.3, 0.07, 0.86] });
  } else {
    v.tone('sine', f, t, { a: 0.003, peak: p.peak, tau: p.tau, glide: [1.9, 0.028] });
    v.tone('triangle', f * 2, t, { a: 0.003, peak: p.body, tau: p.tau * 0.55, glide: [1.5, 0.02] });
  }
  v.click(t, p.tk, { peak: 0.16, tau: 0.005 });
  return v.done();
}
// release: a lighter, higher tick
function synthRelease(ctx, dest, t, kind) {
  const p = PRESS[kind] || PRESS.secondary;
  const v = new Voice(ctx, dest, t), f = pn(p.deg, p.oct) * (kind === 'primary' ? 3 : 2);
  if (kind === 'back') v.tone('sine', f, t, { a: 0.002, peak: 0.16, tau: 0.014, glide: [1.12, 0.03, 0.9] });
  else v.tone('sine', f, t, { a: 0.002, peak: 0.15, tau: 0.012, glide: [0.92, 0.012] });
  v.click(t, 4200, { q: 1.2, peak: 0.07, tau: 0.003 });
  return v.done();
}
// toggle: rising blip (on) / falling blip (off), two pentatonic notes glued by a glide
function synthToggle(ctx, dest, t, on) {
  const v = new Voice(ctx, dest, t);
  const lo = pn(2, 5), hi = pn(5, 5);
  const [f0, f1] = on ? [lo, hi] : [hi, pn(1, 5)];
  const o = v.tone('sine', f1, t, { a: 0.004, peak: 0.34, tau: 0.032 });
  o.frequency.cancelScheduledValues(t);
  o.frequency.setValueAtTime(f0, t);
  o.frequency.setValueAtTime(f0, t + 0.025);
  o.frequency.exponentialRampToValueAtTime(f1, t + 0.06);
  v.tone('triangle', f1 * 2, t + 0.045, { a: 0.003, peak: 0.07, tau: 0.03 });
  v.click(t, on ? 3400 : 2200, { peak: 0.06, tau: 0.003 });
  return v.done();
}
// stepper: blip on pentatonic degree (n - 2 + 2), so 2 teams → 3rd, 8 teams → an octave + more above it
function synthStep(ctx, dest, t, dir, n) {
  const v = new Voice(ctx, dest, t);
  const k = Math.max(0, Math.min(8, Math.round(n || 2) - 2));
  const f = pn(2 + k, 4);
  v.tone('sine', f, t, { a: 0.004, peak: 0.34, tau: 0.028, glide: [dir < 0 ? 1.12 : 0.89, 0.035] });
  v.tone('triangle', f * 2, t, { a: 0.003, peak: 0.08, tau: 0.02, glide: [dir < 0 ? 1.12 : 0.89, 0.03] });
  v.click(t, 2600, { peak: 0.07, tau: 0.004 });
  return v.done();
}
// whoosh: band-passed noise whose center sweeps up (forward) or down (back), panning across, soft swell
function synthWhoosh(ctx, dest, t, back) {
  const v = new Voice(ctx, dest, t);
  const dur = 0.3;
  const n = v.noise(), bp = v.filt('bandpass', 600, 1.3), air = v.filt('highpass', 2500, 0.5), lp = v.filt('lowpass', 5200, 0.5);
  const g = v.gain(0), ga = v.gain(0.22), p = v.pan(back ? 0.45 : -0.45);
  const [f0, f1] = back ? [2600, 380] : [380, 2600];
  bp.frequency.setValueAtTime(f0, t);
  bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
  n.connect(bp); bp.connect(g);
  n.connect(air); air.connect(ga); ga.connect(g);
  g.connect(lp);
  if (p) {
    p.pan.setValueAtTime(back ? 0.45 : -0.45, t);
    p.pan.linearRampToValueAtTime(back ? -0.45 : 0.45, t + dur);
    lp.connect(p); p.connect(v.out);
  } else lp.connect(v.out);
  // swell in, then fall away (peak a bit after the middle)
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.8, t + dur * 0.6);
  g.gain.setTargetAtTime(0, t + dur * 0.6, 0.05);
  v.run(n, t, t + dur * 0.6 + 0.35);
  return v.done();
}
// a bell-ish note: sine fundamental + soft octave + a faint 3rd partial that dies fast
function bell(v, f, t, peak, tau) {
  v.tone('sine', f, t, { a: 0.003, peak, tau });
  v.tone('sine', f * 2, t, { a: 0.003, peak: peak * 0.28, tau: tau * 0.5 });
  v.tone('sine', f * 3, t, { a: 0.002, peak: peak * 0.1, tau: tau * 0.25 });
}
// select: sparkly ding with three tiny sparkles running up above it
function synthSelect(ctx, dest, t) {
  const v = new Voice(ctx, dest, t);
  bell(v, pn(4, 5), t, 0.3, 0.12);
  [7, 9, 10].forEach((d, i) => v.tone('sine', pn(d, 5), t + 0.035 + i * 0.03, { a: 0.002, peak: 0.07 - i * 0.012, tau: 0.035 }));
  v.click(t, 5200, { q: 1.4, peak: 0.05, tau: 0.003 });
  return v.done();
}
// claim: two-note jingle (5th → octave), the second with a warm root under it
function synthClaim(ctx, dest, t) {
  const v = new Voice(ctx, dest, t);
  bell(v, pn(3, 5), t, 0.26, 0.09);
  bell(v, pn(5, 5), t + 0.11, 0.3, 0.17);
  v.tone('triangle', pn(0, 4), t + 0.11, { a: 0.006, peak: 0.12, tau: 0.12 });
  [7, 10].forEach((d, i) => v.tone('sine', pn(d, 5), t + 0.15 + i * 0.035, { a: 0.002, peak: 0.05, tau: 0.03 }));
  return v.done();
}
// tick: very soft, short; pitch walks up the pentatonic with i
function synthTick(ctx, dest, t, i) {
  const v = new Voice(ctx, dest, t);
  const f = pn(5 + (Math.max(0, i | 0) % 8), 5);
  v.tone('sine', f, t, { a: 0.002, peak: 0.16, tau: 0.012 });
  v.click(t, Math.min(6000, f * 2), { q: 2, peak: 0.05, tau: 0.003 });
  return v.done();
}
// chime: rising arpeggio root-3rd-5th-octave, the last note rings a little, slight detune shimmer
function synthChime(ctx, dest, t) {
  const v = new Voice(ctx, dest, t);
  [0, 2, 3, 5].forEach((d, i) => {
    const f = pn(d, 5), tt = t + i * 0.075, last = i === 3;
    bell(v, f, tt, last ? 0.22 : 0.17, last ? 0.28 : 0.1);
    if (last) v.tone('sine', f * 1.004, tt, { a: 0.006, peak: 0.1, tau: 0.35 });
  });
  return v.done();
}
// blip: tiny rounded triangle through a low-pass, pitch by i
function synthBlip(ctx, dest, t, i) {
  const v = new Voice(ctx, dest, t);
  const lp = v.filt('lowpass', 3200, 0.6);
  lp.connect(v.out);
  const f = pn(2 + (Math.max(0, i | 0) % 10), 4);
  v.tone('triangle', f, t, { a: 0.003, peak: 0.26, tau: 0.018, to: lp });
  v.tone('sine', f * 2, t, { a: 0.002, peak: 0.06, tau: 0.01, to: lp });
  return v.done();
}

// ------------------------------------------------------------------ live path: rate limit, dedupe, voice cap

// gap = min ms between two of the same sound; prio 2 may steal the oldest voice when the cap is hit
const RULES = {
  press: { gap: 40, prio: 2, mono: true },
  release: { gap: 40, prio: 2, mono: true },
  toggle: { gap: 70, prio: 2, mono: true },
  step: { gap: 45, prio: 2, mono: true },
  whoosh: { gap: 180, prio: 1, mono: true },
  select: { gap: 70, prio: 2, mono: true },
  claim: { gap: 250, prio: 2, mono: true },
  tick: { gap: 45, prio: 0, mono: true },
  chime: { gap: 400, prio: 1, mono: true },
  blip: { gap: 70, prio: 0, mono: true },
};
const lastAt = Object.create(null);
const lastVoice = Object.create(null);
let voices = [];
/** Dev counters: played / dropped (rate limit or voice cap) per sound, last few played. */
export const stats = { played: Object.create(null), dropped: Object.create(null), log: [] };
const drop = (key) => { stats.dropped[key] = (stats.dropped[key] || 0) + 1; return null; };

function liveOut() {
  if (!A) return null;
  try {
    if (!A.sfxOn) return null;
    const dest = A.sfxBus;   // null until audio.js has its context: never create one from here
    if (!dest) return null;
    const ctx = dest.context;
    if (!ctx || ctx.state !== 'running') return null;   // never queue sounds up for later
    return { ctx, dest };
  } catch (_) { return null; }
}

function run(key, ctx, dest, t, synth, ...args) {
  if (ctx) {   // explicit (offline) path: no limits
    return synth(ctx, dest || ctx.destination, t != null ? t : ctx.currentTime, ...args);
  }
  const L = liveOut();
  if (!L) return null;
  const r = RULES[key], ms = performance.now();
  if (ms - (lastAt[key] || -1e9) < r.gap) return drop(key);
  const now = L.ctx.currentTime;
  voices = voices.filter((v) => v.end > now);
  if (voices.length >= MAX_VOICES) {
    if (r.prio < 2) return drop(key);
    voices.shift().choke(now);
  }
  if (r.mono && lastVoice[key] && lastVoice[key].end > now) lastVoice[key].choke(now);
  lastAt[key] = ms;
  let v = null;
  try { v = synth(L.ctx, L.dest, now + 0.004, ...args); } catch (err) { console.warn('[uisfx]', key, err); return null; }
  voices.push(v);
  lastVoice[key] = v;
  stats.played[key] = (stats.played[key] || 0) + 1;
  stats.log.push(key + (args.length ? ':' + args.join(',') : ''));
  if (stats.log.length > 40) stats.log.shift();
  return v;
}

export function press(kind = 'secondary', ctx, dest, t) { return run('press', ctx, dest, t, synthPress, kind); }
export function release(kind = 'secondary', ctx, dest, t) { return run('release', ctx, dest, t, synthRelease, kind); }
export function toggle(on = true, ctx, dest, t) { return run('toggle', ctx, dest, t, synthToggle, !!on); }
export function step(dir = 1, n = 2, ctx, dest, t) { return run('step', ctx, dest, t, synthStep, dir, n); }
export function whoosh(back = false, ctx, dest, t) { return run('whoosh', ctx, dest, t, synthWhoosh, !!back); }
export function select(ctx, dest, t) { return run('select', ctx, dest, t, synthSelect); }
export function claim(ctx, dest, t) { return run('claim', ctx, dest, t, synthClaim); }
export function tick(i = 0, ctx, dest, t) { return run('tick', ctx, dest, t, synthTick, i); }
export function chime(ctx, dest, t) { return run('chime', ctx, dest, t, synthChime); }
export function blip(i = 0, ctx, dest, t) { return run('blip', ctx, dest, t, synthBlip, i); }

/** Plays fn(i) for i = 0..n-1, `gap` ms apart, starting after `delay` ms (bracket ticks, standings blips). */
export function series(fn, n, gap = 80, delay = 0) {
  for (let i = 0; i < n; i++) setTimeout(() => fn(i), delay + i * gap);
}

// ------------------------------------------------------------------ event delegation

const PRESSABLE = '[data-sfx], .btn, .btn-icon, .opt, .chip, .player-btn, .team-card, .step-btn, .tny-btn, .tny-icon, .tny-flagcell';
const BACK_ACTS = new Set(['back', 'exit', 'home', 'quit', 'leave', 'close']);
const PRIMARY_ACTS = new Set(['play', 'go', 'next', 'getready', 'again', 'resume', 'stay']);
const TOGGLE_ACTS = new Set(['music', 'sfx', 'fast']);

/** 'primary' | 'secondary' | 'back' | 'toggle' | 'step' | 'select' | 'none' */
export function kindOf(el) {
  const ds = el.dataset && el.dataset.sfx;
  if (ds) return ds;
  if (el.matches('.step-btn')) return 'step';                       // ui.js plays step(dir, n) on change
  if (el.matches('.opt, .chip, .team-card, .tny-flagcell')) return 'select';   // result sound comes from the click handler
  const act = (el.dataset && el.dataset.action) || '';
  const aria = el.getAttribute('aria-label') || '';
  if (TOGGLE_ACTS.has(act) || el.matches('.set-tog, .tny-fast') || /on\/off/i.test(aria)) return 'toggle';
  const label = ((el.getAttribute('aria-label') || '') + ' ' + (el.textContent || '')).trim();
  if (BACK_ACTS.has(act) || el.matches('.tny-exit') || /^(exit|back|leave)\b/i.test(label) || /\b(exit|leave)\b/i.test(aria)) return 'back';
  if (PRIMARY_ACTS.has(act) || el.matches('.btn-lime, .btn-xl, .btn-getready, .tny-go, .tny-lime')) return 'primary';
  return 'secondary';
}
function isOn(el) {
  const ap = el.getAttribute('aria-pressed');
  if (ap === 'true' || ap === 'false') return ap === 'true';
  if (el.classList.contains('on')) return true;
  return !el.classList.contains('off') && !el.matches('.tny-fast');
}

let installed = false;
export function install(root = document) {
  if (installed || !root || !root.addEventListener) return;
  installed = true;
  let down = null;   // { el, kind }
  root.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    const el = e.target.closest && e.target.closest(PRESSABLE);
    if (!el || el.disabled) { down = null; return; }
    const kind = kindOf(el);
    down = { el, kind };
    if (kind === 'primary' || kind === 'secondary' || kind === 'back') press(kind);
    else if (kind === 'select') press('secondary');
  }, { passive: true, capture: true });
  const up = (e) => {
    const d = down;
    down = null;
    if (!d || e.type === 'pointercancel') return;
    if (d.kind !== 'primary' && d.kind !== 'secondary' && d.kind !== 'back') return;
    const el = e.target.closest && e.target.closest(PRESSABLE);
    if (el === d.el) release(d.kind);
  };
  root.addEventListener('pointerup', up, { passive: true, capture: true });
  root.addEventListener('pointercancel', up, { passive: true, capture: true });
  // toggles: blip AFTER the app's own click handlers have flipped the state
  root.addEventListener('click', (e) => {
    const el = e.target.closest && e.target.closest(PRESSABLE);
    if (!el || el.disabled || kindOf(el) !== 'toggle') return;
    setTimeout(() => toggle(isOn(el)), 0);
  }, { passive: true });
}

export const uisfx = { install, kindOf, press, release, toggle, step, whoosh, select, claim, tick, chime, blip, series, pn, stats };
export default uisfx;
