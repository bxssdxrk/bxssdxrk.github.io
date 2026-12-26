// sky.js — full-screen animated sky (owner: D)
// initSky(canvas), setSkyMood(mood, round)
// Cheap by design: renders at 1 canvas px per CSS px (soft art upscales fine), caps at ~30 fps,
// pre-renders gradients/clouds/sun into sprites, pauses when the page is hidden.

const TAU = Math.PI * 2;

// Gradient palettes in HSL so we can shift the hue a little every round.
const MOODS = {
  day: {
    stops: [[208, 88, 50], [199, 100, 64], [197, 100, 80], [195, 100, 90]],
    sun: { kind: 'sun', x: 0.8, y: 0.12, core: '#fffbe0', mid: '#ffd23f', glow: [255, 220, 110] },
    rays: 0.16,
    cloud: { light: '#ffffff', mid: '#f1f8ff', shade: '#c4e1fb', edge: '#a9d0f5', alpha: 1 },
    stars: 0,
    sparkle: 0.8,
    floor: { light: '#ffffff', shade: '#d4eaff', alpha: 0.95 },
  },
  night: {
    stops: [[246, 62, 12], [256, 55, 22], [272, 52, 34], [300, 48, 44]],
    sun: { kind: 'moon', x: 0.78, y: 0.14, core: '#fff8e8', mid: '#e8dcff', glow: [190, 170, 255] },
    rays: 0,
    cloud: { light: '#a99be8', mid: '#8f7fd8', shade: '#6a58b8', edge: '#5a48a8', alpha: 0.42 },
    stars: 1,
    sparkle: 1,
    floor: { light: '#8a74d6', shade: '#5c48a8', alpha: 0.55 },
  },
  candy: {
    stops: [[272, 90, 80], [325, 100, 82], [345, 100, 86], [22, 100, 86]],
    sun: { kind: 'sun', x: 0.22, y: 0.13, core: '#fffaf0', mid: '#ffb3d1', glow: [255, 190, 220] },
    rays: 0.2,
    cloud: { light: '#ffffff', mid: '#fff3fa', shade: '#ffd0e8', edge: '#f6b3da', alpha: 1 },
    stars: 0,
    sparkle: 1,
    floor: { light: '#fff6fb', shade: '#ffd3ea', alpha: 0.95 },
  },
};

let canvas = null;
let ctx = null;
let W = 0, H = 0;
let raf = 0;
let last = 0;
let time = 0;

let wantMood = 'day';
let wantRound = 0;
let cur = null;   // { mood, round, bg, assets }
let prev = null;
let fade = 1;     // 0..1 crossfade progress from prev to cur
const FADE_TIME = 1.1;

const assetCache = {}; // mood -> { clouds: canvas[], floor, sparkle, rays, star }

// Preallocated scene objects
const CLOUDS = [];
const SPARKLES = [];
const TWINKLES = [];
let shooting = { active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, next: 4 };

function rand(a, b) { return a + Math.random() * (b - a); }
function mk(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}
function hsl(h, s, l, a = 1) { return `hsla(${h.toFixed(1)},${s}%,${l}%,${a})`; }
function rgba(c, a) { return `rgba(${c[0]},${c[1]},${c[2]},${a})`; }

// ---------- sprite builders ----------

function buildCloud(pal, seed) {
  // A puffy cartoon cloud: shade layer, body, top highlights. Drawn at 300x170.
  const w = 300, h = 170;
  const c = mk(w, h);
  const g = c.getContext('2d');
  let s = seed * 9301 + 49297;
  const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const puffs = [];
  const n = 5 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const px = 45 + t * 210 + (r() - 0.5) * 18;
    const mid = 1 - Math.abs(t - 0.5) * 2;           // tall in the middle
    const pr = 26 + mid * 30 + r() * 14;
    const py = 118 - pr * 0.55 - mid * 12;
    puffs.push([px, py, pr]);
  }
  const base = (fill, dy, grow) => {
    g.fillStyle = fill;
    g.beginPath();
    for (const [x, y, rr] of puffs) { g.moveTo(x + rr + grow, y + dy); g.arc(x, y + dy, rr + grow, 0, TAU); }
    // flat-ish rounded bottom
    g.moveTo(40, 118 + dy);
    g.roundRect ? g.roundRect(30 - grow, 96 + dy - grow, 240 + grow * 2, 40 + grow * 2, 22) : g.rect(30, 96 + dy, 240, 40);
    g.fill();
  };
  base(pal.edge, 6, 1.5);   // soft underside outline
  base(pal.shade, 4, 0);    // shade
  // body (slightly up so shade peeks at the bottom)
  const grad = g.createLinearGradient(0, 30, 0, 140);
  grad.addColorStop(0, pal.light);
  grad.addColorStop(0.7, pal.mid);
  grad.addColorStop(1, pal.shade);
  base(grad, -3, -2);
  // highlights on the top puffs
  g.fillStyle = 'rgba(255,255,255,0.55)';
  for (const [x, y, rr] of puffs) {
    g.beginPath();
    g.ellipse(x - rr * 0.25, y - rr * 0.38, rr * 0.42, rr * 0.26, -0.3, 0, TAU);
    g.fill();
  }
  return c;
}

function buildFloor(pal) {
  // Tileable bank of clouds for the bottom edge, 1024 x 200.
  const w = 1024, h = 200;
  const c = mk(w, h);
  const g = c.getContext('2d');
  const puffs = [];
  let x = 0;
  while (x < w) {
    const rr = rand(50, 95);
    puffs.push([x, rand(70, 110), rr]);
    x += rr * rand(0.9, 1.3);
  }
  const draw = (fill, dy) => {
    g.fillStyle = fill;
    g.beginPath();
    for (const [px, py, rr] of puffs) {
      for (const off of [-w, 0, w]) { g.moveTo(px + off + rr, py + dy); g.arc(px + off, py + dy, rr, 0, TAU); }
    }
    g.rect(0, 120 + dy, w, h);
    g.fill();
  };
  draw(pal.shade, -8);
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, pal.light);
  grad.addColorStop(1, pal.shade);
  draw(grad, 6);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  for (const [px, py, rr] of puffs) {
    for (const off of [-w, 0, w]) {
      g.beginPath();
      g.ellipse(px + off - rr * 0.2, py - rr * 0.25, rr * 0.45, rr * 0.22, -0.2, 0, TAU);
      g.fill();
    }
  }
  return c;
}

function buildSparkle() {
  const s = 64, c = mk(s, s), g = c.getContext('2d');
  const m = s / 2;
  const rg = g.createRadialGradient(m, m, 0, m, m, m);
  rg.addColorStop(0, 'rgba(255,255,255,0.9)');
  rg.addColorStop(0.25, 'rgba(255,255,255,0.25)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, s, s);
  g.fillStyle = '#fff';
  g.beginPath();
  g.moveTo(m, 2); g.quadraticCurveTo(m, m, s - 2, m); g.quadraticCurveTo(m, m, m, s - 2);
  g.quadraticCurveTo(m, m, 2, m); g.quadraticCurveTo(m, m, m, 2);
  g.fill();
  return c;
}

function buildRays() {
  const s = 1024, c = mk(s, s), g = c.getContext('2d');
  const m = s / 2;
  g.fillStyle = '#fff';
  const n = 16;
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const b = a + (TAU / n) * 0.45;
    g.moveTo(m, m);
    g.lineTo(m + Math.cos(a) * m, m + Math.sin(a) * m);
    g.lineTo(m + Math.cos(b) * m, m + Math.sin(b) * m);
    g.closePath();
  }
  g.fill();
  // fade rays out radially
  g.globalCompositeOperation = 'destination-in';
  const rg = g.createRadialGradient(m, m, 0, m, m, m);
  rg.addColorStop(0, 'rgba(0,0,0,1)');
  rg.addColorStop(0.15, 'rgba(0,0,0,0.9)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, s, s);
  return c;
}

function assetsFor(mood) {
  if (assetCache[mood]) return assetCache[mood];
  const m = MOODS[mood];
  const a = {
    clouds: [0, 1, 2, 3, 4, 5].map((i) => buildCloud(m.cloud, i + 1)),
    floor: buildFloor(m.floor),
  };
  assetCache[mood] = a;
  return a;
}
let SPARK = null, RAYS = null;

function buildBg(mood, round) {
  const m = MOODS[mood];
  const c = mk(W, H);
  const g = c.getContext('2d');
  // golden-ratio hue drift per round: small, but every round feels a bit different
  const f = ((round * 0.618034) % 1) - 0.5;
  const dh = round > 0 ? f * 26 : 0;
  const lin = g.createLinearGradient(0, 0, 0, H);
  const n = m.stops.length;
  m.stops.forEach(([h, s, l], i) => lin.addColorStop(i / (n - 1), hsl(h + dh, s, l)));
  g.fillStyle = lin;
  g.fillRect(0, 0, W, H);

  // sun / moon glow
  const sun = m.sun;
  const sx = sun.x * W, sy = sun.y * H;
  const R = Math.max(W, H);
  let rg = g.createRadialGradient(sx, sy, 0, sx, sy, R * 0.75);
  rg.addColorStop(0, rgba(sun.glow, 0.55));
  rg.addColorStop(0.25, rgba(sun.glow, 0.2));
  rg.addColorStop(1, rgba(sun.glow, 0));
  g.fillStyle = rg;
  g.fillRect(0, 0, W, H);

  // horizon haze
  const hz = g.createLinearGradient(0, H * 0.55, 0, H);
  hz.addColorStop(0, 'rgba(255,255,255,0)');
  hz.addColorStop(1, mood === 'night' ? 'rgba(255,140,220,0.18)' : 'rgba(255,255,255,0.35)');
  g.fillStyle = hz;
  g.fillRect(0, H * 0.55, W, H * 0.45);

  const dr = Math.min(W, H) * 0.075;
  if (m.stars) {
    // static star field baked in
    for (let i = 0; i < 160; i++) {
      const x = Math.random() * W, y = Math.random() * H * 0.85;
      const a = 0.25 + Math.random() * 0.6;
      g.fillStyle = `rgba(255,255,255,${a})`;
      const s = Math.random() < 0.85 ? 1 : 2;
      g.fillRect(x, y, s, s);
    }
  }
  if (sun.kind === 'sun') {
    rg = g.createRadialGradient(sx, sy, dr * 0.2, sx, sy, dr * 1.25);
    rg.addColorStop(0, sun.core);
    rg.addColorStop(0.55, sun.core);
    rg.addColorStop(0.8, sun.mid);
    rg.addColorStop(1, rgba(sun.glow, 0));
    g.fillStyle = rg;
    g.beginPath(); g.arc(sx, sy, dr * 1.25, 0, TAU); g.fill();
  } else {
    // moon with craters
    g.fillStyle = sun.core;
    g.shadowColor = 'rgba(220,200,255,0.9)';
    g.shadowBlur = dr * 0.8;
    g.beginPath(); g.arc(sx, sy, dr * 0.8, 0, TAU); g.fill();
    g.shadowBlur = 0;
    g.fillStyle = 'rgba(180,160,230,0.35)';
    for (const [ox, oy, rr] of [[-0.3, -0.2, 0.2], [0.25, 0.15, 0.14], [-0.05, 0.38, 0.1], [0.3, -0.35, 0.08]]) {
      g.beginPath(); g.arc(sx + ox * dr, sy + oy * dr, rr * dr, 0, TAU); g.fill();
    }
  }
  return c;
}

// ---------- scene layout ----------

function layoutScene() {
  if (!CLOUDS.length) {
    // 3 parallax layers: far, mid, near
    const spec = [
      { n: 6, scale: [0.32, 0.45], speed: 5, alpha: 0.55, y: [0.05, 0.7] },
      { n: 5, scale: [0.55, 0.75], speed: 11, alpha: 0.8, y: [0.1, 0.8] },
      { n: 4, scale: [0.9, 1.2], speed: 22, alpha: 0.95, y: [0.15, 0.85] },
    ];
    spec.forEach((L, li) => {
      for (let i = 0; i < L.n; i++) {
        CLOUDS.push({
          layer: li,
          fx: (i + Math.random() * 0.6) / L.n,
          fy: rand(L.y[0], L.y[1]),
          x: 0,
          scale: rand(L.scale[0], L.scale[1]),
          speed: L.speed * rand(0.8, 1.25),
          alpha: L.alpha,
          sprite: Math.floor(Math.random() * 6),
          bob: Math.random() * TAU,
          flip: Math.random() < 0.5,
        });
      }
    });
    for (let i = 0; i < 26; i++) {
      SPARKLES.push({ fx: Math.random(), fy: Math.random(), ph: Math.random() * TAU, sp: rand(0.6, 1.6), size: rand(6, 16), drift: rand(4, 12) });
    }
    for (let i = 0; i < 36; i++) {
      TWINKLES.push({ fx: Math.random(), fy: Math.random() * 0.8, ph: Math.random() * TAU, sp: rand(1, 3), size: rand(5, 11) });
    }
  }
  const unit = Math.max(0.6, Math.min(W, H) / 700);
  for (const c of CLOUDS) {
    c.x = c.fx * (W + 400 * unit) - 200 * unit;
    c.unit = unit;
  }
}

function resize() {
  if (!canvas) return false;
  const w = Math.max(1, Math.round(canvas.clientWidth || window.innerWidth));
  const h = Math.max(1, Math.round(canvas.clientHeight || window.innerHeight));
  if (w === W && h === H) return false;
  W = w; H = h;
  canvas.width = W; // 1 canvas px per CSS px: soft sky art doesn't need retina
  canvas.height = H;
  layoutScene();
  if (cur) cur.bg = buildBg(cur.mood, cur.round);
  if (prev) prev.bg = buildBg(prev.mood, prev.round);
  return true;
}

// ---------- drawing ----------

function drawCelestial(state, a) {
  const m = MOODS[state.mood];
  if (!m.rays || a <= 0) return;
  const sx = m.sun.x * W, sy = m.sun.y * H;
  const size = Math.max(W, H) * 1.1;
  ctx.save();
  ctx.globalAlpha = m.rays * a * (0.85 + 0.15 * Math.sin(time * 0.7));
  ctx.translate(sx, sy);
  ctx.rotate(time * 0.04);
  ctx.drawImage(RAYS, -size / 2, -size / 2, size, size);
  ctx.restore();
}

function drawClouds(assets, a, layerFrom, layerTo) {
  if (a <= 0) return;
  for (let i = 0; i < CLOUDS.length; i++) {
    const c = CLOUDS[i];
    if (c.layer < layerFrom || c.layer > layerTo) continue;
    const spr = assets.clouds[c.sprite];
    const s = c.scale * c.unit;
    const w = spr.width * s, h = spr.height * s;
    const y = c.fy * H + Math.sin(time * 0.3 + c.bob) * 4 * s;
    ctx.globalAlpha = c.alpha * a;
    if (c.flip) {
      ctx.save();
      ctx.translate(c.x + w, y);
      ctx.scale(-1, 1);
      ctx.drawImage(spr, 0, 0, w, h);
      ctx.restore();
    } else {
      ctx.drawImage(spr, c.x, y, w, h);
    }
  }
  ctx.globalAlpha = 1;
}

function drawFloor(state, a) {
  if (a <= 0) return;
  const m = MOODS[state.mood];
  const spr = state.assets.floor;
  const unit = Math.max(0.6, Math.min(W, H) / 700);
  const h = spr.height * unit * 0.9, w = spr.width * unit * 0.9;
  const off = -((time * 8 * unit) % w);
  ctx.globalAlpha = m.floor.alpha * a;
  for (let x = off; x < W; x += w) ctx.drawImage(spr, x, H - h * 0.78, w, h);
  // second, slower, lower bank for depth
  const off2 = -((time * 14 * unit + w * 0.37) % w);
  for (let x = off2; x < W; x += w) ctx.drawImage(spr, x, H - h * 0.5, w, h);
  ctx.globalAlpha = 1;
}

function drawSparkles(amount) {
  if (amount <= 0) return;
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < SPARKLES.length; i++) {
    const p = SPARKLES[i];
    let tw = Math.sin(time * p.sp + p.ph);
    if (tw <= 0.2) continue;
    tw = (tw - 0.2) / 0.8;
    tw = tw * tw * tw;
    const y = ((p.fy * H - time * p.drift) % H + H) % H;
    const s = p.size * (0.6 + tw * 0.6);
    ctx.globalAlpha = tw * 0.85 * amount;
    ctx.drawImage(SPARK, p.fx * W - s / 2, y - s / 2, s, s);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

function drawStars(amount) {
  if (amount <= 0) return;
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < TWINKLES.length; i++) {
    const p = TWINKLES[i];
    const tw = 0.5 + 0.5 * Math.sin(time * p.sp + p.ph);
    const s = p.size * (0.5 + tw * 0.7);
    ctx.globalAlpha = (0.3 + tw * 0.7) * amount;
    ctx.drawImage(SPARK, p.fx * W - s / 2, p.fy * H - s / 2, s, s);
  }
  // occasional shooting star
  const sh = shooting;
  if (sh.active) {
    ctx.globalAlpha = Math.min(1, sh.life * 2) * amount;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sh.x, sh.y);
    ctx.lineTo(sh.x - sh.vx * 0.12, sh.y - sh.vy * 0.12);
    ctx.stroke();
    ctx.drawImage(SPARK, sh.x - 8, sh.y - 8, 16, 16);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

function step(dt) {
  time += dt;
  if (fade < 1) {
    fade = Math.min(1, fade + dt / FADE_TIME);
    if (fade >= 1) prev = null;
  }
  for (let i = 0; i < CLOUDS.length; i++) {
    const c = CLOUDS[i];
    c.x += c.speed * c.unit * dt;
    const w = 300 * c.scale * c.unit;
    if (c.x > W + 20) {
      c.x = -w - Math.random() * 120 * c.unit;
      c.fy = c.layer === 0 ? rand(0.05, 0.7) : c.layer === 1 ? rand(0.1, 0.8) : rand(0.15, 0.85);
      c.sprite = Math.floor(Math.random() * 6);
    }
  }
  const sh = shooting;
  if (sh.active) {
    sh.x += sh.vx * dt; sh.y += sh.vy * dt; sh.life -= dt;
    if (sh.life <= 0) sh.active = false;
  } else {
    sh.next -= dt;
    if (sh.next <= 0) {
      sh.active = true;
      sh.x = rand(0.1, 0.7) * W; sh.y = rand(0.02, 0.3) * H;
      sh.vx = rand(500, 800); sh.vy = rand(150, 300); sh.life = 0.7;
      sh.next = rand(5, 11);
    }
  }
}

function render() {
  if (!cur) return;
  const a = fade;
  const pa = prev ? 1 - a : 0;
  // background (prev underneath, cur on top fading in)
  ctx.globalAlpha = 1;
  if (prev) ctx.drawImage(prev.bg, 0, 0);
  ctx.globalAlpha = prev ? a : 1;
  ctx.drawImage(cur.bg, 0, 0);
  ctx.globalAlpha = 1;

  const curM = MOODS[cur.mood];
  const prevM = prev ? MOODS[prev.mood] : null;
  const sameAssets = prev && prev.assets === cur.assets;
  const ca = prev && !sameAssets ? a : 1;

  if (prev && !sameAssets) drawCelestial(prev, pa);
  drawCelestial(cur, ca);
  drawStars(curM.stars * ca + (prevM && !sameAssets ? prevM.stars * pa : 0));

  if (prev && !sameAssets) drawClouds(prev.assets, pa, 0, 1);
  drawClouds(cur.assets, ca, 0, 1);
  drawSparkles(curM.sparkle * ca + (prevM && !sameAssets ? prevM.sparkle * pa : 0));
  if (prev && !sameAssets) drawClouds(prev.assets, pa, 2, 2);
  drawClouds(cur.assets, ca, 2, 2);
  if (prev && !sameAssets) drawFloor(prev, pa);
  drawFloor(cur, ca);
}

function frame(now) {
  raf = requestAnimationFrame(frame);
  if (!last) last = now;
  const elapsed = now - last;
  if (elapsed < 30) return; // ~30 fps is plenty for a slowly drifting sky
  last = now;
  resize();
  step(Math.min(0.1, elapsed / 1000));
  render();
}

function startLoop() {
  if (raf || !canvas) return;
  last = 0;
  raf = requestAnimationFrame(frame);
}
function stopLoop() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

function applyMood() {
  if (!canvas || !W) return;
  if (cur && cur.mood === wantMood && cur.round === wantRound) return;
  const next = { mood: wantMood, round: wantRound, bg: buildBg(wantMood, wantRound), assets: assetsFor(wantMood) };
  if (cur) {
    // if a crossfade is already running, snap to its target first
    prev = cur;
    fade = 0;
  } else {
    fade = 1;
  }
  cur = next;
  if (!raf) render();
}

// ---------- public API ----------

export function initSky(el) {
  if (!el || canvas === el) return;
  canvas = el;
  ctx = canvas.getContext('2d', { alpha: false });
  SPARK = SPARK || buildSparkle();
  RAYS = RAYS || buildRays();
  W = H = 0;
  resize();
  applyMood();
  render();
  window.addEventListener('resize', () => { if (resize()) render(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop(); else startLoop();
  });
  if (!document.hidden) startLoop();
}

export function setSkyMood(mood, round = 0) {
  wantMood = MOODS[mood] ? mood : 'day';
  wantRound = Number.isFinite(round) ? round : 0;
  applyMood();
}
