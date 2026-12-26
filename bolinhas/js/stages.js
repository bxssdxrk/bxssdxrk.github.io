// stages.js — arenas embutidas (coords lógicas 1600x900) + validação/clone.
// Formato (REBUILD2): {version:1,name,gravity:1800,objects:[...]}
// Objetos: poly/rect/circle/bar sólidos, zone finish|danger, spawn.
// rect/zone/spawn: x,y = canto superior esquerdo (spawn: x..x+w na altura y).
// circle: x,y = centro. bar: x1,y1 -> x2,y2 com espessura thick.
// move:{dx,dy,period,phase} oscila senoidal; spin:{cx,cy,speed,angle} rad/s.

export const STAGE_W = 1600;
export const STAGE_H = 900;
export const COLORS = {
  frame: '#333333', solid: '#666666', dark: '#333333', mid: '#666666',
  light: '#666666', bar: '#666666', finish: '#76fc4d', danger: '#ea3323',
};

// ---------- helpers de construção (geram objetos JSON puros) ----------
const r = (n) => Math.round(n);
const poly = (points, color = COLORS.solid, extra = {}) =>
  ({ type: 'poly', points: points.map(([x, y]) => [r(x), r(y)]), color, ...extra });
const circle = (x, y, rad, color = COLORS.mid, extra = {}) =>
  ({ type: 'circle', x: r(x), y: r(y), r: r(rad), color, ...extra });
const bar = (x1, y1, x2, y2, thick = 24, color = COLORS.bar, extra = {}) =>
  ({ type: 'bar', x1: r(x1), y1: r(y1), x2: r(x2), y2: r(y2), thick, color, ...extra });
const finish = (x, y, w, h) => ({ type: 'zone', kind: 'finish', x: r(x), y: r(y), w: r(w), h: r(h) });
const danger = (x, y, w, h) => ({ type: 'zone', kind: 'danger', x: r(x), y: r(y), w: r(w), h: r(h) });
const spawn = (x, y, w) => ({ type: 'spawn', x: r(x), y: r(y), w: r(w) });
const stage = (name, objects) => ({ version: 1, name, gravity: 1800, objects });

// Moldura cinza grossa (28px) como nas screenshots. bottom: trechos [x1,x2]
// do rodapé; sem rodapé onde a faixa verde encosta no fundo.
function frame(bottom = []) {
  const c = COLORS.frame, W = STAGE_W, H = STAGE_H, t = 28;
  const objs = [
    poly([[0, 0], [W, 0], [W, t], [0, t]], c),
    poly([[0, 0], [t, 0], [t, H], [0, H]], c),
    poly([[W - t, 0], [W, 0], [W, H], [W - t, H]], c),
  ];
  for (const [x1, x2] of bottom) objs.push(poly([[x1, H - t], [x2, H - t], [x2, H], [x1, H]], c));
  return objs;
}

// Arena oval (STAGE 4/28): 4 polígonos de canto cuja borda interna é o arco
// da elipse — fora da elipse é cinza chapado, igual à referência.
function ellipseCorners(cx = 800, cy = 450, rx = 772, ry = 422) {
  const arc = (a0, a1) => {
    const pts = [], n = 14;
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * (i / n);
      const c = Math.cos(a), s = Math.sin(a), e = 0.7; // superelipse = cápsula
      pts.push([cx + rx * Math.sign(c) * Math.abs(c) ** e,
                cy + ry * Math.sign(s) * Math.abs(s) ** e]);
    }
    return pts;
  };
  const P = Math.PI, c = '#333333';
  return [
    poly([[0, 0], [cx, 0], ...arc(-P / 2, -P), [0, cy]], c),
    poly([[STAGE_W, 0], [cx, 0], ...arc(-P / 2, 0), [STAGE_W, cy]], c),
    poly([[0, STAGE_H], [cx, STAGE_H], ...arc(P / 2, P), [0, cy]], c),
    poly([[STAGE_W, STAGE_H], [cx, STAGE_H], ...arc(P / 2, 0), [STAGE_W, cy]], c),
  ];
}

// Curva quadrática amostrada (rampas/tigelas com muitos pontos).
function quad(p0, p1, p2, n = 16) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
              u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]);
  }
  return pts;
}

// V (chevron) do STAGE 69: pontas em cy-85, fundo externo cy+95.
const vShape = (cx, cy, color = COLORS.light) => poly([
  [cx - 120, cy - 85], [cx, cy + 95], [cx + 120, cy - 85],
  [cx + 68, cy - 85], [cx, cy + 30], [cx - 68, cy - 85],
], color);

// ---------- as 9 arenas das screenshots ----------

// STAGE 4 — oval, cunha invertida no topo, telhado largo no meio, pilar
// embaixo e a barrinha verde vertical entre os dois ápices (finish).
const stage4 = stage('Stage 4', [
  ...ellipseCorners(),
  poly([[440, 40], [1160, 40], [800, 180]], COLORS.solid),            // cunha do topo
  poly([[800, 292], [1110, 422], [490, 422]], COLORS.solid),          // telhado
  poly([[824, 508], [848, 480], [872, 508], [872, 868], [824, 868]], COLORS.mid), // pilar
  finish(787, 188, 26, 98),                                          // barra verde central
  spawn(920, 160, 360),
]);

// STAGE 12 — círculo grande no centro, cunhas laterais no meio e plataforma
// trapezoidal embaixo com verde nos dois cantos inferiores.
const stage12 = stage('Stage 12', [
  ...frame(),
  poly([[28, 350], [250, 412], [28, 475]], COLORS.solid),             // cunha esquerda
  poly([[1572, 350], [1350, 412], [1572, 475]], COLORS.solid),        // cunha direita
  circle(812, 592, 105, COLORS.light),                                // círculo central
  poly([[272, 800], [1328, 800], [1368, 900], [232, 900]], COLORS.solid), // plataforma
  finish(28, 828, 238, 72),
  finish(1334, 828, 238, 72),
  spawn(400, 80, 800),
]);

// STAGE 28 — oval, dois triângulos embaixo formando o funil p/ a faixa verde.
const stage28 = stage('Stage 28', [
  ...ellipseCorners(),
  poly([[856, 608], [856, 870], [738, 870]], COLORS.mid),             // triângulo esquerdo
  poly([[1125, 608], [1242, 870], [1125, 870]], COLORS.mid),          // triângulo direito
  finish(856, 836, 269, 34),
  spawn(500, 92, 600),
]);

// STAGE 62 — rampas finas laterais, semicírculos vermelhos nas paredes,
// montanha escalonada no centro e verde nos cantos de baixo.
const stage62 = stage('Stage 62', [
  ...frame(),
  poly([[28, 295], [645, 390], [28, 390]], COLORS.solid),             // rampa esquerda
  poly([[1572, 295], [955, 390], [1572, 390]], COLORS.solid),         // rampa direita
  // montanha escalonada (perfil simétrico)
  poly([[490, 900], [548, 842], [548, 768], [638, 768], [716, 690], [716, 640],
        [774, 640], [800, 598], [826, 640], [884, 640], [884, 690], [962, 768],
        [1052, 768], [1052, 842], [1110, 900]], COLORS.light),
  circle(28, 665, 150, COLORS.danger),                                // semicírculo vermelho
  circle(1572, 665, 150, COLORS.danger),
  danger(0, 610, 180, 110),                                           // mata ao encostar no vermelho
  danger(1420, 610, 180, 110),
  finish(28, 855, 478, 45),
  finish(1094, 855, 478, 45),
  spawn(450, 80, 700),
]);

// STAGE 67 — rampa gigante à esquerda, dois triângulos invertidos e um
// triângulo em pé canalizando p/ os bolsões verdes de baixo.
const stage67 = stage('Stage 67', [
  ...frame(),
  poly([[28, 425], [735, 590], [855, 900], [28, 900]], COLORS.light), // rampa gigante
  poly([[830, 590], [1045, 590], [937, 862]], COLORS.light),          // invertido 1
  poly([[1145, 600], [1305, 900], [985, 900]], COLORS.light),         // em pé
  poly([[1235, 590], [1572, 590], [1400, 862]], COLORS.light),        // invertido 2 (na parede)
  finish(858, 860, 124, 40),
  finish(1308, 860, 264, 40),
  spawn(350, 80, 900),
]);

// STAGE 68 — rampas curvas (tigela) em cima, morros embaixo com funil
// estreito p/ o verde central e faixas vermelhas nas laterais.
function curvedRamp(mirror) {
  const m = ([x, y]) => (mirror ? [STAGE_W - x, y] : [x, y]);
  const top = quad([28, 275], [350, 432], [655, 445]);
  const bottom = quad([655, 500], [350, 488], [28, 402]);
  return poly([...top, ...bottom].map(m), COLORS.solid);
}
function mound(mirror) {
  const m = ([x, y]) => (mirror ? [STAGE_W - x, y] : [x, y]);
  const curve = quad([552, 626], [700, 700], [745, 788], 12);
  return poly([[28, 900], [28, 792], [330, 655], ...curve, [745, 900]].map(m), COLORS.solid);
}
const stage68 = stage('Stage 68', [
  ...frame(),
  curvedRamp(false), curvedRamp(true),
  mound(false), mound(true),
  circle(600, 662, 42, COLORS.mid),                                   // bolão cinza na tigela
  circle(985, 700, 36, COLORS.mid),
  poly([[28, 440], [110, 440], [110, 695], [28, 780]], COLORS.danger),   // vermelho lateral
  poly([[1572, 440], [1490, 440], [1490, 695], [1572, 780]], COLORS.danger),
  danger(28, 440, 82, 240),
  danger(1490, 440, 82, 240),
  finish(745, 860, 110, 40),
  spawn(400, 80, 800),
]);

// STAGE 69 — fileiras de Vs desencontradas sobre a faixa verde inteira.
const stage69 = stage('Stage 69', [
  ...frame(),
  ...[160, 480, 800, 1120, 1440].map((cx) => vShape(cx, 425)),
  ...[320, 640, 960, 1280].map((cx) => vShape(cx, 700)),
  finish(28, 862, 1544, 38),
  spawn(300, 80, 1000),
]);

// STAGE 70 — triângulos laterais, grade de pinos (plinko) e faixas
// verde/vermelho alternadas embaixo separadas por pegs.
function stage70Objects() {
  const objs = [
    ...frame(),
    poly([[28, 335], [485, 400], [28, 785]], COLORS.solid),
    poly([[1572, 335], [1115, 400], [1572, 785]], COLORS.solid),
  ];
  const rows = [
    [455, [560, 720, 880, 1040]],
    [550, [480, 640, 800, 960, 1120]],
    [645, [400, 560, 720, 880, 1040, 1200]],
    [750, [320, 480, 640, 800, 960, 1120, 1280]],
  ];
  for (const [y, xs] of rows) for (const x of xs) objs.push(circle(x, y, 26, COLORS.dark));
  const pegs = [405, 570, 735, 900, 1065, 1230];
  const edges = [28, ...pegs, 1572];
  for (let i = 0; i < edges.length - 1; i++) {
    const x1 = edges[i] + (i === 0 ? 0 : 9), x2 = edges[i + 1] - (i === edges.length - 2 ? 0 : 9);
    objs.push(i % 2 === 0 ? finish(x1, 860, x2 - x1, 40) : danger(x1, 860, x2 - x1, 40));
  }
  for (const x of pegs) objs.push(bar(x, 840, x, 900, 16, COLORS.solid));
  objs.push(spawn(450, 80, 700));
  return objs;
}
const stage70 = stage('Stage 70', stage70Objects());

// STAGE 73 — duas tigelas embaixo com cúspides, verde no vão central e
// barras diagonais flutuando sobre as tigelas.
function bowl(mirror) {
  const m = ([x, y]) => (mirror ? [STAGE_W - x, y] : [x, y]);
  const arcPts = quad([28, 698], [360, 972], [690, 745], 20);
  return poly([...arcPts, [690, 900], [28, 900]].map(m), COLORS.solid);
}
const stage73 = stage('Stage 73', [
  ...frame(),
  bowl(false), bowl(true),
  bar(225, 708, 398, 568, 16, COLORS.bar),
  bar(1375, 708, 1202, 568, 16, COLORS.bar),
  finish(690, 860, 220, 40),
  spawn(400, 80, 800),
]);

// ---------- 6 extras no mesmo estilo ----------

// Funil: duas rampas largas canalizando p/ o vão central; vermelho nos cantos.
const extraFunil = stage('Funil', [
  ...frame(),
  poly([[28, 300], [700, 520], [700, 590], [28, 430]], COLORS.solid),
  poly([[1572, 300], [900, 520], [900, 590], [1572, 430]], COLORS.solid),
  poly([[800, 688], [925, 805], [675, 805]], COLORS.mid),             // triângulo sob o vão
  danger(28, 862, 520, 38),
  danger(1052, 862, 520, 38),
  finish(548, 862, 504, 38),
  spawn(400, 80, 800),
]);

// Escadaria: plataformas alternadas descendo em zigue-zague até o verde.
const extraEscadaria = stage('Escadaria', [
  ...frame(),
  bar(28, 268, 980, 330, 26, COLORS.mid),
  bar(620, 492, 1572, 430, 26, COLORS.mid),
  bar(28, 618, 980, 682, 26, COLORS.mid),
  circle(1250, 298, 34, COLORS.dark),
  danger(28, 862, 620, 38),
  finish(648, 862, 924, 38),
  spawn(120, 80, 620),
]);

// Roleta (móvel): barra giratória no centro, cunhas laterais, vermelho no meio.
const extraRoleta = stage('Roleta', [
  ...frame(),
  poly([[28, 360], [460, 450], [28, 540]], COLORS.solid),
  poly([[1572, 360], [1140, 450], [1572, 540]], COLORS.solid),
  bar(540, 450, 1060, 450, 26, COLORS.light,
    { spin: { cx: 800, cy: 450, speed: 0.9, angle: 0 } }),
  circle(800, 450, 30, COLORS.dark),
  danger(650, 862, 300, 38),
  finish(28, 862, 560, 38),
  finish(1012, 862, 560, 38),
  spawn(450, 80, 700),
]);

// Plataforma Móvel (móvel): plataforma que oscila na horizontal sob rampas.
const extraPlataforma = stage('Plataforma Móvel', [
  ...frame(),
  poly([[28, 280], [560, 430], [28, 430]], COLORS.solid),
  poly([[1572, 280], [1040, 430], [1572, 430]], COLORS.solid),
  poly([[630, 620], [970, 620], [970, 652], [630, 652]], COLORS.light,
    { move: { dx: 260, dy: 0, period: 4, phase: 0 } }),
  danger(28, 862, 470, 38),
  danger(1102, 862, 470, 38),
  finish(498, 862, 604, 38),
  spawn(450, 80, 700),
]);

// Cascata: pinos desencontrados + Vs embaixo, verde inteiro no fundo.
function cascataObjects() {
  const objs = [...frame()];
  const rows = [
    [330, [320, 560, 800, 1040, 1280]],
    [450, [440, 680, 920, 1160]],
    [570, [320, 560, 800, 1040, 1280]],
  ];
  for (const [y, xs] of rows) for (const x of xs) objs.push(circle(x, y, 26, COLORS.dark));
  for (const cx of [400, 800, 1200]) objs.push(vShape(cx, 740));
  objs.push(finish(28, 862, 1544, 38), spawn(400, 80, 800));
  return objs;
}
const extraCascata = stage('Cascata', cascataObjects());

// Zigue-zague: barras diagonais alternadas + círculo central embaixo.
const extraZigue = stage('Zigue-zague', [
  ...frame(),
  bar(120, 300, 760, 430, 24, COLORS.mid),
  bar(1480, 300, 840, 430, 24, COLORS.mid),
  bar(120, 560, 700, 690, 24, COLORS.mid),
  bar(1480, 560, 900, 690, 24, COLORS.mid),
  circle(800, 760, 58, COLORS.light),
  finish(28, 862, 1544, 38),
  spawn(450, 80, 700),
]);

export const BUILTIN_STAGES = [
  stage4, stage12, stage28, stage62, stage67, stage68, stage69, stage70, stage73,
  extraFunil, extraEscadaria, extraRoleta, extraPlataforma, extraCascata, extraZigue,
];

// ---------- clone / parse / validação ----------
export function cloneStage(s) {
  return typeof structuredClone === 'function'
    ? structuredClone(s)
    : JSON.parse(JSON.stringify(s));
}

export function stageFromJSON(json) {
  const s = typeof json === 'string' ? JSON.parse(json) : cloneStage(json);
  const { ok, errors } = validateStage(s);
  if (!ok) throw new Error('Stage inválida: ' + errors.join('; '));
  return s;
}

const TYPES = new Set(['poly', 'rect', 'circle', 'bar', 'zone', 'spawn']);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const inBounds = (x, y) => x >= -60 && x <= STAGE_W + 60 && y >= -60 && y <= STAGE_H + 60;

function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function distToSeg(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}
// Ponto dentro de um sólido (p/ checar spawn livre)?
function pointInSolid(x, y, o) {
  switch (o.type) {
    case 'poly': return pointInPoly(x, y, o.points);
    case 'circle': return Math.hypot(x - o.x, y - o.y) < o.r;
    case 'bar': return distToSeg(x, y, o.x1, o.y1, o.x2, o.y2) < o.thick / 2;
    case 'rect': {
      const a = -(o.angle || 0), cx = o.x + o.w / 2, cy = o.y + o.h / 2;
      const lx = (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a);
      const ly = (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a);
      return Math.abs(lx) < o.w / 2 && Math.abs(ly) < o.h / 2;
    }
    default: return false;
  }
}

export function validateStage(s) {
  const errors = [];
  const err = (m) => errors.push(m);
  if (!s || typeof s !== 'object' || Array.isArray(s)) return { ok: false, errors: ['stage não é um objeto'] };
  if (s.version !== undefined && s.version !== 1) err('version deve ser 1');
  if (typeof s.name !== 'string' || !s.name.trim()) err('name vazio');
  if (!num(s.gravity) || s.gravity <= 0 || s.gravity > 10000) err('gravity inválida');
  if (!Array.isArray(s.objects) || s.objects.length === 0) {
    err('objects vazio');
    return { ok: false, errors };
  }
  if (s.objects.length > 400) err('objects demais (>400)');

  let spawns = 0, finishes = 0;
  const solids = [], spawnObjs = [];
  s.objects.forEach((o, i) => {
    const at = `objects[${i}]`;
    if (!o || typeof o !== 'object' || !TYPES.has(o.type)) { err(`${at}: type inválido`); return; }
    if (o.move !== undefined) {
      const m = o.move;
      if (!m || !num(m.dx) || !num(m.dy) || !num(m.period) || m.period <= 0 || !num(m.phase ?? 0))
        err(`${at}: move inválido`);
    }
    if (o.spin !== undefined) {
      const sp = o.spin;
      if (!sp || !num(sp.speed) || sp.speed === 0 || Math.abs(sp.speed) > 20 ||
          (sp.cx !== undefined && !num(sp.cx)) || (sp.cy !== undefined && !num(sp.cy)) ||
          (sp.angle !== undefined && !num(sp.angle))) err(`${at}: spin inválido`);
    }
    switch (o.type) {
      case 'poly': {
        if (!Array.isArray(o.points) || o.points.length < 3) { err(`${at}: poly precisa de >=3 pontos`); break; }
        let area2 = 0;
        o.points.forEach((p, j) => {
          if (!Array.isArray(p) || !num(p[0]) || !num(p[1])) err(`${at}: ponto ${j} inválido`);
          else if (!inBounds(p[0], p[1])) err(`${at}: ponto ${j} fora da arena`);
          const q = o.points[(j + 1) % o.points.length];
          if (Array.isArray(p) && Array.isArray(q) && num(p[0]) && num(q[1])) area2 += p[0] * q[1] - q[0] * p[1];
        });
        if (Math.abs(area2) < 200) err(`${at}: poly degenerado (área ~0)`);
        solids.push(o);
        break;
      }
      case 'rect':
        if (![o.x, o.y, o.w, o.h].every(num) || o.w <= 0 || o.h <= 0) err(`${at}: rect inválido`);
        else if (!inBounds(o.x, o.y) || !inBounds(o.x + o.w, o.y + o.h)) err(`${at}: rect fora da arena`);
        solids.push(o);
        break;
      case 'circle':
        if (![o.x, o.y, o.r].every(num) || o.r < 6 || o.r > 450) err(`${at}: circle inválido`);
        else if (!inBounds(o.x, o.y)) err(`${at}: circle fora da arena`);
        solids.push(o);
        break;
      case 'bar':
        if (![o.x1, o.y1, o.x2, o.y2, o.thick].every(num) || o.thick < 4 || o.thick > 120 ||
            Math.hypot(o.x2 - o.x1, o.y2 - o.y1) < 10) err(`${at}: bar inválida`);
        else if (!inBounds(o.x1, o.y1) || !inBounds(o.x2, o.y2)) err(`${at}: bar fora da arena`);
        solids.push(o);
        break;
      case 'zone':
        if (o.kind !== 'finish' && o.kind !== 'danger') err(`${at}: zone kind inválido`);
        if (![o.x, o.y, o.w, o.h].every(num) || o.w < 12 || o.h < 12) err(`${at}: zone pequena demais`);
        else if (!inBounds(o.x, o.y) || !inBounds(o.x + o.w, o.y + o.h)) err(`${at}: zone fora da arena`);
        if (o.kind === 'finish') {
          finishes++;
          if (num(o.w) && num(o.h) && Math.max(o.w, o.h) < 50) err(`${at}: finish pequeno demais`);
        }
        break;
      case 'spawn':
        spawns++;
        if (![o.x, o.y, o.w].every(num) || o.w < 60) err(`${at}: spawn inválido`);
        else if (!inBounds(o.x, o.y) || !inBounds(o.x + o.w, o.y)) err(`${at}: spawn fora da arena`);
        spawnObjs.push(o);
        break;
    }
  });

  if (spawns === 0) err('sem spawn');
  if (finishes === 0) err('sem zona finish');
  // Spawn livre: nenhum ponto amostrado da área de largada dentro de sólido.
  for (const sp of spawnObjs) {
    if (![sp.x, sp.y, sp.w].every(num)) continue;
    for (let x = sp.x; x <= sp.x + sp.w; x += 30) {
      if (solids.some((o) => pointInSolid(x, sp.y, o))) {
        err(`spawn obstruído em x=${Math.round(x)}`);
        break;
      }
    }
  }
  return { ok: errors.length === 0, errors };
}
