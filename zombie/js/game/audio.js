// Sons procedurais via WebAudio (sem arquivos externos).
let ctx = null;
function ac() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function tone(freq, dur, type = 'sine', vol = .12, slide = 0) {
  const c = ac(); if (!c) return;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.value = freq;
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), c.currentTime + dur);
  g.gain.setValueAtTime(vol, c.currentTime);
  g.gain.exponentialRampToValueAtTime(.0001, c.currentTime + dur);
  o.connect(g).connect(c.destination);
  o.start(); o.stop(c.currentTime + dur);
}
function noiseBurst(dur, vol = .2, freq = 900) {
  const c = ac(); if (!c) return;
  const buf = c.createBuffer(1, c.sampleRate * dur, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = c.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(c.destination);
  src.start();
}
export const Sfx = {
  swing: () => noiseBurst(.12, .06, 1600),
  hit: () => { noiseBurst(.15, .18, 500); tone(90, .15, 'sine', .15, -40); },
  shot: () => { noiseBurst(.28, .5, 2600); tone(140, .2, 'square', .12, -90); },
  hurt: () => tone(220, .25, 'sawtooth', .1, -120),
  zombieGroan: () => tone(85 + Math.random() * 40, .7, 'sawtooth', .045, -30),
  pickup: () => tone(660, .09, 'sine', .08, 220),
  eat: () => { noiseBurst(.1, .1, 700); setTimeout(() => noiseBurst(.1, .1, 600), 130); },
  door: () => tone(160, .18, 'triangle', .08, -60),
  glass: () => { noiseBurst(.3, .22, 4200); },
  honk: () => { tone(370, .45, 'square', .09); tone(466, .45, 'square', .07); },
  alarm: () => { for (let i = 0; i < 4; i++) setTimeout(() => tone(i % 2 ? 880 : 1174, .22, 'square', .06), i * 240); },
  engine: () => tone(58, .5, 'sawtooth', .07, 25),
  jam: () => { tone(1200, .05, 'square', .08); setTimeout(() => tone(900, .05, 'square', .08), 90); },
  death: () => tone(196, 1.6, 'triangle', .14, -130),
  event: () => { tone(523, .16, 'sine', .09); setTimeout(() => tone(392, .3, 'sine', .09), 170); },
};
