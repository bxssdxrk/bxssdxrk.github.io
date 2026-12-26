// fx.js — screen-space overlays in #fx (callouts, countdown, banner, confetti, fireworks, flash, shake) + synthesized sfx (owner: D)
//
// initFx(el); callout(count, names) -> Promise; countdown() -> Promise (resolves the moment "GO!" lands);
// banner(text, sub) -> Promise; confetti(ms, intensity); flash(color, ms); shake(strength);
// sfx = { unlock(), play(name, arg?), muted (getter), setMuted(bool) }
//   When js/audio.js (owner F) is present, sfx shares its AudioContext (audio.ctx), follows
//   audio.sfxOn (muted/setMuted are aliases of SFX off/on) and the SFX volume. Without it, sfx
//   runs standalone with its own context and the old localStorage mute.
// Extras (not in the contract, safe to ignore): fireworks(count), sfx.toggle()

const INK = '#1d2b53';
// Fonts (contract: Fonts): Lilita One for callouts/countdown/banners, Nunito 800–900 for small text.
const FONT = 'var(--font-display, "Lilita One", "Arial Rounded MT Bold", system-ui, sans-serif)';
const FONT_UI = 'var(--font-ui, "Nunito", ui-rounded, system-ui, sans-serif)';
const PALETTE = ['#ff4f9a', '#ffd23f', '#7ce35b', '#4fc3ff', '#8a5cff', '#ff8a3d', '#ffffff'];
const RAINBOW = ['#ff4f6d', '#ff9a3d', '#ffd23f', '#7ce35b', '#3fd0ff', '#5b7bff', '#b45cff'];
const TAU = Math.PI * 2;

const mqReduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const reduced = () => !!(mqReduce && mqReduce.matches);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);

let root = null;     // #fx
let layer = null;    // text layer
let flashEl = null;
let cv = null, cx = null;
let CW = 0, CH = 0, DPR = 1;
let raf = 0, lastT = 0;

// ---------------------------------------------------------------- CSS
const STYLE = `
#fx, #fx * { pointer-events: none !important; }
#fx { overflow: hidden; }
.fx-canvas, .fx-layer, .fx-flash { position: absolute; inset: 0; width: 100%; height: 100%; }
.fx-flash { opacity: 0; background: #fff; }
.fx-layer { display: flex; align-items: center; justify-content: center; font-family: ${FONT}; font-weight: 400; }
.fx-stack { position: absolute; left: 0; right: 0; top: 50%; display: flex; flex-direction: column; align-items: center; gap: 0.6vmin; transform: translateY(-58%); }
.fx-t { position: relative; display: inline-block; line-height: 0.95; white-space: nowrap; letter-spacing: 0.01em; text-transform: uppercase; }
.fx-t > span { display: block; }
.fx-t > .d, .fx-t > .o { position: absolute; left: 0; top: 0; right: 0; color: ${INK}; -webkit-text-stroke: var(--sw, 0.2em) ${INK}; }
.fx-t > .d { transform: translateY(0.09em); -webkit-text-stroke-color: #0f1838; color: #0f1838; }
.fx-t > .f { position: relative; color: var(--c, #fff);
  background: var(--g, none); -webkit-background-clip: text; background-clip: text; }
.fx-t.grad > .f { color: transparent; -webkit-text-fill-color: transparent; }
.fx-t.rainbow > .f { background-size: 250% 100%; animation: fx-rainbow 0.9s linear infinite; }
.fx-t > .s { position: absolute; left: 0; top: 0; right: 0; color: transparent; -webkit-text-fill-color: transparent;
  background: linear-gradient(180deg, rgba(255,255,255,0.85) 0 18%, rgba(255,255,255,0) 46%); -webkit-background-clip: text; background-clip: text; }
@keyframes fx-rainbow { from { background-position: 0% 0; } to { background-position: -250% 0; } }
@keyframes fx-slam {
  0% { transform: scale(3.2) rotate(var(--r0, -10deg)); opacity: 0; }
  30% { transform: scale(0.82) rotate(var(--r1, 2deg)); opacity: 1; }
  48% { transform: scale(1.12) rotate(var(--r1, 2deg)); }
  64% { transform: scale(0.95) rotate(var(--r1, 2deg)); }
  80% { transform: scale(1.03) rotate(var(--r1, 2deg)); }
  100% { transform: scale(1) rotate(var(--r1, 2deg)); opacity: 1; }
}
@keyframes fx-soft { from { transform: scale(1.15) rotate(var(--r1, 0deg)); opacity: 0; } to { transform: scale(1) rotate(var(--r1, 0deg)); opacity: 1; } }
@keyframes fx-out { to { transform: scale(1.25) rotate(var(--r1, 0deg)); opacity: 0; } }
@keyframes fx-pulse { 0%,100% { transform: scale(1); } 50% { transform: scale(1.06); } }
@keyframes fx-pop-in { 0% { transform: scale(0) rotate(-30deg); } 60% { transform: scale(1.3) rotate(8deg); } 100% { transform: scale(1) rotate(-6deg); } }
@keyframes fx-name-in { from { transform: translateY(1.2em) scale(0.6); opacity: 0; } to { transform: none; opacity: 1; } }
.fx-slam { animation: fx-slam 0.62s cubic-bezier(.2,.9,.25,1) both; }
.fx-reduce .fx-slam { animation: fx-soft 0.35s ease-out both; }
.fx-leave { animation: fx-out 0.32s ease-in both !important; }
.fx-pulse { animation: fx-pulse 0.5s ease-in-out infinite; }
.fx-names { display: flex; flex-wrap: wrap; justify-content: center; gap: 1.2vmin; max-width: 88vw; margin-top: 2.4vmin; }
.fx-name { font-family: ${FONT_UI}; font-weight: 900; font-size: clamp(16px, 3.4vmin, 34px); color: #fff; background: ${INK}; border: 0.5vmin solid #fff; border-radius: 999px; padding: 0.5vmin 2.2vmin;
  box-shadow: 0 0.7vmin 0 rgba(15,24,56,0.6); animation: fx-name-in 0.35s cubic-bezier(.2,1.4,.4,1) both; white-space: nowrap; }
.fx-badge { position: relative; margin-top: 1vmin; display: grid; place-items: center; width: 30vmin; height: 30vmin; border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #fff6b0, #ffd23f 45%, #ff8a3d 100%); border: 1.4vmin solid ${INK};
  box-shadow: 0 1.4vmin 0 #0f1838, 0 0 0 1.2vmin #fff inset; animation: fx-pop-in 0.5s cubic-bezier(.2,1.2,.3,1) both; }
.fx-reduce .fx-badge { animation: fx-soft 0.35s ease-out both; }
.fx-ribbon-wrap { position: absolute; left: 0; right: 0; top: 36%; display: flex; flex-direction: column; align-items: center; }
.fx-ribbon { position: relative; padding: 2.2vmin 9vmin 2.8vmin; background: linear-gradient(180deg, #ff7ab5 0%, #ff4f9a 45%, #c9307a 100%);
  border: 1vmin solid ${INK}; border-radius: 2.4vmin; box-shadow: 0 1.4vmin 0 #0f1838, inset 0 1vmin 0 rgba(255,255,255,0.35); transform: skewX(-8deg); }
.fx-ribbon::before, .fx-ribbon::after { content: ''; position: absolute; top: 2.4vmin; bottom: -2.6vmin; width: 9vmin; z-index: -1;
  background: #a8226a; border: 1vmin solid ${INK}; }
.fx-ribbon::before { left: -6.5vmin; clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%, 32% 50%); }
.fx-ribbon::after { right: -6.5vmin; clip-path: polygon(0 0, 100% 0, 68% 50%, 100% 100%, 0 100%); }
.fx-ribbon > * { transform: skewX(8deg); }
.fx-sub { margin-top: 2.6vmin; font-size: clamp(18px, 4.2vmin, 44px); color: ${INK}; background: #ffd23f; border: 0.8vmin solid ${INK};
  border-radius: 999px; padding: 0.6vmin 3.4vmin; box-shadow: 0 0.9vmin 0 #0f1838; white-space: nowrap; }
`;

// ---------------------------------------------------------------- setup

export function initFx(el) {
  if (!el) el = document.getElementById('fx');
  if (!el) return;
  if (root === el) return;
  root = el;
  if (!document.getElementById('fx-style')) {
    const st = document.createElement('style');
    st.id = 'fx-style';
    st.textContent = STYLE;
    document.head.appendChild(st);
  }
  const cs = getComputedStyle(root);
  if (cs.position === 'static') {
    Object.assign(root.style, { position: 'fixed', inset: '0', zIndex: '10' });
  }
  root.style.pointerEvents = 'none';
  // overlays must sit BELOW the corner sound controls (.hud-corner, z-index 20) and never take taps
  const z = parseInt(getComputedStyle(root).zIndex, 10);
  if (!(z >= 1 && z < 20)) root.style.zIndex = '10';
  cv = document.createElement('canvas');
  cv.className = 'fx-canvas';
  flashEl = document.createElement('div');
  flashEl.className = 'fx-flash';
  layer = document.createElement('div');
  layer.className = 'fx-layer';
  root.append(cv, layer, flashEl);
  cx = cv.getContext('2d');
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  // iOS: unlock audio on the very first touch, wherever it lands
  const unlockOnce = () => { sfx.unlock(); };
  window.addEventListener('pointerdown', unlockOnce, { capture: true, passive: true });
  window.addEventListener('touchend', unlockOnce, { capture: true, passive: true });
  window.addEventListener('keydown', unlockOnce, { capture: true, passive: true });
}

function ensure() {
  if (!root) initFx(document.getElementById('fx'));
  return !!root;
}

function resizeCanvas() {
  if (!cv) return;
  const w = root.clientWidth || innerWidth, h = root.clientHeight || innerHeight;
  DPR = Math.min(2, window.devicePixelRatio || 1);
  if (w === CW && h === CH && cv.width === Math.round(w * DPR)) return;
  CW = w; CH = h;
  cv.width = Math.round(w * DPR);
  cv.height = Math.round(h * DPR);
}

// ---------------------------------------------------------------- outlined text

function textEl(str, { size, fill = '#fff', grad = null, rainbow = false, stroke = '0.2em' } = {}) {
  const t = document.createElement('div');
  t.className = 'fx-t';
  t.style.fontSize = size;
  t.style.setProperty('--sw', stroke);
  for (const k of ['d', 'o', 'f', 's']) {
    const s = document.createElement('span');
    s.className = k;
    s.textContent = str;
    t.appendChild(s);
  }
  if (rainbow) {
    t.classList.add('grad', 'rainbow');
    t.style.setProperty('--g', `linear-gradient(90deg, ${RAINBOW.join(',')}, ${RAINBOW[0]}, ${RAINBOW.slice(1).join(',')})`);
  } else if (grad) {
    t.classList.add('grad');
    t.style.setProperty('--g', `linear-gradient(180deg, ${grad.join(',')})`);
  } else {
    t.style.setProperty('--c', fill);
  }
  return t;
}

function fitSize(str, maxVw, maxVh) {
  // heavy rounded caps are ~0.72em wide; keep inside ~92% of the width
  const vw = Math.min(maxVw, 92 / (Math.max(1, str.length) * 0.74));
  return `min(${vw.toFixed(2)}vw, ${maxVh}vh)`;
}

function stack() {
  const s = document.createElement('div');
  s.className = 'fx-stack';
  if (reduced()) s.classList.add('fx-reduce');
  return s;
}

function leave(el, delay) {
  return wait(delay).then(() => {
    for (const c of el.querySelectorAll('.fx-slam, .fx-badge, .fx-ribbon-wrap')) c.classList.add('fx-leave');
    el.classList.add('fx-leave');
    return wait(320);
  }).then(() => el.remove());
}

// ---------------------------------------------------------------- canvas world: rays, bursts, confetti, fireworks

const MAXC = 420;
const C = {
  n: 0,
  x: new Float32Array(MAXC), y: new Float32Array(MAXC), vx: new Float32Array(MAXC), vy: new Float32Array(MAXC),
  rot: new Float32Array(MAXC), vr: new Float32Array(MAXC), w: new Float32Array(MAXC), h: new Float32Array(MAXC),
  ph: new Float32Array(MAXC), vph: new Float32Array(MAXC), term: new Float32Array(MAXC), sway: new Float32Array(MAXC),
  shape: new Uint8Array(MAXC), col: new Array(MAXC).fill('#fff'),
};
const MAXK = 500; // firework sparks
const K = {
  n: 0,
  x: new Float32Array(MAXK), y: new Float32Array(MAXK), vx: new Float32Array(MAXK), vy: new Float32Array(MAXK),
  life: new Float32Array(MAXK), max: new Float32Array(MAXK), size: new Float32Array(MAXK), spr: new Array(MAXK).fill(null),
};
const rockets = []; // small, created per firework call
const rain = { until: 0, rate: 0, acc: 0 };
const burst = { active: false, t: 0, dur: 0, colors: null, starColors: null, rays: false, star: false, glow: null, gW: 0, gH: 0, gGlow: null, soft: null, glowG: null };
const glowCache = new Map();
const starCache = new Map();

function glowSprite(color) {
  let c = glowCache.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 48;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(24, 24, 0, 24, 24, 24);
  rg.addColorStop(0, '#ffffff');
  rg.addColorStop(0.18, '#ffffff');
  rg.addColorStop(0.32, color);
  rg.addColorStop(0.55, color + '88');
  rg.addColorStop(1, color + '00');
  g.fillStyle = rg;
  g.fillRect(0, 0, 48, 48);
  glowCache.set(color, c);
  return c;
}
function starSprite(color) {
  let c = starCache.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 40;
  const g = c.getContext('2d');
  g.translate(20, 20);
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 7.5 : 17;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = 3;
  g.strokeStyle = INK;
  g.fillStyle = color;
  g.fill();
  g.stroke();
  starCache.set(color, c);
  return c;
}

function addPiece(x, y, vx, vy, gentle) {
  let i;
  if (C.n < MAXC) i = C.n++;
  else i = (Math.random() * MAXC) | 0;
  const u = unit();
  C.x[i] = x; C.y[i] = y; C.vx[i] = vx; C.vy[i] = vy;
  C.rot[i] = Math.random() * TAU; C.vr[i] = rand(-8, 8);
  const star = Math.random() < 0.12;
  C.shape[i] = star ? 1 : Math.random() < 0.15 ? 2 : 0;
  C.w[i] = (star ? rand(14, 20) : rand(8, 13)) * u;
  C.h[i] = (star ? C.w[i] : rand(12, 20) * u);
  C.ph[i] = Math.random() * TAU; C.vph[i] = rand(6, 14);
  C.term[i] = (gentle ? rand(70, 130) : rand(140, 230)) * u;
  C.sway[i] = (gentle ? rand(20, 60) : rand(10, 40)) * u;
  C.col[i] = PALETTE[(Math.random() * PALETTE.length) | 0];
}

function unit() { return Math.max(0.7, Math.min(CW, CH) / 700); }

function addSpark(x, y, vx, vy, life, size, spr) {
  if (K.n >= MAXK) return;
  const i = K.n++;
  K.x[i] = x; K.y[i] = y; K.vx[i] = vx; K.vy[i] = vy; K.life[i] = life; K.max[i] = life; K.size[i] = size; K.spr[i] = spr;
}

function explode(x, y, color, n) {
  const u = unit();
  const spr = glowSprite(color);
  const spr2 = glowSprite('#ffffff');
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rand(-0.05, 0.05);
    const sp = rand(160, 330) * u * (i % 2 ? 1 : 0.75);
    addSpark(x, y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.9, 1.5), rand(9, 14) * u, i % 5 ? spr : spr2);
  }
  addSpark(x, y, 0, 0, 0.22, 34 * u, spr2);
}

function step(dt) {
  const u = unit();
  // continuous rain
  const now = performance.now();
  if (rain.until > now) {
    rain.acc += rain.rate * dt;
    while (rain.acc >= 1) {
      rain.acc -= 1;
      addPiece(rand(0, CW), rand(-60, -20), rand(-30, 30), rand(40, 100) * u, true);
    }
  }
  // confetti
  const g = 900 * u;
  let n = C.n;
  for (let i = 0; i < n; i++) {
    C.vy[i] += g * dt;
    C.vx[i] *= 1 - Math.min(0.9, 1.6 * dt);
    if (C.vy[i] > C.term[i]) C.vy[i] += (C.term[i] - C.vy[i]) * Math.min(1, 5 * dt);
    C.ph[i] += C.vph[i] * dt;
    C.x[i] += (C.vx[i] + Math.sin(C.ph[i] * 0.5) * C.sway[i]) * dt;
    C.y[i] += C.vy[i] * dt;
    C.rot[i] += C.vr[i] * dt;
    if (C.y[i] > CH + 40 || C.x[i] < -80 || C.x[i] > CW + 80) {
      n--;
      if (i !== n) {
        C.x[i] = C.x[n]; C.y[i] = C.y[n]; C.vx[i] = C.vx[n]; C.vy[i] = C.vy[n]; C.rot[i] = C.rot[n]; C.vr[i] = C.vr[n];
        C.w[i] = C.w[n]; C.h[i] = C.h[n]; C.ph[i] = C.ph[n]; C.vph[i] = C.vph[n]; C.term[i] = C.term[n];
        C.sway[i] = C.sway[n]; C.shape[i] = C.shape[n]; C.col[i] = C.col[n];
      }
      i--;
    }
  }
  C.n = n;
  // rockets
  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i];
    if (r.delay > 0) { r.delay -= dt; continue; }
    r.vy += 300 * u * dt;
    r.x += r.vx * dt; r.y += r.vy * dt;
    if (Math.random() < 0.8) addSpark(r.x, r.y, rand(-20, 20), rand(20, 60), 0.35, 4 * u, glowSprite('#ffe9a0'));
    if (r.vy >= -60 * u || r.y <= r.ty) {
      explode(r.x, r.y, r.color, reduced() ? 26 : 54);
      sfx.play('boom');
      rockets.splice(i, 1);
    }
  }
  // sparks
  let k = K.n;
  for (let i = 0; i < k; i++) {
    K.life[i] -= dt;
    if (K.life[i] <= 0) {
      k--;
      if (i !== k) {
        K.x[i] = K.x[k]; K.y[i] = K.y[k]; K.vx[i] = K.vx[k]; K.vy[i] = K.vy[k];
        K.life[i] = K.life[k]; K.max[i] = K.max[k]; K.size[i] = K.size[k]; K.spr[i] = K.spr[k];
      }
      i--;
      continue;
    }
    K.vx[i] *= 1 - Math.min(0.9, 1.8 * dt);
    K.vy[i] = K.vy[i] * (1 - Math.min(0.9, 1.8 * dt)) + 140 * u * dt;
    K.x[i] += K.vx[i] * dt; K.y[i] += K.vy[i] * dt;
  }
  K.n = k;
  if (burst.active) {
    burst.t += dt;
    if (burst.t >= burst.dur) burst.active = false;
  }
}

function drawBurst() {
  const b = burst;
  const t = b.t;
  const inA = Math.min(1, t / 0.25);
  const outA = Math.min(1, (b.dur - t) / 0.35);
  const a = Math.max(0, Math.min(inA, outA));
  const midX = CW / 2, midY = CH * 0.42;
  const R = Math.hypot(CW, CH);
  if (b.gW !== CW || b.gH !== CH || b.gGlow !== b.glow) {
    // gradients are cached per size/color, not rebuilt every frame
    b.gW = CW; b.gH = CH; b.gGlow = b.glow;
    b.soft = cx.createRadialGradient(midX, midY, 0, midX, midY, Math.min(CW, CH) * 0.55);
    b.soft.addColorStop(0, 'rgba(255,255,255,0.55)');
    b.soft.addColorStop(1, 'rgba(255,255,255,0)');
    if (b.glow) {
      b.glowG = cx.createRadialGradient(midX, midY, 0, midX, midY, Math.min(CW, CH) * 0.6);
      b.glowG.addColorStop(0, b.glow);
      b.glowG.addColorStop(1, 'rgba(255,255,255,0)');
    }
  }
  if (b.glow) {
    cx.globalAlpha = a;
    cx.fillStyle = b.glowG;
    cx.fillRect(0, 0, CW, CH);
  }
  if (b.rays) {
    const n = 18;
    const rot = t * (reduced() ? 0.15 : 0.6);
    cx.save();
    cx.translate(midX, midY);
    cx.rotate(rot);
    cx.globalAlpha = a * 0.55;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU, a1 = a0 + (TAU / n) * 0.5;
      cx.fillStyle = b.colors[i % b.colors.length];
      cx.beginPath();
      cx.moveTo(0, 0);
      cx.lineTo(Math.cos(a0) * R, Math.sin(a0) * R);
      cx.lineTo(Math.cos(a1) * R, Math.sin(a1) * R);
      cx.closePath();
      cx.fill();
    }
    cx.restore();
    // soften the center so text reads
    cx.globalAlpha = a * 0.9;
    cx.fillStyle = b.soft;
    cx.fillRect(0, 0, CW, CH);
  }
  if (b.star) {
    // spiky comic "KAPOW" starburst behind the words
    const pop = Math.min(1, t / 0.18);
    const s = Math.min(CW, CH) * (0.42 + 0.04 * Math.sin(t * 10)) * (pop < 1 ? pop * 1.15 : 1);
    cx.save();
    cx.translate(midX, midY);
    cx.rotate(-0.12 + Math.sin(t * 3) * 0.03);
    cx.globalAlpha = a;
    const spikes = 14;
    const path = (scale) => {
      cx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const ang = (i / (spikes * 2)) * TAU;
        const rr = (i % 2 ? 0.68 : 1) * s * scale * (i % 4 === 0 ? 1.08 : 1);
        cx.lineTo(Math.cos(ang) * rr * 1.35, Math.sin(ang) * rr * 0.8);
      }
      cx.closePath();
    };
    path(1.0);
    cx.lineJoin = 'round';
    cx.lineWidth = Math.max(6, s * 0.05);
    cx.strokeStyle = INK;
    const sc = b.starColors || b.colors;
    cx.fillStyle = sc[0];
    cx.fill();
    cx.stroke();
    path(0.8);
    cx.fillStyle = sc[1] || '#fff';
    cx.fill();
    cx.restore();
  }
  cx.globalAlpha = 1;
}

function draw() {
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  cx.clearRect(0, 0, CW, CH);
  if (burst.active) drawBurst();
  // confetti
  const n = C.n;
  for (let i = 0; i < n; i++) {
    const c = Math.cos(C.rot[i]), s = Math.sin(C.rot[i]);
    const flip = Math.cos(C.ph[i]);
    cx.setTransform(c * DPR, s * DPR, -s * flip * DPR, c * flip * DPR, C.x[i] * DPR, C.y[i] * DPR);
    const w = C.w[i], h = C.h[i];
    if (C.shape[i] === 1) {
      cx.drawImage(starSprite(C.col[i]), -w / 2, -w / 2, w, w);
    } else if (C.shape[i] === 2) {
      cx.fillStyle = C.col[i];
      cx.fillRect(-w / 2, -w / 2, w, w * 0.45);
    } else {
      cx.fillStyle = C.col[i];
      cx.fillRect(-w / 2, -h / 2, w, h);
      cx.fillStyle = 'rgba(0,0,0,0.12)';
      cx.fillRect(-w / 2, h * 0.15, w, h * 0.35);
    }
  }
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  // fireworks
  if (K.n) {
    for (let i = 0; i < K.n; i++) {
      const a = K.life[i] / K.max[i];
      const s = K.size[i] * (0.4 + 0.6 * a);
      cx.globalAlpha = Math.min(1, a * 1.5) * (a < 0.3 ? 0.6 + 0.4 * Math.sin(K.life[i] * 60) : 1);
      cx.drawImage(K.spr[i], K.x[i] - s, K.y[i] - s, s * 2, s * 2);
    }
    cx.globalAlpha = 1;
  }
}

function loop(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000 || 0.016);
  lastT = now;
  step(dt);
  draw();
  const busy = C.n || K.n || rockets.length || burst.active || rain.until > performance.now();
  if (busy && !document.hidden) raf = requestAnimationFrame(loop);
  else {
    raf = 0;
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.clearRect(0, 0, cv.width, cv.height);
  }
}
function kick() {
  if (!cv || raf) return;
  resizeCanvas();
  lastT = performance.now();
  raf = requestAnimationFrame(loop);
}

// ---------------------------------------------------------------- public: confetti / fireworks / flash / shake

export function confetti(ms = 2500, intensity = 1) {
  if (!ensure()) return;
  resizeCanvas();
  const k = Math.max(0, intensity) * (reduced() ? 0.3 : 1);
  const u = unit();
  if (ms >= 4000) {
    // gentle rain for the winner screen
    rain.until = performance.now() + ms;
    rain.rate = 55 * k * Math.max(0.6, CW / 800);
    // and a starting pop
    for (let i = 0; i < 40 * k; i++) addPiece(rand(0, CW), rand(-CH * 0.3, 0), rand(-40, 40), rand(20, 120) * u, true);
  } else {
    const count = Math.min(MAXC, Math.round(150 * k));
    for (let i = 0; i < count; i++) {
      const left = i % 2 === 0;
      const ang = (left ? -1 : -1) * rand(0.95, 1.35);         // up and inward
      const sp = rand(900, 1500) * u * Math.max(0.8, CH / 1000);
      const dx = Math.cos(ang) * sp * (left ? 1 : -1) * 0.55;
      addPiece(left ? -10 : CW + 10, CH * rand(0.7, 0.95), dx, Math.sin(ang) * sp, false);
    }
    if (k > 1) {
      for (let i = 0; i < 60 * (k - 1); i++) addPiece(rand(0, CW), rand(-120, -10), rand(-60, 60), rand(0, 200), false);
    }
  }
  kick();
}

export function fireworks(count = 4) {
  if (!ensure()) return;
  resizeCanvas();
  const u = unit();
  const n = reduced() ? Math.min(2, count) : count;
  for (let i = 0; i < n; i++) {
    rockets.push({
      x: rand(0.15, 0.85) * CW, y: CH + 10, vx: rand(-60, 60) * u, vy: -rand(820, 1050) * u * Math.max(0.8, CH / 1000),
      ty: rand(0.12, 0.4) * CH, color: RAINBOW[(Math.random() * RAINBOW.length) | 0], delay: i * 0.22 + rand(0, 0.1),
    });
  }
  kick();
}

let flashAnim = null;
export function flash(color = '#fff', ms = 150) {
  if (!ensure() || !flashEl) return;
  const soft = reduced();
  const peak = soft ? 0.28 : 0.85;
  flashEl.style.background = color;
  if (flashAnim) flashAnim.cancel();
  if (flashEl.animate) {
    flashAnim = flashEl.animate([{ opacity: peak }, { opacity: 0 }], { duration: (soft ? ms * 1.8 : ms) + 60, easing: 'ease-out' });
  }
}

let shakeAnim = null;
export function shake(strength = 1) {
  if (reduced()) return;
  const app = document.getElementById('app');
  if (!app || !app.animate) return;
  const s = Math.max(0, Math.min(3, strength));
  const amp = 10 * s;
  const frames = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const d = 1 - i / steps;
    const k = d * d;
    frames.push({
      transform: i === steps ? 'none'
        : `translate(${(rand(-1, 1) * amp * k).toFixed(1)}px, ${(rand(-1, 1) * amp * k).toFixed(1)}px) rotate(${(rand(-1, 1) * 0.6 * s * k).toFixed(2)}deg)`,
    });
  }
  if (shakeAnim) shakeAnim.cancel();
  shakeAnim = app.animate(frames, { duration: 280 + 160 * s, easing: 'linear' });
}

// ---------------------------------------------------------------- public: callout

const LEVELS = [
  null,
  { word: 'ELIMINATED!', sub: null, grad: ['#ffb3b3', '#ff4646 45%', '#c40d1f'], burst: null, rays: null, shake: 0.7, flashC: '#ffffff', flashMs: 140, conf: [900, 0.35], hold: 1500, sfx: 'eliminate', tilt: -4, glow: 'rgba(255,70,70,0.55)' },
  { word: 'DOUBLE', sub: 'ELIMINATION!', grad: ['#ffe0a3', '#ff9a1f 45%', '#e25b00'], burst: ['#ffd23f', '#fff3b0'], rays: null, shake: 1.0, flashC: '#fff3d6', flashMs: 160, conf: [1200, 0.6], hold: 1650, sfx: 'multi', tilt: -6 },
  { word: 'TRIPLE', sub: 'ELIMINATION!', grad: ['#e6d6ff', '#a774ff 45%', '#6b2fe0'], burst: ['#ff4f9a', '#ffb3d6'], rays: ['#ffffff', '#c9a8ff'], shake: 1.3, flashC: '#f0e6ff', flashMs: 180, conf: [1500, 0.9], hold: 1800, sfx: 'multi', tilt: 5 },
  { word: 'QUADRUPLE', sub: 'ELIMINATION!', rainbow: true, burst: ['#ffd23f', '#fffbe0'], rays: RAINBOW, shake: 1.7, flashC: '#ffffff', flashMs: 200, conf: [1800, 1.2], hold: 1950, sfx: 'multi', tilt: -5 },
  { word: 'QUINTUPLE', sub: 'ELIMINATION!', rainbow: true, burst: ['#ff4f9a', '#ffd23f'], rays: RAINBOW, shake: 2.4, flashC: '#ffffff', flashMs: 240, conf: [2200, 1.6], hold: 2050, sfx: 'multi', tilt: 6, fireworks: 5 },
];

let calloutEl = null;
export function callout(count = 1, names = []) {
  if (!ensure()) return Promise.resolve();
  count = Math.max(1, count | 0);
  if (calloutEl) { calloutEl.remove(); calloutEl = null; }
  const mega = count >= 6;
  const L = mega
    ? { word: 'MEGA', sub: 'ELIMINATION!', rainbow: true, burst: ['#8a5cff', '#ff4f9a'], rays: RAINBOW, shake: 3, flashC: '#ffffff', flashMs: 260, conf: [2600, 2], hold: 2150, sfx: 'multi', tilt: -6, fireworks: 7 }
    : LEVELS[count];
  const soft = reduced();
  const el = stack();
  calloutEl = el;
  el.style.setProperty('--r0', `${-L.tilt * 2}deg`);

  const words = document.createElement('div');
  words.className = 'fx-slam';
  words.style.setProperty('--r0', `${L.tilt * 3}deg`);
  words.style.setProperty('--r1', `${L.tilt}deg`);
  words.style.display = 'flex';
  words.style.flexDirection = 'column';
  words.style.alignItems = 'center';
  const bigMax = count === 1 ? 14 : count === 2 ? 19 : count === 3 ? 20 : 21;
  const big = textEl(L.word, {
    size: fitSize(L.word, mega ? 26 : bigMax, mega ? 24 : 20),
    grad: L.grad, rainbow: L.rainbow, stroke: '0.2em',
  });
  words.appendChild(big);
  if (L.sub) {
    const sub = textEl(L.sub, { size: fitSize(L.sub, 10.5, 8), fill: '#fff', stroke: '0.24em' });
    sub.style.marginTop = '0.5vmin';
    words.appendChild(sub);
  }
  if (count >= 5 && !soft) big.classList.add('fx-pulse');
  el.appendChild(words);

  if (mega) {
    const badge = document.createElement('div');
    badge.className = 'fx-badge';
    badge.style.animationDelay = '0.38s';
    const x = textEl(`×${count}`, { size: `min(${count > 9 ? 11 : 13}vmin, 13vmin)`, fill: '#fff', stroke: '0.22em' });
    badge.appendChild(x);
    el.appendChild(badge);
  }

  if (names && names.length) {
    const box = document.createElement('div');
    box.className = 'fx-names';
    const max = 8;
    const list = names.slice(0, names.length > max ? max - 1 : max);
    if (names.length > max) list.push(`+${names.length - (max - 1)} more`);
    list.forEach((nm, i) => {
      const chip = document.createElement('div');
      chip.className = 'fx-name';
      chip.textContent = nm;
      chip.style.animationDelay = `${0.35 + i * 0.07}s`;
      box.appendChild(chip);
    });
    el.appendChild(box);
  }
  layer.appendChild(el);

  // canvas backdrop
  burst.active = !!(L.burst || L.rays || L.glow);
  burst.glow = L.glow || null;
  burst.t = 0;
  burst.dur = (L.hold + 450) / 1000;
  burst.colors = L.rays || L.burst || ['#fff'];
  burst.rays = !!L.rays;
  burst.star = false;
  if (L.burst && !L.rays) { burst.colors = L.burst; burst.star = true; }
  if (L.burst && L.rays) {
    // both: rays use the ray colors, the starburst uses its own
    burst.star = true;
    burst.colors = L.rays;
    burst.starColors = L.burst;
  } else burst.starColors = null;
  kick();

  // impact moment
  const impactAt = soft ? 120 : 190;
  setTimeout(() => {
    if (calloutEl !== el) return;
    flash(L.flashC, L.flashMs);
    shake(L.shake);
    confetti(L.conf[0], L.conf[1]);
    // audio.js plays the announcer layer (horns, risers, bass drops): keep only a light hit here
    sfx.play(hasAudio('callout') ? 'hit' : L.sfx, count);
    if (count >= 5) setTimeout(() => flash(RAINBOW[(Math.random() * 7) | 0], 200), 260);
    if (L.fireworks) fireworks(L.fireworks);
    if (mega) setTimeout(() => { shake(2); flash('#ffd23f', 160); sfx.play('pop'); }, 420);
  }, impactAt);
  sfx.play('swoosh');
  if (hasAudio('callout')) { try { AUD.callout(count); } catch (_) { /* never let sound break the game */ } }

  return leave(el, L.hold + 300).then(() => { if (calloutEl === el) calloutEl = null; });
}

// ---------------------------------------------------------------- public: countdown, banner

export async function countdown() {
  if (!ensure()) return;
  const steps = [
    { t: '3', grad: ['#ffc2dc', '#ff4f9a 50%', '#d42a73'] },
    { t: '2', grad: ['#fff1b0', '#ffd23f 50%', '#f0a400'] },
    { t: '1', grad: ['#d6ffc4', '#7ce35b 50%', '#3fae22'] },
  ];
  for (const s of steps) {
    const el = stack();
    const w = document.createElement('div');
    w.className = 'fx-slam';
    w.style.setProperty('--r0', '-14deg');
    w.style.setProperty('--r1', '0deg');
    w.appendChild(textEl(s.t, { size: 'min(46vw, 34vh)', grad: s.grad, stroke: '0.14em' }));
    el.appendChild(w);
    layer.appendChild(el);
    sfx.play('countdown');
    setTimeout(() => shake(0.35), 180);
    leave(el, 560);
    await wait(800);
  }
  const el = stack();
  const w = document.createElement('div');
  w.className = 'fx-slam';
  w.style.setProperty('--r0', '12deg');
  w.style.setProperty('--r1', '-4deg');
  w.appendChild(textEl('GO!', { size: 'min(40vw, 30vh)', rainbow: true, stroke: '0.16em' }));
  el.appendChild(w);
  layer.appendChild(el);
  sfx.play('go');
  if (!sfx.muted) {
    if (hasAudio('stinger')) { try { AUD.stinger('airhorn'); } catch (_) { sfx.play('horn'); } }
    else sfx.play('horn');
  }
  burst.active = true; burst.t = 0; burst.dur = 1.0; burst.glow = null; burst.rays = true; burst.star = false; burst.colors = RAINBOW; burst.starColors = null;
  kick();
  setTimeout(() => { flash('#ffffff', 140); shake(0.8); confetti(900, 0.5); }, 170);
  leave(el, 650);
  await wait(200);
}

// UI rule: no emojis in callout/banner text (emojis are marble content only)
const noEmoji = (str) => String(str || '').replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\uFE0F|\u200D/gu, '').replace(/\s{2,}/g, ' ').trim();

export function banner(text = '', sub = '') {
  if (!ensure()) return Promise.resolve();
  text = noEmoji(text);
  sub = noEmoji(sub);
  const wrap = document.createElement('div');
  wrap.className = 'fx-ribbon-wrap';
  const soft = reduced();
  const rib = document.createElement('div');
  rib.className = 'fx-ribbon';
  rib.appendChild(textEl(text, { size: fitSize(text, 12, 10), fill: '#fff', stroke: '0.2em' }));
  wrap.appendChild(rib);
  let subEl = null;
  if (sub) {
    subEl = document.createElement('div');
    subEl.className = 'fx-sub';
    subEl.textContent = sub;
    wrap.appendChild(subEl);
  }
  layer.appendChild(wrap);
  sfx.play('swoosh');
  const total = 2100;
  if (wrap.animate) {
    if (soft) {
      wrap.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: total, fill: 'both' });
    } else {
      rib.animate([
        { transform: 'translateX(-130vw) skewX(-8deg) rotate(-6deg)' },
        { transform: 'translateX(4vw) skewX(-8deg) rotate(1deg)', offset: 0.14 },
        { transform: 'translateX(-1.5vw) skewX(-8deg) rotate(-0.5deg)', offset: 0.2 },
        { transform: 'translateX(0) skewX(-8deg) rotate(0deg)', offset: 0.25 },
        { transform: 'translateX(2vw) skewX(-8deg) rotate(0deg)', offset: 0.82 },
        { transform: 'translateX(130vw) skewX(-8deg) rotate(6deg)' },
      ], { duration: total, easing: 'ease-in-out', fill: 'both' });
      if (subEl) {
        subEl.animate([
          { transform: 'scale(0)', opacity: 0 },
          { transform: 'scale(0)', opacity: 0, offset: 0.16 },
          { transform: 'scale(1.2)', opacity: 1, offset: 0.24 },
          { transform: 'scale(1)', opacity: 1, offset: 0.3 },
          { transform: 'scale(1)', opacity: 1, offset: 0.8 },
          { transform: 'scale(0)', opacity: 0, offset: 0.9 },
          { transform: 'scale(0)', opacity: 0 },
        ], { duration: total, fill: 'both' });
      }
    }
  }
  return wait(total).then(() => wrap.remove());
}

// ---------------------------------------------------------------- sfx (WebAudio synth)

const MUTE_KEY = 'marble-race:muted';
const SFX_GAIN = 0.7;
let muted = false;   // standalone mute (used only when audio.js is missing)
try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (_) { /* private mode */ }
let ac = null, master = null, noiseBuf = null, ownCtx = false;
const lastPlay = {};

// js/audio.js (owner F) is optional: share its AudioContext and SFX settings when it exists
let AUD = null;
import('./audio.js').then((m) => {
  const a = m && (m.audio || m.default);
  if (!a || typeof a !== 'object') return;
  AUD = a;
  try { if (typeof a.onChange === 'function') a.onChange(syncGain); } catch (_) { /* ignore */ }
  syncGain();
}).catch(() => { /* audio.js missing: standalone sfx */ });

function hasAudio(fn) { return !!(AUD && typeof AUD[fn] === 'function'); }
function sfxOn() {
  if (AUD) { try { const v = AUD.sfxOn; if (typeof v === 'boolean') return v; } catch (_) { /* ignore */ } }
  return !muted;
}
function sfxVolume() {
  if (!AUD) return 1;
  try {
    let v = AUD.sfxVolume;
    if (typeof v === 'function') v = v.call(AUD);
    if (typeof v !== 'number' && typeof AUD.getSfxVolume === 'function') v = AUD.getSfxVolume();
    if (typeof v === 'number' && Number.isFinite(v)) return Math.max(0, Math.min(1, v));
  } catch (_) { /* ignore */ }
  return 1;
}
let onBus = false;   // routed into audio.js's own SFX bus (it then applies SFX on/off + volume itself)
function targetGain() { return sfxOn() ? SFX_GAIN * (onBus ? 1 : sfxVolume()) : 0; }
let lastGain = -1;
function syncGain() {
  if (!master || !ac) return;
  const g = targetGain();
  if (g === lastGain) return;
  lastGain = g;
  try { master.gain.setTargetAtTime(g, ac.currentTime, 0.02); } catch (_) { master.gain.value = g; }
}
function sharedCtx() {
  if (!AUD) return null;
  try { const c = AUD.ctx; return c && typeof c.createGain === 'function' ? c : null; } catch (_) { return null; }
}

function wire(ctx) {
  // (re)build our little output chain on ctx: master gain -> compressor -> speakers
  if (ac && ownCtx && ac !== ctx) { try { ac.close(); } catch (_) { /* ignore */ } }
  ac = ctx;
  master = ac.createGain();
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 6;
  master.connect(comp);
  // if audio.js exposes its SFX bus (sfxBus / sfxOut / sfxInput), feed it; else go straight out
  let bus = null;
  if (AUD) { try { bus = AUD.sfxBus || AUD.sfxOut || AUD.sfxInput || null; } catch (_) { bus = null; } }
  onBus = !!(bus && bus.context === ctx && typeof bus.connect === 'function');
  comp.connect(onBus ? bus : ac.destination);
  lastGain = targetGain();
  master.gain.value = lastGain;
  const len = Math.floor(ac.sampleRate * 1);
  noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
}

function audio() {
  const shared = sharedCtx();
  if (shared) {
    if (ac !== shared) { wire(shared); ownCtx = false; }
    return ac;
  }
  if (ac) return ac;
  if (AUD && hasAudio('unlock')) return null; // audio.js will create the shared context on unlock: don't make a second one
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  let c;
  try { c = new AC(); } catch (_) { return null; }
  wire(c);
  ownCtx = true;
  return ac;
}

function tone(type, f0, f1, t0, dur, vol, attack = 0.005) {
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.05);
}

function noise(t0, dur, vol, ftype, f0, f1, q = 1) {
  const s = ac.createBufferSource();
  s.buffer = noiseBuf;
  const f = ac.createBiquadFilter();
  f.type = ftype;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t0);
  if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t0, Math.random() * 0.4); s.stop(t0 + dur + 0.05);
}

const SOUNDS = {
  click(t) { tone('square', 1100, 1700, t, 0.06, 0.08); tone('sine', 2200, 2200, t, 0.04, 0.06); },
  bounce(t, k = 0.5) {
    const f = 650 + Math.random() * 550;
    tone('sine', f, f * 0.6, t, 0.07, 0.05 + 0.12 * Math.min(1, k));
  },
  finish(t) { tone('triangle', 1047, 1047, t, 0.14, 0.22); tone('triangle', 1568, 1568, t + 0.08, 0.3, 0.22); tone('sine', 3136, 3136, t + 0.08, 0.2, 0.04); },
  fall(t) { noise(t, 0.6, 0.3, 'bandpass', 2400, 260, 1.4); tone('sine', 1000, 140, t, 0.55, 0.12, 0.02); },
  pop(t) {
    noise(t, 0.09, 0.45, 'highpass', 900, 900, 0.7);
    tone('sine', 620, 90, t, 0.14, 0.55);
    tone('triangle', 1500, 2600, t, 0.06, 0.12);
  },
  eliminate(t) {
    tone('square', 392, 392, t, 0.13, 0.12);
    tone('square', 277, 262, t + 0.15, 0.42, 0.13);
    tone('sawtooth', 138, 130, t + 0.15, 0.42, 0.08);
    tone('sine', 150, 42, t + 0.15, 0.55, 0.7);
    noise(t + 0.15, 0.45, 0.25, 'lowpass', 4000, 300, 0.8);
  },
  multi(t, count = 2) {
    const notes = [523, 659, 784, 1047, 1319, 1568, 2093];
    const n = Math.min(notes.length, Math.max(3, count + 1));
    for (let i = 0; i < n; i++) {
      tone('square', notes[i], notes[i], t + i * 0.065, 0.12, 0.07);
      tone('triangle', notes[i] * 2, notes[i] * 2, t + i * 0.065, 0.1, 0.05);
    }
    const hit = t + n * 0.065;
    tone('sine', 160, 38, hit, 0.7, 0.85);
    noise(hit, 0.7 + count * 0.05, 0.28 + Math.min(0.2, count * 0.03), 'lowpass', 6000, 500, 0.7);
    for (const f of [523, 659, 784]) tone('sawtooth', f, f, hit, 0.6, 0.045, 0.01);
    for (const f of [1047, 1319, 1568]) tone('triangle', f, f, hit, 0.7, 0.08, 0.01);
    if (count >= 4) tone('sine', 80, 30, hit + 0.05, 0.9, 0.6);
  },
  countdown(t) { tone('sine', 660, 660, t, 0.16, 0.35); tone('triangle', 1320, 1320, t, 0.1, 0.08); },
  go(t) {
    for (const f of [880, 1109, 1319]) tone('triangle', f, f, t, 0.6, 0.2, 0.01);
    tone('sine', 1760, 1760, t + 0.05, 0.4, 0.1);
    tone('square', 440, 440, t, 0.25, 0.05);
    noise(t, 0.35, 0.08, 'highpass', 6000, 9000, 0.5);
  },
  win(t) {
    const seq = [[523, 0], [659, 0.13], [784, 0.26], [1047, 0.39], [784, 0.55], [1047, 0.68]];
    for (const [f, d] of seq) { tone('square', f, f, t + d, 0.13, 0.08); tone('triangle', f, f, t + d, 0.16, 0.16); }
    const c = t + 0.84;
    for (const f of [523, 659, 784, 1047]) { tone('triangle', f, f, c, 1.3, 0.14, 0.02); tone('sawtooth', f / 2, f / 2, c, 1.1, 0.025, 0.02); }
    tone('sine', 120, 50, c, 0.6, 0.6);
    noise(c, 1.0, 0.12, 'highpass', 5000, 8000, 0.5);
  },
  swoosh(t) { noise(t, 0.35, 0.16, 'bandpass', 400, 2600, 1.2); },
  // light punch under a callout when audio.js plays the big announcer layer
  hit(t, count = 1) {
    tone('sine', 180, 45, t, 0.35, 0.6);
    noise(t, 0.18, 0.22, 'lowpass', 5000, 600, 0.7);
    tone('triangle', 1568, 1568, t, 0.12, 0.05 + Math.min(0.06, count * 0.01));
  },
  // stadium air horn (fallback when audio.stinger('airhorn') is missing)
  horn(t) {
    const env = (f, d, v) => {
      for (const k of [1, 1.006, 0.994]) tone('sawtooth', f * k * 0.94, f * k, t + d, 0.5, v, 0.02);
    };
    env(466, 0, 0.07);
    env(587, 0, 0.05);
    env(466, 0.55, 0.07);
    env(587, 0.55, 0.05);
    noise(t, 1.0, 0.05, 'bandpass', 1200, 1400, 2);
  },
  boom(t) { tone('sine', 110, 35, t, 0.5, 0.4); noise(t, 0.6, 0.14, 'lowpass', 3000, 200, 0.6); },
  // red = respawn: short electric zap (~0.2 s). Buzzy detuned saws diving fast in pitch + a crackle of noise.
  zap(t) {
    tone('sawtooth', 1900, 150, t, 0.2, 0.13, 0.003);
    tone('sawtooth', 1960, 160, t, 0.18, 0.09, 0.003);   // detune beat = the buzz
    tone('square', 3200, 420, t, 0.09, 0.05, 0.002);
    noise(t, 0.16, 0.2, 'bandpass', 6500, 1500, 2.2);
    for (let k = 0; k < 4; k++) noise(t + 0.02 + k * 0.042 + Math.random() * 0.012, 0.022, 0.2 - k * 0.035, 'highpass', 2600, 2600, 0.8);
  },
};
const MIN_GAP = { bounce: 0.035, swoosh: 0.08, boom: 0.06, pop: 0.03, fall: 0.05, zap: 0.05 };

export const sfx = {
  unlock() {
    if (hasAudio('unlock')) { try { AUD.unlock(); } catch (_) { /* ignore */ } }
    const a = audio();
    if (!a) return;
    if (a.state !== 'running') a.resume().catch(() => {});
    if (!sfx._primed) {
      // iOS: playing a tiny silent buffer inside the gesture fully unlocks output
      sfx._primed = true;
      try {
        const b = a.createBuffer(1, 1, 22050);
        const s = a.createBufferSource();
        s.buffer = b; s.connect(a.destination); s.start(0);
      } catch (_) { /* ignore */ }
    }
  },
  play(name, arg) {
    if (!sfxOn()) return;
    const fn = SOUNDS[name];
    if (!fn) return;
    const a = audio();
    if (!a) return;
    syncGain();
    if (a.state === 'suspended') { a.resume().catch(() => {}); }
    const t = a.currentTime;
    const gap = MIN_GAP[name];
    if (gap && lastPlay[name] && t - lastPlay[name] < gap) return;
    lastPlay[name] = t;
    try { fn(t + 0.01, arg); } catch (e) { if (window.__fxDebug) console.warn('sfx', name, e); /* never let sound break the game */ }
  },
  // alias of SFX off/on (audio.sfxOn when audio.js is present)
  get muted() { return !sfxOn(); },
  setMuted(v) {
    muted = !!v;
    try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (_) { /* ignore */ }
    if (hasAudio('setSfxOn')) { try { AUD.setSfxOn(!muted); } catch (_) { /* ignore */ } }
    syncGain();
  },
  toggle() { sfx.setMuted(!sfx.muted); return sfx.muted; },
  _primed: false,
  get _ctx() { return ac; },   // debug: the AudioContext sfx plays on (audio.ctx when audio.js is present)
};
