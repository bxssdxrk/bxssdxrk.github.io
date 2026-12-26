// js/audio.js — F (audio). ORIGINAL music + announcer SFX, synthesized live with Web Audio.
// No files, no samples, works offline. Tiny lookahead step sequencer (setTimeout + AudioContext time).
//
//   audio.unlock()            create/resume the shared AudioContext (call from a tap; iOS)
//   audio.ctx                 shared AudioContext (fx.js sfx can reuse it)
//   audio.sfxBus              input node on that context for outside SFX (fx.js): gets SFX on/off + volume + the limiter
//   audio.playMusic(name)     'menu' | 'race' | 'finale' | null — crossfades
//   audio.setIntensity(x)     0..1 — race theme speeds up (+20% max) and adds layers
//   audio.pauseMusic() / resumeMusic()   freeze the sequencer (game pause overlay)
//   audio.fanfare()           victory fanfare (in the key of what's playing), ducks the music
//   audio.stinger(name)       'womp' | 'airhorn' | 'bassdrop' | 'riser' | 'fill'
//   audio.callout(count)      announcer layer for elimination callouts (escalates with count)
//   audio.musicOn / sfxOn, setMusicOn(b) / setSfxOn(b)               localStorage 'mr.music' / 'mr.sfx'
//   audio.musicVolume / sfxVolume, setMusicVolume(v) / setSfxVolume(v) 0..1, 'mr.musicVol' / 'mr.sfxVol'
//   audio.onChange(fn)
//
// Signal flow (gain staging: every bus lands around -15 LUFS at default volumes):
//   music voices → theme mix/fade ─┬→ music bus → music vol → duck ─────────────────┐
//          lead/arp sends → ping-pong tempo echo ┘                                    │
//          theme reverb send → music rev vol → duck ─→ shared convolver reverb ──────┤
//   SFX voices (+ fx.js via sfxBus) → sfx bus → sfx vol ─┬────────────────────────────┤
//                                                         └→ reverb send              ├→ master
//   fanfare → fan bus → fan vol (max of music/sfx) ──────┴→ reverb send ──────────────┘
//   master → low cut 40 Hz → -2 dB dip @240 Hz (iPad boom) → -3 dB high shelf @7 kHz (harsh)
//          → DynamicsCompressor as brickwall-ish limiter → soft clipper (ceiling -1.6 dBFS) → out

const LS_MUSIC = 'mr.music';
const LS_SFX = 'mr.sfx';
const LS_MVOL = 'mr.musicVol';
const LS_SVOL = 'mr.sfxVol';
const DEF_MVOL = 0.8;
const DEF_SVOL = 0.9;
const LOOKAHEAD = 0.16;   // seconds scheduled ahead
const TICK_MS = 25;       // scheduler wake-up period

// mix levels (tuned with the offline loudness meter in dev/F-audio.html)
const MUSIC_BUS = 0.62;
const SFX_BUS = 0.78;
const FAN_BUS = 0.5;
const MASTER = 1.0;
const SFX_REV = 0.10;
const FAN_REV = 0.22;
const REV_WET = 0.55;
const ECHO_WET = 0.24;
const CLIP_KNEE = 0.6;
const CLIP_CEIL = 0.83;   // soft clipper never outputs above this (-1.6 dBFS)

const taper = (v) => v * v;   // slider → gain (0.5 ≈ -12 dB, feels even on a slider)

// ------------------------------------------------------------------ note helpers

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function midi(name) {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error('audio: bad note ' + name);
  return 12 * (+m[3] + 1) + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
const mf = (n) => 440 * Math.pow(2, (n - 69) / 12);

// Melody notation: 16 tokens per bar, bars split by '|'. Note = new note, '-' = hold, '.' = rest.
function parseMelody(src) {
  const bars = src.split('|').map((b) => b.trim().split(/\s+/));
  const ev = new Array(bars.length * 16).fill(null);
  let last = null;
  let step = 0;
  bars.forEach((b, i) => {
    if (b.length !== 16) throw new Error(`audio: melody bar ${i + 1} has ${b.length} steps`);
    for (const tok of b) {
      if (tok === '-') { if (last) last.len++; } else if (tok === '.') last = null;
      else { last = { n: midi(tok), len: 1 }; ev[step] = last; }
      step++;
    }
  });
  return ev;
}
function parseChords(src) {
  return src.trim().split(/\s+/).map((s) => {
    const m = /^([A-G])(#|b)?(m?)$/.exec(s);
    const r = (PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
    return { r, t: m[3] ? [0, 3, 7] : [0, 4, 7] };
  });
}
const wrap = (pc, lo) => lo + ((((pc - lo) % 12) + 12) % 12);   // lowest note of pitch class pc that is >= lo
const rootIn = (ch, lo) => wrap(ch.r, lo);
const chordIn = (ch, lo) => ch.t.map((i) => wrap(ch.r + i, lo)).sort((a, b) => a - b);

function softClipCurve() {
  // input is pre-scaled by 0.5, so x = 1 means amplitude 2. Linear up to CLIP_KNEE, then a tanh knee
  // that approaches CLIP_CEIL and never passes it (safety net after the limiter; rarely engaged).
  const n = 4096, c = new Float32Array(n), w = CLIP_CEIL - CLIP_KNEE;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const v = Math.abs(x) * 2;
    const y = v < CLIP_KNEE ? v : CLIP_KNEE + w * Math.tanh((v - CLIP_KNEE) / w);
    c[i] = Math.sign(x) * y;
  }
  return c;
}
let driveCurveCache = null;
function driveCurve() {
  if (driveCurveCache) return driveCurveCache;
  const n = 1024;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * 3) / Math.tanh(3); }
  return (driveCurveCache = c);
}
// Algorithmic room: stereo decaying noise that darkens as it decays (one-pole lowpass sweeping down),
// a few early reflections, 14 ms pre-delay. RT60 ~1.5 s.
function makeImpulse(c, secs = 1.9, rt60 = 1.5) {
  const sr = c.sampleRate, n = Math.floor(secs * sr), pre = Math.floor(0.014 * sr);
  const b = c.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / sr, k = t / secs;
      const a = 0.75 - 0.62 * Math.min(1, k * 1.6);   // brightness: 0.75 → 0.13
      lp += a * ((Math.random() * 2 - 1) - lp);
      const fadeOut = i > n - sr * 0.05 ? (n - i) / (sr * 0.05) : 1;
      d[i] = lp * Math.exp((-6.9 * t) / rt60) * fadeOut;
    }
    for (const [ms, g] of [[9, 0.5], [17, -0.4], [23, 0.33], [31, -0.28], [44, 0.22], [57, -0.16]]) {
      const i = pre + Math.floor(((ms + ch * 3.1) / 1000) * sr);
      if (i < n) d[i] += g * 0.6;
    }
  }
  return b;
}

// Theme keys, for SFX that should sit in the music's key.
const KEYS = { menu: { tonic: 5, minor: false }, race: { tonic: 9, minor: true }, finale: { tonic: 2, minor: true } };
const DEFAULT_KEY = KEYS.race;

// ------------------------------------------------------------------ engine (one per AudioContext; also used offline for tests)

class Engine {
  constructor(c, { clip = true } = {}) {
    this.c = c;
    // ---- output chain
    this.master = this._gain(MASTER);
    const hp = this._filt('highpass', 40, 0.7);
    const dip = this._filt('peaking', 240, 0.9); dip.gain.value = -2;
    const shelf = this._filt('highshelf', 7000, 0.7); shelf.gain.value = -3;
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -6; lim.knee.value = 2; lim.ratio.value = 20;
    lim.attack.value = 0.001; lim.release.value = 0.12;
    this.lim = lim;
    this.master.connect(hp); hp.connect(dip); dip.connect(shelf); shelf.connect(lim);
    if (clip) {
      const pre = this._gain(0.5);
      const ws = c.createWaveShaper(); ws.curve = softClipCurve(); ws.oversample = 'none';
      lim.connect(pre); pre.connect(ws); ws.connect(c.destination);
    } else lim.connect(c.destination);

    // ---- shared reverb
    this.revIn = this._gain(1);
    const revHp = this._filt('highpass', 280, 0.7), revLp = this._filt('lowpass', 7500, 0.7);
    this.rev = c.createConvolver(); this.rev.buffer = makeImpulse(c);
    const revOut = this._gain(REV_WET);
    this.revIn.connect(revHp); revHp.connect(revLp); revLp.connect(this.rev); this.rev.connect(revOut); revOut.connect(this.master);

    // ---- music: bus → user volume → duck → master; theme reverb sends get the same volume + duck
    this.music = this._gain(MUSIC_BUS);
    this.musicVol = this._gain(1);
    this.duckG = this._gain(1);
    // time-warp low-pass (race slow-mo makes the music sound muffled / underwater, see setTimeWarp)
    this.warpLP = this._filt('lowpass', 20000, 0.9);
    this.music.connect(this.musicVol); this.musicVol.connect(this.warpLP); this.warpLP.connect(this.duckG); this.duckG.connect(this.master);
    this.musicRev = this._gain(MUSIC_BUS);
    this.musicRevVol = this._gain(1);
    this.duckRev = this._gain(1);
    this.musicRev.connect(this.musicRevVol); this.musicRevVol.connect(this.duckRev); this.duckRev.connect(this.revIn);

    // ---- sfx + fanfare buses
    this.sfx = this._gain(SFX_BUS);        // our own SFX voices
    this.sfxIn = this._gain(1);            // outside SFX (fx.js) at unity
    this.sfxVol = this._gain(1);
    this.sfx.connect(this.sfxVol); this.sfxIn.connect(this.sfxVol); this.sfxVol.connect(this.master);
    const sr = this._gain(SFX_REV); this.sfxVol.connect(sr); sr.connect(this.revIn);
    this.fan = this._gain(FAN_BUS);
    this.fanVol = this._gain(1);
    this.fan.connect(this.fanVol); this.fanVol.connect(this.master);
    const fr = this._gain(FAN_REV); this.fanVol.connect(fr); fr.connect(this.revIn);

    // ---- tempo-synced ping-pong echo for leads/arps (persistent nodes, cheap): L at T, R at 2T, L at 3T…
    this.echoIn = this._gain(1);
    this.echoA = c.createDelay(1.5); this.echoB = c.createDelay(1.5);
    this.echoA.delayTime.value = this.echoB.delayTime.value = 0.29;
    const elp = this._filt('lowpass', 2800, 0.6), ehp = this._filt('highpass', 350, 0.6), efb = this._gain(0.38);
    const eL = this._pan(-0.6), eR = this._pan(0.6), eout = this._gain(ECHO_WET), eRg = this._gain(0.8);
    this.echoIn.connect(this.echoA); this.echoA.connect(elp); elp.connect(ehp);
    ehp.connect(eL); ehp.connect(this.echoB); this.echoB.connect(eRg); eRg.connect(eR); this.echoB.connect(efb); efb.connect(this.echoA);
    eL.connect(eout); eR.connect(eout); eout.connect(this.music);
    const erv = this._gain(0.5); eout.connect(erv); erv.connect(this.musicRev);

    // one shared noise buffer for every drum/sweep
    const len = (c.sampleRate * 2) | 0;
    this.nbuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.nbuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.seqs = [];
    this.cur = null;
    this.I = 0;   // smoothed intensity
    this.It = 0;  // target intensity
  }

  // user volume / on-off / pause → bus gains. Immediate (no ramp) when tau is 0.
  levels({ musicOn = true, sfxOn = true, musicVol = DEF_MVOL, sfxVol = DEF_SVOL, paused = false }, tau = 0.05) {
    const m = musicOn && !paused ? taper(musicVol) : 0, s = sfxOn ? taper(sfxVol) : 0;
    const f = Math.max(musicOn ? taper(musicVol) : 0, s);
    const t = this.c.currentTime;
    for (const [node, v] of [[this.musicVol, m], [this.musicRevVol, m], [this.sfxVol, s], [this.fanVol, f]]) {
      const p = node.gain;
      if (!tau) { p.value = v; continue; }
      p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.setTargetAtTime(v, t, tau);
    }
  }
  key() { return (this.cur && KEYS[this.cur.name]) || DEFAULT_KEY; }
  setEcho(sec, t) { for (const d of [this.echoA, this.echoB]) d.delayTime.setTargetAtTime(sec, t, 0.08); }

  // ---- node helpers
  _end(src, nodes) { src.onended = () => { for (const n of nodes) { try { n.disconnect(); } catch (_) { /* gone */ } } }; }
  _osc(type, f, t) { const o = this.c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); return o; }
  _gain(v = 0) { const g = this.c.createGain(); g.gain.value = v; return g; }
  _filt(type, f, q = 0.7) { const b = this.c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
  _pan(p) {
    if (typeof this.c.createStereoPanner !== 'function') return this._gain(1);
    const s = this.c.createStereoPanner(); s.pan.value = p; return s;
  }
  _noise(t, dur) {
    const s = this.c.createBufferSource();
    s.buffer = this.nbuf; s.loop = true;
    s.start(t, Math.random() * 1.5); s.stop(t + dur);
    return s;
  }
  // delayed vibrato on every osc's detune (only for held notes)
  _vibrato(oscs, t, dur, cents = 9, rate = 5.6) {
    if (dur < 0.24) return null;
    const lfo = this._osc('sine', rate, t), lg = this._gain(0);
    lg.gain.setValueAtTime(0, t); lg.gain.setValueAtTime(0, t + 0.12); lg.gain.linearRampToValueAtTime(cents, t + Math.min(dur, 0.45));
    lfo.connect(lg); for (const o of oscs) lg.connect(o.detune);
    lfo.start(t); lfo.stop(t + dur + 0.3);
    this._end(lfo, [lfo, lg]);
    return lfo;
  }

  // ---- drums
  kick(out, t, v = 1) {
    const o = this._osc('sine', 190, t), g = this._gain();
    o.frequency.exponentialRampToValueAtTime(62, t + 0.06);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.3);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.002); g.gain.setTargetAtTime(0, t + 0.04, 0.075);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.5); this._end(o, [o, g]);
    // click so small speakers hear the beat
    const n = this._noise(t, 0.03), f = this._filt('bandpass', 3200, 0.8), ng = this._gain();
    ng.gain.setValueAtTime(v * 0.3, t); ng.gain.setTargetAtTime(0, t, 0.006);
    n.connect(f); f.connect(ng); ng.connect(out); this._end(n, [n, f, ng]);
  }
  snare(out, t, v = 0.5) {
    const n = this._noise(t, 0.25), f = this._filt('highpass', 1300), lp = this._filt('lowpass', 9000), g = this._gain();
    g.gain.setValueAtTime(v * 0.6, t); g.gain.setTargetAtTime(0, t + 0.01, 0.05);
    n.connect(f); f.connect(lp); lp.connect(g); g.connect(out); this._end(n, [n, f, lp, g]);
    const o = this._osc('triangle', 220, t), og = this._gain();
    o.frequency.exponentialRampToValueAtTime(160, t + 0.08);
    og.gain.setValueAtTime(v * 0.55, t); og.gain.setTargetAtTime(0, t, 0.035);
    o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.22); this._end(o, [o, og]);
  }
  clap(out, t, v = 0.4) {
    const n = this._noise(t, 0.3), f = this._filt('bandpass', 1350, 0.9), g = this._gain();
    g.gain.setValueAtTime(0, t);
    for (let k = 0; k < 3; k++) { g.gain.setValueAtTime(v, t + k * 0.011); g.gain.setTargetAtTime(v * 0.1, t + k * 0.011 + 0.001, 0.004); }
    g.gain.setValueAtTime(v, t + 0.033); g.gain.setTargetAtTime(0, t + 0.034, 0.055);
    n.connect(f); f.connect(g); g.connect(out); this._end(n, [n, f, g]);
  }
  hat(out, t, v = 0.12, open = false) {
    const dur = open ? 0.32 : 0.06;
    const n = this._noise(t, dur), f = this._filt('highpass', 7000), pk = this._filt('peaking', 10000, 1), g = this._gain();
    pk.gain.value = 3;
    g.gain.setValueAtTime(v, t); g.gain.setTargetAtTime(0, t, open ? 0.07 : 0.014);
    n.connect(f); f.connect(pk); pk.connect(g); g.connect(out); this._end(n, [n, f, pk, g]);
  }
  crash(out, t, v = 0.15, len = 1.6) {
    const n = this._noise(t, len), f = this._filt('highpass', 3800), lp = this._filt('lowpass', 11000), g = this._gain();
    lp.frequency.setValueAtTime(12000, t); lp.frequency.setTargetAtTime(5000, t, len / 3);
    g.gain.setValueAtTime(v, t); g.gain.setTargetAtTime(0, t + 0.02, len / 4);
    n.connect(f); f.connect(lp); lp.connect(g); g.connect(out); this._end(n, [n, f, lp, g]);
  }
  tom(out, t, f0 = 120, v = 0.4) {
    const o = this._osc('sine', f0 * 1.7, t), g = this._gain();
    o.frequency.exponentialRampToValueAtTime(f0, t + 0.05);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.82, t + 0.4);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.002); g.gain.setTargetAtTime(0, t + 0.02, 0.11);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.7); this._end(o, [o, g]);
    const o2 = this._osc('triangle', f0 * 2.1, t), g2 = this._gain();
    g2.gain.setValueAtTime(v * 0.25, t); g2.gain.setTargetAtTime(0, t, 0.04);
    o2.connect(g2); g2.connect(out); o2.start(t); o2.stop(t + 0.25); this._end(o2, [o2, g2]);
  }
  // fast snare + tom roll ending on a crash; sd = time between hits
  fill(out, t, sd = 0.08, v = 0.5, hits = 12) {
    const toms = [230, 190, 150, 115];
    for (let i = 0; i < hits; i++) {
      const k = i / (hits - 1), tt = t + i * sd;
      if (i >= hits - 4) this.tom(out, tt, toms[i - (hits - 4)], v * 0.9);
      else this.snare(out, tt, v * (0.35 + 0.65 * k));
    }
    const end = t + hits * sd;
    this.crash(out, end, v * 0.35); this.kick(out, end, v * 1.6);
    return end;
  }

  // ---- tonal voices
  // bass: saw + detuned square through a resonant lowpass that snaps down from 3× cut (pluck-y "wow" per note)
  bass(out, t, n, dur, v = 0.3, cut = 800, pump = false) {
    const f = mf(n);
    const o1 = this._osc('sawtooth', f, t), o2 = this._osc('square', f, t), lp = this._filt('lowpass', cut * 3, 2.2), g = this._gain();
    o2.detune.value = 7;
    const sub = this._gain(0.5);
    lp.frequency.setValueAtTime(cut * 3, t); lp.frequency.setTargetAtTime(cut, t + 0.005, 0.05);
    g.gain.setValueAtTime(0, t);
    if (pump) { g.gain.linearRampToValueAtTime(v * 0.35, t + 0.006); g.gain.linearRampToValueAtTime(v, t + 0.06); } else g.gain.linearRampToValueAtTime(v, t + 0.006);
    g.gain.setTargetAtTime(0, t + dur, 0.02);
    o1.connect(lp); o2.connect(sub); sub.connect(lp); lp.connect(g); g.connect(out);
    o1.start(t); o2.start(t); o1.stop(t + dur + 0.16); o2.stop(t + dur + 0.16);
    this._end(o1, [o1, o2, sub, lp, g]);
  }
  // kind: 'saw' (supersaw lead), 'chip' (detuned squares), 'brass' (filter-swept saws). Every note gets a
  // soft attack, a per-note filter sweep (opens on the attack, settles lower) and delayed vibrato on held notes.
  lead(out, send, t, n, dur, v = 0.1, kind = 'saw') {
    const f = mf(n);
    const lp = this._filt('lowpass', 3000, 1.1), g = this._gain();
    const oscs = [];
    let attack = 0.008, sus = 0.75, rel = 0.08, f0, fpk, fsus, tau = 0.09, vib = 9;
    if (kind === 'chip') {
      for (const dt of [-7, 7]) { const o = this._osc('square', f, t); o.detune.value = dt; oscs.push(o); }
      attack = 0.005; sus = 0.6; rel = 0.05; vib = 12;
      f0 = f * 2; fpk = Math.min(9000, f * 10); fsus = Math.min(5500, f * 5.5);
    } else if (kind === 'brass') {
      for (const dt of [-10, 0, 10]) { const o = this._osc('sawtooth', f, t); o.detune.value = dt; oscs.push(o); }
      oscs.push(this._osc('square', f / 2, t));
      attack = 0.03; sus = 0.85; rel = 0.14; tau = 0.16; vib = 7;
      f0 = Math.max(260, f * 0.9); fpk = Math.min(5200, f * 7); fsus = Math.min(3000, f * 3.6);
    } else {
      for (const dt of [-14, 0, 14]) { const o = this._osc('sawtooth', f, t); o.detune.value = dt; oscs.push(o); }
      f0 = f * 1.4; fpk = Math.min(8000, f * 8); fsus = Math.min(4400, f * 4.5);
    }
    lp.frequency.setValueAtTime(f0, t);
    lp.frequency.exponentialRampToValueAtTime(fpk, t + attack + 0.012);
    lp.frequency.setTargetAtTime(fsus, t + attack + 0.012, tau);
    const mix = this._gain(1 / oscs.length + 0.12);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + attack);
    g.gain.setTargetAtTime(v * sus, t + attack, 0.08);
    g.gain.setTargetAtTime(0, t + Math.max(dur, attack), rel / 3);
    const stop = t + Math.max(dur, attack) + rel * 2 + 0.04;
    for (const o of oscs) { o.connect(mix); o.start(t); o.stop(stop); }
    this._vibrato(oscs, t, dur, vib);
    mix.connect(lp); lp.connect(g); g.connect(out); if (send) g.connect(send);
    this._end(oscs[0], [...oscs, mix, lp, g]);
  }
  // pluck: short note, filter closes from `cut` toward the fundamental as it decays (no raw beep)
  pluck(out, send, t, n, v = 0.06, type = 'square', decay = 0.1, cut = 3200) {
    const f = mf(n), o = this._osc(type, f, t), lp = this._filt('lowpass', cut, 1.4), g = this._gain();
    lp.frequency.setValueAtTime(cut, t); lp.frequency.setTargetAtTime(Math.min(cut, Math.max(f * 1.6, 400)), t + 0.004, decay * 0.7);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.003); g.gain.setTargetAtTime(0, t + 0.004, decay / 3);
    o.connect(lp); lp.connect(g); g.connect(out); if (send) g.connect(send);
    o.start(t); o.stop(t + decay * 2.2 + 0.05); this._end(o, [o, lp, g]);
  }
  // pad: four detuned saws per note (chorus), split hard-ish left/right, slow attack + slow filter swell
  pad(outL, outR, t, notes, dur, v = 0.05, cut = 1000) {
    const all = [];
    [[outL, [-12, 4]], [outR, [-4, 12]]].forEach(([out, dts]) => {
      const lp = this._filt('lowpass', cut, 1), g = this._gain();
      lp.frequency.setValueAtTime(cut * 0.55, t); lp.frequency.linearRampToValueAtTime(cut * 1.3, t + dur);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.3);
      g.gain.setValueAtTime(v, t + dur); g.gain.setTargetAtTime(0, t + dur, 0.18);
      for (const n of notes) {
        for (const dt of dts) {
          const o = this._osc('sawtooth', mf(n), t); o.detune.value = dt;
          o.connect(lp); o.start(t); o.stop(t + dur + 1.0); all.push(o);
        }
      }
      lp.connect(g); g.connect(out); all.push(lp, g);
    });
    this._end(all[0], all);
  }

  // ---- mix helpers
  duck(t, depth, hold, release = 0.6) {
    for (const p of [this.duckG.gain, this.duckRev.gain]) {
      p.cancelScheduledValues(t);
      p.setTargetAtTime(depth, t, 0.025);
      p.setTargetAtTime(1, t + hold, release / 3);
    }
  }

  // ---- themes / sequencer
  startTheme(name, t, fadeIn = 0.5) {
    const th = THEMES[name];
    const q = new Seq(this, name, th, t);
    q.setLevel(t, 0, 1, fadeIn);
    this.setEcho(th.echo, t);
    this.seqs.push(q);
    this.cur = q;
    return q;
  }
  stopTheme(q, t, fade = 0.9) {
    if (!q || q.stopAt !== Infinity) return;
    q.setLevel(t, null, 0, fade);
    q.stopAt = t + fade;
    if (this.cur === q) this.cur = null;
  }
  schedule(until) {
    const now = this.c.currentTime;
    for (let i = this.seqs.length - 1; i >= 0; i--) {
      const q = this.seqs[i];
      if (q.stopAt !== Infinity && now > q.stopAt + 3) { q.dispose(); this.seqs.splice(i, 1); continue; }
      q.schedule(until);
    }
  }

  // ---- fanfare + stingers
  fanfare(t) {
    const out = this.fan, k = this.key();
    // written in C major; moved to the playing theme's major key (minor themes → their relative major)
    const home = (k.tonic + (k.minor ? 3 : 0)) % 12, x = home <= 4 ? home : home - 12;
    const mel = [[0, 72, 0.11], [0.12, 76, 0.11], [0.24, 79, 0.11], [0.36, 84, 0.42], [0.84, 81, 0.12], [0.98, 84, 0.12], [1.12, 83, 0.12], [1.26, 86, 0.12], [1.4, 88, 1.7]];
    for (const [d, n, len] of mel) { this.lead(out, null, t + d, n + x, len, 0.15, 'brass'); this.lead(out, null, t + d, n + x + 12, len, 0.03, 'chip'); }
    const chords = [[0, 0.78, [60, 64, 67], 48], [0.84, 0.26, [60, 65, 69], 41], [1.12, 0.26, [59, 62, 67], 43], [1.4, 1.75, [55, 60, 64, 67, 72], 36]];
    for (const [d, len, notes, b] of chords) {
      for (const n of notes) this.lead(out, null, t + d, n + x, len, 0.05, 'brass');
      this.bass(out, t + d, b + 12 + x, len, 0.3, 700);
    }
    this.crash(out, t, 0.18); this.kick(out, t, 0.8);
    this.tom(out, t + 0.36, 95, 0.5);
    for (let i = 0; i < 12; i++) this.tom(out, t + 0.86 + i * 0.045, 92, 0.12 + i * 0.03);   // timpani roll
    this.kick(out, t + 1.4, 1); this.crash(out, t + 1.4, 0.3, 2.4); this.tom(out, t + 1.4, 80, 0.7);
    this.duck(t, 0.12, 3.2, 1.2);
    return 3.4;
  }
  womp(out, t, v = 1) {
    // sad trombone: three droopy "womps" sliding down a half step each, the long last one lands on the
    // music's tonic, then sags and wobbles
    const L = wrap(this.key().tonic, 50);
    const notes = [[0, L + 2, 0.34], [0.4, L + 1, 0.34], [0.8, L, 1.15]];
    notes.forEach(([d, n, len], i) => {
      const tt = t + d, last = i === notes.length - 1, f = mf(n);
      const lp = this._filt('lowpass', 260, 7), g = this._gain(), mix = this._gain(0.45);
      const oscs = [this._osc('sawtooth', f, tt), this._osc('sawtooth', f, tt)];
      oscs[0].detune.value = -12; oscs[1].detune.value = 12;
      for (const o of oscs) {
        o.detune.setValueAtTime(o.detune.value + 45, tt);
        o.detune.linearRampToValueAtTime(o.detune.value - 30, tt + len * 0.8);
        if (last) o.detune.linearRampToValueAtTime(-320, tt + len);
      }
      // wah: filter opens then closes
      lp.frequency.setValueAtTime(260, tt); lp.frequency.exponentialRampToValueAtTime(1500, tt + 0.09); lp.frequency.exponentialRampToValueAtTime(450, tt + len);
      g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(0.52 * v, tt + 0.04);
      g.gain.setValueAtTime(0.49 * v, tt + len - 0.06); g.gain.linearRampToValueAtTime(0, tt + len);
      if (last) {
        const lfo = this._osc('sine', 6.5, tt), lg = this._gain(0);
        lg.gain.setValueAtTime(0, tt); lg.gain.linearRampToValueAtTime(35, tt + 0.3);
        lfo.connect(lg); for (const o of oscs) lg.connect(o.detune);
        // the wah also wobbles on the long note
        const lg2 = this._gain(300); lfo.connect(lg2); lg2.connect(lp.frequency);
        lfo.start(tt); lfo.stop(tt + len + 0.05);
        this._end(lfo, [lfo, lg, lg2]);
      }
      for (const o of oscs) { o.connect(mix); o.start(tt); o.stop(tt + len + 0.05); }
      mix.connect(lp); lp.connect(g); g.connect(out);
      this._end(oscs[0], [...oscs, mix, lp, g]);
    });
    return 2.0;
  }
  // stadium air horn: root + fifth (+ sub octave) through a drive and two horn formants.
  // Pitched to the music: the key's root or fifth nearest 450 Hz. pitch = interval ratio on top of that.
  airhorn(out, t, v = 1, pitch = 1) {
    const k = this.key();
    const cands = [k.tonic, k.tonic + 7].flatMap((pc) => [wrap(pc, 60), wrap(pc, 60) + 12, wrap(pc, 60) - 12]);
    let root = 69;
    for (const m of cands) if (Math.abs(mf(m) - 450) < Math.abs(mf(root) - 450)) root = m;
    const f0 = mf(root) * pitch;
    const blasts = [[0, 0.16], [0.23, 0.16], [0.46, 0.8]];
    const inG = this._gain(1), sh = this.c.createWaveShaper();
    sh.curve = driveCurve();
    const b1 = this._filt('bandpass', 1150, 2.5), b2 = this._filt('bandpass', 2600, 3.5), lp = this._filt('lowpass', 3600, 0.7);
    const g1 = this._gain(1.6), g2 = this._gain(1.1), g3 = this._gain(0.35), sum = this._gain(0.42 * v);
    inG.connect(sh); sh.connect(b1); sh.connect(b2); sh.connect(lp);
    b1.connect(g1); b2.connect(g2); lp.connect(g3); g1.connect(sum); g2.connect(sum); g3.connect(sum); sum.connect(out);
    let lastOsc = null;
    const all = [];
    for (const [d, len] of blasts) {
      const tt = t + d, g = this._gain();
      g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(0.5, tt + 0.012);
      g.gain.setValueAtTime(0.5, tt + len - 0.03); g.gain.linearRampToValueAtTime(0, tt + len);
      for (const [ratio, dt] of [[1, -18], [1, 6], [1, 19], [1.4983, -4], [0.5, 3]]) {
        const o = this._osc('sawtooth', f0 * ratio * 0.9, tt);
        o.detune.value = dt;
        o.frequency.exponentialRampToValueAtTime(f0 * ratio, tt + 0.04);   // the scoop up
        if (len > 0.5) o.frequency.linearRampToValueAtTime(f0 * ratio * 0.97, tt + len);
        o.connect(g); o.start(tt); o.stop(tt + len + 0.02);
        all.push(o); lastOsc = o;
      }
      g.connect(inG); all.push(g);
    }
    this._end(lastOsc, [...all, inG, sh, b1, b2, lp, g1, g2, g3, sum]);
    return 1.3;
  }
  bassdrop(out, t, v = 1) {
    const len = 1.8;
    this.kick(out, t, 1 * v);
    const o = this._osc('sine', 130, t), g = this._gain();
    o.frequency.exponentialRampToValueAtTime(34, t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.7 * v, t + 0.02);
    g.gain.setValueAtTime(0.7 * v, t + len * 0.55); g.gain.linearRampToValueAtTime(0, t + len);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + len + 0.05); this._end(o, [o, g]);
    // growl harmonics so small iPad speakers hear the drop too
    const h = this._osc('triangle', 260, t), hs = this.c.createWaveShaper(), hlp = this._filt('lowpass', 1400, 2), hg = this._gain();
    hs.curve = driveCurve();
    h.frequency.exponentialRampToValueAtTime(60, t + len);
    hlp.frequency.setValueAtTime(1400, t); hlp.frequency.exponentialRampToValueAtTime(120, t + len);
    hg.gain.setValueAtTime(0.26 * v, t); hg.gain.linearRampToValueAtTime(0, t + len);
    h.connect(hs); hs.connect(hlp); hlp.connect(hg); hg.connect(out); h.start(t); h.stop(t + len + 0.05);
    this._end(h, [h, hs, hlp, hg]);
    // noise impact
    const n = this._noise(t, 1.4), nf = this._filt('lowpass', 7000, 0.8), ng = this._gain();
    nf.frequency.setValueAtTime(7000, t); nf.frequency.exponentialRampToValueAtTime(250, t + 1.3);
    ng.gain.setValueAtTime(0.5 * v, t); ng.gain.setTargetAtTime(0, t + 0.05, 0.3);
    n.connect(nf); nf.connect(ng); ng.connect(out); this._end(n, [n, nf, ng]);
    this.crash(out, t, 0.22 * v, 2);
    return len + 0.2;
  }
  riser(out, t, len = 1.6, v = 1) {
    const n = this._noise(t, len), bp = this._filt('bandpass', 350, 1.8), ng = this._gain();
    bp.frequency.setValueAtTime(350, t); bp.frequency.exponentialRampToValueAtTime(9000, t + len);
    ng.gain.setValueAtTime(0.02, t); ng.gain.linearRampToValueAtTime(0.5 * v, t + len - 0.02); ng.gain.linearRampToValueAtTime(0, t + len);
    n.connect(bp); bp.connect(ng); ng.connect(out); this._end(n, [n, bp, ng]);
    const oscs = [this._osc('sawtooth', 180, t), this._osc('sawtooth', 180, t)];
    oscs[1].detune.value = 25;
    const lp = this._filt('lowpass', 900, 1), g = this._gain();
    lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(6000, t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09 * v, t + len - 0.02); g.gain.linearRampToValueAtTime(0, t + len);
    for (const o of oscs) { o.frequency.exponentialRampToValueAtTime(1500, t + len); o.connect(lp); o.start(t); o.stop(t + len + 0.02); }
    lp.connect(g); g.connect(out); this._end(oscs[0], [...oscs, lp, g]);
    return len;
  }
  hit(out, t, v = 1) {
    // punchy "ELIMINATED!" impact: kick + snap + brass stab (root/5th/octave/3rd of the music's key) + boom
    const k = this.key(), r = wrap(k.tonic, 55);
    this.kick(out, t, v);
    this.snare(out, t, 0.55 * v);
    this.tom(out, t, 70, 0.6 * v);
    for (const n of [r, r + 7, r + 12, r + 12 + (k.minor ? 3 : 4)]) this.lead(out, null, t, n, 0.2, 0.07 * v, 'brass');
    const n = this._noise(t, 0.35), f = this._filt('lowpass', 8000), g = this._gain();
    f.frequency.setValueAtTime(8000, t); f.frequency.exponentialRampToValueAtTime(600, t + 0.3);
    g.gain.setValueAtTime(0.35 * v, t); g.gain.setTargetAtTime(0, t, 0.07);
    n.connect(f); f.connect(g); g.connect(out); this._end(n, [n, f, g]);
    return 0.5;
  }
  stinger(name, t) {
    const o = this.sfx;
    switch (name) {
      case 'womp': this.duck(t, 0.3, 1.9, 0.8); return this.womp(o, t);
      case 'airhorn': this.duck(t, 0.4, 1.2, 0.5); return this.airhorn(o, t);
      case 'bassdrop': this.duck(t, 0.2, 1.6, 1.0); return this.bassdrop(o, t);
      case 'riser': return this.riser(o, t);
      case 'fill': return this.fill(o, t, 0.075, 0.55) - t + 0.8;
      case 'hit': this.duck(t, 0.4, 0.35, 0.4); return this.hit(o, t);
      default: return 0;
    }
  }
  callout(count, t) {
    const o = this.sfx, k = Math.max(1, count | 0), v = Math.min(1, 0.8 + 0.05 * k);
    this.hit(o, t, v);
    if (k === 1) { this.duck(t, 0.4, 0.45, 0.45); return 0.6; }
    this.airhorn(o, t + 0.04, 0.9 * v);
    if (k === 2) { this.duck(t, 0.32, 1.3, 0.5); return 1.4; }
    // 3+: riser and drum fill building to a second impact
    const boom = t + 1.3;
    this.riser(o, t + 0.2, boom - t - 0.2, 0.8);
    this.fill(o, boom - 12 * 0.055, 0.055, 0.5);
    if (k < 5) { this.duck(t, 0.28, 1.5, 0.7); return 2.2; }
    // 5+: air horn + BASS DROP on the second impact (6+: one more horn, a fourth up)
    this.bassdrop(o, boom, 1);
    this.airhorn(o, boom, 1);
    if (k >= 6) this.airhorn(o, boom + 1.15, 0.9, Math.pow(2, 5 / 12));
    this.duck(t, 0.18, k >= 6 ? 2.9 : 2.3, 1.2);
    return k >= 6 ? 4 : 3.4;
  }
}

class Seq {
  constructor(e, name, th, t0) {
    this.e = e; this.name = name; this.th = th;
    this.step = 0; this.next = t0; this.stopAt = Infinity;
    // voices → mix (theme trim) → out (fade) → music bus; out → reverb send. L/R/hat panners feed mix.
    this.mix = e._gain(th.gain);
    this.out = e._gain(0); this.mix.connect(this.out); this.out.connect(e.music);
    this.rv = e._gain(th.rev); this.out.connect(this.rv); this.rv.connect(e.musicRev);
    this.send = e._gain(0); this.send.connect(e.echoIn);
    this.L = e._pan(-0.45); this.R = e._pan(0.45); this.hats = e._pan(0.25);
    for (const p of [this.L, this.R, this.hats]) p.connect(this.mix);
  }
  setLevel(t, from, to, dur) {
    for (const g of [this.out.gain, this.send.gain]) {
      const cur = from == null ? g.value : from;
      g.cancelScheduledValues(t); g.setValueAtTime(cur, t); g.linearRampToValueAtTime(to, t + dur);
    }
  }
  schedule(until) {
    const now = this.e.c.currentTime;
    if (this.next < now - 0.05) this.next = now + 0.02;   // main thread stalled: skip ahead rather than burst
    while (this.next < until && this.next < this.stopAt) {
      const sd = this.th.stepDur(this);
      this.th.tick(this, this.step, this.next, sd);
      this.next += sd;
      this.step++;
    }
  }
  dispose() { for (const n of [this.mix, this.out, this.rv, this.send, this.L, this.R, this.hats]) { try { n.disconnect(); } catch (_) { /* gone */ } } }
}

// ------------------------------------------------------------------ the music (original compositions)
// Every melody/bass/arp note is from the theme's scale; harmony = the chord list per bar
// (bass = chord root/octave/fifth, arps/pads/stabs = chord tones).

// 🎵 MENU — F major, 124 BPM, swung 16ths. Bouncy chip lead, plucky octave bass, offbeat ukulele-ish stabs.
// 16 bars: A (bars 1-8) then B (bars 9-16: glockenspiel arp + octave sparkle + busier hats). Ends on C → loops to F.
const MENU = {
  bpm: 124,
  echo: (60 / 124) * 0.75,
  gain: 1.2,
  rev: 0.2,
  ch: parseChords('F Dm Bb C F Dm Bb C'),
  mel: parseMelody(`
    A4 . C5 . F5 - . . C5 . F5 . A5 - . . |
    A5 . G5 . F5 - . . D5 . F5 . A5 - . . |
    Bb5 - . . A5 . G5 . F5 - . . D5 . F5 . |
    G5 - - - . . E5 . C5 . D5 . E5 - G5 . |
    A4 . C5 . F5 - . . C5 . F5 . A5 - . . |
    A5 . G5 . F5 - . . A5 . C6 . D6 - . . |
    D6 - . . C6 . Bb5 . A5 - . . G5 . F5 . |
    E5 . G5 . C6 - - - . . G5 . E5 . C5 .`),
  bassPat: { 0: [0, 2], 3: [12, 1], 6: [0, 1], 8: [0, 2], 11: [12, 1], 14: [7, 1] },
  stepDur() { return 60 / this.bpm / 4; },
  tick(q, step, t0, sd) {
    const e = q.e, o = q.mix, s = step % 16, bar = Math.floor(step / 16) % 16, B = bar >= 8, ch = this.ch[bar % 8];
    const t = t0 + (s & 1 ? sd * 0.16 : 0);   // swing
    if (s === 0 || s === 8) e.kick(o, t, 0.8);
    if (s === 10 && bar & 1) e.kick(o, t, 0.4);
    if (s === 4 || s === 12) { e.clap(o, t, 0.36); e.snare(o, t, 0.14); }
    if (bar === 15 && s >= 12) e.snare(o, t, 0.1 + 0.06 * (s - 12));
    if (s % 4 === 2) e.hat(q.hats, t, 0.1);
    else if (B && s & 1) e.hat(q.hats, t, 0.04);
    if (s === 0 && (bar === 0 || bar === 8) && step > 0) e.crash(o, t, 0.1);
    const bp = this.bassPat[s];
    if (bp) e.bass(o, t, rootIn(ch, 38) + bp[0], sd * bp[1] * 0.9, 0.26, 650);
    if (s % 4 === 2) chordIn(ch, 62).forEach((n, i) => e.pluck(i & 1 ? q.R : q.L, null, t, n, 0.03, 'triangle', 0.14, 2600));
    const ev = this.mel[(bar % 8) * 16 + s];
    if (ev) {
      e.lead(o, q.send, t, ev.n, ev.len * sd * 0.9, 0.085, 'chip');
      if (B) e.pluck(o, null, t, ev.n + 12, 0.03, 'triangle', 0.25, 6000);
    }
    if (B && !(s & 1)) {
      const tn = chordIn(ch, 76), k = (s >> 1) % 4;
      e.pluck(k & 1 ? q.R : q.L, q.send, t, [tn[0], tn[1], tn[2], tn[1]][k], 0.034, 'sine', 0.3, 8000);
    }
  },
};

// 🏁 RACE — A minor, 156 BPM (up to +20%), eurobeat/chiptune-EDM. Four-on-the-floor, octave bass,
// supersaw lead. A section = main hook, B section = higher answer + arp riff. E major bar = harmonic-minor
// lift (G# only appears over the E chord).
const RACE = {
  bpm: 156,
  echo: (60 / 156) * 0.75,
  gain: 0.79,
  rev: 0.14,
  ch: parseChords('F G Am Am F G C E'),
  mel: parseMelody(`
    A5 - . A5 - . C6 - . A5 . G5 . F5 . . |
    G5 - . G5 - . B5 - . D6 - . B5 . G5 . |
    A5 - . C6 - . E6 - - - . D6 . C6 . B5 |
    C6 - - - A5 - - - . . E5 . A5 . B5 . |
    C6 - . C6 - . A5 - . C6 . D6 . C6 . . |
    B5 - . B5 - . G5 - . B5 . D6 . E6 . . |
    E6 - . D6 - . C6 - . G5 - . C6 . E6 . |
    B5 - - - G#5 - - - E5 - . . G#5 . B5 .`),
  mel2: parseMelody(`
    F6 - . E6 - . C6 - . A5 - - - . . . |
    B5 . C6 . D6 - . B5 - . G5 - - - . . |
    E6 - . E6 - . D6 - . C6 - . B5 . C6 . |
    A5 - - - - - - - . . . . E5 . A5 . |
    F6 - . E6 - . C6 - . A5 - . C6 . F6 . |
    G6 - . F6 - . D6 - . B5 - . D6 . G6 . |
    E6 - . G6 - . E6 - . C6 - . D6 . E6 . |
    B5 - - - E6 - - - G#5 - - - B5 . E6 .`),
  arpPat: [0, 1, 2, 3, 2, 1, 2, 3],
  bpmAt(I) { return this.bpm * (1 + 0.2 * I); },
  stepDur(q) { return 60 / this.bpmAt(q.e.I) / 4; },
  tick(q, step, t, sd) {
    const e = q.e, o = q.mix;
    e.I += (e.It - e.I) * 0.04;
    const I = e.I, s = step % 16, bar = Math.floor(step / 16) % 16, B = bar >= 8, ch = this.ch[bar % 8];
    if (s === 0) {
      e.setEcho((60 / this.bpmAt(I)) * 0.75, t);                         // echo follows the tempo
      q.mix.gain.setTargetAtTime(this.gain * (1 - 0.07 * I), t, 0.5);    // busier = denser: keep loudness even
    }
    const fillBar = bar === 15 || (bar === 7 && I > 0.4);
    if (s % 4 === 0) e.kick(o, t, 0.9);
    if (fillBar && s >= 12) e.snare(o, t, 0.2 + 0.08 * (s - 12));
    else if (s === 4 || s === 12) { e.snare(o, t, 0.28); e.clap(o, t, 0.3); }
    if (s % 4 === 2) e.hat(q.hats, t, 0.1, true);
    else if (I > 0.45 && s & 1) e.hat(q.hats, t, 0.05);
    else if (I > 0.8) e.hat(q.hats, t, 0.04);
    if (s === 0 && (bar === 0 || bar === 8)) e.crash(o, t, 0.12);
    if (!(s & 1)) e.bass(o, t, rootIn(ch, 40) + (s % 4 === 2 ? 12 : 0), sd * 1.5, 0.27, 550 + 900 * I, s % 4 === 0);
    if (B || I > 0.3) {
      const tn = chordIn(ch, 69);
      tn.push(tn[0] + 12);
      e.pluck(s & 1 ? q.R : q.L, q.send, t, tn[this.arpPat[s % 8]], 0.04 + 0.025 * I, 'square', 0.09, 2400 + 2500 * I);
    }
    const ev = (B ? this.mel2 : this.mel)[(bar % 8) * 16 + s];
    if (ev) {
      e.lead(o, q.send, t, ev.n, ev.len * sd * 0.88, 0.075, 'saw');
      if (I > 0.7) e.lead(o, null, t, ev.n - 12, ev.len * sd * 0.8, 0.03, 'chip');
    }
  },
};

// 🔥 FINALE — D minor, 136 BPM. Big saw pads, 16th pulse bass, driving toms, half-time snare,
// heroic brass melody. A major bars (harmonic minor) for tension. Second pass adds a string ostinato + octave lead.
const FINALE = {
  bpm: 136,
  echo: (60 / 136) * 0.5,
  gain: 1.0,
  rev: 0.24,
  ch: parseChords('Dm Bb Gm A Dm Bb C A'),
  mel: parseMelody(`
    D5 - - - - - - - F5 - - - A5 - - - |
    Bb5 - - - - - - - A5 - - - F5 - - - |
    G5 - - - - - Bb5 - D6 - - - - - - - |
    C#6 - - - - - - - E6 - - - C#6 - - - |
    D6 - - - - - - - A5 - - - F5 - - - |
    F5 - - - D5 - - - F5 - - - Bb5 - - - |
    C6 - - - - - - - G5 - - - E5 - - - |
    A5 - - - - - - - E5 - - - C#5 - - -`),
  toms: { 0: 98, 3: 98, 6: 130, 8: 98, 10: 175, 11: 130, 12: 98, 14: 175 },
  roll: [240, 220, 200, 175, 150, 130, 110, 98],
  ost: [0, 7, 12, 7, 0, 7, 12, 0],   // last step = the chord's third, an octave up
  stepDur() { return 60 / this.bpm / 4; },
  tick(q, step, t, sd) {
    const e = q.e, o = q.mix, s = step % 16, bar = Math.floor(step / 16) % 8, pass = (step >> 7) & 1, ch = this.ch[bar];
    if (s === 0) { const pn = chordIn(ch, 55); pn.push(pn[0] + 12); e.pad(q.L, q.R, t, pn, sd * 16, 0.04, 1000 + 500 * pass); }
    const r = rootIn(ch, 38);
    e.bass(o, t, s === 14 || s === 15 ? r + 7 : r, sd * 0.7, s % 4 === 0 ? 0.26 : 0.15, 480, s % 8 === 0);
    if (bar === 7 && s >= 8) e.tom(o, t, this.roll[s - 8], 0.22 + 0.03 * (s - 8));
    else if (this.toms[s]) e.tom(o, t, this.toms[s], s % 8 === 0 ? 0.36 : 0.24);
    if (s === 0 || s === 8 || (pass && (s === 3 || s === 11))) e.kick(o, t, 0.85);
    if (s === 8) { e.snare(o, t, 0.4); e.clap(o, t, 0.32); }
    if ((bar === 3 || bar === 7) && (s === 12 || s === 14)) e.snare(o, t, 0.25);
    if (!(s & 1)) e.hat(q.hats, t, s % 4 === 2 ? 0.06 : 0.035);
    if (s === 0 && bar % 4 === 0) e.crash(o, t, 0.13, 2);
    if (pass) e.pluck(s & 1 ? q.R : q.L, q.send, t, rootIn(ch, 62) + (s % 8 === 7 ? 12 + ch.t[1] : this.ost[s % 8]), 0.03, 'sawtooth', 0.12, 1800);
    const ev = this.mel[bar * 16 + s];
    if (ev) {
      e.lead(o, q.send, t, ev.n, ev.len * sd * 0.95, 0.09, 'brass');
      if (pass) e.lead(o, null, t, ev.n + 12, ev.len * sd * 0.9, 0.03, 'saw');
    }
  },
};

const THEMES = { menu: MENU, race: RACE, finale: FINALE };

// ------------------------------------------------------------------ loudness meter (dev/test: ITU-R BS.1770 / EBU R128)

function kFilters(sr) {
  // K-weighting = high shelf (+4 dB above ~1.7 kHz) then high pass (~38 Hz), libebur128 formulation
  let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / sr);
  const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf = [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  f0 = 38.13547087602444; Q = 0.5003270373238773; K = Math.tan((Math.PI * f0) / sr);
  a0 = 1 + K / Q + K * K;
  const hp = [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  return [shelf, hp];
}
function biquadRun(x, [b0, b1, b2, a1, a2]) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o;
  }
  return y;
}
// Integrated loudness (gated), max momentary (400 ms) and max short-term (3 s), plus a 100 ms momentary timeline.
function loudness(buf, from = 0, to = Infinity) {
  const sr = buf.sampleRate, [sh, hp] = kFilters(sr);
  const a = Math.max(0, Math.floor(from * sr)), b = Math.min(buf.length, Math.floor(to * sr));
  const chans = [];
  for (let c = 0; c < buf.numberOfChannels; c++) chans.push(biquadRun(biquadRun(buf.getChannelData(c).subarray(a, b), sh), hp));
  const hop = Math.floor(sr * 0.1), n = b - a, nh = Math.floor(n / hop);
  const hopE = new Float64Array(nh);   // energy per 100 ms hop, summed over channels
  for (let h = 0; h < nh; h++) {
    let s = 0;
    for (const d of chans) for (let i = h * hop, e = i + hop; i < e; i++) s += d[i] * d[i];
    hopE[h] = s / hop;
  }
  const L = (z) => (z > 0 ? -0.691 + 10 * Math.log10(z) : -Infinity);
  const win = (k) => { const out = []; for (let h = 0; h + k <= nh; h++) { let s = 0; for (let j = 0; j < k; j++) s += hopE[h + j]; out.push(s / k); } return out; };
  const mom = win(4), st = win(30);
  const abs = mom.filter((z) => L(z) > -70);
  const mean = (arr) => arr.reduce((p, q) => p + q, 0) / (arr.length || 1);
  const rel = L(mean(abs)) - 10;
  const gated = abs.filter((z) => L(z) > rel);
  const r1 = (x) => (Number.isFinite(x) ? +x.toFixed(1) : -99);
  return {
    lufs: r1(L(mean(gated))),
    mMax: r1(Math.max(...mom.map(L))),
    stMax: r1(st.length ? Math.max(...st.map(L)) : L(mean(mom))),
    timeline: mom.map((z) => r1(L(z))),   // momentary loudness every 100 ms (window ends at (i+4)*0.1 s)
  };
}

// ------------------------------------------------------------------ public facade

const listeners = new Set();
const readFlag = (k) => { try { return localStorage.getItem(k) !== '0'; } catch (_) { return true; } };
const writeFlag = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch (_) { /* private mode */ } };
const clamp01 = (x, d) => { const v = +x; return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d; };
const readVol = (k, d) => { try { const s = localStorage.getItem(k); return s == null ? d : clamp01(s, d); } catch (_) { return d; } };
const writeVol = (k, v) => { try { localStorage.setItem(k, String(+v.toFixed(3))); } catch (_) { /* private mode */ } };

let ctx = null;
let eng = null;
let musicOn = readFlag(LS_MUSIC);
let sfxOn = readFlag(LS_SFX);
let musicVol = readVol(LS_MVOL, DEF_MVOL);
let sfxVol = readVol(LS_SVOL, DEF_SVOL);
let paused = false;
let want = null;        // theme the game wants playing (kept while music is off)
let timer = 0;
let primed = false;
let pendingIntensity = 0;   // setIntensity() before the context exists

const hasDoc = typeof document !== 'undefined';
const hidden = () => hasDoc && document.hidden;
const state = () => ({ musicOn, sfxOn, musicVol, sfxVol, paused });
const applyLevels = (tau = 0.05) => { if (eng) eng.levels(state(), tau); };

function ensure() {
  if (eng) return eng;
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AC) return null;
  try { ctx = new AC({ latencyHint: 'interactive' }); } catch (_) { try { ctx = new AC(); } catch (__) { return null; } }
  eng = new Engine(ctx);
  eng.levels(state(), 0);
  eng.It = pendingIntensity;
  return eng;
}
function resume() {
  if (ctx && ctx.state !== 'running' && !hidden()) { try { ctx.resume().catch(() => {}); } catch (_) { /* ignore */ } }
}
function loop() {
  timer = 0;
  if (!eng || hidden() || paused) return;
  try { eng.schedule(ctx.currentTime + LOOKAHEAD); } catch (err) { console.error('audio:', err); }
  if (eng.seqs.length) timer = setTimeout(loop, TICK_MS);
}
function kick() { if (!timer && eng && eng.seqs.length && !hidden() && !paused) loop(); }
function now() { return ctx.currentTime + 0.03; }

function startWanted() {
  if (!eng || !musicOn) return;
  const t = now();
  if (eng.cur && eng.cur.name === want) return;
  if (eng.cur) eng.stopTheme(eng.cur, t, 1.0);
  if (want && THEMES[want]) eng.startTheme(want, t + 0.02, eng.seqs.length ? 0.6 : 0.15);
  kick();
}
function notify() {
  const st = { musicOn, sfxOn, musicVolume: musicVol, sfxVolume: sfxVol };
  for (const fn of listeners) { try { fn(st); } catch (err) { console.error(err); } }
}

export const audio = {
  unlock() {
    if (!ensure()) return;
    resume();
    if (!primed) {
      primed = true;
      try {   // iOS: a silent buffer played inside the gesture fully opens the output
        const b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource();
        s.buffer = b; s.connect(ctx.destination); s.start(0);
      } catch (_) { /* ignore */ }
    }
    startWanted();
  },
  get ctx() { ensure(); return ctx; },
  get sfxBus() { return eng ? eng.sfxIn : null; },
  playMusic(name) {
    want = name && THEMES[name] ? name : null;
    if (!eng && !want) return;
    if (!ensure()) return;
    resume();
    if (!want) { if (eng.cur) eng.stopTheme(eng.cur, now(), 0.8); return; }
    startWanted();
  },
  /** Race slow-mo amount 0..1 (0 = normal, 1 = deepest slow-mo): dips a low-pass on the music. Call per frame. */
  setTimeWarp(k) {
    if (!eng) return;
    const v = Math.max(0, Math.min(1, +k || 0));
    const f = 20000 * Math.pow(700 / 20000, v);   // 20 kHz -> ~700 Hz, exponential so it sounds even
    try { eng.warpLP.frequency.setTargetAtTime(f, ctx.currentTime, 0.03); } catch (e) { /* ignore */ }
  },
  setIntensity(x) {
    const v = Math.max(0, Math.min(1, +x || 0));
    pendingIntensity = v;
    if (eng) eng.It = v;
  },
  get intensity() { return eng ? eng.It : pendingIntensity; },
  pauseMusic() {
    if (paused) return;
    paused = true;
    if (timer) { clearTimeout(timer); timer = 0; }
    applyLevels(0.04);
  },
  resumeMusic() {
    if (!paused) return;
    paused = false;
    if (eng) { const t = ctx.currentTime + 0.05; for (const q of eng.seqs) if (q.next < t) q.next = t; }
    applyLevels(0.06);
    kick();
  },
  get paused() { return paused; },
  fanfare() {
    if (!(musicOn || sfxOn) || !ensure()) return;
    resume();
    eng.fanfare(now());
  },
  stinger(name) {
    if (!sfxOn || !ensure()) return;
    resume();
    eng.stinger(name, now());
  },
  callout(count) {
    if (!sfxOn || !ensure()) return;
    resume();
    eng.callout(count, now());
  },
  get musicOn() { return musicOn; },
  get sfxOn() { return sfxOn; },
  get musicVolume() { return musicVol; },
  get sfxVolume() { return sfxVol; },
  get playing() { return eng && eng.cur ? eng.cur.name : null; },
  setMusicOn(b) {
    musicOn = !!b;
    writeFlag(LS_MUSIC, musicOn);
    if (eng) {
      applyLevels(0.05);
      if (musicOn) startWanted();
      else if (eng.cur) eng.stopTheme(eng.cur, ctx.currentTime, 0.3);   // stop scheduling entirely: no CPU while off
    }
    notify();
  },
  setSfxOn(b) {
    sfxOn = !!b;
    writeFlag(LS_SFX, sfxOn);
    applyLevels(0.03);
    notify();
  },
  setMusicVolume(v) {
    musicVol = clamp01(v, musicVol);
    writeVol(LS_MVOL, musicVol);
    applyLevels(0.04);
    notify();
  },
  setSfxVolume(v) {
    sfxVol = clamp01(v, sfxVol);
    writeVol(LS_SVOL, sfxVol);
    applyLevels(0.04);
    notify();
  },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  // ---- dev/test hook: render something into an OfflineAudioContext and return level + loudness stats.
  // what: 'menu' | 'race' | 'finale' | 'race-ramp' | 'fanfare' | 'stinger:<name>' | 'callout:<n>'
  //       or 'theme+event' (e.g. 'race+callout:6'): the event fires 1 s into the theme, like in a game.
  // opts: intensity, ramp [from, to] (intensity across the render), events [[sec, 'callout:3'], …],
  //       mute 'music' | 'sfx' (measure one layer as it sits in the mix), musicVol, sfxVol (default 0.8 / 0.9),
  //       clip (soft clipper on), keep (return the AudioBuffer as .buffer), timeline (momentary loudness array).
  async _render(what, seconds = 6, opts = {}) {
    const { intensity = 0, clip = true, sampleRate = 44100, keep = false, timeline = false, mute = null } = opts;
    let { ramp = null, events = [] } = opts;
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const oc = new OAC(2, Math.ceil(seconds * sampleRate), sampleRate);
    const e = new Engine(oc, { clip });
    e.levels({ musicOn: mute !== 'music', sfxOn: mute !== 'sfx', musicVol: opts.musicVol ?? DEF_MVOL, sfxVol: opts.sfxVol ?? DEF_SVOL }, 0);
    e.I = e.It = intensity;
    const t0 = 0.05;
    const started = performance.now();
    const fire = (ev, t) => {
      if (ev === 'fanfare') e.fanfare(t);
      else if (ev.startsWith('stinger:')) e.stinger(ev.slice(8), t);
      else if (ev.startsWith('callout:')) e.callout(+ev.slice(8), t);
    };
    let theme = null;
    if (what.includes('+')) { const [th, ev] = what.split('+'); theme = th; events = [[1, ev], ...events]; }
    else if (THEMES[what]) theme = what;
    else if (what === 'race-ramp') { theme = 'race'; ramp = ramp || [0, 1]; }
    else events = [[t0, what], ...events];
    if (ramp) e.I = e.It = ramp[0];
    if (theme) e.startTheme(theme, t0, 0.01);
    events = events.slice().sort((x, y) => x[0] - y[0]);
    for (let tt = 0; tt < seconds;) {
      tt = Math.min(seconds, tt + 0.25);
      if (ramp) e.It = ramp[0] + (ramp[1] - ramp[0]) * (tt / seconds);
      while (events.length && events[0][0] <= tt) { const [et, ev] = events.shift(); e.schedule(et); fire(ev, et); }
      e.schedule(tt);
    }
    const buf = await oc.startRendering();
    let peak = 0, sum = 0, nan = 0, hot = 0;
    const N = buf.length;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < N; i++) {
        const x = d[i];
        if (x !== x) { nan++; continue; }
        const a = x < 0 ? -x : x;
        if (a > peak) peak = a;
        if (a > 0.7) hot++;
        sum += x * x;
      }
    }
    const rms = Math.sqrt(sum / (N * buf.numberOfChannels));
    const ld = nan ? { lufs: NaN, mMax: NaN, stMax: NaN, timeline: [] } : loudness(buf);
    const res = {
      what, seconds, intensity, clip, peak: +peak.toFixed(4), peakDb: +(20 * Math.log10(peak || 1e-9)).toFixed(2),
      rms: +rms.toFixed(4), rmsDb: +(20 * Math.log10(rms || 1e-9)).toFixed(1), lufs: ld.lufs, mMax: ld.mMax, stMax: ld.stMax,
      nan, hotPct: +((100 * hot) / (N * buf.numberOfChannels)).toFixed(3), finalI: +e.I.toFixed(3), ms: Math.round(performance.now() - started),
    };
    if (timeline) res.timeline = ld.timeline;
    if (keep) res.buffer = buf;
    return res;
  },
  _loudness: loudness,
  _themes: THEMES,
};

if (hasDoc) {
  // Stop scheduling (and let the device sleep the audio) while the page is hidden.
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) {
      if (timer) { clearTimeout(timer); timer = 0; }
      try { ctx.suspend().catch(() => {}); } catch (_) { /* ignore */ }
    } else {
      resume();
      kick();
    }
  });
  // iOS can leave the context 'suspended'/'interrupted' (calls, Siri, app switch): any later tap revives it.
  const revive = () => { if (ctx && ctx.state !== 'running') { resume(); kick(); } };
  for (const ev of ['touchend', 'pointerup', 'keydown']) document.addEventListener(ev, revive, { capture: true, passive: true });
}

export default audio;
