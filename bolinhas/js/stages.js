// stages.js — arenas embutidas (coords lógicas 1600x900) + validação/clone.
// Formato (REBUILD2): {version:1,name,gravity:1800,objects:[...]}
// Objetos: poly/rect/circle/bar sólidos (vermelho = sólido, não elimina),
// zone finish (verde: tocou, sumiu, classificado), spawn (topo da grade hex).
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

// ---------- arenas embutidas (vídeo assistido, docs/video-watched.md) ----------
// Partes móveis VERIFICADAS (bx estava certo): gangorras ±5-15° período ~6s
// sincronizadas, arena inteira balançando, giro contínuo lento sincronizado,
// peças deslizando. Algumas stages estáticas. Vermelho = sólido/barreira.
// Verde = finish (tocou, sumiu). Regra anti-armadilha: sem bolsos — rampas
// íngremes, vãos > 2,5 diâmetros, movimento esvazia o que restar.

const SPAWN = () => spawn(410, 86, 780);
const baseGreen = () => finish(28, 862, 1544, 38);
const rect = (x, y, w, h, color = COLORS.solid, angle = 0, extra = {}) =>
  ({ type: 'rect', x: r(x), y: r(y), w: r(w), h: r(h), color, ...(angle ? { angle } : {}), ...extra });
const red = COLORS.danger;

// movimento (mesmo sistema do editor): gangorra / giro lento / deslize
const swing = (deg = 10, period = 6, phase = 0, cx, cy) => ({
  spin: { speed: 0, angle: 0, swing: { amp: deg * D, period, phase },
          ...(cx != null ? { cx, cy } : {}) },
});
const spinSlow = (degPerSec, angleDeg = 0, cx, cy) => ({
  spin: { speed: degPerSec * D, angle: angleDeg * D, ...(cx != null ? { cx, cy } : {}) },
});
const slide = (dx, dy, period = 6, phase = 0) => ({ move: { dx, dy, period, phase } });

// Faixa em arco (tigela/domo): polígono entre raio externo e interno.
function arcBand(cx, cy, rOut, rIn, a0, a1, color = COLORS.solid, extra = {}) {
  const pts = [], n = Math.max(8, Math.round(Math.abs(a1 - a0) * 14));
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * (i / n);
    pts.push([cx + rOut * Math.cos(a), cy + rOut * Math.sin(a)]);
  }
  for (let i = n; i >= 0; i--) {
    const a = a0 + (a1 - a0) * (i / n);
    pts.push([cx + rIn * Math.cos(a), cy + rIn * Math.sin(a)]);
  }
  return poly(pts, color, extra);
}
const D = Math.PI / 180;
const mirrorX = (pts) => pts.map(([x, y]) => [STAGE_W - x, y]);

// 1. Letras pixel "MARBLE RACE" como obstáculos (stage 1 do vídeo).
const FONT = {
  M: ['10001','11011','10101','10101','10001','10001','10001'],
  A: ['01110','10001','10001','11111','10001','10001','10001'],
  R: ['11110','10001','10001','11110','10100','10010','10001'],
  B: ['11110','10001','10001','11110','10001','10001','11110'],
  L: ['10000','10000','10000','10000','10000','10000','11111'],
  E: ['11111','10000','10000','11110','10000','10000','11111'],
  C: ['01110','10001','10000','10000','10000','10001','01110'],
};
function pixelWord(word, cx, top, cell) {
  const sw = { ...swing(14, 6, 0, cx, top + 3.5 * cell), ...slide(55, 0, 6) }; // gangorra+deslize: despeja dos topos/vãos
  const objs = [], w = (word.length * 8 - 3) * cell, x0 = cx - w / 2; // vão entre letras > diâmetro
  [...word].forEach((ch, li) => {
    FONT[ch].forEach((row, ry) => {
      let run = -1;
      for (let rx = 0; rx <= 5; rx++) {
        const on = rx < 5 && row[rx] === '1';
        if (on && run < 0) run = rx;
        if (!on && run >= 0) {
          objs.push(rect(x0 + (li * 8 + run) * cell, top + ry * cell,
                         (rx - run) * cell, cell, COLORS.solid, 0, sw));
          run = -1;
        }
      }
    });
  });
  return objs;
}
const sLetras = stage('MARBLE RACE', [
  ...frame(), ...pixelWord('MARBLE', 800, 420, 23), ...pixelWord('RACE', 800, 630, 23),
  baseGreen(), SPAWN(),
]);

// 2. Plinko de pinos circulares (estático no vídeo).
function plinkoPins() {
  const objs = [...frame()];
  const rows = [[470, 0], [585, 85], [700, 0]];
  for (const [y, off] of rows)
    for (let x = 185 + off; x <= 1440; x += 170) objs.push(circle(x, y, 22, COLORS.dark));
  objs.push(baseGreen(), SPAWN());
  return objs;
}
const sPlinko = stage('Plinko', plinkoPins());

// 3. Barras gangorra sincronizadas ±10°, período 6s (stage 3); verde fixo.
function seesawBars() {
  const objs = [...frame()];
  const rows = [[480, [300, 800, 1300]], [625, [550, 1050]], [765, [300, 800, 1300]]];
  for (const [y, centers] of rows)
    for (const cx of centers)
      objs.push(bar(cx - 210, y, cx + 210, y, 26, COLORS.bar, swing(10, 6)));
  objs.push(baseGreen(), SPAWN());
  return objs;
}
const sGangorras = stage('Barras Gangorra', seesawBars());

// 4. Ampulheta: arena INTEIRA balança ±20° em torno do centro, verde junto.
function rockingArena() {
  const rock = swing(20, 7, 0, 800, 450);
  const objs = ellipseCorners().map((o) => ({ ...o, ...rock }));
  objs.push(
    poly([[520, 640], [1080, 640], [800, 445]], COLORS.solid, rock),   // telhado
    { ...finish(782, 345, 36, 95), ...rock },                            // verde topo-centro
    poly([[28, 900], [680, 900], [680, 862], [28, 770]], red, rock),
    poly(mirrorX([[28, 900], [680, 900], [680, 862], [28, 770]]), red, rock),
    { ...finish(680, 862, 240, 38), ...rock },
    spawn(410, 70, 780),
  );
  return objs;
}
const sAmpulheta = stage('Ampulheta Balançando', rockingArena());

// 5. Quadrados com furo girando devagar, sincronizados (stage 5).
function spinningSquares() {
  const objs = [...frame()];
  for (const [cx, cy] of [[350, 530], [800, 530], [1250, 530], [575, 740], [1025, 740]]) {
    const sp = spinSlow(4, 0, cx, cy), s = 82, t = 30;
    objs.push(
      bar(cx - s, cy - s, cx + s, cy - s, t, COLORS.bar, sp),
      bar(cx + s, cy - s, cx + s, cy + s, t, COLORS.bar, sp),
      bar(cx + s, cy + s, cx - s, cy + s, t, COLORS.bar, sp),
      bar(cx - s, cy + s, cx - s, cy - s, t, COLORS.bar, sp),
    );
  }
  objs.push(baseGreen(), SPAWN());
  return objs;
}
const sQuadrados = stage('Quadrados Girando', spinningSquares());

// 6. Oval com dentes íngremes, balanço leve da arena.
const sOval = stage('Oval', [
  ...ellipseCorners().map((o) => ({ ...o, ...swing(6, 7, 0, 800, 450) })),
  poly([[70, 420], [360, 540], [70, 575]], COLORS.solid, swing(6, 7, 0, 800, 450)),
  poly(mirrorX([[70, 420], [360, 540], [70, 575]]), COLORS.solid, swing(6, 7, 0, 800, 450)),
  { ...finish(500, 848, 600, 52), ...swing(6, 7, 0, 800, 450) },
  SPAWN(),
]);

// 7. Semicírculo verde pendurado + encosta vermelha p/ verdes dos cantos.
const sPendurado = stage('Verde Pendurado', [
  ...frame(),
  finish(650, 452, 300, 34), finish(590, 486, 420, 34), finish(680, 520, 240, 30),
  bar(180, 600, 620, 690, 26, COLORS.bar, swing(9, 6)),
  bar(1420, 600, 980, 690, 26, COLORS.bar, swing(9, 6)),
  poly([[560, 900], [1040, 900], [800, 745]], red),
  finish(28, 862, 500, 38), finish(1072, 862, 500, 38),
  SPAWN(),
]);

// 8. Funil em V gangorra (vão central largo), cunha embaixo.
const sFunil = stage('Funil V', [
  ...frame(),
  bar(70, 425, 700, 695, 38, COLORS.bar, swing(6, 6, 0, 385, 560)),
  bar(1530, 425, 900, 695, 38, COLORS.bar, swing(6, 6, 0, 1215, 560)),
  poly([[670, 835], [930, 835], [800, 740]], COLORS.mid),
  baseGreen(), SPAWN(),
]);

// 9. Círculo gigante central + cunhas gangorra laterais.
const sCirculo = stage('Círculo Gigante', [
  ...frame(),
  bar(28, 470, 420, 590, 34, COLORS.bar, swing(8, 6, 0, 224, 530)),
  bar(1572, 470, 1180, 590, 34, COLORS.bar, swing(8, 6, 0, 1376, 530)),
  circle(800, 630, 145, COLORS.light),
  baseGreen(), SPAWN(),
]);

// 10. Telhados guarda-chuva sobre pilares (estático; vãos largos entre telhados).
function umbrellas() {
  const objs = [...frame()];
  for (const cx of [300, 800, 1300]) {
    objs.push(poly([[cx - 185, 580], [cx + 185, 580], [cx, 460]], COLORS.solid));
    objs.push(rect(cx - 16, 580, 32, 215, COLORS.mid));
  }
  objs.push(baseGreen(), SPAWN());
  return objs;
}
const sGuardaChuva = stage('Guarda-Chuvas', umbrellas());

// 11. Labirinto estático: divisórias, chão vermelho inclinado, verde à direita.
const sLabirinto = stage('Labirinto', [
  ...frame(),
  rect(432, 420, 36, 230), rect(832, 495, 36, 190), rect(1172, 420, 36, 300),
  poly([[28, 900], [1572, 900], [1572, 862], [28, 690]], red),
  finish(1442, 732, 130, 168),
  SPAWN(),
]);

// 12. Vale que abre/fecha: encostas gangorra + pinos pontilhados.
function dottedValley() {
  const objs = [...frame()];
  for (let i = 0; i < 5; i++) {
    objs.push(circle(210 + i * 105, 465 + i * 42, 20, COLORS.dark));
    objs.push(circle(1390 - i * 105, 465 + i * 42, 20, COLORS.dark));
  }
  objs.push(
    bar(60, 690, 690, 815, 34, COLORS.bar, swing(8, 6, 0, 375, 752)),
    bar(1540, 690, 910, 815, 34, COLORS.bar, swing(8, 6, 0, 1225, 752)),
    baseGreen(), SPAWN(),
  );
  return objs;
}
const sVale = stage('Vale Abre-Fecha', dottedValley());

// 13. Aletas curvas deslizando na vertical, vãos verdes na base.
function curvedFins() {
  const objs = [...frame()];
  for (const cx of [400, 800, 1200]) {
    const outer = quad([cx - 40, 440], [cx + 150, 600], [cx - 30, 770], 14);
    const inner = quad([cx + 30, 770], [cx + 210, 600], [cx + 30, 440], 14);
    objs.push(poly([...outer, ...inner], COLORS.solid, slide(0, 38, 6)));
  }
  objs.push(
    poly([[430, 900], [600, 900], [515, 800]], red),
    poly([[1000, 900], [1170, 900], [1085, 800]], red),
    finish(28, 862, 402, 38), finish(600, 862, 400, 38), finish(1170, 862, 402, 38),
    SPAWN(),
  );
  return objs;
}
const sAletas = stage('Aletas Curvas', curvedFins());

// 14. Barras gangorra + base dividida verde/vermelho (stage 46).
function splitBase() {
  const objs = [...frame(),
    bar(150, 510, 700, 510, 26, COLORS.bar, swing(11, 6)),
    bar(900, 510, 1450, 510, 26, COLORS.bar, swing(11, 6)),
    bar(150, 680, 640, 680, 26, COLORS.bar, swing(11, 6)),
    bar(960, 680, 1450, 680, 26, COLORS.bar, swing(11, 6))];
  const segW = 1544 / 6;
  for (let i = 0; i < 6; i++) {
    const x = 28 + i * segW;
    if (i % 2 === 0) objs.push(finish(x, 862, segW, 38));
    else objs.push(poly([[x, 900], [x + segW, 900], [x + segW, 832], [x, 866]], red));
  }
  objs.push(SPAWN());
  return objs;
}
const sBaseDividida = stage('Base Dividida', splitBase());

// 15. Montanhas triangulares, vales verdes largos.
const sMontanhas = stage('Montanhas', [
  ...frame(),
  poly([[200, 900], [500, 900], [350, 540]], COLORS.light),
  poly([[650, 900], [950, 900], [800, 540]], COLORS.light),
  poly([[1100, 900], [1400, 900], [1250, 540]], COLORS.light),
  finish(28, 862, 172, 38), finish(500, 862, 150, 38),
  finish(950, 862, 150, 38), finish(1400, 862, 172, 38),
  SPAWN(),
]);

// 16. Skyline de pilares deslizando, base vermelha, verde num canto.
function skyline() {
  const objs = [...frame()];
  const pillars = [[200, 610], [450, 530], [700, 650], [950, 550], [1200, 630], [1430, 515]];
  for (const [cx, bottom] of pillars)
    objs.push(rect(cx - 42, 365, 84, bottom - 365, COLORS.solid, 0, slide(0, 42, 6)));
  objs.push(
    poly([[28, 900], [1572, 900], [1572, 862], [28, 675]], red),
    finish(1362, 785, 210, 115), SPAWN(),
  );
  return objs;
}
const sPilares = stage('Pilares', skyline());

// 17. Agulhas de duas pontas girando devagar, sincronizadas (stage 64).
function needles() {
  const objs = [...frame()];
  for (const [cx, cy] of [[320, 520], [800, 520], [1280, 520], [560, 730], [1040, 730]]) {
    const pts = [[cx - 175, cy], [cx - 45, cy - 42], [cx + 45, cy - 42], [cx + 175, cy],
                 [cx + 45, cy + 42], [cx - 45, cy + 42]];
    objs.push(poly(pts, COLORS.mid, spinSlow(6, 15, cx, cy)));
  }
  objs.push(baseGreen(), SPAWN());
  return objs;
}
const sAgulhas = stage('Agulhas Girando', needles());

// 18. Hélices girando devagar (3 pás em torno do cubo).
function pinwheel(cx, cy) {
  const objs = [circle(cx, cy, 36, COLORS.dark)];
  const sp = spinSlow(9, 20, cx, cy);
  for (let k = 0; k < 3; k++) {
    const a = k * 120 * D;
    const tip = [cx + 205 * Math.cos(a), cy + 205 * Math.sin(a)];
    const b1 = [cx + 58 * Math.cos(a + 55 * D), cy + 58 * Math.sin(a + 55 * D)];
    const b2 = [cx + 58 * Math.cos(a - 55 * D), cy + 58 * Math.sin(a - 55 * D)];
    objs.push(poly([b1, tip, b2], COLORS.solid, sp));
  }
  return objs;
}
const sHelices = stage('Hélices Girando', [
  ...frame(), ...pinwheel(450, 600), ...pinwheel(1150, 600),
  baseGreen(), SPAWN(),
]);

// 19. Tigelas em U deslizando na vertical (stage 77), vão largo no fundo.
function uBowls() {
  const objs = [...frame()];
  for (const cx of [450, 1150]) {
    const mv = slide(0, 55, 6);
    objs.push(arcBand(cx, 545, 300, 252, 14 * D, 72 * D, COLORS.solid, mv));
    objs.push(arcBand(cx, 545, 300, 252, 108 * D, 166 * D, COLORS.solid, mv));
  }
  objs.push(baseGreen(), SPAWN());
  return objs;
}
const sTigelas = stage('Tigelas U Deslizantes', uBowls());

// 20. Tigela grande balançando, verde no fundo dela e nos cantos.
const sTigelaGrande = stage('Tigela Balançando', [
  ...frame(),
  arcBand(800, 460, 430, 382, 6 * D, 174 * D, COLORS.solid, swing(7, 6, 0, 800, 460)),
  rect(788, 540, 24, 190, COLORS.mid, 0, swing(7, 6, 0, 800, 460)),
  finish(640, 815, 320, 60),
  finish(28, 862, 340, 38), finish(1232, 862, 340, 38),
  SPAWN(),
]);

// 21. Dentes de serra laterais, canal central largo com pinos.
function sawTeeth() {
  const objs = [...frame()];
  for (const y of [480, 610, 740]) {
    objs.push(poly([[28, y - 70], [330, y], [28, y + 70]], COLORS.solid));
    objs.push(poly(mirrorX([[28, y - 70], [330, y], [28, y + 70]]), COLORS.solid));
  }
  objs.push(circle(800, 545, 30, COLORS.dark), circle(640, 675, 26, COLORS.dark),
            circle(960, 675, 26, COLORS.dark), baseGreen(), SPAWN());
  return objs;
}
const sSerra = stage('Dentes de Serra', sawTeeth());

// 22. Arcos/tigelas rasas sobrepostas deslizando (sem domo que prende).
const sArcos = stage('Arcos Deslizantes', [
  ...frame(),
  arcBand(480, 560, 330, 282, 18 * D, 162 * D, COLORS.solid, slide(0, 40, 6)),
  arcBand(1120, 560, 330, 282, 18 * D, 162 * D, COLORS.solid, slide(0, 40, 6)),
  circle(800, 500, 32, COLORS.dark),
  baseGreen(), SPAWN(),
]);

// 23. Vs gangorra com vão largo no fundo: balanço despeja as bolinhas.
function vRows() {
  const objs = [...frame()];
  const v = (cx, cy) => {
    const sw = swing(10, 6, 0, cx, cy);
    objs.push(bar(cx - 165, cy - 85, cx - 62, cy + 75, 30, COLORS.light, sw));
    objs.push(bar(cx + 165, cy - 85, cx + 62, cy + 75, 30, COLORS.light, sw));
  };
  for (const cx of [270, 610, 950, 1290]) v(cx, 525);
  for (const cx of [440, 780, 1120]) v(cx, 740);
  objs.push(baseGreen(), SPAWN());
  return objs;
}
const sVs = stage('Vs Gangorra', vRows());

// 24. Semicírculos vermelhos nas paredes + montanha central, barras gangorra.
const sSemicirculos = stage('Semicírculos Vermelhos', [
  ...frame(),
  bar(90, 455, 560, 455, 24, COLORS.bar, swing(10, 6)),
  bar(1040, 455, 1510, 455, 24, COLORS.bar, swing(10, 6)),
  circle(28, 680, 145, red), circle(1572, 680, 145, red),
  poly([[500, 900], [560, 815], [560, 750], [660, 750], [745, 670], [745, 625],
        [800, 585], [855, 625], [855, 670], [940, 750], [1040, 750], [1040, 815],
        [1100, 900]], COLORS.light),
  finish(28, 862, 455, 38), finish(1117, 862, 455, 38),
  SPAWN(),
]);

// 25. Gotas girando devagar em torno do próprio centro.
function droplet(cx, cy, s) {
  const pts = [];
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const rad = s * (0.72 + 0.38 * Math.sin(a));
    pts.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a) * 1.25]);
  }
  return poly(pts, COLORS.mid, spinSlow(5, 0, cx, cy));
}
const sGotas = stage('Gotas Girando', [
  ...frame(),
  droplet(380, 585, 100), droplet(800, 515, 118), droplet(1220, 585, 100),
  circle(590, 745, 28, COLORS.dark), circle(1010, 745, 28, COLORS.dark),
  baseGreen(), SPAWN(),
]);

// 26. Final: plataformas zigzag gangorra com espinhos (stage 99).
function zigzagFinal() {
  const objs = [...frame()];
  const plat = (x1, x2, y) => {
    objs.push(bar(x1, y, x2, y, 28, COLORS.bar, swing(12, 6, 0, (x1 + x2) / 2, y)));
    for (let x = x1 + 300; x < x2 - 180; x += 420)
      objs.push(poly([[x - 26, y - 12], [x + 26, y - 12], [x, y - 40]],
                     COLORS.mid, swing(12, 6, 0, (x1 + x2) / 2, y)));
  };
  plat(130, 1010, 500); plat(590, 1470, 640); plat(130, 1010, 780);
  objs.push(baseGreen(), SPAWN());
  return objs;
}
const sZigzag = stage('Zigzag Final', zigzagFinal());

export const BUILTIN_STAGES = [
  sLetras, sPlinko, sGangorras, sAmpulheta, sQuadrados, sOval, sPendurado,
  sFunil, sCirculo, sGuardaChuva, sLabirinto, sVale, sAletas, sBaseDividida,
  sMontanhas, sPilares, sAgulhas, sHelices, sTigelas, sTigelaGrande, sSerra,
  sArcos, sVs, sSemicirculos, sGotas, sZigzag,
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
      const sw = sp && sp.swing;
      const swingOk = sw === undefined || (sw && num(sw.amp) && sw.amp !== 0 &&
        Math.abs(sw.amp) <= Math.PI && num(sw.period) && sw.period > 0 &&
        (sw.phase === undefined || num(sw.phase)));
      if (!sp || !num(sp.speed ?? 0) || Math.abs(sp.speed ?? 0) > 20 ||
          (!(sp.speed) && !sw) || !swingOk ||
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
