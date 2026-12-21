// audio.js — Procedural WebAudio engine for "Vampiro".
// No audio assets: music and every SFX are synthesized from oscillators
// and filtered noise. The AudioContext is created lazily on unlock()
// (call it from the first user gesture) so nothing touches audio before
// the browser allows it. Every public method is guarded: audio must
// never crash the game.

import { AUDIO_DATA } from './assets-data.js?v=20';

const clamp01 = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
};

const midiHz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

// D minor progression: Dm – Bb – F – A  (i – VI – III – V)
// bass: root note (MIDI). pad: chord voicing with smooth voice leading.
// arp: notes the arpeggio walks through.
const CHORDS = [
  { bass: 38, pad: [50, 53, 57], arp: [62, 65, 69, 74, 77] }, // Dm: D2 | D3 F3 A3 | D4 F4 A4 D5 F5
  { bass: 34, pad: [46, 50, 53], arp: [58, 62, 65, 70, 74] }, // Bb: Bb1 | Bb2 D3 F3 | Bb3 D4 F4 Bb4 D5
  { bass: 41, pad: [48, 53, 57], arp: [60, 65, 69, 72, 77] }, // F:  F2 | C3 F3 A3 | C4 F4 A4 C5 F5
  { bass: 33, pad: [49, 52, 57], arp: [61, 64, 69, 73, 76] }, // A:  A1 | C#3 E3 A3 | C#4 E4 A4 C#5 E5
];

// Arpeggio contour over the 8 eighth-notes of a bar (indices into arp[]).
const ARP_PATTERN = [0, 2, 1, 3, 2, 4, 3, 1];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this._musicDuck = null; // internal fade for start/stop, under musicGain
    this._musicFilter = null;
    this._delaySend = null;
    this._noiseBuffer = null;

    this.musicVolume = 0.5;
    this.sfxVolume = 0.8;
    this.muted = false; // v20: silenciar tudo (settings)

    this.bpm = 112;
    this._musicWanted = false;
    this._musicTimer = null;
    this._step = 0; // 16th-note step within the 4-bar loop (0..63)
    this._nextNoteTime = 0;

    this._lastSfxAt = new Map(); // name -> timestamp, for rate limiting
    this._buffers = {}; // sons reais CC0 (Kenney) decodificados; fallback procedural
    this._buffersLoading = false;
  }

  // Create (once) and/or resume the AudioContext. Safe to call from every
  // click/keypress; never throws.
  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this._buildGraph();
      }
      this._loadBuffers();
      if (this.ctx.state === 'suspended') {
        const p = this.ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
      // Music may have been requested before the context existed.
      if (this._musicWanted && !this._musicTimer) this._startScheduler();
    } catch (_) {
      /* audio is optional — swallow everything */
    }
  }

  setVolumes(music, sfx) {
    try {
      if (music !== undefined) this.musicVolume = clamp01(music);
      if (sfx !== undefined) this.sfxVolume = clamp01(sfx);
      this._applyGains();
    } catch (_) {}
  }
  setMuted(muted) { this.muted = !!muted; this._applyGains(); }
  _applyGains() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.musicGain) this.musicGain.gain.setTargetAtTime(this.muted ? 0 : this.musicVolume, t, 0.03);
    if (this.sfxGain) this.sfxGain.gain.setTargetAtTime(this.muted ? 0 : this.sfxVolume, t, 0.03);
  }

  // ---- music ------------------------------------------------------------

  startMusic() {
    try {
      this._musicWanted = true;
      this.unlock(); // no-op if already running; creates ctx if in a gesture
      if (this.ctx && !this._musicTimer) this._startScheduler();
    } catch (_) {}
  }

  stopMusic() {
    try {
      this._musicWanted = false;
      if (this._musicTimer) {
        clearInterval(this._musicTimer);
        this._musicTimer = null;
      }
      // Fade the bus so already-scheduled pad/arp tails don't cut abruptly.
      if (this.ctx && this._musicDuck) {
        const t = this.ctx.currentTime;
        this._musicDuck.gain.cancelScheduledValues(t);
        this._musicDuck.gain.setTargetAtTime(0, t, 0.08);
      }
    } catch (_) {}
  }

  get musicPlaying() {
    return this._musicTimer !== null;
  }

  _startScheduler() {
    if (!this.ctx || this._musicTimer) return; // idempotent
    const t = this.ctx.currentTime;
    this._musicDuck.gain.cancelScheduledValues(t);
    this._musicDuck.gain.setTargetAtTime(1, t, 0.15); // gentle fade-in
    this._step = 0;
    this._nextNoteTime = t + 0.06;
    // Lookahead scheduler: tick every 100ms, schedule notes ~0.28s ahead
    // so timing stays sample-accurate even if the main thread hiccups.
    this._musicTimer = setInterval(() => this._schedulerTick(), 100);
    this._schedulerTick();
  }

  _schedulerTick() {
    try {
      if (!this.ctx) return;
      // If the tab was hidden and the timer was throttled, don't burst
      // out a pile of stale notes — just pick up from "now".
      if (this._nextNoteTime < this.ctx.currentTime - 0.1) {
        this._nextNoteTime = this.ctx.currentTime + 0.05;
      }
      const secondsPerStep = 60 / this.bpm / 4; // 16th notes
      while (this._nextNoteTime < this.ctx.currentTime + 0.28) {
        this._scheduleStep(this._step, this._nextNoteTime);
        this._nextNoteTime += secondsPerStep;
        this._step = (this._step + 1) % 64; // 4 bars x 16 steps
      }
    } catch (_) {}
  }

  _scheduleStep(step, time) {
    const bar = Math.floor(step / 16);
    const stepInBar = step % 16;
    const chord = CHORDS[bar];
    const stepDur = 60 / this.bpm / 4;
    const barDur = stepDur * 16;

    // Pad: whole-bar chord, two detuned triangles per note through the
    // dark lowpass, slow attack, slight overlap into the next bar.
    if (stepInBar === 0) {
      for (const note of chord.pad) {
        for (const detune of [-6, 6]) {
          this._tone({
            dest: this._musicFilter, type: 'triangle', freq: midiHz(note),
            detune, start: time, dur: barDur + 0.4,
            attack: 0.5, release: 0.6, gain: 0.045,
          });
        }
      }
      // A breath of the root an octave up keeps laptop speakers honest.
      this._tone({
        dest: this._musicFilter, type: 'sine', freq: midiHz(chord.bass + 12),
        start: time, dur: barDur, attack: 0.4, release: 0.5, gain: 0.03,
      });
    }

    // Bass: long root on 1 and 3, a fifth pickup late in the bar.
    if (stepInBar === 0 || stepInBar === 8) {
      this._bassNote(chord.bass, time, stepDur * 7.5);
    } else if (stepInBar === 12) {
      this._bassNote(chord.bass + 7, time, stepDur * 3, 0.7);
    } else if (stepInBar === 14 && bar === 3) {
      // Dominant bar pushes back to the tonic.
      this._bassNote(chord.bass + 12, time, stepDur * 2, 0.6);
    }

    // Arpeggio: one soft pluck per eighth note, fed into the echo.
    if (stepInBar % 2 === 0) {
      const idx = ARP_PATTERN[stepInBar / 2];
      const freq = midiHz(chord.arp[idx]);
      const accent = stepInBar === 0 ? 1 : 0.75;
      this._tone({
        dest: this._musicFilter, send: this._delaySend, type: 'triangle',
        freq, start: time, dur: 0.42, attack: 0.005, release: 0.4,
        gain: 0.075 * accent,
      });
      // Faint octave shimmer on the pluck.
      this._tone({
        dest: this._musicFilter, send: this._delaySend, type: 'sine',
        freq: freq * 2, start: time, dur: 0.25, attack: 0.005,
        release: 0.24, gain: 0.018 * accent,
      });
    }

    // Barely-there pulse: soft kick on 1 & 3, whisper hat on 2 & 4.
    if (stepInBar === 0 || stepInBar === 8) {
      this._tone({
        dest: this._musicDuck, type: 'sine', freq: 110, freqEnd: 42,
        start: time, dur: 0.16, attack: 0.002, release: 0.15, gain: 0.14,
      });
    }
    if (stepInBar === 4 || stepInBar === 12) {
      this._noise({
        dest: this._musicDuck, start: time, dur: 0.04, gain: 0.012,
        filterType: 'highpass', freq: 7000,
      });
    }
  }

  _bassNote(midi, time, dur, level = 1) {
    // Sine fundamental + triangle octave: deep but audible on small speakers.
    this._tone({
      dest: this._musicDuck, type: 'sine', freq: midiHz(midi),
      start: time, dur, attack: 0.01, release: Math.min(0.25, dur * 0.4),
      gain: 0.20 * level,
    });
    this._tone({
      dest: this._musicFilter, type: 'triangle', freq: midiHz(midi + 12),
      start: time, dur: dur * 0.9, attack: 0.01,
      release: Math.min(0.2, dur * 0.35), gain: 0.05 * level,
    });
  }

  // Sons reais (Kenney CC0), embutidos em base64 em assets-data.js
  // (publicação só aceita texto); fallback pro arquivo em assets/audio/,
  // depois pro SFX procedural. Carrega uma vez, em segundo plano.
  _loadBuffers() {
    if (this._buffersLoading || !this.ctx) return;
    this._buffersLoading = true;
    const files = {
      hit: 'sfx_hit', kill: 'sfx_kill', pickup: 'sfx_pickup', levelup: 'sfx_levelup',
      hurt: 'sfx_hurt', shoot: 'sfx_shoot', explosion: 'sfx_explosion',
      chest: 'sfx_chest', select: 'sfx_click', evolve: 'sfx_evolve',
    };
    const grab = url => fetch(url)
      .then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(buf => this.ctx.decodeAudioData(buf));
    for (const [name, file] of Object.entries(files)) {
      const embedded = AUDIO_DATA[file];
      (embedded ? grab(embedded).catch(() => grab(`assets/audio/${file}.ogg`))
                : grab(`assets/audio/${file}.ogg`))
        .then(decoded => { this._buffers[name] = decoded; })
        .catch(() => { /* fallback procedural */ });
    }
  }

  _playBuffer(name, combo = 0) {
    const buf = this._buffers[name];
    if (!buf || !this.ctx) return false;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      // pickup sobe de tom com o combo, como no procedural
      if (name === 'pickup') src.playbackRate.value = Math.pow(2, Math.min(combo, 12) / 12);
      else src.playbackRate.value = 0.94 + Math.random() * 0.12;
      const gain = this.ctx.createGain();
      gain.gain.value = name === 'hit' ? 0.35 : name === 'shoot' ? 0.5 : 0.9;
      src.connect(gain); gain.connect(this.sfxGain);
      src.start();
      return true;
    } catch (e) { return false; }
  }

  // ---- sfx --------------------------------------------------------------

  // sfx('pickup', combo) — combo (number or {combo}) raises the gem pitch.
  sfx(name, arg) {
    try {
      if (!this.ctx || this.ctx.state !== 'running') {
        // Try to wake it for next time, but don't queue sounds into a
        // suspended context (they'd all fire at once on resume).
        if (this.ctx && this.ctx.state === 'suspended') this.unlock();
        return;
      }
      // Rate limit per name: hundreds of simultaneous hits must not clip.
      const now = performance.now();
      if (now - (this._lastSfxAt.get(name) || 0) < 30) return;
      this._lastSfxAt.set(name, now);

      const combo = typeof arg === 'number'
        ? arg
        : (arg && typeof arg.combo === 'number' ? arg.combo : 0);
      if (this._playBuffer(name, combo)) return; // som real; procedural é fallback
      const t = this.ctx.currentTime;
      const D = this.sfxGain;

      switch (name) {
        case 'hit': // short, quiet — this one fires constantly
          this._noise({ dest: D, start: t, dur: 0.06, gain: 0.10, filterType: 'bandpass', freq: 1600, q: 0.8 });
          this._tone({ dest: D, type: 'square', freq: 210, freqEnd: 85, start: t, dur: 0.07, attack: 0.002, release: 0.06, gain: 0.06 });
          break;

        case 'kill':
          this._noise({ dest: D, start: t, dur: 0.2, gain: 0.16, filterType: 'lowpass', freq: 2400, freqEnd: 300 });
          this._tone({ dest: D, type: 'sawtooth', freq: 330, freqEnd: 55, start: t, dur: 0.24, attack: 0.003, release: 0.22, gain: 0.12 });
          this._tone({ dest: D, type: 'sine', freq: 140, freqEnd: 45, start: t, dur: 0.2, attack: 0.002, release: 0.18, gain: 0.16 });
          break;

        case 'pickup': { // gem ding, +1 semitone per combo (capped at octave)
          const semis = Math.min(Math.max(combo, 0), 12);
          const f = 880 * Math.pow(2, semis / 12);
          this._tone({ dest: D, type: 'sine', freq: f, start: t, dur: 0.16, attack: 0.002, release: 0.15, gain: 0.11 });
          this._tone({ dest: D, type: 'sine', freq: f * 2, start: t, dur: 0.1, attack: 0.002, release: 0.09, gain: 0.035 });
          break;
        }

        case 'coin': // classic two-tone blip
          this._tone({ dest: D, type: 'square', freq: 988, start: t, dur: 0.07, attack: 0.002, release: 0.06, gain: 0.05 });
          this._tone({ dest: D, type: 'square', freq: 1319, start: t + 0.07, dur: 0.22, attack: 0.002, release: 0.2, gain: 0.05 });
          break;

        case 'levelup': { // D-minor fanfare arpeggio
          const notes = [587, 698, 880, 1175, 1397];
          notes.forEach((f, i) => {
            this._tone({ dest: D, type: 'triangle', freq: f, start: t + i * 0.07, dur: 0.34, attack: 0.005, release: 0.3, gain: 0.13 });
            this._tone({ dest: D, type: 'sine', freq: f * 2, start: t + i * 0.07, dur: 0.2, attack: 0.005, release: 0.18, gain: 0.03 });
          });
          break;
        }

        case 'hurt':
          this._tone({ dest: D, type: 'sawtooth', freq: 165, freqEnd: 68, start: t, dur: 0.2, attack: 0.003, release: 0.18, gain: 0.20 });
          this._noise({ dest: D, start: t, dur: 0.14, gain: 0.10, filterType: 'lowpass', freq: 900, freqEnd: 200 });
          break;

        case 'chest': // thump, creak up, sparkle
          this._tone({ dest: D, type: 'sine', freq: 95, freqEnd: 50, start: t, dur: 0.22, attack: 0.003, release: 0.2, gain: 0.22 });
          this._tone({ dest: D, type: 'sawtooth', freq: 180, freqEnd: 420, start: t + 0.05, dur: 0.28, attack: 0.08, release: 0.18, gain: 0.035 });
          [880, 1175, 1568].forEach((f, i) => {
            this._tone({ dest: D, type: 'sine', freq: f, start: t + 0.18 + i * 0.08, dur: 0.3, attack: 0.003, release: 0.28, gain: 0.08 });
          });
          break;

        case 'shoot':
          this._tone({ dest: D, type: 'square', freq: 920, freqEnd: 210, start: t, dur: 0.09, attack: 0.002, release: 0.08, gain: 0.045 });
          this._noise({ dest: D, start: t, dur: 0.05, gain: 0.035, filterType: 'highpass', freq: 3500 });
          break;

        case 'slash': // noise whoosh sweeping down
          this._noise({ dest: D, start: t, dur: 0.14, gain: 0.14, filterType: 'bandpass', freq: 3600, freqEnd: 650, q: 1.4 });
          break;

        case 'explosion':
          this._noise({ dest: D, start: t, dur: 0.65, gain: 0.42, filterType: 'lowpass', freq: 3200, freqEnd: 90 });
          this._tone({ dest: D, type: 'sine', freq: 95, freqEnd: 28, start: t, dur: 0.6, attack: 0.004, release: 0.55, gain: 0.38 });
          break;

        case 'select':
          this._tone({ dest: D, type: 'sine', freq: 660, freqEnd: 990, start: t, dur: 0.09, attack: 0.003, release: 0.08, gain: 0.08 });
          break;

        case 'gameover': { // slow descent: D4 A3 F3 D3
          const notes = [587, 440, 349, 294];
          notes.forEach((f, i) => {
            const dur = i === notes.length - 1 ? 1.1 : 0.42;
            this._tone({ dest: D, type: 'triangle', freq: f, start: t + i * 0.34, dur, attack: 0.01, release: dur * 0.8, gain: 0.15 });
            this._tone({ dest: D, type: 'sawtooth', freq: f / 2, start: t + i * 0.34, dur, attack: 0.02, release: dur * 0.8, gain: 0.04 });
          });
          break;
        }

        case 'victory': { // bright fanfare: D F A D' A D''
          const notes = [587, 698, 880, 1175, 880, 1175];
          notes.forEach((f, i) => {
            const last = i === notes.length - 1;
            const dur = last ? 0.9 : 0.3;
            this._tone({ dest: D, type: 'triangle', freq: f, start: t + i * 0.13, dur, attack: 0.005, release: dur * 0.85, gain: 0.15 });
            this._tone({ dest: D, type: 'square', freq: f, start: t + i * 0.13, dur: dur * 0.8, attack: 0.005, release: dur * 0.7, gain: 0.025 });
          });
          this._tone({ dest: D, type: 'sine', freq: 147, start: t, dur: 1.4, attack: 0.01, release: 1.2, gain: 0.10 });
          break;
        }

        case 'evolve': // rising sweep + sparkle cascade
          this._tone({ dest: D, type: 'sawtooth', freq: 196, freqEnd: 1245, start: t, dur: 0.55, attack: 0.05, release: 0.35, gain: 0.07 });
          this._tone({ dest: D, type: 'sine', freq: 98, freqEnd: 392, start: t, dur: 0.55, attack: 0.05, release: 0.4, gain: 0.12 });
          [1175, 1397, 1760, 2349].forEach((f, i) => {
            this._tone({ dest: D, type: 'sine', freq: f, start: t + 0.3 + i * 0.09, dur: 0.35, attack: 0.003, release: 0.32, gain: 0.07 });
          });
          break;

        case 'thunder': // initial crack, then rolling rumble
          this._noise({ dest: D, start: t, dur: 0.12, gain: 0.25, filterType: 'highpass', freq: 1200 });
          this._noise({ dest: D, start: t + 0.03, dur: 1.4, gain: 0.34, filterType: 'lowpass', freq: 420, freqEnd: 60 });
          this._tone({ dest: D, type: 'sine', freq: 58, freqEnd: 34, start: t + 0.03, dur: 1.2, attack: 0.02, release: 1.1, gain: 0.20 });
          break;

        default:
          break; // unknown name: ignore silently
      }
    } catch (_) {}
  }

  // ---- graph & synth primitives ------------------------------------------

  _buildGraph() {
    const ctx = this.ctx;

    // Master -> gentle compressor -> speakers (tames stacked SFX peaks).
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 24;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.24;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.muted ? 0 : this.musicVolume;
    this.musicGain.connect(this.master);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = this.muted ? 0 : this.sfxVolume;
    this.sfxGain.connect(this.master);

    // Music chain: sources -> dark lowpass -> duck (fade) -> musicGain.
    this._musicDuck = ctx.createGain();
    this._musicDuck.gain.value = 0;
    this._musicDuck.connect(this.musicGain);

    this._musicFilter = ctx.createBiquadFilter();
    this._musicFilter.type = 'lowpass';
    this._musicFilter.frequency.value = 2100;
    this._musicFilter.Q.value = 0.4;
    this._musicFilter.connect(this._musicDuck);

    // Feedback delay (dotted-eighth at 112bpm) as a cheap echo/reverb.
    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = (60 / this.bpm) * 0.75;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.34;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 1700;
    const wet = ctx.createGain();
    wet.gain.value = 0.20;
    delay.connect(delayFilter);
    delayFilter.connect(feedback);
    feedback.connect(delay);
    delayFilter.connect(wet);
    wet.connect(this._musicDuck);

    this._delaySend = ctx.createGain();
    this._delaySend.gain.value = 0.55;
    this._delaySend.connect(delay);

    // Shared white-noise buffer for hats / hits / explosions / thunder.
    const len = Math.floor(ctx.sampleRate * 2);
    this._noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this._noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  // One oscillator voice with an attack/release gain envelope.
  _tone({ dest, send, type = 'sine', freq, freqEnd, detune = 0,
          start, dur, attack = 0.005, release, gain = 0.1 }) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (freqEnd) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + dur);
    }
    if (detune) osc.detune.value = detune;

    const env = ctx.createGain();
    const rel = Math.min(release !== undefined ? release : dur * 0.8, dur);
    const peakAt = start + Math.min(attack, dur * 0.9);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), peakAt);
    env.gain.setValueAtTime(Math.max(gain, 0.0002), Math.max(peakAt, start + dur - rel));
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(env);
    env.connect(dest);
    if (send) env.connect(send);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  // One filtered noise burst with a decaying envelope.
  _noise({ dest, start, dur, gain = 0.1, filterType = 'lowpass',
           freq = 1000, freqEnd, q = 0.7 }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = true;
    // Random offset so repeated bursts don't sound identical.
    const offset = Math.random() * (this._noiseBuffer.duration - 0.1);

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, start);
    if (freqEnd) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), start + dur);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), start + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.start(start, offset);
    src.stop(start + dur + 0.05);
  }
}

export default AudioEngine;
