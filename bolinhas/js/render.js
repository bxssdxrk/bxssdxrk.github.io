// render.js — Corrida das Bolinhas (REBUILD2, agente 05: direção de arte + render)
//
// Visual fiel às screenshots (STAGE 4/28/62): arena 16:9 ocupando o frame,
// borda cinza grossa, xadrez preto/#141414 de quadrados grandes, sólidos
// cinza chapados com leve contorno mais escuro, finish verde vivo, danger
// vermelho, "STAGE N" branco condensado no topo-direita, bolinhas chapadas
// (sprite pré-renderizado, sem rotação — nas refs as bandeiras ficam de pé).
//
// Performance (bx reclamou de lag):
//  - Camada estática offscreen: borda + xadrez + zonas + objetos sem
//    move/spin, pré-renderizada 1x por stage/resize na resolução do device.
//  - Por frame: 1 fillRect (letterbox) + 1 drawImage (estática) + objetos
//    móveis + sombra/glow (sprites pré-renderizados) + bolinhas (drawImage).
//  - Sem gradiente, sem clip e sem sort por frame. O "clip" na borda é
//    feito redesenhando a moldura (4 fillRects) por cima dos móveis/bolinhas.
//  - DPR com teto por qualidade: alta=2, média=1.5, baixa=1.
//
// Coordenadas lógicas 1600x900 com letterbox interno: o canvas pode ter
// qualquer tamanho CSS; a arena é centrada mantendo 16:9.
//
// Contrato:
//   createRenderer(canvas, { quality, shadows, highlightColor })
//     -> { resize(w, h, dprCap), setStage(stage), draw(world, ui), destroy() }
//   world = { balls: [{id,x,y,r,sprite?,color?,name?,initials?,state?}],
//             time? (segundos; sincroniza move/spin com a física) }
//   ui    = { stageLabel, showNames, highlightId, shake, shadows? }
//     stageLabel: string pronta ou número (-> "STAGE N"); null/undefined
//                 usa stage.label se houver, senão não desenha.
//     shake: magnitude em px lógicos (número) ou {x,y}; quem chama decai.
//     highlightId: id da bolinha com glow (o "último" das refs, vermelho).
//
// Transform de objetos móveis: usa objectTransform(obj, t) de js/physics.js
// se existir (import dinâmico, sem quebrar se atrasar/faltar), senão o
// fallback local idêntico ao formato do REBUILD2:
//   move: offset senoidal ±dx/±dy, período `period`, fase `phase` (rad)
//   spin: rotação `angle + speed*t` em torno de (cx,cy) ou do centro
// Formato esperado do retorno: { dx, dy, angle, cx, cy } com angle = delta
// de rotação do spin (sem o angle base de rect/bar). Retornos alternativos
// ({x,y}, {offsetX,offsetY}, {rotation}, [dx,dy,angle]) são normalizados.

export const LOGICAL_W = 1600;
export const LOGICAL_H = 900;

export const PALETTE = Object.freeze({
  border: '#333333', // borda grossa ao redor da arena
  checkerA: '#000000',
  checkerB: '#0e0e0e',
  solid: '#666666', // default; stages usam #3a3a3a..#6a6a6a
  finish: '#76fc4d',
  danger: '#ea3323',
  label: '#ffffff',
  letterbox: '#050505',
});

const BORDER = 30; // espessura da borda, px lógicos
const CHECKER = 100; // lado do quadrado do xadrez, px lógicos (16 colunas)
const STAGE_FONT = '800 64px "Arial Narrow","Roboto Condensed","Helvetica Neue",system-ui,sans-serif';
const QUALITY_DPR = { alta: 2, high: 2, media: 1.5, 'média': 1.5, medium: 1.5, baixa: 1, low: 1 };
const FALLBACK_COLORS = ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f', '#9b59b6', '#e67e22', '#1abc9c', '#fd79a8'];

// --- objectTransform: physics.js se existir, senão fallback local ----------
let physicsTransform = null;
import('./physics.js')
  .then((m) => { if (typeof m.objectTransform === 'function') physicsTransform = m.objectTransform; })
  .catch(() => { /* physics ainda não existe: fallback local assume */ });

function objectCenter(obj) {
  switch (obj.type) {
    case 'circle': return [obj.x, obj.y];
    case 'rect': return [obj.x + obj.w / 2, obj.y + obj.h / 2];
    case 'bar': return [(obj.x1 + obj.x2) / 2, (obj.y1 + obj.y2) / 2];
    case 'poly': {
      let sx = 0, sy = 0;
      const p = obj.points || [];
      for (let i = 0; i < p.length; i++) { sx += p[i][0]; sy += p[i][1]; }
      return p.length ? [sx / p.length, sy / p.length] : [0, 0];
    }
    default: return [(obj.x || 0) + (obj.w || 0) / 2, (obj.y || 0) + (obj.h || 0) / 2];
  }
}

// Fallback local (idêntico ao formato do REBUILD2). Reusa `out`, sem alocação.
function localTransform(obj, t, out) {
  out.dx = 0; out.dy = 0; out.angle = 0;
  const mv = obj.move;
  if (mv) {
    const s = Math.sin((2 * Math.PI * t) / (mv.period || 2) + (mv.phase || 0));
    out.dx = (mv.dx || 0) * s;
    out.dy = (mv.dy || 0) * s;
  }
  const sp = obj.spin;
  if (sp) {
    out.angle = (sp.angle || 0) + (sp.speed || 0) * t;
    if (sp.swing && sp.swing.period > 0)
      out.angle += (sp.swing.amp || 0) *
        Math.sin((2 * Math.PI * t) / sp.swing.period + (sp.swing.phase || 0));
    if (sp.cx != null && sp.cy != null) { out.cx = sp.cx; out.cy = sp.cy; }
    else { const c = objectCenter(obj); out.cx = c[0]; out.cy = c[1]; }
  }
  return out;
}

function normalizeTransform(obj, t, out) {
  if (!physicsTransform) return localTransform(obj, t, out);
  let r;
  try { r = physicsTransform(obj, t); } catch { return localTransform(obj, t, out); }
  if (!r) return localTransform(obj, t, out);
  if (Array.isArray(r)) {
    out.dx = r[0] || 0; out.dy = r[1] || 0; out.angle = r[2] || 0;
  } else {
    out.dx = r.dx ?? r.offsetX ?? (r.x != null && obj.x != null ? r.x - obj.x : 0);
    out.dy = r.dy ?? r.offsetY ?? (r.y != null && obj.y != null ? r.y - obj.y : 0);
    out.angle = r.angle ?? r.rotation ?? 0;
    if (r.cx != null && r.cy != null) { out.cx = r.cx; out.cy = r.cy; return out; }
  }
  if (out.angle) {
    const sp = obj.spin;
    if (sp && sp.cx != null && sp.cy != null) { out.cx = sp.cx; out.cy = sp.cy; }
    else { const c = objectCenter(obj); out.cx = c[0]; out.cy = c[1]; }
  }
  return out;
}

// --- utilidades de cor -------------------------------------------------------
const darkerCache = new Map();
function darker(color) {
  let d = darkerCache.get(color);
  if (d) return d;
  d = 'rgba(0,0,0,0.35)';
  const m = /^#([0-9a-f]{6})$/i.exec(color || '');
  if (m) {
    const n = parseInt(m[1], 16);
    const f = 0.68;
    const r = Math.round(((n >> 16) & 255) * f);
    const g = Math.round(((n >> 8) & 255) * f);
    const b = Math.round((n & 255) * f);
    d = `rgb(${r},${g},${b})`;
  }
  darkerCache.set(color, d);
  return d;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

// Sprites pré-renderizados 1x (gradiente só aqui, nunca por frame).
function makeShadowSprite() {
  const c = makeCanvas(128, 64);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 32, 4, 64, 32, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.42)');
  grad.addColorStop(0.7, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.save();
  g.translate(64, 32);
  g.scale(1, 0.5);
  g.beginPath();
  g.arc(0, 0, 62, 0, Math.PI * 2);
  g.fill();
  g.restore();
  return c;
}

function makeGlowSprite(color) {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  const m = /^#([0-9a-f]{6})$/i.exec(color || '');
  const rgb = m ? `${parseInt(m[1].slice(0, 2), 16)},${parseInt(m[1].slice(2, 4), 16)},${parseInt(m[1].slice(4, 6), 16)}` : '255,42,30';
  const grad = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  grad.addColorStop(0, `rgba(${rgb},0.9)`);
  grad.addColorStop(0.35, `rgba(${rgb},0.55)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.beginPath();
  g.arc(128, 128, 128, 0, Math.PI * 2);
  g.fill();
  return c;
}

function initialsOf(ball) {
  if (ball.initials) return String(ball.initials).slice(0, 3).toUpperCase();
  const name = String(ball.name || ball.id || '?').trim();
  const parts = name.split(/\s+/);
  return ((parts[0][0] || '?') + (parts[1] ? parts[1][0] : '')).toUpperCase();
}

function fallbackColor(ball) {
  if (ball.color) return ball.color;
  const s = String(ball.id ?? ball.name ?? '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return FALLBACK_COLORS[Math.abs(h) % FALLBACK_COLORS.length];
}

// --- desenho de um objeto do stage (coords lógicas, sem transform de move) --
function drawObject(g, obj) {
  const type = obj.type;
  if (type === 'spawn') return; // largada é invisível na corrida
  if (type === 'zone') {
    g.fillStyle = obj.color || (obj.kind === 'danger' ? PALETTE.danger : PALETTE.finish);
    g.fillRect(obj.x, obj.y, obj.w, obj.h);
    return;
  }
  const color = obj.color || PALETTE.solid;
  g.fillStyle = color;
  g.strokeStyle = darker(color);
  g.lineWidth = 3;
  if (type === 'poly') {
    const p = obj.points || [];
    if (p.length < 2) return;
    g.beginPath();
    g.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length; i++) g.lineTo(p[i][0], p[i][1]);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (type === 'rect') {
    if (obj.angle) {
      g.save();
      g.translate(obj.x + obj.w / 2, obj.y + obj.h / 2);
      g.rotate(obj.angle);
      g.fillRect(-obj.w / 2, -obj.h / 2, obj.w, obj.h);
      g.strokeRect(-obj.w / 2, -obj.h / 2, obj.w, obj.h);
      g.restore();
    } else {
      g.fillRect(obj.x, obj.y, obj.w, obj.h);
      g.strokeRect(obj.x, obj.y, obj.w, obj.h);
    }
  } else if (type === 'circle') {
    g.beginPath();
    g.arc(obj.x, obj.y, obj.r, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  } else if (type === 'bar') {
    g.strokeStyle = color;
    g.lineWidth = obj.thick || 16;
    g.lineCap = 'round'; // casa com a colisão cápsula do segmento
    g.beginPath();
    g.moveTo(obj.x1, obj.y1);
    g.lineTo(obj.x2, obj.y2);
    g.stroke();
    g.lineCap = 'butt';
  }
}

export function createRenderer(canvas, opts = {}) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const quality = String(opts.quality || 'media').toLowerCase();
  const qualityCap = QUALITY_DPR[quality] ?? 1.5;
  const shadowsDefault = opts.shadows != null ? !!opts.shadows : qualityCap > 1;

  let destroyed = false;
  let cssW = 0, cssH = 0, dpr = 1, scale = 1, offX = 0, offY = 0;
  let stage = null;
  let staticObjs = []; // zonas + sólidos parados (vão p/ camada estática)
  let movingObjs = []; // move/spin (desenhados por frame)
  let staticLayer = null;
  let staticDirty = true;

  const shadowSprite = makeShadowSprite();
  const glowSprite = makeGlowSprite(opts.highlightColor || PALETTE.danger);
  const fallbackSprites = new WeakMap(); // ball -> {key, canvas}
  const tmpT = { dx: 0, dy: 0, angle: 0, cx: 0, cy: 0 }; // reusado, sem alocação/frame

  function rebuildStatic() {
    staticDirty = false;
    const pw = Math.min(3200, Math.round(LOGICAL_W * scale * dpr));
    const ph = Math.round(pw * (LOGICAL_H / LOGICAL_W));
    if (!staticLayer) staticLayer = makeCanvas(pw, ph);
    else if (staticLayer.width !== pw || staticLayer.height !== ph) {
      staticLayer.width = pw; staticLayer.height = ph;
    }
    const g = staticLayer.getContext('2d');
    const k = pw / LOGICAL_W;
    g.setTransform(k, 0, 0, k, 0, 0);
    // borda cinza grossa
    g.fillStyle = PALETTE.border;
    g.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    // xadrez preto/#141414 dentro da borda
    const ix = BORDER, iy = BORDER, iw = LOGICAL_W - BORDER * 2, ih = LOGICAL_H - BORDER * 2;
    g.fillStyle = PALETTE.checkerA;
    g.fillRect(ix, iy, iw, ih);
    g.fillStyle = PALETTE.checkerB;
    const cols = Math.ceil(iw / CHECKER), rows = Math.ceil(ih / CHECKER);
    for (let j = 0; j < rows; j++) {
      for (let i = (j % 2 === 0 ? 1 : 0); i < cols; i += 2) {
        g.fillRect(ix + i * CHECKER, iy + j * CHECKER,
          Math.min(CHECKER, ix + iw - (ix + i * CHECKER)),
          Math.min(CHECKER, iy + ih - (iy + j * CHECKER)));
      }
    }
    // objetos parados, recortados na área interna (clip só no pré-render)
    g.save();
    g.beginPath();
    g.rect(ix, iy, iw, ih);
    g.clip();
    for (let i = 0; i < staticObjs.length; i++) drawObject(g, staticObjs[i]);
    g.restore();
  }

  function resize(w, h, dprCap) {
    if (destroyed) return;
    const nw = Math.max(1, Math.round(w || canvas.clientWidth || LOGICAL_W));
    const nh = Math.max(1, Math.round(h || canvas.clientHeight || LOGICAL_H));
    const cap = dprCap != null ? dprCap : qualityCap;
    const ndpr = Math.min((typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1) || 1, cap);
    if (nw === cssW && nh === cssH && ndpr === dpr) return;
    cssW = nw; cssH = nh; dpr = ndpr;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    scale = Math.min(cssW / LOGICAL_W, cssH / LOGICAL_H);
    offX = (cssW - LOGICAL_W * scale) / 2;
    offY = (cssH - LOGICAL_H * scale) / 2;
    staticDirty = true;
  }

  function setStage(next) {
    stage = next || null;
    staticObjs = [];
    movingObjs = [];
    const objs = (stage && stage.objects) || [];
    // zonas primeiro (sólidos desenham por cima do finish, como nas refs)
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < objs.length; i++) {
        const o = objs[i];
        if (o.type === 'spawn') continue;
        if ((o.type === 'zone') !== (pass === 0)) continue;
        if (o.move || o.spin) movingObjs.push(o);
        else staticObjs.push(o);
      }
    }
    staticDirty = true;
  }

  function fallbackSprite(ball) {
    const color = fallbackColor(ball);
    const ini = initialsOf(ball);
    const key = color + '|' + ini;
    let entry = fallbackSprites.get(ball);
    if (entry && entry.key === key) return entry.canvas;
    const c = makeCanvas(128, 128);
    const g = c.getContext('2d');
    g.beginPath();
    g.arc(64, 64, 62, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = darker(color);
    g.stroke();
    g.fillStyle = '#ffffff';
    g.font = '800 44px system-ui,sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(ini, 64, 67);
    entry = { key, canvas: c };
    fallbackSprites.set(ball, entry);
    return c;
  }

  function draw(world, ui = {}) {
    if (destroyed) return;
    if (!cssW) resize();
    if (staticDirty) rebuildStatic();
    const t = world && world.time != null ? world.time
      : world && world.t != null ? world.t
      : performance.now() / 1000;

    // shake: magnitude (px lógicos) ou {x,y}
    let shX = 0, shY = 0;
    const shake = ui.shake;
    if (typeof shake === 'number' && shake > 0) {
      shX = (Math.random() * 2 - 1) * shake;
      shY = (Math.random() * 2 - 1) * shake;
    } else if (shake && typeof shake === 'object') {
      shX = shake.x || 0; shY = shake.y || 0;
    }

    const k = dpr * scale;
    // letterbox
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = PALETTE.letterbox;
    ctx.fillRect(0, 0, cssW, cssH);
    // espaço lógico 1600x900
    ctx.setTransform(k, 0, 0, k, dpr * (offX + shX * scale), dpr * (offY + shY * scale));
    ctx.drawImage(staticLayer, 0, 0, LOGICAL_W, LOGICAL_H);

    // objetos móveis
    for (let i = 0; i < movingObjs.length; i++) {
      const obj = movingObjs[i];
      normalizeTransform(obj, t, tmpT);
      ctx.save();
      ctx.translate(tmpT.dx, tmpT.dy);
      if (tmpT.angle) {
        ctx.translate(tmpT.cx, tmpT.cy);
        ctx.rotate(tmpT.angle);
        ctx.translate(-tmpT.cx, -tmpT.cy);
      }
      drawObject(ctx, obj);
      ctx.restore();
    }

    const balls = (world && world.balls) || [];
    const shadows = ui.shadows != null ? !!ui.shadows : shadowsDefault;
    const highlightId = ui.highlightId;

    // sombras (sprite pré-renderizado, desligável)
    if (shadows) {
      for (let i = 0; i < balls.length; i++) {
        const b = balls[i];
        if (b.state === 'eliminated' || b.state === 'out' || b.state === 'finished' || b.alive === false) continue;
        const r = b.r || 28;
        ctx.drawImage(shadowSprite, b.x - r * 0.95, b.y + r * 0.55, r * 1.9, r * 0.95);
      }
    }

    // glow do último/destacado (sprite pré-renderizado, pulso barato)
    if (highlightId != null) {
      for (let i = 0; i < balls.length; i++) {
        const b = balls[i];
        if (b.id !== highlightId) continue;
        const r = (b.r || 28) * (2.6 + 0.35 * Math.sin(t * 6));
        ctx.drawImage(glowSprite, b.x - r, b.y - r, r * 2, r * 2);
        break;
      }
    }

    // bolinhas: sprite pré-renderizado girando pelo angle (vídeo)
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (b.state === 'eliminated' || b.state === 'out' || b.state === 'finished' || b.alive === false) continue;
      const r = b.r || 28;
      const sprite = b.sprite || fallbackSprite(b);
      if (b.alpha != null && b.alpha < 1) ctx.globalAlpha = b.alpha;
      if (b.angle) {
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle);
        ctx.drawImage(sprite, -r, -r, r * 2, r * 2);
        ctx.restore();
      } else {
        ctx.drawImage(sprite, b.x - r, b.y - r, r * 2, r * 2);
      }
      if (b.alpha != null && b.alpha < 1) ctx.globalAlpha = 1;
    }

    // nomes (opcional; nas refs não há nome em cima)
    if (ui.showNames) {
      ctx.font = '700 22px system-ui,sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      for (let i = 0; i < balls.length; i++) {
        const b = balls[i];
        if (!b.name || b.state === 'eliminated' || b.state === 'out' || b.state === 'finished') continue;
        const y = b.y - (b.r || 28) - 4;
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillText(b.name, b.x + 1.5, y + 1.5);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(b.name, b.x, y);
      }
    }

    // moldura por cima: recorta móveis/bolinhas na borda sem clip por frame
    ctx.fillStyle = PALETTE.border;
    ctx.fillRect(0, 0, LOGICAL_W, BORDER);
    ctx.fillRect(0, LOGICAL_H - BORDER, LOGICAL_W, BORDER);
    ctx.fillRect(0, BORDER, BORDER, LOGICAL_H - BORDER * 2);
    ctx.fillRect(LOGICAL_W - BORDER, BORDER, BORDER, LOGICAL_H - BORDER * 2);

    // "STAGE N" branco condensado, topo-direita dentro da arena
    let label = ui.stageLabel != null ? ui.stageLabel : stage && stage.label;
    if (typeof label === 'number') label = 'STAGE ' + label;
    if (label) {
      ctx.save();
      ctx.translate(LOGICAL_W - BORDER - 26, BORDER + 22);
      ctx.scale(0.82, 1); // condensa sem fonte externa
      ctx.font = STAGE_FONT;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = PALETTE.label;
      ctx.fillText(String(label), 0, 0);
      ctx.restore();
    }
  }

  function destroy() {
    destroyed = true;
    if (staticLayer) { staticLayer.width = 0; staticLayer.height = 0; staticLayer = null; }
    staticObjs = [];
    movingObjs = [];
    stage = null;
  }

  // Card de eliminação / campeão (vídeo): arena some, bolinha enorme no
  // centro com glow (vermelho eliminação + faixa vermelha na base; branco
  // campeão sobre fundo preto estrelado), "STAGE N" topo-direita e
  // "98. NIGERIA" / "1. NOME" embaixo da bolinha.
  const stars = [];
  { let seed = 1234567; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < 220; i++) stars.push([rnd() * LOGICAL_W, rnd() * LOGICAL_H, 1 + rnd() * 2.4]); }
  const whiteGlow = makeGlowSprite('#ffffff');
  function drawCard(card, slide = 0) { // slide 0..1: card sobe revelando a próxima stage
    if (destroyed) return;
    if (!cssW) resize();
    const champ = card.kind === 'champion';
    const k = dpr * scale;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!slide) {
      ctx.fillStyle = champ ? '#000000' : PALETTE.letterbox;
      ctx.fillRect(0, 0, cssW, cssH);
    }
    ctx.setTransform(k, 0, 0, k, dpr * offX, dpr * (offY - slide * LOGICAL_H * scale));
    if (champ) {
      ctx.fillStyle = '#ffffff';
      for (const [x, y, r] of stars) { ctx.globalAlpha = 0.35 + (r / 3.4) * 0.65; ctx.fillRect(x, y, r, r); }
      ctx.globalAlpha = 1;
    } else {
      // xadrez da arena sem obstáculos + faixa vermelha na base
      ctx.fillStyle = PALETTE.border;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
      ctx.fillStyle = PALETTE.checkerA;
      ctx.fillRect(BORDER, BORDER, LOGICAL_W - BORDER * 2, LOGICAL_H - BORDER * 2);
      ctx.fillStyle = PALETTE.checkerB;
      for (let j = 0; j < 9; j++) for (let i = (j % 2 === 0 ? 1 : 0); i < 16; i += 2)
        ctx.fillRect(BORDER + i * CHECKER, BORDER + j * CHECKER, CHECKER, CHECKER);
      ctx.fillStyle = PALETTE.danger;
      ctx.fillRect(0, LOGICAL_H - 90, LOGICAL_W, 90);
    }
    const cx = LOGICAL_W / 2, cy = LOGICAL_H / 2 - 40, R = 215;
    const glow = champ ? whiteGlow : glowSprite;
    ctx.drawImage(glow, cx - R * 1.9, cy - R * 1.9, R * 3.8, R * 3.8);
    const ball = card.ball || {};
    const sprite = ball.sprite || fallbackSprite(ball);
    ctx.drawImage(sprite, cx - R, cy - R, R * 2, R * 2);
    // "STAGE N" topo-direita
    if (card.stageLabel) {
      ctx.save();
      ctx.translate(LOGICAL_W - BORDER - 26, BORDER + 22);
      ctx.scale(0.82, 1);
      ctx.font = STAGE_FONT;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = PALETTE.label;
      ctx.fillText(String(card.stageLabel), 0, 0);
      ctx.restore();
    }
    // "98. NIGERIA" / "1. NOME"
    ctx.save();
    ctx.translate(cx, cy + R + 46);
    ctx.scale(0.85, 1);
    ctx.font = '800 76px "Arial Narrow","Roboto Condensed","Helvetica Neue",system-ui,sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${card.place}. ${String(ball.name || '').toUpperCase()}`, 0, 0);
    ctx.restore();
  }

  return { resize, setStage, draw, drawCard, destroy };
}
