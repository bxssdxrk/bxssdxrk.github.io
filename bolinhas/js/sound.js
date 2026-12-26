// sound.js — sons sintetizados (WebAudio) da Corrida das Bolinhas.
// Zero arquivos: osciladores + um buffer de ruído criado 1x.
// O AudioContext só nasce num gesto do usuário (unlock() ou, por padrão,
// o primeiro pointerdown/keydown) — nunca no import nem no createSound().
// Cada som tem throttle próprio e há teto global de vozes: 100 bolinhas
// chegando juntas viram no máximo ~14 dings/s, sem estourar nem travar.
//
// Uso:
//   const snd = createSound({ volume: 0.8, muted: false });
//   btnPlay.onclick = () => { snd.unlock(); snd.click(); };
//   snd.countdown(3); snd.countdown(2); snd.countdown(1); snd.countdown(0); // 0 = vai!
//   snd.finish(ordem);   // ding sobe de tom conforme a ordem (com teto)
//   snd.elimination(); snd.champion();
//   snd.setVolume(0..1); snd.setMuted(bool); snd.toggleMute();
// Cada método retorna true se o som foi agendado, false se foi
// descartado (mudo, sem unlock ainda, ou throttle).

const PENTA = [0, 2, 4, 7, 9]; // semitons: sequência de chegadas soa musical
const MAX_VOICES = 24;

export function createSound(opts = {}) {
  let volume = clamp01(opts.volume == null ? 0.8 : opts.volume);
  let muted = !!opts.muted;
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let voices = 0;
  // último disparo de cada som (tempo do ctx, s) p/ throttle
  const last = { countdown: -1, finish: -1, elimination: -1, champion: -9, click: -1 };

  function clamp01(v) { v = +v; return !(v > 0) ? 0 : v > 1 ? 1 : v; }

  function applyGain() {
    if (master) {
      master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.02);
    }
  }

  // Chamar num gesto (clique/toque/tecla). Idempotente.
  function unlock() {
    if (!ctx) {
      const AC = opts.AudioContext ||
        (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      // compressor segura o pico quando vários dings caem juntos
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.ratio.value = 8;
      master.connect(comp);
      comp.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, (ctx.sampleRate * 0.4) | 0, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx.state === 'running' || ctx.state === 'suspended';
  }

  // auto-unlock no primeiro gesto (desligável com { autoUnlock: false })
  let detach = null;
  if (opts.autoUnlock !== false && typeof window !== 'undefined') {
    const onGesture = () => { unlock(); if (detach) detach(); };
    detach = () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
      detach = null;
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture);
  }

  function ready(kind, minInterval) {
    if (muted || !ctx || ctx.state !== 'running') return false;
    const now = ctx.currentTime;
    if (now - last[kind] < minInterval) return false;
    last[kind] = now;
    return true;
  }

  // Uma nota: oscilador + envelope exponencial. Conta como 1 voz.
  function tone(freq, { type = 'sine', dur = 0.2, gain = 0.25, at = 0, slideTo = 0 } = {}) {
    if (voices >= MAX_VOICES) return false;
    const t0 = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    voices++;
    osc.onended = () => { voices--; osc.disconnect(); g.disconnect(); };
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
    return true;
  }

  // countdown(3|2|1) = bip curto; countdown(0) ou countdown('go') = vai!
  function countdown(n) {
    if (!ready('countdown', 0.12)) return false;
    if (n === 0 || n === 'go') {
      return tone(990, { type: 'triangle', dur: 0.38, gain: 0.32 });
    }
    return tone(660, { type: 'triangle', dur: 0.13, gain: 0.28 });
  }

  // Ding de chegada: tom sobe pela escala pentatônica conforme a ordem
  // (1ª chegada mais grave, um grau a cada 2 chegadas) e trava em
  // +2 oitavas a partir da ~21ª — teto de tom e de taxa (máx. ~14/s;
  // excedente é descartado, não enfileirado).
  function finish(order) {
    if (!ready('finish', 0.07)) return false;
    const step = Math.max(0, ((order | 0) - 1) >> 1);
    const semis = Math.min(24, PENTA[step % 5] + 12 * ((step / 5) | 0));
    const freq = 740 * Math.pow(2, semis / 12);
    const ok = tone(freq, { dur: 0.22, gain: 0.22 });
    tone(freq * 2.76, { dur: 0.09, gain: 0.05 }); // parcial de sino
    return ok;
  }

  // Eliminação: queda de tom + sopro de ruído filtrado.
  function elimination() {
    if (!ready('elimination', 0.18)) return false;
    const ok = tone(330, { type: 'sawtooth', dur: 0.38, gain: 0.16, slideTo: 68 });
    if (voices < MAX_VOICES) {
      const t0 = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400, t0);
      filter.frequency.exponentialRampToValueAtTime(180, t0 + 0.34);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.2, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.36);
      src.connect(filter);
      filter.connect(g);
      g.connect(master);
      voices++;
      src.onended = () => { voices--; src.disconnect(); filter.disconnect(); g.disconnect(); };
      src.start(t0);
      src.stop(t0 + 0.4);
    }
    return ok;
  }

  // Fanfarra do campeão: Dó-Mi-Sol-Dó com harmonia na nota final.
  function champion() {
    if (!ready('champion', 2)) return false;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    let ok = false;
    for (let i = 0; i < notes.length; i++) {
      const lastNote = i === notes.length - 1;
      ok = tone(notes[i], {
        type: 'triangle',
        dur: lastNote ? 0.85 : 0.24,
        gain: 0.3,
        at: i * 0.14,
      }) || ok;
    }
    tone(659.25, { type: 'triangle', dur: 0.85, gain: 0.14, at: 0.42 });
    tone(783.99, { type: 'triangle', dur: 0.85, gain: 0.14, at: 0.42 });
    return ok;
  }

  function click() {
    if (!ready('click', 0.03)) return false;
    return tone(1150, { dur: 0.045, gain: 0.1, slideTo: 760 });
  }

  return {
    unlock,
    resume: unlock,
    countdown,
    finish,
    elimination,
    champion,
    click,
    setVolume(v) { volume = clamp01(v); applyGain(); return volume; },
    setMuted(v) { muted = !!v; applyGain(); return muted; },
    toggleMute() { muted = !muted; applyGain(); return muted; },
    get volume() { return volume; },
    get muted() { return muted; },
    get unlocked() { return !!ctx && ctx.state === 'running'; },
    dispose() {
      if (detach) detach();
      if (ctx) { ctx.close(); ctx = null; master = null; voices = 0; }
    },
  };
}
