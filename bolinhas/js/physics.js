// physics.js — física pura da Corrida das Bolinhas (sem DOM, zero dependências).
//
// Contrato (REBUILD2.md):
//   createWorld(stage, entries, opts)  entries=[{id,name}], opts={ballRadius,seed,speed}
//   stepWorld(world, dt)               fixed-step interno de 120Hz (acumulador);
//                                      o app chama a 120Hz, dt maiores são subdivididos.
//   objectTransform(obj, time)         {dx,dy,angle,cx,cy} p/ render/editor:
//                                      desenhar com translate(cx+dx,cy+dy) rotate(angle)
//                                      translate(-cx,-cy) e depois as coords originais do objeto.
//
// Stage: coords lógicas 1600x900. Objetos poly/rect/circle/bar sólidos,
// zone finish|danger, spawn. move oscila senoidal, spin gira em torno de cx/cy
// (default: centro do objeto).
//
// Determinístico com seed (mulberry32). Zero alocação no loop quente:
// colliders/hash/arrays são pré-alocados em createWorld e reusados;
// só eventos finish/danger alocam (raros). O app deve drenar world.events
// (events.length = 0) após ler.

export const ARENA_W = 1600;
export const ARENA_H = 900;

const STEP = 1 / 120;          // fixed-step interno
const MAX_SUBSTEPS = 360;      // teto por chamada (3s); excedente é descartado
const RESTITUTION = 0.84;      // vídeo: física bem quicante      // sólido e bolinha-bolinha
const BOUNCE_MIN_VN = 60;      // impacto mais lento que isto não quica (anti-jitter)
const TANGENT_FRICTION = 0.002; // fração tangencial removida por substep (120Hz);
                               // maior que isso trava o rolamento em rampa rasa
const MAX_SPEED = 2000;        // px/s; a 120Hz = ~16.7px/step, sem tunelar barras
const STUCK_SPEED = 25;        // px/s abaixo disto conta como parada
const STUCK_TIME = 4;          // s parada fora de zona => impulso anti-stuck
const NO_PROGRESS_TIME = 5;    // s sem descer (ex.: carona em plataforma móvel) => idem

// mulberry32: PRNG determinístico de 32 bits.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Centro geométrico do objeto (pivô default do spin).
export function objectCenter(obj) {
  switch (obj.type) {
    case 'poly': {
      const p = obj.points || [];
      let sx = 0, sy = 0;
      for (let i = 0; i < p.length; i++) { sx += p[i][0]; sy += p[i][1]; }
      const n = p.length || 1;
      return { x: sx / n, y: sy / n };
    }
    case 'rect':
    case 'zone':
      return { x: obj.x + obj.w / 2, y: obj.y + obj.h / 2 };
    case 'circle':
      return { x: obj.x, y: obj.y };
    case 'bar':
      return { x: (obj.x1 + obj.x2) / 2, y: (obj.y1 + obj.y2) / 2 };
    case 'spawn':
      return { x: obj.x + (obj.w || 0) / 2, y: obj.y };
    default:
      return { x: obj.x || 0, y: obj.y || 0 };
  }
}

// Transformação do objeto no instante `time` (move + spin).
// Ponto p do objeto vai para: rotate(p - pivô, angle) + pivô + (dx, dy).
export function objectTransform(obj, time) {
  const c = objectCenter(obj);
  const spin = obj.spin;
  const cx = spin && spin.cx != null ? spin.cx : c.x;
  const cy = spin && spin.cy != null ? spin.cy : c.y;
  let dx = 0, dy = 0, angle = 0;
  const move = obj.move;
  if (move && move.period > 0) {
    const s = Math.sin((2 * Math.PI * time) / move.period + (move.phase || 0));
    dx = (move.dx || 0) * s;
    dy = (move.dy || 0) * s;
  }
  if (spin) {
    angle = (spin.angle || 0) + (spin.speed || 0) * time;
    // swing: oscilação angular (gangorra/balanço da arena, vídeo) em torno do pivô
    if (spin.swing && spin.swing.period > 0)
      angle += (spin.swing.amp || 0) *
        Math.sin((2 * Math.PI * time) / spin.swing.period + (spin.swing.phase || 0));
  }
  return { dx, dy, angle, cx, cy };
}

// ---------------------------------------------------------------------------
// Construção do mundo
// ---------------------------------------------------------------------------

// Collider interno (pré-alocado). kind: 'poly' | 'circle'.
// Segmentos (arestas de poly/rect e barras) vivem em arrays planos do mundo
// e apontam para o collider dono (p/ velocidade do ponto de contato).
function makeCollider(obj) {
  const c = objectCenter(obj);
  const spin = obj.spin || null;
  const move = obj.move && obj.move.period > 0 ? obj.move : null;
  return {
    obj,
    kind: obj.type === 'circle' ? 'circle' : 'poly',
    dynamic: !!(move || (spin && (spin.speed || (spin.swing && spin.swing.amp)))),
    move, spin,
    cx: spin && spin.cx != null ? spin.cx : c.x, // pivô
    cy: spin && spin.cy != null ? spin.cy : c.y,
    // estado da transformação no instante atual (atualizado sem alocar):
    dx: 0, dy: 0, cos: 1, sin: 0, vx: 0, vy: 0, omega: 0,
    // poly:
    basePts: null, pts: null, nPts: 0, areaSign: 1,
    minX: 0, minY: 0, maxX: 0, maxY: 0,
    // circle:
    bx: obj.x || 0, by: obj.y || 0, x: obj.x || 0, y: obj.y || 0, r: obj.r || 0,
  };
}

// Atualiza dx/dy/cos/sin/vx/vy/omega do collider para o instante t.
function updateTransform(col, t) {
  const move = col.move;
  if (move) {
    const w = (2 * Math.PI) / move.period;
    const ph = w * t + (move.phase || 0);
    const s = Math.sin(ph), c = Math.cos(ph);
    col.dx = (move.dx || 0) * s;
    col.dy = (move.dy || 0) * s;
    col.vx = (move.dx || 0) * w * c;
    col.vy = (move.dy || 0) * w * c;
  } else {
    col.dx = 0; col.dy = 0; col.vx = 0; col.vy = 0;
  }
  const spin = col.spin;
  if (spin) {
    let a = (spin.angle || 0) + (spin.speed || 0) * t;
    col.omega = spin.speed || 0;
    if (spin.swing && spin.swing.period > 0) {
      const w = (2 * Math.PI) / spin.swing.period;
      const ph = w * t + (spin.swing.phase || 0);
      a += (spin.swing.amp || 0) * Math.sin(ph);
      col.omega += (spin.swing.amp || 0) * w * Math.cos(ph); // d(ângulo)/dt
    }
    col.cos = Math.cos(a);
    col.sin = Math.sin(a);
  } else {
    col.cos = 1; col.sin = 0; col.omega = 0;
  }
}

export function createWorld(stage, entries, opts) {
  opts = opts || {};
  const ballRadius = opts.ballRadius > 0 ? opts.ballRadius : 15;
  const rng = mulberry32(opts.seed != null ? opts.seed : 1);
  const objects = (stage && stage.objects) || [];

  const colliders = [];
  const zones = [];       // {kind,x,y,w,h}
  let spawn = null;

  // Segmentos planos (base = coords originais do objeto; cur = transformadas).
  const segBase = [];     // [x1,y1,x2,y2,half] por segmento, achatado na construção
  const segOwner = [];    // índice do collider dono

  const addSegment = (colIdx, x1, y1, x2, y2, half) => {
    segBase.push(x1, y1, x2, y2, half);
    segOwner.push(colIdx);
  };

  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    if (!obj || !obj.type) continue;
    if (obj.type === 'zone') {
      // Só finish (verde) age: tocou, sumiu, classificado. Zona 'danger'
      // (legado/editor) é só visual — vermelho no vídeo é barreira sólida.
      if (obj.kind === 'finish') {
        // zona pode se mover/girar junto com a arena (stage 4 do vídeo)
        zones.push({ kind: obj.kind, x: obj.x, y: obj.y, w: obj.w, h: obj.h, obj });
      }
      continue;
    }
    if (obj.type === 'spawn') { if (!spawn) spawn = obj; continue; }

    const col = makeCollider(obj);
    const colIdx = colliders.length;
    colliders.push(col);

    if (obj.type === 'circle') {
      // sem segmentos; colisão círculo-círculo direta
    } else if (obj.type === 'bar') {
      addSegment(colIdx, obj.x1, obj.y1, obj.x2, obj.y2, (obj.thick || 12) / 2);
      col.kind = 'bar'; // só segmentos, sem teste de interior
    } else {
      // poly ou rect -> polígono fechado (rect com angle vira 4 cantos)
      let pts;
      if (obj.type === 'rect') {
        const cx = obj.x + obj.w / 2, cy = obj.y + obj.h / 2;
        const hw = obj.w / 2, hh = obj.h / 2;
        const a = obj.angle || 0, ca = Math.cos(a), sa = Math.sin(a);
        pts = new Float64Array(8);
        const corners = [-hw, -hh, hw, -hh, hw, hh, -hw, hh];
        for (let k = 0; k < 4; k++) {
          const px = corners[k * 2], py = corners[k * 2 + 1];
          pts[k * 2] = cx + px * ca - py * sa;
          pts[k * 2 + 1] = cy + px * sa + py * ca;
        }
      } else {
        const p = obj.points || [];
        pts = new Float64Array(p.length * 2);
        for (let k = 0; k < p.length; k++) { pts[k * 2] = p[k][0]; pts[k * 2 + 1] = p[k][1]; }
      }
      col.kind = 'poly';
      col.basePts = pts;
      col.pts = new Float64Array(pts.length);
      col.nPts = pts.length / 2;
      // sinal da área (shoelace) p/ normal externa das arestas
      let area = 0;
      for (let k = 0; k < col.nPts; k++) {
        const j = (k + 1) % col.nPts;
        area += pts[k * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[k * 2 + 1];
      }
      col.areaSign = area >= 0 ? 1 : -1;
      for (let k = 0; k < col.nPts; k++) {
        const j = (k + 1) % col.nPts;
        addSegment(colIdx, pts[k * 2], pts[k * 2 + 1], pts[j * 2], pts[j * 2 + 1], 0);
      }
    }
  }

  const nSeg = segOwner.length;
  const world = {
    balls: [],
    time: 0,
    stage,
    events: [],
    finishedCount: 0,
    outCount: 0,
    ballRadius,
    speed: opts.speed > 0 ? opts.speed : 1,
    // --- internos (pré-alocados, reusados; não mexer de fora) ---
    _gravity: stage && stage.gravity != null ? stage.gravity : 1800,
    _rng: rng,
    _acc: 0,
    _finishOrder: 0,
    _dangerOrder: 0,
    _colliders: colliders,
    _zones: zones,
    _segBase: Float64Array.from(segBase),
    _segCur: new Float64Array(nSeg * 4),       // x1,y1,x2,y2 transformados
    _segHalf: new Float64Array(nSeg),
    _segAabb: new Float64Array(nSeg * 4),      // minX,minY,maxX,maxY (+folga)
    _segOwner: Int32Array.from(segOwner),
    _nSeg: nSeg,
    // spatial hash bolinha-bolinha (lista ligada head/next)
    _cell: Math.max(32, ballRadius * 2),
    _cols: 0, _rows: 0,
    _hashHead: null, _hashNext: null,
  };
  for (let s = 0; s < nSeg; s++) world._segHalf[s] = world._segBase[s * 5 + 4];
  world._cols = Math.ceil(ARENA_W / world._cell);
  world._rows = Math.ceil(ARENA_H / world._cell);
  world._hashHead = new Int32Array(world._cols * world._rows);
  world._hashNext = new Int32Array(Math.max(1, entries ? entries.length : 0));

  // Posição inicial de todos os colliders (t=0, inclui fase do move/spin.angle).
  for (let i = 0; i < colliders.length; i++) updateCollider(world, colliders[i], 0);
  updateSegments(world, true);

  // --- largada: grade hexagonal compacta no topo/centro, solta junta,
  // sem countdown (vídeo). spawn.y = centro da primeira fileira.
  const list = entries || [];
  const r = ballRadius;
  const sp = spawn || { x: ARENA_W / 2 - 390, y: 86, w: 780 };
  const spacing = r * 2 + 4;
  const rowH = spacing * 0.866;
  const cols = Math.max(1, Math.min(list.length || 1, Math.floor(((sp.w || 0) + 4) / spacing) || 1));
  const startY = Math.max(r + 4, sp.y);
  const startX = sp.x + ((sp.w || 0) - (cols - 1) * spacing) / 2;

  for (let i = 0; i < list.length; i++) {
    const col = i % cols;
    const row = (i / cols) | 0;
    let x = startX + col * spacing + (row % 2 ? spacing / 2 : 0) + (rng() - 0.5) * 5;
    let y = startY + row * rowH + (rng() - 0.5) * 3;
    if (x < r + 2) x = r + 2; else if (x > ARENA_W - r - 2) x = ARENA_W - r - 2;
    if (y < r + 2) y = r + 2; else if (y > ARENA_H - r - 2) y = ARENA_H - r - 2;
    world.balls.push({
      id: list[i].id,
      name: list[i].name,
      x, y,
      vx: (rng() - 0.5) * 40,
      vy: 0,
      r,
      angle: rng() * Math.PI * 2,
      state: 'run',
      finishOrder: 0,
      _still: 0,
      _stuck: 0,
      _bestY: y,
      _noProg: 0,
    });
  }
  return world;
}

// Atualiza geometria transformada de um collider (poly pts/AABB ou centro do círculo).
function updateCollider(world, col, t) {
  updateTransform(col, t);
  const cx = col.cx, cy = col.cy, dx = col.dx, dy = col.dy;
  const cos = col.cos, sin = col.sin;
  if (col.kind === 'circle') {
    const px = col.bx - cx, py = col.by - cy;
    col.x = cx + dx + px * cos - py * sin;
    col.y = cy + dy + px * sin + py * cos;
  } else if (col.kind === 'poly') {
    const base = col.basePts, pts = col.pts, n = col.nPts;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let k = 0; k < n; k++) {
      const px = base[k * 2] - cx, py = base[k * 2 + 1] - cy;
      const x = cx + dx + px * cos - py * sin;
      const y = cy + dy + px * sin + py * cos;
      pts[k * 2] = x; pts[k * 2 + 1] = y;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const pad = world.ballRadius + 2;
    col.minX = minX - pad; col.minY = minY - pad;
    col.maxX = maxX + pad; col.maxY = maxY + pad;
  }
}

// Recalcula segmentos transformados + AABB. all=true: todos; senão só os de
// colliders dinâmicos (estáticos já estão certos desde a construção).
function updateSegments(world, all) {
  const base = world._segBase, cur = world._segCur, aabb = world._segAabb;
  const owner = world._segOwner, colliders = world._colliders;
  const pad = world.ballRadius + 2;
  for (let s = 0; s < world._nSeg; s++) {
    const col = colliders[owner[s]];
    if (!all && !col.dynamic) continue;
    const cx = col.cx, cy = col.cy, dx = col.dx, dy = col.dy;
    const cos = col.cos, sin = col.sin;
    let px = base[s * 5] - cx, py = base[s * 5 + 1] - cy;
    const x1 = cx + dx + px * cos - py * sin;
    const y1 = cy + dy + px * sin + py * cos;
    px = base[s * 5 + 2] - cx; py = base[s * 5 + 3] - cy;
    const x2 = cx + dx + px * cos - py * sin;
    const y2 = cy + dy + px * sin + py * cos;
    cur[s * 4] = x1; cur[s * 4 + 1] = y1; cur[s * 4 + 2] = x2; cur[s * 4 + 3] = y2;
    const p = pad + world._segHalf[s];
    aabb[s * 4] = (x1 < x2 ? x1 : x2) - p;
    aabb[s * 4 + 1] = (y1 < y2 ? y1 : y2) - p;
    aabb[s * 4 + 2] = (x1 > x2 ? x1 : x2) + p;
    aabb[s * 4 + 3] = (y1 > y2 ? y1 : y2) + p;
  }
}

// ---------------------------------------------------------------------------
// Simulação
// ---------------------------------------------------------------------------

export function stepWorld(world, dt) {
  if (!(dt > 0)) return world;
  world._acc += dt * world.speed;
  let n = 0;
  while (world._acc >= STEP - 1e-9 && n < MAX_SUBSTEPS) {
    substep(world, STEP);
    world._acc -= STEP;
    n++;
  }
  if (n === MAX_SUBSTEPS) world._acc = 0; // descarta o excedente (sem espiral)
  else if (world._acc < 0) world._acc = 0;
  return world;
}

function substep(world, h) {
  world.time += h;
  const t = world.time;
  const colliders = world._colliders;
  let anyDynamic = false;
  for (let i = 0; i < colliders.length; i++) {
    if (colliders[i].dynamic) { updateCollider(world, colliders[i], t); anyDynamic = true; }
  }
  if (anyDynamic) updateSegments(world, false);

  const balls = world.balls;
  const g = world._gravity;

  // integra
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.state !== 'run') continue;
    b.vy += g * h;
    const sp2 = b.vx * b.vx + b.vy * b.vy;
    if (sp2 > MAX_SPEED * MAX_SPEED) {
      const k = MAX_SPEED / Math.sqrt(sp2);
      b.vx *= k; b.vy *= k;
    }
    b.x += b.vx * h;
    b.y += b.vy * h;
    b.angle += (b.vx / b.r) * h; // rolamento
  }

  collideWalls(world);
  collideSolids(world);
  collideBalls(world);
  collideSolids(world); // 2ª passada: empurrão bolinha-bolinha não enfia em sólido
  collideWalls(world);
  checkZones(world);
  antiStuck(world, h);
}

function collideWalls(world) {
  const balls = world.balls;
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.state !== 'run') continue;
    const r = b.r;
    if (b.x < r) {
      b.x = r;
      if (b.vx < 0) b.vx = b.vx < -BOUNCE_MIN_VN ? -b.vx * RESTITUTION : 0;
      b.vy -= b.vy * TANGENT_FRICTION;
    } else if (b.x > ARENA_W - r) {
      b.x = ARENA_W - r;
      if (b.vx > 0) b.vx = b.vx > BOUNCE_MIN_VN ? -b.vx * RESTITUTION : 0;
      b.vy -= b.vy * TANGENT_FRICTION;
    }
    if (b.y < r) {
      b.y = r;
      if (b.vy < 0) b.vy = b.vy < -BOUNCE_MIN_VN ? -b.vy * RESTITUTION : 0;
      b.vx -= b.vx * TANGENT_FRICTION;
    } else if (b.y > ARENA_H - r) {
      b.y = ARENA_H - r;
      if (b.vy > 0) b.vy = b.vy > BOUNCE_MIN_VN ? -b.vy * RESTITUTION : 0;
      b.vx -= b.vx * TANGENT_FRICTION;
    }
  }
}

// Resposta de contato: normal (nx,ny) unitária apontando p/ fora do sólido,
// ponto de contato (px,py), collider dono (velocidade da superfície).
function contactResponse(b, nx, ny, px, py, col) {
  // velocidade da superfície no ponto: translação + omega × (p - pivô atual)
  let svx = 0, svy = 0;
  if (col) {
    svx = col.vx - col.omega * (py - (col.cy + col.dy));
    svy = col.vy + col.omega * (px - (col.cx + col.dx));
  }
  let rvx = b.vx - svx, rvy = b.vy - svy;
  const vn = rvx * nx + rvy * ny;
  if (vn < 0) {
    const e = vn < -BOUNCE_MIN_VN ? RESTITUTION : 0;
    rvx -= (1 + e) * vn * nx;
    rvy -= (1 + e) * vn * ny;
    // atrito tangencial leve
    const vn2 = rvx * nx + rvy * ny;
    const tx = rvx - vn2 * nx, ty = rvy - vn2 * ny;
    rvx -= tx * TANGENT_FRICTION;
    rvy -= ty * TANGENT_FRICTION;
    b.vx = rvx + svx;
    b.vy = rvy + svy;
  }
}

function collideSolids(world) {
  const balls = world.balls;
  const colliders = world._colliders;

  // 1) centro dentro de poly/rect (ex.: spawn sobreposto, empurrão p/ dentro):
  //    expulsa pela aresta mais próxima, na normal externa.
  for (let c = 0; c < colliders.length; c++) {
    const col = colliders[c];
    if (col.kind !== 'poly') continue;
    const pts = col.pts, n = col.nPts;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (b.state !== 'run') continue;
      if (b.x < col.minX || b.x > col.maxX || b.y < col.minY || b.y > col.maxY) continue;
      // point-in-polygon (ray cast)
      let inside = false;
      for (let k = 0, j = n - 1; k < n; j = k++) {
        const xk = pts[k * 2], yk = pts[k * 2 + 1];
        const xj = pts[j * 2], yj = pts[j * 2 + 1];
        if ((yk > b.y) !== (yj > b.y) &&
            b.x < ((xj - xk) * (b.y - yk)) / (yj - yk) + xk) inside = !inside;
      }
      if (!inside) continue;
      // aresta mais próxima
      let bestD2 = Infinity, bestNx = 0, bestNy = -1, bestPx = b.x, bestPy = b.y;
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n;
        const x1 = pts[k * 2], y1 = pts[k * 2 + 1];
        const ex = pts[j * 2] - x1, ey = pts[j * 2 + 1] - y1;
        const len2 = ex * ex + ey * ey || 1;
        let u = ((b.x - x1) * ex + (b.y - y1) * ey) / len2;
        u = u < 0 ? 0 : u > 1 ? 1 : u;
        const px = x1 + ex * u, py = y1 + ey * u;
        const ddx = b.x - px, ddy = b.y - py;
        const d2 = ddx * ddx + ddy * ddy;
        if (d2 < bestD2) {
          bestD2 = d2; bestPx = px; bestPy = py;
          const len = Math.sqrt(len2);
          // normal externa conforme o sentido (winding) do polígono
          bestNx = (col.areaSign * ey) / len;
          bestNy = (-col.areaSign * ex) / len;
        }
      }
      b.x = bestPx + bestNx * b.r;
      b.y = bestPy + bestNy * b.r;
      contactResponse(b, bestNx, bestNy, bestPx, bestPy, col);
    }
  }

  // 2) círculo vs segmentos (arestas de poly/rect half=0, barras half=thick/2)
  const cur = world._segCur, aabb = world._segAabb, half = world._segHalf;
  const owner = world._segOwner;
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.state !== 'run') continue;
    for (let s = 0; s < world._nSeg; s++) {
      if (b.x < aabb[s * 4] || b.x > aabb[s * 4 + 2] ||
          b.y < aabb[s * 4 + 1] || b.y > aabb[s * 4 + 3]) continue;
      const x1 = cur[s * 4], y1 = cur[s * 4 + 1];
      const ex = cur[s * 4 + 2] - x1, ey = cur[s * 4 + 3] - y1;
      const len2 = ex * ex + ey * ey || 1;
      let u = ((b.x - x1) * ex + (b.y - y1) * ey) / len2;
      u = u < 0 ? 0 : u > 1 ? 1 : u;
      const px = x1 + ex * u, py = y1 + ey * u;
      let nx = b.x - px, ny = b.y - py;
      const rr = b.r + half[s];
      const d2 = nx * nx + ny * ny;
      if (d2 >= rr * rr) continue;
      let d = Math.sqrt(d2);
      if (d < 1e-6) {
        // centro sobre o segmento: normal perpendicular contra a velocidade
        const len = Math.sqrt(len2);
        nx = -ey / len; ny = ex / len;
        if (nx * b.vx + ny * b.vy > 0) { nx = -nx; ny = -ny; }
        d = 0;
      } else {
        nx /= d; ny /= d;
      }
      b.x = px + nx * rr;
      b.y = py + ny * rr;
      contactResponse(b, nx, ny, px, py, colliders[owner[s]]);
    }
  }

  // 3) círculo vs círculo sólido
  for (let c = 0; c < colliders.length; c++) {
    const col = colliders[c];
    if (col.kind !== 'circle') continue;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (b.state !== 'run') continue;
      let nx = b.x - col.x, ny = b.y - col.y;
      const rr = b.r + col.r;
      if (nx > rr || nx < -rr || ny > rr || ny < -rr) continue;
      const d2 = nx * nx + ny * ny;
      if (d2 >= rr * rr) continue;
      let d = Math.sqrt(d2);
      if (d < 1e-6) { nx = 0; ny = -1; d = 0; } else { nx /= d; ny /= d; }
      const px = col.x + nx * col.r, py = col.y + ny * col.r;
      b.x = col.x + nx * rr;
      b.y = col.y + ny * rr;
      contactResponse(b, nx, ny, px, py, col);
    }
  }
}

// Bolinha-bolinha via spatial hash (head/next pré-alocados).
function collideBalls(world) {
  const balls = world.balls;
  const head = world._hashHead, next = world._hashNext;
  const cell = world._cell, cols = world._cols, rows = world._rows;
  head.fill(-1);
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.state !== 'run') { next[i] = -1; continue; }
    let cx = (b.x / cell) | 0, cy = (b.y / cell) | 0;
    cx = cx < 0 ? 0 : cx >= cols ? cols - 1 : cx;
    cy = cy < 0 ? 0 : cy >= rows ? rows - 1 : cy;
    const idx = cy * cols + cx;
    next[i] = head[idx];
    head[idx] = i;
  }
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    if (a.state !== 'run') continue;
    let cx = (a.x / cell) | 0, cy = (a.y / cell) | 0;
    cx = cx < 0 ? 0 : cx >= cols ? cols - 1 : cx;
    cy = cy < 0 ? 0 : cy >= rows ? rows - 1 : cy;
    const x0 = cx > 0 ? cx - 1 : 0, x1 = cx < cols - 1 ? cx + 1 : cols - 1;
    const y0 = cy > 0 ? cy - 1 : 0, y1 = cy < rows - 1 ? cy + 1 : rows - 1;
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        let j = head[gy * cols + gx];
        while (j !== -1) {
          if (j > i) resolvePair(a, balls[j]);
          j = next[j];
        }
      }
    }
  }
}

function resolvePair(a, b) {
  let nx = b.x - a.x, ny = b.y - a.y;
  const rr = a.r + b.r;
  if (nx > rr || nx < -rr || ny > rr || ny < -rr) return;
  const d2 = nx * nx + ny * ny;
  if (d2 >= rr * rr) return;
  let d = Math.sqrt(d2);
  if (d < 1e-6) { nx = 1; ny = 0; d = 0; } else { nx /= d; ny /= d; }
  const push = (rr - d) / 2;
  a.x -= nx * push; a.y -= ny * push;
  b.x += nx * push; b.y += ny * push;
  // impulso de massas iguais
  const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
  const vn = rvx * nx + rvy * ny;
  if (vn < 0) {
    const e = vn < -BOUNCE_MIN_VN ? RESTITUTION : 0;
    const jimp = (-(1 + e) * vn) / 2;
    a.vx -= jimp * nx; a.vy -= jimp * ny;
    b.vx += jimp * nx; b.vy += jimp * ny;
    // atrito tangencial leve entre bolinhas
    const tx = rvx - vn * nx, ty = rvy - vn * ny;
    const f = TANGENT_FRICTION / 2;
    a.vx += tx * f; a.vy += ty * f;
    b.vx -= tx * f; b.vy -= ty * f;
  }
}

// Zona verde: toque do círculo com o retângulo = classificado e some
// (state 'finished', render não desenha). Gera evento 'finish'.
function checkZones(world) {
  const zones = world._zones;
  if (!zones.length) return;
  const balls = world.balls;
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.state !== 'run') continue;
    for (let z = 0; z < zones.length; z++) {
      const zn = zones[z];
      // leva a bolinha p/ o espaço base da zona (inverso de move/spin/swing)
      let bx = b.x, by = b.y;
      const zo = zn.obj;
      if (zo && (zo.move || zo.spin)) {
        const tr = objectTransform(zo, world.time);
        bx -= tr.dx; by -= tr.dy;
        if (tr.angle) {
          const px = bx - tr.cx, py = by - tr.cy;
          const ca = Math.cos(-tr.angle), sa = Math.sin(-tr.angle);
          bx = tr.cx + px * ca - py * sa;
          by = tr.cy + px * sa + py * ca;
        }
      }
      const qx = bx < zn.x ? zn.x : bx > zn.x + zn.w ? zn.x + zn.w : bx;
      const qy = by < zn.y ? zn.y : by > zn.y + zn.h ? zn.y + zn.h : by;
      const ddx = bx - qx, ddy = by - qy;
      if (ddx * ddx + ddy * ddy <= b.r * b.r) {
        b.state = 'finished';
        b.finishOrder = ++world._finishOrder;
        world.finishedCount++;
        b.vx = 0; b.vy = 0;
        world.events.push({ type: 'finish', id: b.id, order: b.finishOrder });
        break;
      }
    }
  }
}

function antiStuck(world, h) {
  const balls = world.balls;
  const rng = world._rng;
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.state !== 'run') continue;
    if (b.y > b._bestY + 12) { b._bestY = b.y; b._noProg = 0; }
    else b._noProg += h;
    if (b.vx * b.vx + b.vy * b.vy < STUCK_SPEED * STUCK_SPEED) b._still += h;
    else b._still = 0;
    if (b._still >= STUCK_TIME || b._noProg >= NO_PROGRESS_TIME) {
      b._still = 0;
      b._noProg = 0;
      b._bestY = b.y;
      b._stuck++;
      const scale = 1 + Math.min(b._stuck - 1, 4) * 0.5;
      let dir = ARENA_W / 2 - b.x;
      dir = dir > 40 ? 1 : dir < -40 ? -1 : rng() < 0.5 ? -1 : 1;
      b.vx += dir * 180 * scale + (rng() - 0.5) * 60;
      b.vy -= 170 * scale;
    }
  }
}
