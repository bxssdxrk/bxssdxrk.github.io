// C rodada 3 — Lasers LONGOS e visíveis (bx: "curtos e mal dá pra ver"):
// alcance fixo 118, núcleo+meio+halo mais grossos/brilhantes, cores
// saturadas, piso de brilho no vale. Emissores atrás (truss z=-34), laterais
// (vigas x=±56) e ALTOS SOBRE A PLATEIA (z=+84, y=55, plateia z>=62).
// Padrões viraram DIREÇÃO (u=lateral, v=vertical) transformada por zona do
// emissor — atrás atira por cima da plateia, plateia atira p/ o palco
// passando ACIMA das meninas, lateral cruza o palco alto. Inclinação p/
// baixo é limitada por zona p/ o feixe desenhado ficar >=90 sem clipar.
// 16 padrões, dirigidos pelos PICOS DE
// INTERESSE da música (js/musica.js), não por BPM. Vale = calmo (poucos
// feixes, fracos, lentos); pico = explosivo (todos, brilhantes, rápidos).
//
// REGRA DO BX (obrigatória, todos os padrões): na vista frontal os lasers
// NUNCA bloqueiam as meninas — sempre atrás, laterais ou acima delas, nunca
// cruzando na frente dos corpos/rostos. Implementação geométrica, não
// promessa de padrão: (1) todo emissor fica atrás, lateral (|x|=56) ou
// alto sobre a plateia (y=55); (2) direção limitada por zona (nunca desce
// p/ dentro da caixa frontal); (3) rede de
// segurança cliparFrente(): o segmento emissor→alvo é testado contra a caixa
// frontal protegida CAIXA_FRENTE (x[-25,25] y[-1,22] z[-6,115]) e o feixe é
// CORTADO antes de entrar nela — mesmo um padrão futuro bugado não cruza a
// frente delas. Feixe cortado a <15% do alcance apaga (não vira toco).
//
// API (compatível com o app.js atual + nova direção):
//   import { criarLasers } from './lasers.js';
//   const lasers = criarLasers({ qualidade: S.qualidade, cores: TEMAS.show.parede,
//     aoBater });                       // aoBater legado (fumaca), opcional
//   palco.add(lasers.grupo);
//   // loop, NOVO (integrador):  lasers.atualizar(t, estadoMusica(t), direcao);
//   //   estado  = retorno de estadoMusica(t) {energia,intensidade,pico,secao,...}
//   //   direcao = opcional { intensidade?:0..1 (sobrescreve a do estado),
//   //             ganho?:number (multiplicador do direcao-show),
//   //             padrao?: nome|índice (força padrão; sem ele, auto por
//   //             seção/pico forte, com crossfade de ~0,9s) } ou um número=ganho
//   // loop, legado: lasers.atualizar(t) — sem estado, cai p/ força medida
//   //   por beat (FORCA_BEAT) só como ponte até o integrador ligar musica.js.
//   lasers.setCores(t.parede); lasers.setQualidade(q); lasers.setVisivel(v);
//   lasers.estado -> { padrao, nomePadrao, intensidade, pico, energia }
// Padrões (PADROES_LASER): leque, cruzada, tunel, grade, espiral,
// perseguicao, chuva, x-gigante, onda, strobe-pico, presas-nas-meninas,
// coroa, cortina, catavento, espelho, explosao.
// Estroboscópico contido: só no padrão strobe-pico, só com pico>0,6, 2,2 Hz
// (abaixo do limite WCAG de 3 flashes/s), desligado em reduced-motion.
//
// Render: 1 geometria instanciada reusada, 3 camadas aditivas (núcleo quase
// branco + meio colorido saturado + halo largo) + glow + caixinhas dos
// emissores = 5 draw calls, 24 feixes máx (8/16/24), zero alocação/frame.
// shortcut: emissores casam com as vigas de js/luzes.js (trás/plateia/
// laterais) — se o rig mudar de layout, ajustar EMISSORES/CAIXA_FRENTE aqui.
import * as THREE from 'three';

export const BPM = 180, OFFSET = 0.085; // legados (aoBater/fallback), ver topo
const BEAT = 60 / BPM;
// Força medida por beat (521 beats) — só fallback sem estadoMusica.
export const FORCA_BEAT =
  '00000000061615598786779678867596766675768786859769869686768698587665668666769685888675588677958665867787858787725877769509658794187896640886766177867776798776478676778876767685486666755776767878565566877577765677857147955477569653875785558657855487579653864685458657745477579653884996869518767785189796751887977187858766778766578776767876767785476666666777887779556566876677864668776676869777768575877797687555767766677787885675767786767897567785723675755576767576758776789685769861688177761110000000000000000000000000000';
export function beatEm(t, offset = OFFSET) {
  const beatFloat = Math.max(0, (t - offset) / BEAT);
  const beat = Math.floor(beatFloat), fase = beatFloat - beat;
  const forca = (FORCA_BEAT.charCodeAt(Math.min(beat, FORCA_BEAT.length - 1)) - 48) / 9;
  return { beatFloat, beat, fase, compasso: Math.floor(beat / 4),
    beatNoCompasso: beat % 4, forca, pulso: Math.exp(-fase * 3.5) };
}

// Caixa frontal das três (meninas ~17u altas em z≈0, performance x±34):
// nenhum feixe entra nela. Exportada p/ teste/integrador conferir.
export const CAIXA_FRENTE = { x: 25, yMin: -1, yMax: 22, zMin: -6, zMax: 115 };
// Fração do segmento emissor→alvo que pode ser desenhada sem entrar na
// caixa (1 = livre). Slab test puro, sem alocação.
export function cliparFrente(ex, ey, ez, tx, ty, tz) {
  let t0 = 0, t1 = 1;
  const eixos = [[ex, tx - ex, -CAIXA_FRENTE.x, CAIXA_FRENTE.x],
    [ey, ty - ey, CAIXA_FRENTE.yMin, CAIXA_FRENTE.yMax],
    [ez, tz - ez, CAIXA_FRENTE.zMin, CAIXA_FRENTE.zMax]];
  for (let k = 0; k < 3; k++) {
    const [o, d, lo, hi] = eixos[k];
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return 1; continue; }
    let a = (lo - o) / d, b = (hi - o) / d;
    if (a > b) { const s = a; a = b; b = s; }
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return 1;
  }
  return t0 <= 0 ? 0 : Math.max(0, t0 - 0.012); // para um tiquinho antes
}

const MAX_FEIXES = 24;
const FEIXES = { baixa: 8, media: 16, alta: 24 };
const CORES_PADRAO = ['#39c5bb', '#ff5d8f', '#ffd23f'];
export const ALCANCE_LASER = 118;               // bx: feixe longo, >=90 desenhado
// Emissores [x,y,z,zona] zona: 0=trás (viga z=-34) 1=plateia alta (z=+84)
// 2=lateral (vigas x=±56). Intercalados simétricos: qualidade baixa (8) já
// tem trás+plateia+laterais, média/alta só adensam.
const TRAS = [-42, -30, -18, -6, 6, 18, 30, 42].map(x => [x, 45, -34, 0]);
const PLATEIA = [-42, -30, -18, -6, 6, 18, 30, 42].map(x => [x, 55, 84, 1]);
const LATERAIS = [-16, 4, 24, 44].flatMap(z => [[-56, 47, z, 2], [56, 47, z, 2]]);
const EMISSORES = [
  TRAS[3], PLATEIA[4], LATERAIS[2], LATERAIS[3], PLATEIA[3], TRAS[4],
  LATERAIS[4], LATERAIS[5], TRAS[2], PLATEIA[5], TRAS[5], PLATEIA[2],
  LATERAIS[0], LATERAIS[1], PLATEIA[1], TRAS[6], TRAS[1], PLATEIA[6],
  LATERAIS[6], LATERAIS[7], PLATEIA[0], TRAS[7], TRAS[0], PLATEIA[7],
];

// Padrões: escrevem DIREÇÃO (u=lateral -1..1, v=vertical -.45..75) em
// a[o..o+1], devolvem fator de brilho. i/n = feixe, f = fase de movimento
// (avança rápido no pico, devagar no vale), e = intensidade suave 0..1.
// A zona do emissor transforma (u,v) em direção 3D (ver atualizar): o mesmo
// desenho vira leque por cima da plateia, chuva sobre o palco ou cruzada
// lateral, sempre longo e fora da caixa frontal.
const TAU = Math.PI * 2;
const PADROES = [
  ['leque', (i, n, f, e, a, o) => { // leque abrindo/fechando
    const c = i / (n - 1) * 2 - 1, ab = .55 + .45 * Math.sin(f * .7);
    a[o] = c * ab * (.7 + .3 * e);
    a[o + 1] = .44 - Math.abs(c) * .34 + Math.sin(f + i * .6) * .05;
    return .95;
  }],
  ['cruzada', (i, n, f, e, a, o) => { // varredura cruzada, X que respira
    const c = i / (n - 1) * 2 - 1, sn = Math.sin(f * .8);
    a[o] = c * sn; a[o + 1] = .18 - c * .38 * Math.cos(f * .8);
    return .9 + .15 * Math.abs(sn);
  }],
  ['tunel', (i, n, f, e, a, o) => { // anel girando, efeito túnel
    const g = i / n * TAU + f * .55, r = .85 + .18 * Math.sin(f * 1.3);
    a[o] = Math.cos(g) * r; a[o + 1] = .2 + Math.sin(g) * .42 * r; return .95;
  }],
  ['grade', (i, n, f, e, a, o) => { // grade de direções deslizando por linha
    const col = i % 6, lin = Math.floor(i / 6) % 4;
    a[o] = (col - 2.5) / 2.5 * .88 + Math.sin(f * .5 + lin * 1.7) * .07;
    a[o + 1] = -.3 + lin * .26; return .8 + .25 * Math.sin(f * 2 + i * 1.3);
  }],
  ['espiral', (i, n, f, e, a, o) => {
    const u = i / (n - 1), g = u * TAU * 2 - f * 1.35;
    a[o] = Math.cos(g) * (.15 + u * .8);
    a[o + 1] = .16 + Math.sin(g) * (.1 + u * .36); return .85 + .2 * u;
  }],
  ['perseguicao', (i, n, f, e, a, o) => { // cabeça brilhante varre, resto rastro
    const c = i / (n - 1) * 2 - 1;
    const hx = Math.sin(f * 1.1) * .85, d = (c - hx) / .3;
    a[o] = c * .92; a[o + 1] = -.08 + (i % 4) * .19 + Math.cos(f * 1.7) * .06;
    return .18 + Math.exp(-d * d);
  }],
  ['chuva', (i, n, f, e, a, o) => { // inclinação caindo em ciclo, feixes descem
    const c = i / (n - 1) * 2 - 1;
    const queda = (f * .16 + (i * .618 % 1)) % 1;
    a[o] = c * .92 + Math.sin(f * 1.3 + i) * .04; a[o + 1] = .58 - queda * 1.0;
    return .45 + .6 * (1 - queda);
  }],
  ['x-gigante', (i, n, f, e, a, o) => { // duas diagonais, tesoura lenta
    const c = i / (n - 1) * 2 - 1, d = i % 2 ? 1 : -1;
    a[o] = c; a[o + 1] = .16 + d * c * .44 * (.8 + .2 * Math.sin(f * .6));
    return 1;
  }],
  ['onda', (i, n, f, e, a, o) => { // onda senoidal viajando
    const u = i / (n - 1), c = u * 2 - 1;
    a[o] = c * .95;
    a[o + 1] = .18 + Math.sin(u * TAU * 2 - f * 2.2) * .36 * (.45 + .55 * e);
    return .9;
  }],
  ['strobe-pico', (i, n, f, e, a, o) => { // leque parado; brilho gateado no pico
    const c = i / (n - 1) * 2 - 1;
    a[o] = c * .92; a[o + 1] = .5 - Math.abs(c) * .4; return 1;
  }],
  ['presas-nas-meninas', (i, n, f, e, a, o) => { // mira atrás/ao redor de cada uma
    a[o] = [-.42, 0, .42][i % 3] + Math.sin(f * 1.2 + i * .9) * .05;
    a[o + 1] = -.36 + (Math.floor(i / 3) % 4) * .17; return .95;
  }],
  ['coroa', (i, n, f, e, a, o) => { // arco alto por cima das cabeças
    const g = Math.PI * (i / (n - 1)), sn = Math.sin(g);
    a[o] = Math.cos(g) * .95;
    a[o + 1] = .26 + sn * .5 + Math.sin(f * .9 + i) * .03; return .95;
  }],
  ['cortina', (i, n, f, e, a, o) => { // cortina descendente ondulando
    const u = i / (n - 1), c = u * 2 - 1;
    a[o] = c * .88; a[o + 1] = -.42 + Math.sin(f * 1.6 + u * 6) * .08;
    return .85 + .2 * Math.sin(f + u * 9);
  }],
  ['catavento', (i, n, f, e, a, o) => { // raios girando
    const g = i / n * TAU + f * 1.0;
    a[o] = Math.cos(g) * .92; a[o + 1] = .2 + Math.sin(g) * .44;
    return .9 + .15 * Math.sin(g * 3);
  }],
  ['espelho', (i, n, f, e, a, o) => { // metades espelhadas abrem/fecham juntas
    const c = i / (n - 1) * 2 - 1, sn = Math.abs(Math.sin(f * .85));
    a[o] = Math.sign(c || 1) * (.95 - .62 * sn) + c * .08;
    a[o + 1] = -.12 + (i % 4) * .21 + Math.cos(f * .85) * .08; return .95;
  }],
  ['explosao', (i, n, f, e, a, o) => { // estrela que abre com a intensidade
    const g = i / n * TAU + (i % 2) * .13;
    const r = (.28 + .72 * e) * (.85 + .15 * Math.sin(f * 3 + i * 1.7));
    a[o] = Math.cos(g) * r; a[o + 1] = .18 + Math.sin(g) * r * .58;
    return .6 + .65 * e;
  }],
];
export const PADROES_LASER = PADROES.map(p => p[0]);
const POOL_CALMO = [0, 8, 10, 11, 12, 3];        // leque onda presas coroa cortina grade
const POOL_MEDIO = [1, 2, 4, 5, 13, 14, 6];      // cruzada tunel espiral perseg. catavento espelho chuva
const POOL_PICO = [15, 7, 9, 13, 1, 6];          // explosao x strobe catavento cruzada chuva
const STROBE = 9;

export function criarLasers({ qualidade = 'media', cores = CORES_PADRAO,
  offset = OFFSET, aoBater = null, movimentoReduzido } = {}) {
  const reduzido = movimentoReduzido ??
    (typeof matchMedia === 'function' &&
      matchMedia('(prefers-reduced-motion: reduce)').matches);
  let paleta = cores, ativo = FEIXES[qualidade] ?? FEIXES.media, rotCor = 0;

  // Cilindro aberto ao longo de +Y, origem no emissor: escala Y=alcance.
  const geo = new THREE.CylinderGeometry(1, .55, 1, 10, 1, true); // quase paralelo: laser, não cone
  geo.translate(0, .5, 0);
  const aCor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_FEIXES * 3), 3);
  const aInt = new THREE.InstancedBufferAttribute(new Float32Array(MAX_FEIXES), 1);
  geo.setAttribute('aCor', aCor); geo.setAttribute('aIntensidade', aInt);
  const material = (alfa, branco) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uAlfa: { value: alfa }, uBranco: { value: branco } },
    vertexShader: `
      attribute vec3 aCor; attribute float aIntensidade;
      varying vec2 vUv; varying vec3 vCor; varying float vInt, vFres;
      void main(){
        vUv = uv; vCor = aCor; vInt = aIntensidade;
        vec4 mundo = modelMatrix * instanceMatrix * vec4(position, 1.);
        vec3 n = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vFres = abs(dot(n, normalize(cameraPosition - mundo.xyz)));
        gl_Position = projectionMatrix * viewMatrix * mundo;
      }`,
    fragmentShader: `
      uniform float uAlfa, uBranco;
      varying vec2 vUv; varying vec3 vCor; varying float vInt, vFres;
      void main(){
        float radial = pow(vFres, .9);             // corpo cheio, borda macia
        float longo = smoothstep(0., .025, vUv.y)  // nasce suave no emissor
          * (1. - vUv.y * .15) * smoothstep(1., .93, vUv.y); // visível até a ponta
        vec3 cor = mix(vCor * 1.55, vec3(1.25), uBranco * radial * radial);
        gl_FragColor = vec4(cor, uAlfa * vInt * radial * longo);
      }`,
  });
  // núcleo quase branco + meio colorido saturado + halo largo (bx: visível)
  const camadas = [[.15, 1, .85], [.44, .52, .25], [1.05, .16, 0]]
    .map(([raio, alfa, branco]) => {
      const m = new THREE.InstancedMesh(geo, material(alfa, branco), MAX_FEIXES);
      m.count = ativo; m.frustumCulled = false; m.renderOrder = 12;
      m.userData.raio = raio; return m;
    });

  // Glow pontual nos emissores (a "lente" acesa de onde o feixe sai).
  const posGlow = new Float32Array(MAX_FEIXES * 3);
  EMISSORES.forEach((e, i) => posGlow.set(e.slice(0, 3), i * 3));
  const geoGlow = new THREE.BufferGeometry();
  geoGlow.setAttribute('position', new THREE.BufferAttribute(posGlow, 3));
  const corGlow = new THREE.BufferAttribute(new Float32Array(MAX_FEIXES * 3), 3);
  geoGlow.setAttribute('aCor', corGlow);
  const matGlow = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uAlfa: { value: .5 } },
    vertexShader: `
      attribute vec3 aCor; varying vec3 vCor;
      void main(){ vCor = aCor;
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        gl_PointSize = clamp(430. / -mv.z, 3., 34.);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
      uniform float uAlfa; varying vec3 vCor;
      void main(){ float d = length(gl_PointCoord - .5) * 2.;
        float a = pow(max(0., 1. - d), 2.2);
        gl_FragColor = vec4(mix(vCor, vec3(1.), a * .7), uAlfa * a); }`,
  });
  const glow = new THREE.Points(geoGlow, matGlow);
  glow.frustumCulled = false; glow.renderOrder = 13;
  geoGlow.setDrawRange(0, ativo);

  // Caixinhas dos emissores sobre as vigas (glow sozinho flutuaria).
  const caixas = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.7, 1.7, 1.7),
    new THREE.MeshStandardMaterial({ color: 0x1d1538, roughness: .45, metalness: .65 }),
    MAX_FEIXES);
  { const m = new THREE.Matrix4();
    EMISSORES.forEach((e, i) => { m.makeTranslation(e[0], e[1], e[2]); caixas.setMatrixAt(i, m); });
    caixas.instanceMatrix.needsUpdate = true; caixas.count = ativo; }

  const grupo = new THREE.Group();
  grupo.add(caixas, ...camadas, glow);

  const dummy = new THREE.Object3D(), dir = new THREE.Vector3(),
    CIMA = new THREE.Vector3(0, 1, 0), tmpCor = new THREE.Color();
  const alvoA = new Float32Array(3), alvoB = new Float32Array(3);
  // ordem de entrada: EMISSORES já é intercalado centro->fora por zona
  const ordem = Array.from({ length: MAX_FEIXES }, (_, i) => i / (MAX_FEIXES - 1));

  let ultimoBeat = -1, tAnt = null, fase = 0, intensidade = 0, picoAnt = 0;
  let padrao = 0, padraoAnt = 0, fade = 1, desdeTroca = 99, secaoAnt = null;
  let sorteio = 0, estado = { padrao: 0, nomePadrao: PADROES[0][0],
    intensidade: 0, pico: 0, energia: 0 };

  function aplicarCores() {
    for (let i = 0; i < MAX_FEIXES; i++) {
      tmpCor.set(paleta[(i + rotCor) % paleta.length]).offsetHSL(0, .16, .015); // saturado
      aCor.setXYZ(i, tmpCor.r, tmpCor.g, tmpCor.b);
      corGlow.setXYZ(i, tmpCor.r, tmpCor.g, tmpCor.b);
    }
    aCor.needsUpdate = corGlow.needsUpdate = true;
  }
  aplicarCores();

  function trocar(novo) {
    if (novo === padrao) return;
    padraoAnt = padrao; padrao = novo; fade = 0; desdeTroca = 0;
    rotCor = (rotCor + 1) % Math.max(1, paleta.length); aplicarCores();
  }
  function sortear(pool) { // determinístico, nunca repete o atual
    for (let k = 0; k < pool.length; k++) {
      sorteio = (sorteio * 1103515245 + 12345) & 0x7fffffff;
      const cand = pool[sorteio % pool.length];
      if (cand !== padrao) return cand;
    }
    return pool[0];
  }

  return {
    grupo,
    get estado() { return estado; },
    atualizar(t, est, direcao) {
      const dtBruto = tAnt === null ? 0 : t - tAnt;
      const seek = Math.abs(dtBruto) > .5;
      const dt = seek ? 0 : Math.min(Math.max(dtBruto, 0), .1);
      tAnt = t;
      if (seek) { fade = 1; desdeTroca = 99; }

      // direção: objeto {intensidade,ganho,padrao} ou número=ganho
      const dirObj = (direcao && typeof direcao === 'object') ? direcao : null;
      const ganho = dirObj ? (dirObj.ganho ?? 1)
        : (typeof direcao === 'number' ? direcao : 1);

      let energia, alvoInt, pico, secao = null;
      if (est) {
        energia = est.energiaSuave ?? est.energia ?? 0;
        alvoInt = dirObj?.intensidade ?? est.intensidade ?? energia;
        pico = est.pico ?? 0; secao = est.secao ?? null;
      } else { // legado sem musica.js: força medida por beat como ponte
        const b = beatEm(t, offset);
        if (aoBater && b.beat === ultimoBeat + 1) aoBater(b.beat, b.forca, b.compasso);
        ultimoBeat = b.beat;
        energia = alvoInt = b.forca; pico = b.pulso * b.forca;
      }
      alvoInt = Math.min(1, Math.max(0, alvoInt));
      // ataque rápido, solta devagar: pico explode, vale acalma sem flicker
      intensidade += (alvoInt - intensidade) *
        Math.min(1, dt * (alvoInt > intensidade ? 7 : 1.6) + (dt === 0 && seek ? 1 : 0));
      const e = intensidade;
      fase += dt * (reduzido ? .12 : .22 + 1.15 * e + .5 * pico);
      desdeTroca += dt;
      if (fade < 1) fade = Math.min(1, fade + dt / .9);

      // troca de padrão: forçada pela direção, ou auto em seção nova /
      // pico forte (dwell mínimo p/ não virar bagunça), pool pela energia
      const forcado = dirObj?.padrao;
      if (forcado !== undefined && forcado !== null) {
        const idx = typeof forcado === 'string'
          ? PADROES_LASER.indexOf(forcado) : forcado | 0;
        if (idx >= 0 && idx < PADROES.length) trocar(idx);
      } else if (!reduzido && desdeTroca > 5 &&
          ((secao !== null && secao !== secaoAnt && desdeTroca > 2.5) ||
           (pico > .72 && picoAnt <= .72) || desdeTroca > 14)) {
        trocar(sortear(e < .32 ? POOL_CALMO : e < .68 ? POOL_MEDIO : POOL_PICO));
      }
      secaoAnt = secao; picoAnt = pico;

      const fFade = fade * fade * (3 - 2 * fade);
      const fracao = .45 + .55 * e;                  // vale: ~metade dos feixes
      const base = ganho * (.34 + .8 * Math.pow(e, 1.25)) * (.72 + .5 * pico);
      const raioBase = (reduzido ? .85 : .9 + .45 * e) * (1 + .25 * pico);
      // strobe contido: só neste padrão, só em pico forte, 2,2 Hz
      const strobe = padrao === STROBE && !reduzido
        ? (pico > .6 ? ((t * 2.2) % 1 < .38 ? 1.3 : .05) : .35) : 1;

      for (let i = 0; i < ativo; i++) {
        let brilho = PADROES[padrao][1](i, ativo, fase, e, alvoA, 0);
        if (fade < 1) {
          const bAnt = PADROES[padraoAnt][1](i, ativo, fase, e, alvoB, 0);
          for (let k = 0; k < 2; k++)
            alvoA[k] = alvoB[k] + (alvoA[k] - alvoB[k]) * fFade;
          brilho = bAnt + (brilho - bAnt) * fFade;
        }
        const [ex, ey, ez, zona] = EMISSORES[i];
        const u = alvoA[0], v = alvoA[1];
        // (u,v) -> direção por zona; teto de descida garante >=90 desenhado
        // e passagem acima da caixa frontal (clip abaixo é só rede de segurança)
        if (zona === 0) dir.set(u * .95, Math.max(v, -.16), 1);          // trás -> sobre a plateia
        else if (zona === 1) dir.set(u * .8, Math.max(v * .62 - .22, -.36), -1); // plateia -> palco, acima delas
        else dir.set(-Math.sign(ex), Math.max(v * .7, -.18), u * .95);   // lateral -> cruza alto
        dir.normalize();
        const tx = ex + dir.x * ALCANCE_LASER, ty = ey + dir.y * ALCANCE_LASER,
          tz = ez + dir.z * ALCANCE_LASER;
        // REGRA DO BX: corta antes da caixa frontal das meninas
        const frac = cliparFrente(ex, ey, ez, tx, ty, tz);
        const presenca = Math.min(1, Math.max(0, (fracao * 1.18 - ordem[i]) / .18));
        dummy.position.set(ex, ey, ez);
        dummy.quaternion.setFromUnitVectors(CIMA, dir.normalize());
        for (const m of camadas) {
          const r = m.userData.raio * raioBase;
          dummy.scale.set(r, ALCANCE_LASER * frac, r); dummy.updateMatrix();
          m.setMatrixAt(i, dummy.matrix);
        }
        aInt.setX(i, frac < .15 ? 0
          : base * brilho * presenca * strobe * (reduzido ? .7 : 1));
      }
      for (const m of camadas) m.instanceMatrix.needsUpdate = true;
      aInt.needsUpdate = true;
      matGlow.uniforms.uAlfa.value = ganho * (.2 + .8 * e) * (.7 + .5 * pico);
      estado = { padrao, nomePadrao: PADROES[padrao][0],
        intensidade: e, pico, energia };
      return estado;
    },
    setCores(novas) { paleta = novas; aplicarCores(); },
    setQualidade(q) {
      ativo = FEIXES[q] ?? FEIXES.media;
      for (const m of camadas) m.count = ativo;
      caixas.count = ativo;
      geoGlow.setDrawRange(0, ativo);
    },
    setVisivel(v) { grupo.visible = v; },
    dispose() {
      geo.dispose(); geoGlow.dispose(); matGlow.dispose(); caixas.dispose();
      for (const m of camadas) m.material.dispose();
    },
  };
}
