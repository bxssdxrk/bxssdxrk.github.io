// js/hits.js — collision sounds driven by physics hit events (owner: H).
// Synthesized with Web Audio, no files. Every sound is pre-rendered ONCE per AudioContext into short mono
// AudioBuffers (a few variants per kind, soft + hard layers) and played with playbackRate for pitch jitter:
// one AudioBufferSourceNode per hit, everything else is persistent.
//
//   race.js:  hits.begin(n)                                 before a race (binds to audio.sfxBus lazily: no ctx is created here)
//             hits.hit(i, hitKind, speed, x01, vis, hl, other, v2)   per physics step, per marble with world.hit[i] > 0
//             hits.frame(active)                            once per rendered frame: picks the voices, ducking, rolling rumble
//             hits.stop()                                   pause / destroy: rumble off, pending hits dropped
//   offline:  renderHits(ctx, dest, events)                 same mixer on any (Offline)AudioContext, from an event log
//             events: [{ t, i, kind: 'marble'|'wall'|'ramp'|'peg'|'bumper'|'spinner', speed, x /*0..1 screen*/, vis, hl, other, v }]
//
// Graph:  source → slot gain → slot panner ─┐  (10 persistent voice slots, stolen quietest-first)
//         rumble loop → rumble gain ────────┴→ hits bus (density ducking) → audio.sfxBus (SFX on/off, volume,
//                                                                           shared reverb send, limiter)
// Anti-noise: per-kind soft-contact threshold, per-marble 50 ms cooldown (a marble–marble pair sounds once),
// max 4 new voices per frame and ~26 per second (token bucket, loudest first), off-screen hits much quieter (and only hard ones), highlighted marbles first.

import { audio } from './audio.js';
import { HIT_STATIC, HIT_BUMPER, HIT_MARBLE, HIT_SPINNER, HIT_WALL, HIT_PEG } from './physics.js';

// internal kinds
const K_MARBLE = 0, K_WALL = 1, K_RAMP = 2, K_PEG = 3, K_BUMPER = 4, K_SPINNER = 5, NK = 6;
export const KIND_NAMES = ['marble', 'wall', 'ramp', 'peg', 'bumper', 'spinner'];
const KMAP = new Uint8Array(8).fill(K_RAMP);
KMAP[HIT_STATIC] = K_RAMP; KMAP[HIT_WALL] = K_WALL; KMAP[HIT_PEG] = K_PEG;
KMAP[HIT_BUMPER] = K_BUMPER; KMAP[HIT_MARBLE] = K_MARBLE; KMAP[HIT_SPINNER] = K_SPINNER;

// ---- tuning (impact speeds in world units/s; see dev/H-hitlog.mjs --stats for the distribution)
const VOICES = 10;
const MAX_NEW = 4;                 // new voices per frame
const RATE = 26, BURST = 6;        // token bucket: new voices per second on average, and the burst allowance
const COOLDOWN = 0.05;             // s, per marble
//                    marble  wall  ramp  peg  bumper spinner
const THRESH = new Float32Array([100, 110, 100, 70, 0, 80]);    // softer = resting / touching: silent
const SPAN = new Float32Array([850, 900, 850, 800, 700, 800]);   // speed above threshold for full volume
const LEVEL = new Float32Array([0.32, 0.36, 0.34, 0.26, 0.24, 0.15]);
const JITTER = new Float32Array([0.07, 0.06, 0.06, 0.05, 0.04, 0.03]); // ± playbackRate
const KGAP = new Float32Array([0, 0.02, 0.02, 0.02, 0.09, 0.07]);  // s between two sounds of one kind (0: no limit)
const OFF_MIN = 380;               // off-screen hits below this are dropped
const OFF_GAIN = 0.22;             // … the rest are much quieter
const HL_GAIN = 1.3;
const ROLL_MAX = 60;               // a "rolling" contact: soft normal speed …
const ROLL_V2 = 300 * 300;         // … while the marble moves fast
const ROLL_LEVEL = 0.3;
const DUCK_TAU = 0.35;             // s, hit-density memory
const CAND = 96;
const ROLL_FADE = 0.08;           // s, rumble loop crossfade

// ------------------------------------------------------------------ sample bank (pure JS synthesis, once per ctx)

function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296) * 2 - 1; }; }

function mono(ctx, secs, fill, seed, rate = 0) {
  const sr = rate || ctx.sampleRate, n = Math.max(1, Math.round(secs * sr));
  const b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
  fill(d, sr, rng(seed));
  let pk = 0;
  for (let i = 0; i < n; i++) { const a = d[i] < 0 ? -d[i] : d[i]; if (a > pk) pk = a; }
  const k = pk > 0 ? 0.9 / pk : 0;
  const fade = Math.min(n, Math.round(0.004 * sr));
  for (let i = 0; i < n; i++) d[i] *= k * (i >= n - fade ? (n - i) / fade : 1);
  return b;
}
const TAU = Math.PI * 2;
const lpk = (f, sr) => 1 - Math.exp(-TAU * f / sr); // one-pole lowpass coefficient
const dk = (tau, sr) => Math.exp(-1 / (tau * sr));   // per-sample decay factor (recurrences, not exp() per sample)

// marble on marble: glassy FM "tink" + a tiny lowpassed noise click
function clack(ctx, f, hard, seed) {
  return mono(ctx, hard ? 0.12 : 0.09, (d, sr, r) => {
    const tau = hard ? 0.03 : 0.022, nl = hard ? 0.55 : 0.22;
    const k1 = lpk(hard ? 6500 : 3200, sr);
    const dA = dk(0.0007, sr), dM = dk(0.006, sr), dE = dk(tau, sr), dE2 = dk(tau * 0.45, sr), dN = dk(0.0016, sr);
    const w1 = TAU * f / sr, wm = w1 * 1.41, w2 = w1 * 2.31;
    let z = 0, a = 1, mi = hard ? 2.4 : 0.8, e = 1, e2 = 0.32, en = nl;
    for (let n = 0; n < d.length; n++) {
      const s1 = Math.sin(w1 * n + mi * Math.sin(wm * n)) + e2 * Math.sin(w2 * n);
      z += k1 * (r() - z);
      d[n] = s1 * (1 - a) * e + en * z;
      a *= dA; mi *= dM; e *= dE; e2 *= dE2; en *= dN;
    }
  }, seed);
}

// wall / ramp / peg: a dull wooden-plastic "tok" (pitch-dropping sine + band-limited knock)
function tok(ctx, f, p2, p2amp, tau, nf, hard, seed) {
  return mono(ctx, tau * 4 + 0.02, (d, sr, r) => {
    const ka = lpk(nf * 1.6, sr), kb = lpk(nf * 0.45, sr);
    const dA = dk(0.0012, sr), dP = dk(0.004, sr), dE = dk(tau, sr), dE2 = dk(tau * 0.4, sr), dN = dk(0.003, sr);
    let a = 0, b = 0, ph = 0, ph2 = 0, at = 1, pd = 0.38, e = 1, e2 = hard ? p2amp : p2amp * 0.5, en = (hard ? 0.9 : 0.45) * 2.2;
    const w = TAU * f / sr;
    for (let n = 0; n < d.length; n++) {
      const wi = w * (1 + pd);
      ph += wi; ph2 += wi * p2;
      const x = r(); a += ka * (x - a); b += kb * (x - b);   // crude band-pass: lp(high) − lp(low)
      d[n] = (1 - at) * (Math.sin(ph) * e + e2 * Math.sin(ph2) + en * (a - b));
      at *= dA; pd *= dP; e *= dE; e2 *= dE2; en *= dN;
    }
  }, seed);
}

// bumper: springy "boing" (upward glide with a decaying wobble) over a small thump
function boing(ctx, f0, f1, seed) {
  return mono(ctx, 0.4, (d, sr) => {
    const dA = dk(0.003, sr), dG = dk(0.028, sr), dW = dk(0.13, sr), dE = dk(0.1, sr), dT = dk(0.018, sr);
    const wv = TAU * 15 / sr, wt = TAU * 95 / sr;
    let ph = 0, at = 1, gl = 1, wb = 0.075, e = 1, th = 0.6;
    for (let n = 0; n < d.length; n++) {
      const f = (f1 - (f1 - f0) * gl) * (1 + wb * Math.sin(wv * n));
      ph += TAU * f / sr;
      const s1 = Math.sin(ph);
      d[n] = (1 - at) * ((s1 + 0.28 * Math.sin(2 * ph) + 0.1 * s1 * s1 * s1) * e + th * Math.sin(wt * n));
      at *= dA; gl *= dG; wb *= dW; e *= dE; th *= dT;
    }
  }, seed);
}

// spinner: metallic "ting" (bar-like inharmonic partials, the high ones die first)
function ting(ctx, f, seed) {
  return mono(ctx, 0.36, (d, sr, r) => {
    const R = [1, 2.76, 5.4, 8.93], A = [1, 0.5, 0.22, 0.1], T = [0.17, 0.08, 0.04, 0.022];
    const w = R.map((x) => TAU * f * x / sr), D = T.map((x) => dk(x, sr)), e = A.slice();
    const k = lpk(5000, sr), dA = dk(0.0008, sr), dN = dk(0.002, sr);
    let z = 0, at = 1, en = 0.25;
    for (let n = 0; n < d.length; n++) {
      const s = e[0] * Math.sin(w[0] * n) + e[1] * Math.sin(w[1] * n) + e[2] * Math.sin(w[2] * n) + e[3] * Math.sin(w[3] * n);
      z += k * (r() - z);
      d[n] = (1 - at) * s + en * z;
      e[0] *= D[0]; e[1] *= D[1]; e[2] *= D[2]; e[3] *= D[3]; at *= dA; en *= dN;
    }
  }, seed);
}

// rolling rumble loop: lowpassed brown noise with sparse soft grit, seamless loop
function rumble(ctx) {
  return mono(ctx, 2, (d, sr, r) => {
    const n = d.length, k1 = lpk(420, sr), k2 = lpk(1800, sr), gd = dk(0.004, sr);
    let br = 0, l1 = 0, l2 = 0, g = 0;
    for (let i = 0; i < n; i++) {
      br = br * 0.995 + r() * 0.06;
      l1 += k1 * (br - l1);
      if (r() > 0.9985) g = r() * 0.8;
      g *= gd;
      l2 += k2 * (g * r() - l2);
      d[i] = l1 * 2.2 + l2;
    }
    // crossfade the tail into the head; the loop runs over [0, n - x) (ROLL_FADE)
    const x = Math.round(ROLL_FADE * sr);
    for (let i = 0; i < x; i++) { const a = i / x; d[i] = d[i] * a + d[n - x + i] * (1 - a); }
  }, 777, Math.min(ctx.sampleRate, 22050));   // all content < 3 kHz: half the work
}

/** The sample bank as a list of small jobs (one buffer each), so it can be built a bit per frame. */
function bankJobs(ctx, bank) {
  bank.soft = []; bank.hard = []; bank.roll = null; bank.dur = new Float32Array(NK);
  for (let k = 0; k < NK; k++) { bank.soft[k] = []; bank.hard[k] = []; }
  const J = [];
  const put = (k, hard, fn) => J.push(() => { const b = fn(); (hard ? bank.hard : bank.soft)[k].push(b); if (b.duration > bank.dur[k]) bank.dur[k] = b.duration; });
  [2350, 2800, 3250].forEach((f, v) => { put(K_MARBLE, false, () => clack(ctx, f, false, 11 + v)); put(K_MARBLE, true, () => clack(ctx, f * 1.02, true, 21 + v)); });
  //                   f    p2   p2amp  tau   noise
  const TOK = [[K_WALL, 360, 2.1, 0.25, 0.022, 1100], [K_WALL, 415, 2.3, 0.25, 0.02, 1250],
    [K_RAMP, 520, 2.6, 0.3, 0.03, 1500], [K_RAMP, 595, 2.5, 0.3, 0.028, 1650],
    [K_PEG, 980, 2.4, 0.5, 0.016, 2600], [K_PEG, 1130, 2.45, 0.5, 0.015, 2900]];
  TOK.forEach(([k, f, p2, a2, tau, nf], v) => {
    put(k, false, () => tok(ctx, f, p2, a2, tau, nf, false, 31 + v));
    put(k, true, () => tok(ctx, f * 1.02, p2, a2 * 1.15, tau * 1.08, nf * 1.1, true, 41 + v));
  });
  // bumper + spinner: same buffers for soft and hard (volume does the rest)
  J.push(() => { const b = boing(ctx, 175, 420, 61); bank.soft[K_BUMPER].push(b); bank.hard[K_BUMPER].push(b); bank.dur[K_BUMPER] = b.duration; });
  J.push(() => { const b = boing(ctx, 195, 470, 62); bank.soft[K_BUMPER].push(b); bank.hard[K_BUMPER].push(b); });
  J.push(() => { const b = ting(ctx, 1580, 71); bank.soft[K_SPINNER].push(b); bank.hard[K_SPINNER].push(b); bank.dur[K_SPINNER] = b.duration; });
  J.push(() => { const b = ting(ctx, 1820, 72); bank.soft[K_SPINNER].push(b); bank.hard[K_SPINNER].push(b); });
  J.push(() => { bank.roll = rumble(ctx); });
  return J;
}

// ------------------------------------------------------------------ mixer (live + offline)

function onEnded() { try { this.disconnect(); } catch (_) { /* gone */ } }

class HitMixer {
  constructor(ctx, dest) {
    this.ctx = ctx;
    this.bank = {};
    this.jobs = bankJobs(ctx, this.bank);
    this.ready = false;
    const bus = (this.bus = ctx.createGain());
    bus.connect(dest);
    this.sG = []; this.sP = []; this.sSrc = new Array(VOICES).fill(null);
    this.sStart = new Float64Array(VOICES); this.sEnd = new Float64Array(VOICES); this.sLvl = new Float32Array(VOICES);
    const pan = typeof ctx.createStereoPanner === 'function';
    for (let k = 0; k < VOICES; k++) {
      const g = ctx.createGain(); g.gain.value = 0;
      const p = pan ? ctx.createStereoPanner() : null;
      if (p) { g.connect(p); p.connect(bus); } else g.connect(bus);
      this.sG.push(g); this.sP.push(p);
    }
    this.rG = ctx.createGain(); this.rG.gain.value = 0; this.rG.connect(bus);
    this.rSrc = null; this.rLast = 0; this.rAvg = 0;
    // candidates (one per marble per frame, strongest wins)
    this.cI = new Int16Array(CAND); this.cK = new Uint8Array(CAND); this.cO = new Int16Array(CAND);
    this.cS = new Float32Array(CAND); this.cX = new Float32Array(CAND); this.cG = new Float32Array(CAND);
    this.cP = new Float32Array(CAND); this.order = new Int16Array(CAND);
    this.nC = 0;
    this.cap = 0; this.grow(64);
    this.dens = 0; this.densT = 0; this.duck = 1;
    this.kLast = new Float64Array(NK).fill(-1);
    this.tokens = BURST; this.tokT = 0;
    this.frameNo = 1; this.rollN = 0;
    this.seed = 0x9e3779b9;
    this.stats = { played: 0, stolen: 0, cooled: 0, dropped: 0, kinds: [0, 0, 0, 0, 0, 0], duckMin: 1 };
  }

  /** Build the sample bank: all at once (ms = Infinity) or a slice per call; true when done. */
  build(ms = Infinity) {
    const t0 = performance.now();
    while (this.jobs.length) {
      this.jobs.shift()();
      if (performance.now() - t0 > ms) break;
    }
    return (this.ready = this.jobs.length === 0);
  }

  grow(n) {
    if (n <= this.cap) return;
    const cap = Math.max(n, this.cap * 2);
    this.cool = new Float64Array(cap).fill(-1);
    this.candOf = new Int16Array(cap).fill(-1);
    this.rollStamp = new Int32Array(cap);
    this.cap = cap;
  }

  rand() { let s = this.seed; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; this.seed = s >>> 0; return this.seed / 4294967296; }

  reset() {
    this.cool.fill(-1); this.candOf.fill(-1); this.nC = 0; this.rollN = 0; this.rAvg = 0;
  }

  /** One contact of marble i this step. k: internal kind, x01: screen x (0..1), vis: on camera, hl: player's marble. */
  consider(i, k, speed, x01, vis, hl, other, v2) {
    if (i >= this.cap) return;
    if ((k === K_RAMP || k === K_WALL) && speed < ROLL_MAX && v2 > ROLL_V2 && vis) {
      if (this.rollStamp[i] !== this.frameNo) { this.rollStamp[i] = this.frameNo; this.rollN++; }
    }
    if (speed < THRESH[k]) return;
    if (!vis && !hl && speed < OFF_MIN && k !== K_BUMPER) return;
    let s = (speed - THRESH[k]) / SPAN[k]; if (s > 1) s = 1;
    let g = LEVEL[k] * (0.1 + 0.9 * Math.pow(s, 0.8));
    if (!vis) g *= OFF_GAIN;
    if (hl) g *= HL_GAIN;
    const prio = g * (hl ? 2 : 1);
    let c = this.candOf[i];
    if (c >= 0) { if (prio <= this.cP[c]) return; }
    else { if (this.nC >= CAND) return; c = this.nC++; this.candOf[i] = c; }
    this.cI[c] = i; this.cK[c] = k; this.cO[c] = other; this.cS[c] = s; this.cX[c] = x01; this.cG[c] = g; this.cP[c] = prio;
  }

  /** Pick and start this frame's voices at ctx time t; update ducking + rumble. */
  flush(t, active = true) {
    const n = this.nC, ord = this.order, cP = this.cP;
    // insertion sort by priority (desc)
    for (let a = 0; a < n; a++) {
      let b = a;
      while (b > 0 && cP[ord[b - 1]] < cP[a]) { ord[b] = ord[b - 1]; b--; }
      ord[b] = a;
    }
    // density decay
    if (t > this.densT) { this.dens *= Math.exp(-(t - this.densT) / DUCK_TAU); this.densT = t; }
    let started = 0, off = 0;
    if (t > this.tokT) { this.tokens += (t - this.tokT) * RATE; if (this.tokens > BURST) this.tokens = BURST; this.tokT = t; }
    for (let q = 0; q < n; q++) {
      const c = ord[q], i = this.cI[c];
      this.candOf[i] = -1;
      if (t - this.cool[i] < COOLDOWN) { this.stats.cooled++; continue; }
      const k = this.cK[c], g = this.cG[c];
      // out of tokens: only hard, on-camera (or highlighted) hits may borrow a little
      if (started >= MAX_NEW || (this.tokens < 1 && (this.tokens < -2 || g < LEVEL[k] * 0.6))) { this.stats.dropped++; continue; }
      if (t - this.kLast[k] < KGAP[k]) { this.stats.dropped++; continue; }
      // voice: a free slot, else steal the quietest (oldest) one if this hit is louder
      let slot = -1, low = 1e9;
      for (let v = 0; v < VOICES; v++) {
        if (this.sEnd[v] <= t) { slot = v; low = -1; break; }
        const age = (t - this.sStart[v]) / (this.sEnd[v] - this.sStart[v]);
        const lvl = this.sLvl[v] * (1 - age) * (1 - age);
        if (lvl < low) { low = lvl; slot = v; }
      }
      if (low >= 0 && low > g * 0.8) { this.stats.dropped++; continue; }
      this._play(slot, t + off, k, this.cS[c], this.cX[c], g, low >= 0);
      off += 0.002 + this.rand() * 0.004;   // tiny spread so a burst doesn't flam into one click
      started++; this.tokens -= 1;
      this.cool[i] = t; this.kLast[k] = t;
      const o = this.cO[c];
      if (k === K_MARBLE && o >= 0 && o < this.cap) this.cool[o] = t;   // the pair sounds once
      this.dens += g;
    }
    this.nC = 0;
    // ducking: a gentle dip of the whole hits bus when lots happen at once
    let target = 1 / (1 + Math.max(0, this.dens - 1) * 0.4);
    if (target < 0.55) target = 0.55;
    if (Math.abs(target - this.duck) > 0.03) {
      this.duck = target;
      if (target < this.stats.duckMin) this.stats.duckMin = +target.toFixed(2);
      this.bus.gain.setTargetAtTime(target, t, target < this.bus.gain.value ? 0.03 : 0.25);
    }
    this._roll(t, active);
    this.frameNo++;
  }

  _play(v, t, k, s, x01, g, steal) {
    const ctx = this.ctx, B = this.bank;
    const layer = s > 0.3 ? B.hard[k] : B.soft[k];
    const buf = layer[(this.rand() * layer.length) | 0];
    const rate = (1 + (this.rand() * 2 - 1) * JITTER[k]) * (1 + 0.06 * s);
    const src = ctx.createBufferSource();
    src.buffer = buf; src.playbackRate.value = rate;
    src.onended = onEnded;
    src.connect(this.sG[v]);
    const gp = this.sG[v].gain;
    let ts = t;
    gp.cancelScheduledValues(t);
    if (steal && this.sSrc[v]) {
      gp.setValueAtTime(this.sLvl[v], t);
      gp.linearRampToValueAtTime(0, t + 0.005);
      try { this.sSrc[v].stop(t + 0.006); } catch (_) { /* ended */ }
      ts = t + 0.006;
      this.stats.stolen++;
    }
    gp.setValueAtTime(g, ts);
    const p = this.sP[v];
    if (p) { let pan = (x01 - 0.5) * 1.6; if (pan < -0.8) pan = -0.8; else if (pan > 0.8) pan = 0.8; p.pan.setValueAtTime(pan, ts); }
    src.start(ts);
    this.sSrc[v] = src;
    this.sStart[v] = ts; this.sEnd[v] = ts + buf.duration / rate; this.sLvl[v] = g;
    this.stats.played++;
    this.stats.kinds[k]++;
  }

  _roll(t, active) {
    const n = active ? this.rollN : 0;
    this.rollN = 0;
    this.rAvg += (n - this.rAvg) * 0.12;
    let target = this.rAvg > 0.12 ? ROLL_LEVEL * Math.pow(Math.min(1, this.rAvg / 4), 0.6) : 0;
    if (target > 0 && !this.rSrc) {
      const s = (this.rSrc = this.ctx.createBufferSource());
      s.buffer = this.bank.roll; s.loop = true; s.loopStart = 0; s.loopEnd = s.buffer.duration - ROLL_FADE; s.connect(this.rG); s.start(t, this.rand() * 1.5);
    }
    if (Math.abs(target - this.rLast) > 0.006 || (target === 0 && this.rLast !== 0)) {
      this.rLast = target;
      this.rG.gain.setTargetAtTime(target, t, 0.15);
    }
  }

  /** Silence: drop pending hits, fade the rumble (the loop keeps its node, at zero gain). */
  quiet(t) {
    for (let q = 0; q < this.nC; q++) this.candOf[this.cI[q]] = -1;
    this.nC = 0; this.rollN = 0; this.rAvg = 0;
    if (this.rLast !== 0) { this.rLast = 0; this.rG.gain.setTargetAtTime(0, t, 0.05); }
  }
}

// ------------------------------------------------------------------ live facade (race.js)

let mixer = null;
let on = false;
let want = 0;

function bind() {
  const bus = audio.sfxBus;              // null until audio.js has a context: never create one from here
  if (!bus) return false;
  const ctx = bus.context;
  if (!mixer || mixer.ctx !== ctx) {
    try { mixer = new HitMixer(ctx, bus); } catch (err) { console.warn('[hits] init failed', err); mixer = null; return false; }
  }
  mixer.grow(want);
  return true;
}

export const hits = {
  /** Prepare for a race of n marbles (builds the sample bank if the audio context exists). */
  begin(n = 56) {
    want = Math.max(want, n | 0);
    if (bind()) { mixer.build(); mixer.reset(); mixer.quiet(mixer.ctx.currentTime); }
    on = false;
  },
  /** A contact this physics step. hitKind: physics HIT_*; speed: impact speed; x01: screen x 0..1; vis: on camera;
   *  hl: highlighted marble; other: the other marble (HIT_MARBLE) or -1; v2: marble speed² (rolling rumble). */
  hit(i, hitKind, speed, x01, vis, hl, other, v2) {
    if (on) mixer.consider(i, KMAP[hitKind & 7], speed, x01, vis, hl, other, v2);
  },
  /** Once per rendered frame. active: the race is running (rumble allowed). */
  frame(active) {
    if (!mixer && !bind()) { on = false; return; }
    if (!mixer.ready && !mixer.build(2)) { on = false; return; }   // audio arrived mid-race: build a slice per frame
    const ctx = mixer.ctx;
    const ok = audio.sfxOn && ctx.state === 'running';
    if (ok && on) mixer.flush(ctx.currentTime + 0.01, active);
    else if (!ok && on) mixer.quiet(ctx.currentTime);
    on = ok;
  },
  stop() {
    if (mixer) mixer.quiet(mixer.ctx.currentTime);
    on = false;
  },
  get stats() { return mixer ? mixer.stats : null; },
};

// ------------------------------------------------------------------ offline render (previews / tests)

const KIND_BY_NAME = { marble: K_MARBLE, wall: K_WALL, ramp: K_RAMP, peg: K_PEG, bumper: K_BUMPER, spinner: K_SPINNER };

/**
 * Render collision sounds from an event log into dest on ctx (e.g. an OfflineAudioContext), with exactly the
 * live mixer's rules (thresholds, cooldown, voice cap/stealing, ducking, rumble). Events are bucketed into
 * 60 Hz frames like the game. Returns the mixer stats.
 */
export function renderHits(ctx, dest, events, { offset = 0 } = {}) {
  const m = new HitMixer(ctx, dest);
  m.build();
  let mx = 0;
  for (const e of events) if (e.i + 1 > mx) mx = e.i + 1;
  m.grow(mx + 1);
  const ev = events.slice().sort((a, b) => a.t - b.t);
  const FR = 1 / 60;
  let q = 0;
  const end = ev.length ? ev[ev.length - 1].t + 0.5 : 0;
  for (let ft = 0; ft < end; ft += FR) {
    while (q < ev.length && ev[q].t < ft + FR) {
      const e = ev[q++];
      const k = KIND_BY_NAME[e.kind] ?? K_RAMP;
      const v = e.v || 0;
      m.consider(e.i, k, e.speed, e.x ?? 0.5, e.vis !== 0 && e.vis !== false, !!e.hl, e.other ?? -1, v * v);
    }
    m.flush(offset + ft + FR, true);
  }
  m.quiet(offset + end);
  return m.stats;
}

export default hits;
