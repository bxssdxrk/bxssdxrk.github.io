// editor.js — Editor de stages (fullscreen, toque Android primeiro, zero libs).
// export openEditor(root, {initial, onTest, onClose, storage}) -> {destroy, getStage}
// Formato: REBUILD2.md (coords lógicas 1600x900). Ícones: SVG geométricos inline.
// storage (opcional, sync ou async): saveStage(stage), listStages()->[{name,stage?}|stage|nome],
//   loadStage(nome|id)->stage, deleteStage(nome|id). Sem storage: localStorage próprio.
const W = 1600, H = 900;
const LS_KEY = 'bolinhas.editor.stages.v1';
const TYPES = ['poly', 'rect', 'circle', 'bar', 'zone', 'spawn'];
const DEF_COLOR = { poly: '#4a4a4a', rect: '#4a4a4a', circle: '#4a4a4a', bar: '#4a4a4a' };
const PALETTE = ['#2e2e2e', '#4a4a4a', '#6a6a6a', '#9a9a9a', '#d9d9d9', '#76fc4d', '#ea3323', '#2a7fff', '#ffb02a', '#b02aff'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fin = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const clone = o => JSON.parse(JSON.stringify(o));
const r1 = v => Math.round(v * 10) / 10;

function defaultStage() {
  return {
    version: 1, name: 'Minha stage', gravity: 1800,
    objects: [
      { type: 'spawn', x: 450, y: 90, w: 700 },
      { type: 'bar', x1: 350, y1: 330, x2: 750, y2: 430, thick: 28, color: '#4a4a4a' },
      { type: 'bar', x1: 1250, y1: 330, x2: 850, y2: 430, thick: 28, color: '#4a4a4a' },
      { type: 'circle', x: 800, y: 590, r: 48, color: '#6a6a6a' },
      { type: 'zone', kind: 'finish', x: 450, y: 800, w: 700, h: 76 },
    ],
  };
}

// Normaliza/sanitiza qualquer stage vinda de fora (initial, import, storage).
function normalizeStage(s) {
  const out = { version: 1, name: 'Minha stage', gravity: 1800, objects: [] };
  if (!s || typeof s !== 'object') return out;
  out.name = String(s.name || out.name).slice(0, 60);
  out.gravity = clamp(fin(s.gravity, 1800), 0, 6000);
  const objs = Array.isArray(s.objects) ? s.objects.slice(0, 500) : [];
  for (const raw of objs) {
    if (!raw || !TYPES.includes(raw.type)) continue;
    const o = { type: raw.type };
    const cx = v => clamp(fin(v), -400, W + 400), cy = v => clamp(fin(v), -400, H + 400);
    if (o.type === 'poly') {
      o.points = (Array.isArray(raw.points) ? raw.points : []).slice(0, 64)
        .filter(p => Array.isArray(p)).map(p => [cx(p[0]), cy(p[1])]);
      if (o.points.length < 3) continue;
    } else if (o.type === 'rect' || o.type === 'zone') {
      o.x = cx(raw.x); o.y = cy(raw.y);
      o.w = clamp(fin(raw.w, 200), 8, W); o.h = clamp(fin(raw.h, 60), 8, H);
      if (o.type === 'rect') o.angle = fin(raw.angle);
      else o.kind = raw.kind === 'danger' ? 'danger' : 'finish';
    } else if (o.type === 'circle') {
      o.x = cx(raw.x); o.y = cy(raw.y); o.r = clamp(fin(raw.r, 48), 6, 600);
    } else if (o.type === 'bar') {
      o.x1 = cx(raw.x1); o.y1 = cy(raw.y1); o.x2 = cx(raw.x2); o.y2 = cy(raw.y2);
      o.thick = clamp(fin(raw.thick, 28), 4, 300);
    } else if (o.type === 'spawn') {
      o.x = cx(raw.x); o.y = cy(raw.y); o.w = clamp(fin(raw.w, 700), 40, W);
    }
    if (DEF_COLOR[o.type]) o.color = /^#[0-9a-f]{6}$/i.test(raw.color || '') ? raw.color : DEF_COLOR[o.type];
    if (raw.move && typeof raw.move === 'object') {
      o.move = { dx: clamp(fin(raw.move.dx), -1200, 1200), dy: clamp(fin(raw.move.dy), -900, 900),
        period: clamp(fin(raw.move.period, 3), 0.2, 60), phase: fin(raw.move.phase) };
    }
    if (raw.spin && typeof raw.spin === 'object') {
      o.spin = { speed: clamp(fin(raw.spin.speed), -20, 20), angle: fin(raw.spin.angle) };
      if (raw.spin.swing && typeof raw.spin.swing === 'object')
        o.spin.swing = { amp: clamp(fin(raw.spin.swing.amp), -3.2, 3.2),
          period: clamp(fin(raw.spin.swing.period, 6), 0.2, 60), phase: fin(raw.spin.swing.phase) };
      if (Number.isFinite(+raw.spin.cx)) o.spin.cx = cx(raw.spin.cx);
      if (Number.isFinite(+raw.spin.cy)) o.spin.cy = cy(raw.spin.cy);
    }
    out.objects.push(o);
  }
  return out;
}

// ---- geometria ----
function centerOf(o) {
  if (o.type === 'poly') { // média dos vértices, igual physics.objectCenter
    let sx = 0, sy = 0;
    for (const p of o.points) { sx += p[0]; sy += p[1]; }
    const n = o.points.length || 1;
    return [sx / n, sy / n];
  }
  if (o.type === 'rect' || o.type === 'zone') return [o.x + o.w / 2, o.y + o.h / 2];
  if (o.type === 'bar') return [(o.x1 + o.x2) / 2, (o.y1 + o.y2) / 2];
  if (o.type === 'spawn') return [o.x + o.w / 2, o.y]; // spawn.x = borda esquerda
  return [o.x, o.y]; // circle
}
function bboxOf(o) {
  const c = centerOf(o);
  if (o.type === 'poly') {
    let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
    for (const p of o.points) { x1 = Math.min(x1, p[0]); y1 = Math.min(y1, p[1]); x2 = Math.max(x2, p[0]); y2 = Math.max(y2, p[1]); }
    return [x1, y1, x2, y2];
  }
  if (o.type === 'rect') {
    const a = o.angle || 0, co = Math.abs(Math.cos(a)), si = Math.abs(Math.sin(a));
    const hw = (o.w * co + o.h * si) / 2, hh = (o.w * si + o.h * co) / 2;
    return [c[0] - hw, c[1] - hh, c[0] + hw, c[1] + hh];
  }
  if (o.type === 'zone') return [o.x, o.y, o.x + o.w, o.y + o.h];
  if (o.type === 'circle') return [o.x - o.r, o.y - o.r, o.x + o.r, o.y + o.r];
  if (o.type === 'bar') { const t = o.thick / 2; return [Math.min(o.x1, o.x2) - t, Math.min(o.y1, o.y2) - t, Math.max(o.x1, o.x2) + t, Math.max(o.y1, o.y2) + t]; }
  return [o.x, o.y - 32, o.x + o.w, o.y + 32]; // spawn
}
function translate(o, dx, dy) {
  if (o.type === 'poly') o.points.forEach(p => { p[0] += dx; p[1] += dy; });
  else if (o.type === 'bar') { o.x1 += dx; o.y1 += dy; o.x2 += dx; o.y2 += dy; }
  else { o.x += dx; o.y += dy; }
  if (o.spin && Number.isFinite(o.spin.cx)) { o.spin.cx += dx; o.spin.cy += dy; }
}
function rotateAround(px, py, cx, cy, a) {
  const co = Math.cos(a), si = Math.sin(a), dx = px - cx, dy = py - cy;
  return [cx + dx * co - dy * si, cy + dx * si + dy * co];
}
// Gira a geometria base (rect usa angle; zone/spawn/circle não giram no formato).
function rotateGeom(o, da) {
  const c = centerOf(o);
  if (o.type === 'rect') o.angle = (o.angle || 0) + da;
  else if (o.type === 'poly') o.points = o.points.map(p => rotateAround(p[0], p[1], c[0], c[1], da));
  else if (o.type === 'bar') {
    [o.x1, o.y1] = rotateAround(o.x1, o.y1, c[0], c[1], da);
    [o.x2, o.y2] = rotateAround(o.x2, o.y2, c[0], c[1], da);
  } else return false;
  return true;
}
function scaleGeom(o, f) {
  const c = centerOf(o);
  const sp = p => [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f];
  if (o.type === 'poly') o.points = o.points.map(sp);
  else if (o.type === 'bar') { [o.x1, o.y1] = sp([o.x1, o.y1]); [o.x2, o.y2] = sp([o.x2, o.y2]); o.thick = clamp(o.thick * f, 4, 300); }
  else if (o.type === 'circle') o.r = clamp(o.r * f, 6, 600);
  else if (o.type === 'rect' || o.type === 'zone') { o.w = clamp(o.w * f, 8, W); o.h = clamp(o.h * f, 8, H); o.x = c[0] - o.w / 2; o.y = c[1] - o.h / 2; }
  else if (o.type === 'spawn') { o.w = clamp(o.w * f, 40, W); o.x = c[0] - o.w / 2; }
}
// Transform de preview: spin (em torno de cx/cy) depois move senoidal.
function moveOffset(o, t) {
  if (!o.move) return [0, 0];
  const s = Math.sin((2 * Math.PI * t) / Math.max(0.05, o.move.period) + (o.move.phase || 0));
  return [o.move.dx * s, o.move.dy * s];
}
function spinAngle(o, t) {
  if (!o.spin) return 0;
  let a = (o.spin.angle || 0) + (o.spin.speed || 0) * t;
  const sw = o.spin.swing;
  if (sw && sw.period > 0) a += (sw.amp || 0) * Math.sin((2 * Math.PI * t) / sw.period + (sw.phase || 0));
  return a;
}
function spinCenter(o) {
  if (o.spin && Number.isFinite(o.spin.cx)) return [o.spin.cx, o.spin.cy];
  return centerOf(o);
}
function toDisplay(o, p, t) {
  let q = p;
  if (o.spin) { const c = spinCenter(o); q = rotateAround(q[0], q[1], c[0], c[1], spinAngle(o, t)); }
  const m = moveOffset(o, t);
  return [q[0] + m[0], q[1] + m[1]];
}
function toBase(o, p, t) {
  const m = moveOffset(o, t);
  let q = [p[0] - m[0], p[1] - m[1]];
  if (o.spin) { const c = spinCenter(o); q = rotateAround(q[0], q[1], c[0], c[1], -spinAngle(o, t)); }
  return q;
}
function distSeg(p, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1], wx = p[0] - a[0], wy = p[1] - a[1];
  const L2 = vx * vx + vy * vy, u = L2 ? clamp((wx * vx + wy * vy) / L2, 0, 1) : 0;
  return Math.hypot(wx - vx * u, wy - vy * u);
}
function hitObject(o, dispP, t, tol) {
  const p = toBase(o, dispP, t);
  if (o.type === 'circle') return Math.hypot(p[0] - o.x, p[1] - o.y) <= o.r + tol;
  if (o.type === 'bar') return distSeg(p, [o.x1, o.y1], [o.x2, o.y2]) <= o.thick / 2 + tol;
  if (o.type === 'zone') return p[0] >= o.x - tol && p[0] <= o.x + o.w + tol && p[1] >= o.y - tol && p[1] <= o.y + o.h + tol;
  if (o.type === 'spawn') return Math.abs(p[0] - (o.x + o.w / 2)) <= o.w / 2 + tol && Math.abs(p[1] - o.y) <= 36 + tol;
  if (o.type === 'rect') {
    const c = centerOf(o), q = rotateAround(p[0], p[1], c[0], c[1], -(o.angle || 0));
    return Math.abs(q[0] - c[0]) <= o.w / 2 + tol && Math.abs(q[1] - c[1]) <= o.h / 2 + tol;
  }
  // poly: dentro ou perto da borda
  let inside = false;
  const pts = o.points;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
    if (distSeg(p, pts[i], pts[j]) <= tol) return true;
  }
  return inside;
}

// ---- presets (tocar = tamanho padrão; arrastar = caixa) ----
function presetObjects(kind, cx, cy, s) {
  const col = '#4a4a4a';
  if (kind === 'triangle') {
    return [{ type: 'poly', color: col, points: [[cx, cy - s / 2], [cx - s / 2, cy + s / 2], [cx + s / 2, cy + s / 2]] }];
  }
  if (kind === 'vee') {
    const w = s * 0.85, h = s * 0.42, t = Math.max(24, s * 0.16);
    return [{ type: 'poly', color: col, points: [
      [cx - w, cy - h], [cx, cy + h], [cx + w, cy - h],
      [cx + w, cy - h + t], [cx, cy + h - t * 1.15], [cx - w, cy - h + t]] }];
  }
  if (kind === 'funnel') {
    const w = s * 0.95, h = s * 0.55, gap = Math.max(46, s * 0.22);
    return [
      { type: 'bar', color: col, thick: 28, x1: cx - w, y1: cy - h, x2: cx - gap, y2: cy + h },
      { type: 'bar', color: col, thick: 28, x1: cx + w, y1: cy - h, x2: cx + gap, y2: cy + h }];
  }
  // bowl: setor de anel (tigela curva sólida, abertura pra cima)
  const R = Math.max(70, s * 0.75), th = Math.max(26, s * 0.14), pts = [], N = 16;
  for (let i = 0; i <= N; i++) { const a = Math.PI * (0.08 + 0.84 * (i / N)); pts.push([cx + R * Math.cos(a), cy - R * 0.55 + R * Math.sin(a)]); }
  for (let i = N; i >= 0; i--) { const a = Math.PI * (0.08 + 0.84 * (i / N)); pts.push([cx + (R - th) * Math.cos(a), cy - R * 0.55 + (R - th) * Math.sin(a)]); }
  return [{ type: 'poly', color: col, points: pts }];
}

// ---- ícones SVG geométricos (stroke currentColor) ----
const ico = inner => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const ICONS = {
  back: ico('<path d="M15 5l-7 7 7 7"/>'),
  undo: ico('<path d="M8 5L4 9l4 4"/><path d="M4 9h9a6 6 0 0 1 0 12h-3"/>'),
  redo: ico('<path d="M16 5l4 4-4 4"/><path d="M20 9h-9a6 6 0 0 0 0 12h3"/>'),
  play: ico('<path d="M7 4l13 8-13 8z" fill="currentColor" stroke="none"/>'),
  pause: ico('<path d="M7 4v16M17 4v16" stroke-width="3.2"/>'),
  save: ico('<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>'),
  folder: ico('<path d="M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  share: ico('<circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="5" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.8l7.4-4.4M8.3 13.2l7.4 4.4"/>'),
  trash: ico('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>'),
  magnet: ico('<path d="M6 3v8a6 6 0 0 0 12 0V3M6 3h4v5H6zM14 3h4v5h-4z"/>'),
  grid: ico('<path d="M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16"/>'),
  fit: ico('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  help: ico('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5A2.6 2.6 0 1 1 12 12.6V14"/><circle cx="12" cy="17.4" r="0.6" fill="currentColor"/>'),
  select: ico('<path d="M6 3l13 9-7.5 1.2L8 20z"/>'),
  poly: ico('<path d="M7 4l10 3 3 9-8 5-8-6z"/><circle cx="7" cy="4" r="1.4" fill="currentColor"/><circle cx="17" cy="7" r="1.4" fill="currentColor"/><circle cx="12" cy="21" r="1.4" fill="currentColor"/>'),
  rect: ico('<rect x="3" y="7" width="18" height="10" rx="1"/>'),
  circle: ico('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>'),
  bar: ico('<path d="M4 19L20 5" stroke-width="4.4"/>'),
  triangle: ico('<path d="M12 4l9 16H3z"/>'),
  vee: ico('<path d="M3 5l9 13L21 5" stroke-width="3.4"/>'),
  funnel: ico('<path d="M3 4l7 8v7l4 2v-9l7-8z"/>'),
  bowl: ico('<path d="M3 8a9 9 0 0 0 18 0" stroke-width="3.2"/><path d="M3 8h18" stroke-dasharray="2.5 3"/>'),
  finish: ico('<path d="M5 21V4"/><path d="M5 4h13l-3.5 4L18 12H5" fill="currentColor" stroke="none"/>'),
  danger: ico('<path d="M12 3l10 18H2z"/><path d="M12 10v5"/><circle cx="12" cy="18" r="0.7" fill="currentColor"/>'),
  spawn: ico('<path d="M4 4v4M12 4v4M20 4v4" stroke-width="2.6"/><path d="M3 13h18" stroke-dasharray="3 3"/><circle cx="7" cy="18.5" r="2"/><circle cx="12" cy="18.5" r="2"/><circle cx="17" cy="18.5" r="2"/>'),
  eraser: ico('<path d="M7 20h13M5 15l9.5-9.5a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L13 19H8z"/>'),
  copy: ico('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  check: ico('<path d="M4 12.5l5.5 5.5L20 6.5" stroke-width="2.6"/>'),
  close: ico('<path d="M5 5l14 14M19 5L5 19"/>'),
  download: ico('<path d="M12 3v12M6.5 10L12 15.5 17.5 10M4 20h16"/>'),
  upload: ico('<path d="M12 15V3M6.5 8L12 2.5 17.5 8M4 20h16"/>'),
  link: ico('<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 1 0-6.4-6.4l-1.5 1.5M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 1 0 6.4 6.4l1.5-1.5"/>'),
  layers: ico('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>'),
};
const TOOLS = [
  ['select', 'Selecionar'], ['poly', 'Polígono'], ['rect', 'Retângulo'], ['circle', 'Círculo'],
  ['bar', 'Barra'], ['triangle', 'Triângulo'], ['vee', 'V'], ['funnel', 'Funil'], ['bowl', 'Tigela'],
  ['finish', 'Chegada'], ['danger', 'Vermelho'], ['spawn', 'Largada'], ['eraser', 'Apagar'],
];
const HINTS = {
  select: 'Toque num objeto p/ selecionar e arraste p/ mover. Arraste vértices, a alça redonda gira, a quadrada redimensiona. Arrastar o fundo move a vista.',
  poly: 'Toque p/ marcar os pontos do polígono. Toque no 1º ponto (ou em Fechar) p/ fechar.',
  rect: 'Arraste p/ desenhar o retângulo (toque rápido = tamanho padrão).',
  circle: 'Arraste p/ definir o raio do pino (toque rápido = padrão).',
  bar: 'Arraste de uma ponta à outra da barra.',
  triangle: 'Toque p/ pôr o triângulo ou arraste p/ dimensionar.',
  vee: 'Toque p/ pôr o V ou arraste p/ dimensionar.',
  funnel: 'Toque p/ pôr o funil ou arraste p/ dimensionar.',
  bowl: 'Toque p/ pôr a tigela ou arraste p/ dimensionar.',
  finish: 'Arraste a zona verde de chegada (toque = faixa padrão).',
  danger: 'Arraste a zona vermelha (visual; não elimina — barreira sólida é forma vermelha).',
  spawn: 'Toque/arraste onde as bolinhas largam (largura da área).',
  eraser: 'Toque num objeto p/ apagar.',
};
const TYPE_LABEL = { poly: 'Polígono', rect: 'Retângulo', circle: 'Círculo/pino', bar: 'Barra', zone: 'Zona', spawn: 'Largada' };

const CSS = `
.ed-root{position:absolute;inset:0;display:flex;flex-direction:column;background:#0a0a0a;color:#eee;
 font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden;user-select:none;-webkit-user-select:none;
 -webkit-tap-highlight-color:transparent;touch-action:none}
.ed-root *{box-sizing:border-box}
.ed-bar{display:flex;align-items:center;gap:6px;padding:6px 8px;background:#161616;border-bottom:1px solid #2c2c2c;
 overflow-x:auto;scrollbar-width:none;flex:0 0 auto}
.ed-bar::-webkit-scrollbar{display:none}
.ed-btn{flex:0 0 auto;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;
 min-width:46px;min-height:46px;padding:4px 7px;border:1px solid #333;border-radius:10px;background:#222;color:#ddd;
 font-size:9.5px;line-height:1.1;cursor:pointer}
.ed-btn svg{width:21px;height:21px}
.ed-btn:active{background:#333}
.ed-btn.ed-on{background:#2e5b2e;border-color:#76fc4d;color:#eaffea}
.ed-btn.ed-off{opacity:.35;pointer-events:none}
.ed-btn.ed-test{background:#1d7a1d;border-color:#76fc4d;color:#fff;font-weight:700;font-size:12px;padding:4px 16px}
.ed-btn.ed-danger-btn{background:#5b1d1d;border-color:#ea3323}
.ed-name{flex:1 1 110px;min-width:90px;height:44px;border:1px solid #333;border-radius:10px;background:#101010;color:#fff;
 padding:0 10px;font-size:15px;font-weight:600}
.ed-sep{flex:0 0 auto;width:1px;height:34px;background:#333;margin:0 2px}
.ed-stage-wrap{position:relative;flex:1 1 auto;min-height:0;background:#000}
.ed-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none}
.ed-hint{position:absolute;left:8px;right:8px;bottom:8px;display:flex;gap:8px;align-items:center;pointer-events:none}
.ed-hint-txt{flex:1;background:rgba(10,10,10,.78);border:1px solid #333;border-radius:10px;padding:7px 10px;
 font-size:12.5px;color:#ccc}
.ed-hint .ed-btn{pointer-events:auto;background:#1d7a1d;border-color:#76fc4d;color:#fff;font-weight:700}
.ed-panel{flex:0 0 auto;max-height:42%;overflow-y:auto;background:#161616;border-top:1px solid #2c2c2c;padding:8px 10px;
 display:none}
.ed-panel.ed-show{display:block}
.ed-panel h3{margin:0 0 6px;font-size:13px;color:#fff;display:flex;align-items:center;gap:8px}
.ed-panel h3 .ed-grow{flex:1}
.ed-row{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;margin:6px 0}
.ed-ctl{display:flex;align-items:center;gap:7px;font-size:12.5px;color:#ccc}
.ed-ctl input[type=range]{width:118px;height:32px;accent-color:#76fc4d}
.ed-ctl input[type=number]{width:66px;height:36px;border:1px solid #333;border-radius:8px;background:#101010;color:#fff;padding:0 6px;font-size:14px}
.ed-ctl b{min-width:44px;color:#fff;font-variant-numeric:tabular-nums}
.ed-switch{position:relative;width:50px;height:30px;flex:0 0 auto}
.ed-switch input{opacity:0;width:100%;height:100%;position:absolute;margin:0;cursor:pointer}
.ed-switch i{position:absolute;inset:0;border-radius:16px;background:#333;transition:.15s;pointer-events:none}
.ed-switch i:after{content:"";position:absolute;left:3px;top:3px;width:24px;height:24px;border-radius:50%;background:#bbb;transition:.15s}
.ed-switch input:checked+i{background:#1d7a1d}
.ed-switch input:checked+i:after{left:23px;background:#fff}
.ed-swatches{display:flex;gap:7px;flex-wrap:wrap;align-items:center}
.ed-swatch{width:34px;height:34px;border-radius:9px;border:2px solid #444;cursor:pointer;padding:0}
.ed-swatch.ed-on{border-color:#fff;box-shadow:0 0 0 2px #76fc4d}
.ed-color-custom{width:42px;height:36px;border:1px solid #444;border-radius:9px;background:#222;padding:2px;cursor:pointer}
.ed-mini{min-height:40px;min-width:40px;font-size:11px;flex-direction:row;gap:5px}
.ed-mini svg{width:18px;height:18px}
.ed-modal{position:absolute;inset:0;background:rgba(0,0,0,.72);display:none;align-items:center;justify-content:center;z-index:5;padding:14px}
.ed-modal.ed-show{display:flex}
.ed-sheet{background:#1a1a1a;border:1px solid #3a3a3a;border-radius:16px;width:min(560px,100%);max-height:92%;overflow-y:auto;padding:16px}
.ed-sheet h2{margin:0 0 10px;font-size:17px}
.ed-sheet p{font-size:13.5px;color:#bbb;line-height:1.45}
.ed-list{display:flex;flex-direction:column;gap:8px;margin:10px 0}
.ed-item{display:flex;align-items:center;gap:8px;background:#222;border:1px solid #333;border-radius:12px;padding:8px 10px}
.ed-item .ed-grow{flex:1;min-width:0}
.ed-item .ed-t{font-weight:600;font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ed-item .ed-s{font-size:12px;color:#999}
.ed-sheet textarea{width:100%;min-height:110px;border:1px solid #333;border-radius:10px;background:#101010;color:#ddd;
 padding:9px;font-size:12px;font-family:ui-monospace,monospace}
.ed-sheet .ed-row{justify-content:flex-end}
.ed-toast{position:absolute;left:50%;bottom:64px;transform:translateX(-50%) translateY(16px);background:#222;border:1px solid #76fc4d;
 color:#fff;border-radius:12px;padding:10px 16px;font-size:14px;opacity:0;pointer-events:none;transition:.2s;z-index:9;
 max-width:92%;text-align:center}
.ed-toast.ed-show{opacity:1;transform:translateX(-50%)}
@media (min-width:900px){.ed-ctl input[type=range]{width:150px}}
`;

export function openEditor(root, opts = {}) {
  const { initial, onTest, onClose, storage } = opts;
  if (!document.getElementById('ed-style')) {
    const st = document.createElement('style');
    st.id = 'ed-style'; st.textContent = CSS;
    document.head.appendChild(st);
  }
  let stage = initial ? normalizeStage(clone(initial)) : defaultStage();
  let sel = -1, tool = 'select', snap = true, showGrid = true;
  let playing = true, tPrev = 0, lastTs = 0, raf = 0, destroyed = false;
  let view = { zoom: 1, panX: 0, panY: 0 };
  let undoStack = [], redoStack = [];
  let drag = null, polyDraft = null, setCenterMode = false;
  const pointers = new Map();
  let pinch = null;

  root.innerHTML = `
  <div class="ed-root">
    <div class="ed-bar">
      <button class="ed-btn" data-act="back" title="Voltar">${ICONS.back}<span>Voltar</span></button>
      <input class="ed-name" maxlength="60" aria-label="Nome da stage">
      <button class="ed-btn" data-act="undo">${ICONS.undo}<span>Desfazer</span></button>
      <button class="ed-btn" data-act="redo">${ICONS.redo}<span>Refazer</span></button>
      <div class="ed-sep"></div>
      <button class="ed-btn ed-on" data-act="play">${ICONS.pause}<span>Preview</span></button>
      <button class="ed-btn ed-on" data-act="snap">${ICONS.magnet}<span>Ímã</span></button>
      <button class="ed-btn ed-on" data-act="grid">${ICONS.grid}<span>Grade</span></button>
      <button class="ed-btn" data-act="fit">${ICONS.fit}<span>Encaixar</span></button>
      <div class="ed-sep"></div>
      <button class="ed-btn" data-act="stages">${ICONS.folder}<span>Stages</span></button>
      <button class="ed-btn" data-act="save">${ICONS.save}<span>Salvar</span></button>
      <button class="ed-btn" data-act="io">${ICONS.share}<span>Compartilhar</span></button>
      <button class="ed-btn" data-act="clear">${ICONS.trash}<span>Limpar</span></button>
      <button class="ed-btn" data-act="help">${ICONS.help}<span>Ajuda</span></button>
      <button class="ed-btn ed-test" data-act="test">${ICONS.play}<span>TESTAR</span></button>
    </div>
    <div class="ed-bar ed-tools">${TOOLS.map(([k, label]) =>
      `<button class="ed-btn${k === 'select' ? ' ed-on' : ''}" data-tool="${k}">${ICONS[k]}<span>${label}</span></button>`).join('')}
    </div>
    <div class="ed-stage-wrap">
      <canvas class="ed-canvas"></canvas>
      <div class="ed-hint"><div class="ed-hint-txt"></div>
        <button class="ed-btn" data-act="close-poly" style="display:none">${ICONS.check}<span>Fechar polígono</span></button>
      </div>
    </div>
    <div class="ed-panel"></div>
    <div class="ed-modal"><div class="ed-sheet"></div></div>
    <div class="ed-toast"></div>
  </div>`;
  const $ = s => root.querySelector(s);
  const wrap = $('.ed-stage-wrap'), canvas = $('.ed-canvas'), ctx = canvas.getContext('2d');
  const nameInput = $('.ed-name'), panel = $('.ed-panel'), hintTxt = $('.ed-hint-txt');
  const closePolyBtn = $('[data-act="close-poly"]'), modal = $('.ed-modal'), sheet = $('.ed-sheet'), toastEl = $('.ed-toast');
  nameInput.value = stage.name;
  hintTxt.textContent = HINTS[tool];

  let toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add('ed-show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('ed-show'), 2600);
  }

  // ---- histórico ----
  const snapshot = () => JSON.stringify(stage);
  function pushHistory() {
    const s = snapshot();
    if (undoStack[undoStack.length - 1] !== s) undoStack.push(s);
    if (undoStack.length > 80) undoStack.shift();
    redoStack = []; syncUndoBtns();
  }
  function restore(s) {
    stage = normalizeStage(JSON.parse(s));
    sel = -1; polyDraft = null; nameInput.value = stage.name;
    renderPanel(); syncUndoBtns();
  }
  function undo() { if (!undoStack.length) return; redoStack.push(snapshot()); restore(undoStack.pop()); }
  function redo() { if (!redoStack.length) return; undoStack.push(snapshot()); restore(redoStack.pop()); }
  function syncUndoBtns() {
    $('[data-act="undo"]').classList.toggle('ed-off', !undoStack.length);
    $('[data-act="redo"]').classList.toggle('ed-off', !redoStack.length);
  }
  syncUndoBtns();

  function getStage() {
    const s = normalizeStage(clone(stage));
    s.name = (nameInput.value || 'Minha stage').trim().slice(0, 60) || 'Minha stage';
    const rr = v => r1(v);
    for (const o of s.objects) {
      for (const k of ['x', 'y', 'w', 'h', 'r', 'x1', 'y1', 'x2', 'y2', 'thick', 'angle']) if (k in o) o[k] = rr(o[k]);
      if (o.points) o.points = o.points.map(p => [rr(p[0]), rr(p[1])]);
      if (o.move) { o.move.dx = rr(o.move.dx); o.move.dy = rr(o.move.dy); o.move.period = rr(o.move.period); o.move.phase = rr(o.move.phase || 0); }
      if (o.spin) { o.spin.speed = rr(o.spin.speed || 0); o.spin.angle = rr(o.spin.angle || 0); if (o.spin.swing) { o.spin.swing.amp = rr(o.spin.swing.amp); o.spin.swing.period = rr(o.spin.swing.period); o.spin.swing.phase = rr(o.spin.swing.phase || 0); } if ('cx' in o.spin) { o.spin.cx = rr(o.spin.cx); o.spin.cy = rr(o.spin.cy); } }
    }
    return s;
  }

  // ---- vista / canvas ----
  let cw = 300, ch = 200, dpr = 1;
  function resize() {
    const r = wrap.getBoundingClientRect();
    cw = Math.max(50, r.width); ch = Math.max(50, r.height);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(wrap); else window.addEventListener('resize', resize);
  resize();
  const scale = () => Math.min(cw / W, ch / H) * view.zoom;
  const origin = () => [(cw - W * scale()) / 2 + view.panX, (ch - H * scale()) / 2 + view.panY];
  function toLogical(e) {
    const r = canvas.getBoundingClientRect(), [ox, oy] = origin(), sc = scale();
    return [(e.clientX - r.left - ox) / sc, (e.clientY - r.top - oy) / sc];
  }
  const snapV = v => (snap ? Math.round(v / 10) * 10 : v);
  const snapP = p => [snapV(p[0]), snapV(p[1])];

  // ---- desenho ----
  function pathObject(o) {
    ctx.beginPath();
    if (o.type === 'poly') {
      o.points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
    } else if (o.type === 'rect') {
      const c = centerOf(o);
      ctx.save(); ctx.translate(c[0], c[1]); ctx.rotate(o.angle || 0);
      ctx.rect(-o.w / 2, -o.h / 2, o.w, o.h); ctx.restore();
    } else if (o.type === 'circle') ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
    else if (o.type === 'bar') { ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2); }
    else if (o.type === 'zone') ctx.rect(o.x, o.y, o.w, o.h);
    else if (o.type === 'spawn') ctx.rect(o.x, o.y - 32, o.w, 64);
  }
  function drawObject(o, t) {
    ctx.save();
    const m = moveOffset(o, t);
    ctx.translate(m[0], m[1]);
    if (o.spin) {
      const c = spinCenter(o);
      ctx.translate(c[0], c[1]); ctx.rotate(spinAngle(o, t)); ctx.translate(-c[0], -c[1]);
    }
    if (o.type === 'zone') {
      ctx.fillStyle = o.kind === 'finish' ? '#76fc4d' : '#ea3323';
      pathObject(o); ctx.fill();
      ctx.fillStyle = o.kind === 'finish' ? 'rgba(0,60,0,.85)' : 'rgba(255,255,255,.92)';
      ctx.font = `700 ${clamp(o.h * 0.42, 18, 44)}px system-ui,sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (o.w > 150 && o.h > 34) ctx.fillText(o.kind === 'finish' ? 'CHEGADA' : 'PERIGO', o.x + o.w / 2, o.y + o.h / 2);
    } else if (o.type === 'spawn') {
      ctx.fillStyle = 'rgba(80,160,255,.16)'; pathObject(o); ctx.fill();
      ctx.strokeStyle = '#6ab0ff'; ctx.lineWidth = 3 / scale(); ctx.setLineDash([12, 9]);
      pathObject(o); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#cfe6ff';
      const n = Math.max(3, Math.min(12, Math.round(o.w / 90)));
      for (let i = 0; i < n; i++) {
        ctx.beginPath();
        ctx.arc(o.x + (o.w * (i + 0.5)) / n, o.y + 6, 15, 0, Math.PI * 2); ctx.fill();
      }
      ctx.font = '700 24px system-ui,sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('LARGADA', o.x + o.w / 2, o.y - 44);
    } else if (o.type === 'bar') {
      ctx.strokeStyle = o.color; ctx.lineWidth = o.thick; ctx.lineCap = 'round';
      pathObject(o); ctx.stroke();
    } else {
      ctx.fillStyle = o.color; pathObject(o); ctx.fill();
      if (o.type === 'circle' && o.spin) { // marca p/ ver o giro
        ctx.fillStyle = 'rgba(255,255,255,.75)';
        ctx.beginPath(); ctx.arc(o.x + o.r * 0.62, o.y, Math.max(5, o.r * 0.14), 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }
  function draw() {
    const sc = scale(), [ox, oy] = origin(), t = tPrev;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cw, ch);
    ctx.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * ox, dpr * oy);
    // xadrez
    ctx.fillStyle = '#050505'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#141414';
    const sq = 100;
    for (let y = 0; y < H / sq; y++) for (let x = 0; x < W / sq; x++)
      if ((x + y) % 2) ctx.fillRect(x * sq, y * sq, sq, sq);
    if (showGrid) {
      ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.lineWidth = 1 / sc;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 50) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let y = 0; y <= H; y += 50) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();
    }
    ctx.strokeStyle = '#5a5a5a'; ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, W - 10, H - 10);
    // trajetória dos móveis (atrás)
    for (const o of stage.objects) {
      if (o.move && (o.move.dx || o.move.dy)) {
        const c = centerOf(o);
        ctx.strokeStyle = 'rgba(57,255,58,.4)'; ctx.lineWidth = 2 / sc; ctx.setLineDash([8, 8]);
        ctx.beginPath(); ctx.moveTo(c[0] - o.move.dx, c[1] - o.move.dy);
        ctx.lineTo(c[0] + o.move.dx, c[1] + o.move.dy); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    for (const o of stage.objects) drawObject(o, t);
    // rascunho do polígono
    if (polyDraft && polyDraft.length) {
      ctx.strokeStyle = '#76fc4d'; ctx.lineWidth = 3 / sc; ctx.setLineDash([10, 7]);
      ctx.beginPath();
      polyDraft.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      if (drag && drag.cur) ctx.lineTo(drag.cur[0], drag.cur[1]);
      ctx.stroke(); ctx.setLineDash([]);
      polyDraft.forEach((p, i) => {
        ctx.fillStyle = i === 0 ? '#76fc4d' : '#fff';
        ctx.beginPath(); ctx.arc(p[0], p[1], (i === 0 ? 11 : 8) / sc + 3, 0, Math.PI * 2); ctx.fill();
      });
    }
    // seleção + alças
    const o = stage.objects[sel];
    if (o) {
      const b = bboxOf(o);
      const corners = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map(p => toDisplay(o, p, t));
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 / sc; ctx.setLineDash([9, 7]);
      ctx.beginPath();
      corners.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
      const hs = 11 / sc;
      const handle = (p, fill, round) => {
        ctx.fillStyle = fill; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5 / sc;
        ctx.beginPath();
        if (round) ctx.arc(p[0], p[1], hs * 0.85, 0, Math.PI * 2);
        else ctx.rect(p[0] - hs / 2, p[1] - hs / 2, hs, hs);
        ctx.fill(); ctx.stroke();
      };
      if (o.type === 'poly') o.points.forEach(p => handle(toDisplay(o, p, t), '#76fc4d'));
      if (o.type === 'bar') { handle(toDisplay(o, [o.x1, o.y1], t), '#76fc4d'); handle(toDisplay(o, [o.x2, o.y2], t), '#76fc4d'); }
      const cDisp = toDisplay(o, centerOf(o), t);
      const rotP = [cDisp[0], Math.min(...corners.map(p => p[1])) - 46 / sc];
      ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 1.5 / sc;
      ctx.beginPath(); ctx.moveTo(cDisp[0], Math.min(...corners.map(p => p[1]))); ctx.lineTo(rotP[0], rotP[1]); ctx.stroke();
      handle(rotP, '#ffb02a', true);                 // girar
      handle(corners[2], '#2a7fff');                 // redimensionar
      if (o.spin) {
        const scp = toDisplay(o, spinCenter(o), t);
        ctx.strokeStyle = '#ff2aff'; ctx.lineWidth = 2.5 / sc;
        ctx.beginPath();
        ctx.moveTo(scp[0] - 14 / sc, scp[1]); ctx.lineTo(scp[0] + 14 / sc, scp[1]);
        ctx.moveTo(scp[0], scp[1] - 14 / sc); ctx.lineTo(scp[0], scp[1] + 14 / sc);
        ctx.stroke();
        ctx.beginPath(); ctx.arc(scp[0], scp[1], 9 / sc, 0, Math.PI * 2); ctx.stroke();
      }
    }
  }
  function loop(ts) {
    if (destroyed) return;
    raf = requestAnimationFrame(loop);
    const dt = lastTs ? Math.min(0.1, (ts - lastTs) / 1000) : 0;
    lastTs = ts;
    if (playing && !drag) tPrev += dt;
    draw();
  }
  raf = requestAnimationFrame(loop);

  // ---- ferramentas / seleção ----
  function setTool(k) {
    tool = k; setCenterMode = false;
    if (k !== 'poly') { polyDraft = null; closePolyBtn.style.display = 'none'; }
    root.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('ed-on', b.dataset.tool === k));
    hintTxt.textContent = HINTS[k] || '';
  }
  root.querySelector('.ed-tools').addEventListener('click', e => {
    const b = e.target.closest('[data-tool]');
    if (b) setTool(b.dataset.tool);
  });
  function select(i) { sel = i; renderPanel(); }
  function hitTop(p) {
    const tol = 12 / scale();
    for (let i = stage.objects.length - 1; i >= 0; i--)
      if (hitObject(stage.objects[i], p, tPrev, tol)) return i;
    return -1;
  }
  function closePoly() {
    if (!polyDraft || polyDraft.length < 3) { toast('Marque pelo menos 3 pontos.'); return; }
    stage.objects.push({ type: 'poly', points: polyDraft.map(p => [p[0], p[1]]), color: '#4a4a4a' });
    polyDraft = null; closePolyBtn.style.display = 'none';
    select(stage.objects.length - 1); setTool('select');
    toast('Polígono criado.');
  }
  closePolyBtn.addEventListener('click', closePoly);

  function createAt(kind, p) {
    const [x, y] = p;
    if (kind === 'rect') return [{ type: 'rect', x: x - 130, y: y - 28, w: 260, h: 56, angle: 0, color: '#4a4a4a' }];
    if (kind === 'circle') return [{ type: 'circle', x, y, r: 48, color: '#6a6a6a' }];
    if (kind === 'bar') return [{ type: 'bar', x1: x - 150, y1: y, x2: x + 150, y2: y, thick: 28, color: '#4a4a4a' }];
    if (kind === 'finish') return [{ type: 'zone', kind: 'finish', x: clamp(x - 350, 0, W - 700), y: clamp(y - 38, 0, H - 76), w: 700, h: 76 }];
    if (kind === 'danger') return [{ type: 'zone', kind: 'danger', x: x - 160, y: y - 38, w: 320, h: 76 }];
    if (kind === 'spawn') return [{ type: 'spawn', x: clamp(x - 350, 0, W - 700), y, w: 700 }];
    return presetObjects(kind, x, y, 240); // triangle/vee/funnel/bowl
  }
  function updateCreate(d, p) {
    const [sx, sy] = d.start, dx = p[0] - sx, dy = p[1] - sy;
    const moved = Math.hypot(dx, dy) > 14;
    const o = stage.objects[d.idx];
    if (!moved) return;
    if (d.tool === 'rect' || d.tool === 'finish' || d.tool === 'danger') {
      o.x = Math.min(sx, p[0]); o.y = Math.min(sy, p[1]);
      o.w = Math.max(24, Math.abs(dx)); o.h = Math.max(16, Math.abs(dy));
    } else if (d.tool === 'circle') o.r = clamp(Math.hypot(dx, dy), 14, 600);
    else if (d.tool === 'bar') { o.x1 = sx; o.y1 = sy; o.x2 = p[0]; o.y2 = p[1]; }
    else if (d.tool === 'spawn') { o.x = Math.min(sx, p[0]); o.w = clamp(Math.abs(dx), 80, W); o.y = sy; }
    else { // presets: regenera na caixa arrastada
      const s = clamp(Math.max(Math.abs(dx), Math.abs(dy)) * 1.15, 70, 1100);
      const fresh = presetObjects(d.tool, (sx + p[0]) / 2, (sy + p[1]) / 2, s);
      stage.objects.splice(d.idx, d.count, ...fresh);
      d.count = fresh.length;
    }
  }

  canvas.addEventListener('pointerdown', e => {
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const pts = [...pointers.values()];
      pinch = { dist: Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]),
        mid: [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2], zoom: view.zoom, panX: view.panX, panY: view.panY };
      drag = null; return;
    }
    const p = toLogical(e), ps = snapP(p);
    if (setCenterMode && stage.objects[sel]?.spin) {
      pushHistory();
      const b = toBase(stage.objects[sel], ps, tPrev);
      stage.objects[sel].spin.cx = b[0]; stage.objects[sel].spin.cy = b[1];
      setCenterMode = false; hintTxt.textContent = HINTS[tool]; renderPanel();
      toast('Centro de giro definido.'); return;
    }
    if (tool === 'poly') {
      if (polyDraft && polyDraft.length >= 3 &&
          Math.hypot(p[0] - polyDraft[0][0], p[1] - polyDraft[0][1]) < 30 / scale()) { closePoly(); return; }
      if (!polyDraft) { pushHistory(); polyDraft = []; }
      polyDraft.push(ps);
      closePolyBtn.style.display = polyDraft.length >= 3 ? '' : 'none';
      drag = { kind: 'polyhover', cur: ps };
      return;
    }
    if (tool === 'eraser') {
      const i = hitTop(p);
      if (i >= 0) { pushHistory(); stage.objects.splice(i, 1); if (sel === i) select(-1); else if (sel > i) sel--; }
      drag = { kind: 'erase' };
      return;
    }
    if (tool !== 'select') {
      pushHistory();
      const objs = createAt(tool, ps);
      const idx = stage.objects.length;
      stage.objects.push(...objs);
      select(idx);
      drag = { kind: 'create', tool, start: ps, idx, count: objs.length, cur: ps };
      return;
    }
    // select: alças primeiro
    const o = stage.objects[sel];
    if (o) {
      const tolH = 30 / scale(), b = bboxOf(o);
      const corners = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map(q => toDisplay(o, q, tPrev));
      const cDisp = toDisplay(o, centerOf(o), tPrev);
      const rotP = [cDisp[0], Math.min(...corners.map(q => q[1])) - 46 / scale()];
      if (o.spin && Math.hypot(p[0] - toDisplay(o, spinCenter(o), tPrev)[0], p[1] - toDisplay(o, spinCenter(o), tPrev)[1]) < tolH) {
        pushHistory(); drag = { kind: 'spincenter' }; return;
      }
      const verts = o.type === 'poly' ? o.points : o.type === 'bar' ? [[o.x1, o.y1], [o.x2, o.y2]] : null;
      if (verts) {
        const vi = verts.findIndex(v => { const d = toDisplay(o, v, tPrev); return Math.hypot(p[0] - d[0], p[1] - d[1]) < tolH; });
        if (vi >= 0) { pushHistory(); drag = { kind: 'vertex', vi }; return; }
      }
      if (Math.hypot(p[0] - rotP[0], p[1] - rotP[1]) < tolH) {
        pushHistory();
        drag = { kind: 'rotate', center: cDisp, last: Math.atan2(p[1] - cDisp[1], p[0] - cDisp[0]) };
        return;
      }
      if (Math.hypot(p[0] - corners[2][0], p[1] - corners[2][1]) < tolH) {
        pushHistory();
        drag = { kind: 'resize', center: cDisp, last: Math.max(10, Math.hypot(p[0] - cDisp[0], p[1] - cDisp[1])) };
        return;
      }
    }
    const i = hitTop(p);
    if (i >= 0) {
      select(i); pushHistory();
      drag = { kind: 'move', start: p, orig: clone(stage.objects[i]) };
    } else {
      select(-1);
      drag = { kind: 'pan', cx: e.clientX, cy: e.clientY, panX: view.panX, panY: view.panY };
    }
  });
  canvas.addEventListener('pointermove', e => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && pointers.size >= 2) {
      const pts = [...pointers.values()];
      const dist = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
      const mid = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
      view.zoom = clamp(pinch.zoom * (dist / Math.max(20, pinch.dist)), 0.6, 4);
      view.panX = pinch.panX + (mid[0] - pinch.mid[0]);
      view.panY = pinch.panY + (mid[1] - pinch.mid[1]);
      return;
    }
    const p = toLogical(e), ps = snapP(p);
    if (!drag) { if (tool === 'poly') drag = null; return; }
    const o = stage.objects[sel];
    if (drag.kind === 'polyhover') drag.cur = ps;
    else if (drag.kind === 'create') { drag.cur = ps; updateCreate(drag, ps); }
    else if (drag.kind === 'erase') {
      const i = hitTop(p);
      if (i >= 0) { stage.objects.splice(i, 1); if (sel === i) select(-1); else if (sel > i) sel--; }
    } else if (drag.kind === 'pan') {
      view.panX = drag.panX + (e.clientX - drag.cx);
      view.panY = drag.panY + (e.clientY - drag.cy);
    } else if (!o) return;
    else if (drag.kind === 'move') {
      const fresh = clone(drag.orig);
      stage.objects[sel] = fresh;
      translate(fresh, snapV(p[0] - drag.start[0]), snapV(p[1] - drag.start[1]));
    } else if (drag.kind === 'vertex') {
      const b = snapP(toBase(o, p, tPrev));
      if (o.type === 'poly') o.points[drag.vi] = b;
      else if (drag.vi === 0) { o.x1 = b[0]; o.y1 = b[1]; } else { o.x2 = b[0]; o.y2 = b[1]; }
    } else if (drag.kind === 'rotate') {
      const a = Math.atan2(p[1] - drag.center[1], p[0] - drag.center[0]);
      let da = a - drag.last;
      if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      if (!rotateGeom(o, da) && !drag.warned) { drag.warned = true; toast('Este objeto não gira (zona/largada). Use girar contínuo.'); }
      drag.last = a;
    } else if (drag.kind === 'resize') {
      const d = Math.max(10, Math.hypot(p[0] - drag.center[0], p[1] - drag.center[1]));
      scaleGeom(o, clamp(d / drag.last, 0.5, 2));
      drag.last = d;
    } else if (drag.kind === 'spincenter' && o.spin) {
      const b = snapP(toBase(o, p, tPrev));
      o.spin.cx = b[0]; o.spin.cy = b[1];
    }
  });
  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag && drag.kind === 'create') { setTool('select'); renderPanel(); }
    if (drag && ['move', 'vertex', 'rotate', 'resize', 'spincenter'].includes(drag.kind)) renderPanel();
    if (drag && drag.kind !== 'polyhover') drag = null;
    else if (drag && e.type === 'pointerup') drag = null;
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    view.zoom = clamp(view.zoom * (e.deltaY < 0 ? 1.12 : 0.89), 0.6, 4);
  }, { passive: false });
  canvas.addEventListener('dblclick', () => { if (tool === 'poly') closePoly(); });

  // ---- painel de propriedades ----
  let panelAngle = 0, panelSize = 100;
  const slider = (k, label, min, max, step, val, unit = '') =>
    `<label class="ed-ctl">${label}<input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${val}"><b data-v="${k}">${val}${unit}</b></label>`;
  function renderPanel() {
    const o = stage.objects[sel];
    if (!o) { panel.classList.remove('ed-show'); panel.innerHTML = ''; return; }
    panel.classList.add('ed-show');
    panelSize = 100;
    panelAngle = o.type === 'rect' ? Math.round((o.angle || 0) * 180 / Math.PI)
      : o.type === 'bar' ? Math.round(Math.atan2(o.y2 - o.y1, o.x2 - o.x1) * 180 / Math.PI) : 0;
    const label = o.type === 'zone' ? (o.kind === 'finish' ? 'Zona de chegada' : 'Zona de perigo') : TYPE_LABEL[o.type];
    const canRotate = ['rect', 'bar', 'poly'].includes(o.type);
    let h = `<h3>${label}<span class="ed-grow"></span>
      <button class="ed-btn ed-mini" data-p="dup">${ICONS.copy}Duplicar</button>
      <button class="ed-btn ed-mini" data-p="front">${ICONS.layers}Frente</button>
      <button class="ed-btn ed-mini" data-p="back">${ICONS.layers}Trás</button>
      <button class="ed-btn ed-mini ed-danger-btn" data-p="del">${ICONS.trash}Excluir</button>
      <button class="ed-btn ed-mini" data-p="close">${ICONS.close}</button></h3>`;
    if (o.color) {
      h += `<div class="ed-row"><span class="ed-ctl">Cor</span><div class="ed-swatches">` +
        PALETTE.map(c => `<button class="ed-swatch${o.color.toLowerCase() === c ? ' ed-on' : ''}" data-color="${c}" style="background:${c}" aria-label="cor ${c}"></button>`).join('') +
        `<input type="color" class="ed-color-custom" data-k="color" value="${o.color}" title="Cor personalizada"></div></div>`;
    }
    h += `<div class="ed-row">` +
      (canRotate ? slider('angle', 'Girar', -180, 180, 1, clamp(panelAngle, -180, 180), '°') : '') +
      slider('size', 'Tamanho', 20, 300, 1, 100, '%') +
      (o.type === 'bar' ? slider('thick', 'Espessura', 6, 140, 1, Math.round(o.thick)) : '') +
      (o.type === 'circle' ? slider('r', 'Raio', 10, 320, 1, Math.round(o.r)) : '') +
      ((o.type === 'rect' || o.type === 'zone') ? slider('w', 'Largura', 24, 1600, 2, Math.round(o.w)) + slider('h', 'Altura', 12, 900, 2, Math.round(o.h)) : '') +
      (o.type === 'spawn' ? slider('w', 'Largura', 80, 1600, 10, Math.round(o.w)) : '') +
      `</div>`;
    // movimento oscilante
    h += `<div class="ed-row"><label class="ed-ctl"><span class="ed-switch"><input type="checkbox" data-k="moveOn" ${o.move ? 'checked' : ''}><i></i></span>Mover (vai e volta)</label>`;
    if (o.move) {
      h += slider('dx', '↔ distância X', -700, 700, 5, Math.round(o.move.dx)) +
           slider('dy', '↕ distância Y', -500, 500, 5, Math.round(o.move.dy)) +
           slider('period', 'Período', 0.5, 12, 0.1, o.move.period, 's') +
           slider('phase', 'Fase', 0, 360, 5, Math.round((o.move.phase || 0) * 180 / Math.PI), '°');
    }
    h += `</div>`;
    // giro contínuo
    h += `<div class="ed-row"><label class="ed-ctl"><span class="ed-switch"><input type="checkbox" data-k="spinOn" ${o.spin ? 'checked' : ''}><i></i></span>Girar contínuo</label>`;
    if (o.spin) {
      const c = spinCenter(o);
      h += slider('speed', 'Velocidade', -5, 5, 0.1, o.spin.speed, ' rad/s') +
           slider('spinAngle', 'Ângulo inicial', -180, 180, 1, Math.round((o.spin.angle || 0) * 180 / Math.PI), '°') +
           `<label class="ed-ctl">Centro X<input type="number" data-k="cx" value="${Math.round(c[0])}"></label>` +
           `<label class="ed-ctl">Y<input type="number" data-k="cy" value="${Math.round(c[1])}"></label>` +
           `<label class="ed-ctl"><span class="ed-switch"><input type="checkbox" data-k="swingOn" ${o.spin.swing ? 'checked' : ''}><i></i></span>Balançar (gangorra)</label>` +
           (o.spin.swing ? slider('swingAmp', 'Amplitude', 1, 45, 1, Math.round(Math.abs(o.spin.swing.amp) * 180 / Math.PI), '°') +
             slider('swingPeriod', 'Período do balanço', 1, 20, 0.5, o.spin.swing.period, 's') : '') +
           `<button class="ed-btn ed-mini" data-p="spincenter-obj">Centro no objeto</button>` +
           `<button class="ed-btn ed-mini" data-p="spincenter-tap">Tocar p/ definir centro</button>`;
    }
    h += `</div>`;
    panel.innerHTML = h;
  }
  panel.addEventListener('pointerdown', () => { if (stage.objects[sel]) pushHistory(); }, true);
  panel.addEventListener('click', e => {
    const sw = e.target.closest('[data-color]');
    const o = stage.objects[sel];
    if (sw && o) { o.color = sw.dataset.color; renderPanel(); return; }
    const b = e.target.closest('[data-p]');
    if (!b || !o) return;
    const act = b.dataset.p;
    if (act === 'del') { stage.objects.splice(sel, 1); select(-1); }
    else if (act === 'dup') {
      const c = clone(o); translate(c, 40, 40);
      stage.objects.splice(sel + 1, 0, c); select(sel + 1);
    } else if (act === 'front' && sel < stage.objects.length - 1) {
      [stage.objects[sel], stage.objects[sel + 1]] = [stage.objects[sel + 1], stage.objects[sel]]; select(sel + 1);
    } else if (act === 'back' && sel > 0) {
      [stage.objects[sel], stage.objects[sel - 1]] = [stage.objects[sel - 1], stage.objects[sel]]; select(sel - 1);
    } else if (act === 'close') select(-1);
    else if (act === 'spincenter-obj' && o.spin) { delete o.spin.cx; delete o.spin.cy; renderPanel(); }
    else if (act === 'spincenter-tap' && o.spin) {
      setCenterMode = true;
      hintTxt.textContent = 'Toque na arena onde fica o centro do giro (a cruz rosa).';
    }
  });
  panel.addEventListener('input', e => {
    const o = stage.objects[sel];
    if (!o) return;
    const k = e.target.dataset.k, v = parseFloat(e.target.value);
    const lab = panel.querySelector(`[data-v="${k}"]`);
    if (lab) lab.textContent = e.target.value + (k === 'angle' || k === 'phase' || k === 'spinAngle' ? '°' : k === 'size' ? '%' : k === 'period' ? 's' : k === 'speed' ? ' rad/s' : '');
    if (k === 'color') o.color = e.target.value;
    else if (k === 'angle') { rotateGeom(o, (v - panelAngle) * Math.PI / 180); panelAngle = v; }
    else if (k === 'size') { scaleGeom(o, v / panelSize); panelSize = v; }
    else if (k === 'thick') o.thick = v;
    else if (k === 'r') o.r = v;
    else if (k === 'w' || k === 'h') {
      const c = centerOf(o); o[k] = v;
      o.x = c[0] - o.w / 2; if (o.type !== 'spawn') o.y = c[1] - o.h / 2;
    }
    else if (k === 'dx' && o.move) o.move.dx = v;
    else if (k === 'dy' && o.move) o.move.dy = v;
    else if (k === 'period' && o.move) o.move.period = v;
    else if (k === 'phase' && o.move) o.move.phase = v * Math.PI / 180;
    else if (k === 'speed' && o.spin) o.spin.speed = v;
    else if (k === 'spinAngle' && o.spin) o.spin.angle = v * Math.PI / 180;
    else if (k === 'swingAmp' && o.spin?.swing) o.spin.swing.amp = v * Math.PI / 180;
    else if (k === 'swingPeriod' && o.spin?.swing) o.spin.swing.period = v;
    else if ((k === 'cx' || k === 'cy') && o.spin) {
      const c = spinCenter(o);
      o.spin.cx = k === 'cx' ? v : c[0]; o.spin.cy = k === 'cy' ? v : c[1];
    }
  });
  panel.addEventListener('change', e => {
    const o = stage.objects[sel];
    if (!o) return;
    const k = e.target.dataset.k;
    if (k === 'moveOn') {
      if (e.target.checked) o.move = { dx: 220, dy: 0, period: 3, phase: 0 };
      else delete o.move;
      renderPanel();
    } else if (k === 'spinOn') {
      if (e.target.checked) o.spin = { speed: 1, angle: 0 };
      else delete o.spin;
      renderPanel();
    } else if (k === 'swingOn' && o.spin) {
      if (e.target.checked) { o.spin.swing = { amp: 10 * Math.PI / 180, period: 6, phase: 0 }; o.spin.speed = 0; }
      else delete o.spin.swing;
      renderPanel();
    }
  });

  // ---- storage (adaptador flexível + fallback localStorage) ----
  const localList = () => { try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch { return []; } };
  const localWrite = arr => { try { localStorage.setItem(LS_KEY, JSON.stringify(arr)); } catch { /* cheio */ } };
  function normEntry(e) {
    if (typeof e === 'string') return { name: e };
    if (e && Array.isArray(e.objects)) return { name: e.name || 'Sem nome', id: e.id, stage: e };
    if (e && typeof e === 'object') return { name: e.name || e.id || 'Sem nome', id: e.id, stage: e.stage };
    return null;
  }
  async function listSaved() {
    if (storage && (storage.listStages || storage.getStages || storage.list)) {
      try {
        const raw = await (storage.listStages || storage.getStages || storage.list).call(storage);
        return (Array.isArray(raw) ? raw : []).map(normEntry).filter(Boolean);
      } catch { /* cai pro local */ }
    }
    return localList().map(normEntry).filter(Boolean);
  }
  async function saveCurrent() {
    const s = getStage();
    stage.name = s.name;
    try {
      if (storage && storage.saveStage) {
        const r = await storage.saveStage(clone(s));
        if (r === null) { toast('Não consegui salvar (stage inválida ou limite atingido).'); return false; }
      }
      else {
        const arr = localList().filter(x => x.name !== s.name);
        arr.push(s); localWrite(arr);
      }
      toast(`Stage "${s.name}" salva.`);
      return true;
    } catch (err) { toast('Não consegui salvar: ' + (err?.message || err)); return false; }
  }
  async function loadEntry(entry) {
    let raw = entry.stage;
    if (!raw && storage && (storage.loadStage || storage.getStage)) {
      raw = await (storage.loadStage || storage.getStage).call(storage, entry.id ?? entry.name);
      if (raw && raw.stage) raw = raw.stage;
    }
    if (!raw) raw = localList().find(x => x.name === entry.name);
    if (!raw) { toast('Stage não encontrada.'); return; }
    pushHistory();
    stage = normalizeStage(clone(raw));
    nameInput.value = stage.name; select(-1); closeSheet();
    toast(`Stage "${stage.name}" carregada.`);
  }
  async function deleteEntry(entry) {
    try {
      if (storage && (storage.deleteStage || storage.removeStage || storage.delete))
        await (storage.deleteStage || storage.removeStage || storage.delete).call(storage, entry.id ?? entry.name);
      else localWrite(localList().filter(x => x.name !== entry.name));
    } catch (err) { toast('Não consegui excluir: ' + (err?.message || err)); }
  }

  // ---- modais ----
  function openSheet(html) { sheet.innerHTML = html; modal.classList.add('ed-show'); }
  function closeSheet() { modal.classList.remove('ed-show'); sheet.innerHTML = ''; }
  modal.addEventListener('click', e => { if (e.target === modal) closeSheet(); });

  async function showStages() {
    openSheet(`<h2>Stages salvas</h2><p>Carregando…</p>`);
    const list = await listSaved();
    openSheet(`<h2>Stages salvas</h2>
      <div class="ed-row" style="justify-content:flex-start">
        <label class="ed-ctl">Gravidade<input type="number" id="ed-grav" min="0" max="6000" step="50" value="${stage.gravity}"></label>
        <span class="ed-ctl">(1800 = padrão)</span></div>
      ${list.length ? `<div class="ed-list">${list.map((e, i) => `
        <div class="ed-item"><div class="ed-grow"><div class="ed-t">${escapeHtml(e.name)}</div>
        <div class="ed-s">${e.stage ? e.stage.objects?.length ?? 0 : '?'} objetos</div></div>
        <button class="ed-btn ed-mini" data-load="${i}">Carregar</button>
        <button class="ed-btn ed-mini ed-danger-btn" data-del="${i}">${ICONS.trash}</button></div>`).join('')}</div>`
        : '<p>Nenhuma stage salva ainda. Monte a sua e toque em Salvar.</p>'}
      <div class="ed-row"><button class="ed-btn ed-mini" data-x="new">Nova stage em branco</button>
      <button class="ed-btn ed-mini" data-x="close">Fechar</button></div>`);
    sheet.querySelector('#ed-grav').addEventListener('change', e => {
      stage.gravity = clamp(fin(e.target.value, 1800), 0, 6000);
    });
    sheet.onclick = async e => {
      const lb = e.target.closest('[data-load]'), db = e.target.closest('[data-del]'), xb = e.target.closest('[data-x]');
      if (lb) loadEntry(list[+lb.dataset.load]);
      else if (db) { await deleteEntry(list[+db.dataset.del]); toast('Stage excluída.'); showStages(); }
      else if (xb?.dataset.x === 'close') closeSheet();
      else if (xb?.dataset.x === 'new') {
        pushHistory();
        stage = { version: 1, name: 'Nova stage', gravity: 1800, objects: [
          { type: 'spawn', x: 450, y: 90, w: 700 },
          { type: 'zone', kind: 'finish', x: 450, y: 800, w: 700, h: 76 }] };
        nameInput.value = stage.name; select(-1); closeSheet();
      }
    };
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const b64urlEncode = str => {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const b64urlDecode = s => {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
  };
  async function copyText(txt, okMsg) {
    try { await navigator.clipboard.writeText(txt); toast(okMsg); return true; }
    catch { toast('Selecione o texto e copie manualmente.'); return false; }
  }
  function showIO() {
    const json = JSON.stringify(getStage(), null, 1);
    const link = location.href.split('#')[0] + '#stage=' + b64urlEncode(JSON.stringify(getStage()));
    openSheet(`<h2>Compartilhar / exportar / importar</h2>
      <p>Link da stage (quem abrir joga nela):</p>
      <textarea id="ed-link" readonly rows="3">${escapeHtml(link)}</textarea>
      <div class="ed-row"><button class="ed-btn ed-mini" data-io="copylink">${ICONS.link}Copiar link</button></div>
      <p>JSON da stage — exporte, ou cole um JSON aqui e importe:</p>
      <textarea id="ed-json" spellcheck="false">${escapeHtml(json)}</textarea>
      <div class="ed-row">
        <button class="ed-btn ed-mini" data-io="download">${ICONS.download}Baixar .json</button>
        <button class="ed-btn ed-mini" data-io="copyjson">${ICONS.copy}Copiar JSON</button>
        <button class="ed-btn ed-mini" data-io="import">${ICONS.upload}Importar do texto</button>
        <label class="ed-btn ed-mini">${ICONS.folder}Importar arquivo
          <input type="file" id="ed-file" accept=".json,application/json" hidden></label>
        <button class="ed-btn ed-mini" data-io="close">Fechar</button>
      </div>`);
    const ta = sheet.querySelector('#ed-json');
    const doImport = text => {
      try {
        const parsed = JSON.parse(text);
        const s = normalizeStage(parsed.stage || parsed);
        if (!s.objects.length) throw new Error('sem objetos válidos');
        pushHistory(); stage = s; nameInput.value = s.name; select(-1); closeSheet();
        toast(`Stage "${s.name}" importada.`);
      } catch (err) { toast('JSON inválido: ' + err.message); }
    };
    sheet.querySelector('#ed-file').addEventListener('change', async e => {
      const f = e.target.files[0];
      if (f) doImport(await f.text());
    });
    sheet.onclick = e => {
      const b = e.target.closest('[data-io]');
      if (!b) return;
      const act = b.dataset.io;
      if (act === 'close') closeSheet();
      else if (act === 'copylink') { sheet.querySelector('#ed-link').select(); copyText(link, 'Link copiado.'); }
      else if (act === 'copyjson') { ta.select(); copyText(ta.value, 'JSON copiado.'); }
      else if (act === 'import') doImport(ta.value);
      else if (act === 'download') {
        const blob = new Blob([JSON.stringify(getStage(), null, 1)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = (getStage().name || 'stage').replace(/[^\w\- ]/g, '') + '.json';
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
    };
  }
  function showHelp() {
    openSheet(`<h2>Como montar sua stage</h2>
      <p>1. Escolha uma ferramenta e toque/arraste na arena. Polígono: toque os pontos e feche no 1º ponto.</p>
      <p>2. Com <b>Selecionar</b>, arraste objetos e vértices (verdes). Alça laranja gira, azul redimensiona.
      Pinça com 2 dedos dá zoom; arrastar o fundo move a vista.</p>
      <p>3. No painel do objeto: cor, girar, tamanho, <b>Mover</b> (vai e volta: distância X/Y + período) e
      <b>Girar contínuo</b> (velocidade + centro — a cruz rosa pode ficar fora do objeto, tipo pêndulo).</p>
      <p>4. Toda stage precisa de <b>Largada</b> (onde as bolinhas caem) e <b>Chegada</b> (zona verde).
      Zona de <b>Perigo</b> elimina quem tocar.</p>
      <p>5. O botão Preview anima as partes móveis aqui mesmo. <b>TESTAR</b> joga a stage na hora;
      Salvar guarda no aparelho; Compartilhar gera link/JSON.</p>
      <div class="ed-row"><button class="ed-btn ed-mini" data-h="close">Entendi</button></div>`);
    sheet.onclick = e => { if (e.target.closest('[data-h]')) closeSheet(); };
  }
  function showClear() {
    openSheet(`<h2>Limpar a stage?</h2>
      <p>“Só obstáculos” mantém largada e chegada. Dá pra desfazer depois.</p>
      <div class="ed-row">
        <button class="ed-btn ed-mini" data-c="obs">Só obstáculos</button>
        <button class="ed-btn ed-mini ed-danger-btn" data-c="all">Tudo</button>
        <button class="ed-btn ed-mini" data-c="no">Cancelar</button>
      </div>`);
    sheet.onclick = e => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      if (b.dataset.c !== 'no') {
        pushHistory();
        stage.objects = b.dataset.c === 'obs'
          ? stage.objects.filter(o => o.type === 'spawn' || (o.type === 'zone' && o.kind === 'finish'))
          : [];
        select(-1); toast('Stage limpa.');
      }
      closeSheet();
    };
  }

  // ---- barra superior ----
  root.querySelector('.ed-bar').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'back') { onClose?.(); destroy(); }
    else if (act === 'undo') undo();
    else if (act === 'redo') redo();
    else if (act === 'play') {
      playing = !playing;
      b.classList.toggle('ed-on', playing);
      b.innerHTML = (playing ? ICONS.pause : ICONS.play) + '<span>Preview</span>';
    } else if (act === 'snap') { snap = !snap; b.classList.toggle('ed-on', snap); }
    else if (act === 'grid') { showGrid = !showGrid; b.classList.toggle('ed-on', showGrid); }
    else if (act === 'fit') view = { zoom: 1, panX: 0, panY: 0 };
    else if (act === 'save') saveCurrent();
    else if (act === 'stages') showStages();
    else if (act === 'io') showIO();
    else if (act === 'clear') showClear();
    else if (act === 'help') showHelp();
    else if (act === 'test') {
      const s = getStage();
      const hasSpawn = s.objects.some(o => o.type === 'spawn');
      const hasFinish = s.objects.some(o => o.type === 'zone' && o.kind === 'finish');
      if (!hasSpawn || !hasFinish)
        toast('Atenção: falta ' + (!hasSpawn && !hasFinish ? 'largada e chegada' : !hasSpawn ? 'a largada' : 'a zona de chegada') + '.');
      if (onTest) onTest(s); else toast('Sem onTest ligado — stage pronta em getStage().');
    }
  });
  nameInput.addEventListener('change', () => { stage.name = nameInput.value.trim() || 'Minha stage'; });

  // link compartilhado: #stage=base64url (só se não veio initial)
  if (!initial && location.hash.startsWith('#stage=')) {
    try {
      const s = normalizeStage(JSON.parse(b64urlDecode(location.hash.slice(7))));
      if (s.objects.length) { stage = s; nameInput.value = s.name; }
    } catch { /* link inválido: fica o padrão */ }
  }

  function onKey(e) {
    const tag = (e.target.tagName || '').toLowerCase();
    if (e.key === 'Escape') {
      if (modal.classList.contains('ed-show')) closeSheet();
      else if (polyDraft) { polyDraft = null; closePolyBtn.style.display = 'none'; setTool('select'); }
      else select(-1);
      return;
    }
    if (tag === 'input' || tag === 'textarea') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveCurrent(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      const o = stage.objects[sel];
      if (o) { pushHistory(); const c = clone(o); translate(c, 40, 40); stage.objects.splice(sel + 1, 0, c); select(sel + 1); }
    } else if (e.key === 'Enter' && tool === 'poly') closePoly();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel >= 0) {
      pushHistory(); stage.objects.splice(sel, 1); select(-1);
    } else if (e.key.startsWith('Arrow') && sel >= 0) {
      e.preventDefault(); pushHistory();
      const d = e.shiftKey ? 25 : 5;
      translate(stage.objects[sel],
        e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0,
        e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0);
    }
  }
  window.addEventListener('keydown', onKey);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
    if (ro) ro.disconnect(); else window.removeEventListener('resize', resize);
    clearTimeout(toastTimer);
    root.innerHTML = '';
    if (!document.querySelector('.ed-root')) document.getElementById('ed-style')?.remove();
  }
  return {
    destroy, getStage,
    setStage(s) { pushHistory(); stage = normalizeStage(clone(s)); nameInput.value = stage.name; select(-1); },
  };
}
export { normalizeStage };
