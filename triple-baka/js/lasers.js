// E1 rodada 2 — Lasers de show: 16 padrões, dirigidos pelos PICOS DE
// INTERESSE da música (js/musica.js), não por BPM. Vale = calmo (poucos
// feixes, fracos, lentos); pico = explosivo (todos, brilhantes, rápidos).
//
// REGRA DO BX (obrigatória, todos os padrões): na vista frontal os lasers
// NUNCA bloqueiam as meninas — sempre atrás, laterais ou acima delas, nunca
// cruzando na frente dos corpos/rostos. Implementação geométrica, não
// promessa de padrão: (1) todo emissor fica atrás do plano das meninas
// (torres z=-26, truss z=-28, chão z=-16; meninas em z≈0); (2) todo alvo de
// padrão mora atrás (z<=-7), lateral (|x|>=44) ou acima (y>=24); (3) rede de
// segurança cliparFrente(): o segmento emissor→alvo é testado contra a caixa
// frontal protegida CAIXA_FRENTE (x[-24,24] y[-1,21.5] z[-4,80]) e o feixe é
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
// Render: 1 geometria instanciada reusada, 3 camadas aditivas (núcleo fino
// quase branco + meio colorido + halo largo fraco) + glow nos emissores =
// 4 draw calls, 24 feixes máx (8/16/24 por qualidade), zero alocação/frame.
// shortcut: emissores nas torres atuais (±46,-26) e truss imaginário atrás —
// se o palco mudar de layout, ajustar EMISSORES/CAIXA_FRENTE aqui.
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

// Caixa frontal das três (meninas ~17u altas em z≈0, câmera frontal z=58):
// nenhum feixe entra nela. Exportada p/ teste/integrador conferir.
export const CAIXA_FRENTE = { x: 24, yMin: -1, yMax: 21.5, zMin: -4, zMax: 80 };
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
// Emissores TODOS atrás das meninas: torres, truss superior, chão do fundo.
// Qualidade baixa (8) = só torres, simétrico; média +truss; alta +chão.
const EMISSORES = [
  ...[32, 26.6, 21.2, 15.8].flatMap(y => [[-46, y, -26], [46, y, -26]]),
  ...[-35, -25, -15, -5, 5, 15, 25, 35].map(x => [x, 38, -28]),
  ...[-35, -25, -15, -5, 5, 15, 25, 35].map(x => [x, 0.8, -16]),
];

// Padrões: escrevem alvo (x,y,z) em `a[o..o+2]`, devolvem fator de brilho.
// i/n = feixe, f = fase de movimento (avança rápido no pico, devagar no
// vale), e = intensidade suave 0..1. Alvos atrás/laterais/acima (ver topo).
const TAU = Math.PI * 2;
const PADROES = [
  ['leque', (i, n, f, e, a, o) => { // leque abrindo/fechando atrás delas
    const c = i / (n - 1) * 2 - 1, ab = .55 + .45 * Math.sin(f * .7);
    a[o] = c * 54 * ab * (.65 + .35 * e);
    a[o + 1] = 27 - Math.abs(c) * 15 + Math.sin(f + i * .6) * 2; a[o + 2] = -12;
    return .9;
  }],
  ['cruzada', (i, n, f, e, a, o) => { // varredura cruzada, X que respira
    const c = i / (n - 1) * 2 - 1, s = Math.sin(f * .8);
    a[o] = c * 52 * s; a[o + 1] = 20 - c * 15 * Math.cos(f * .8); a[o + 2] = -13;
    return .85 + .15 * Math.abs(s);
  }],
  ['tunel', (i, n, f, e, a, o) => { // anel girando atrás, efeito túnel
    const g = i / n * TAU + f * .55, r = 1 + .22 * Math.sin(f * 1.3);
    a[o] = Math.cos(g) * 36 * r; a[o + 1] = 20 + Math.sin(g) * 17 * r;
    a[o + 2] = -16 + Math.sin(g * 2) * 4; return .9;
  }],
  ['grade', (i, n, f, e, a, o) => { // grade de pontos deslizando por linha
    const col = i % 6, lin = Math.floor(i / 6) % 4;
    a[o] = (col - 2.5) * 18 + Math.sin(f * .5 + lin * 1.7) * 3.5;
    a[o + 1] = 3.5 + lin * 9.5; a[o + 2] = -14;
    return .75 + .25 * Math.sin(f * 2 + i * 1.3);
  }],
  ['espiral', (i, n, f, e, a, o) => {
    const u = i / (n - 1), g = u * TAU * 2 - f * 1.35, r = 5 + u * 32;
    a[o] = Math.cos(g) * r; a[o + 1] = 20 + Math.sin(g) * r * .6; a[o + 2] = -15;
    return .8 + .2 * u;
  }],
  ['perseguicao', (i, n, f, e, a, o) => { // cabeça brilhante varre, resto rastro
    const c = i / (n - 1) * 2 - 1, x = c * 50;
    const hx = Math.sin(f * 1.1) * 44, d = (x - hx) / 15;
    a[o] = x; a[o + 1] = 7 + (i % 4) * 8.5 + Math.cos(f * 1.7) * 3; a[o + 2] = -13;
    return .12 + Math.exp(-d * d);
  }],
  ['chuva', (i, n, f, e, a, o) => { // pontas caindo atrás, feixes verticais
    const c = i / (n - 1) * 2 - 1;
    const y = 35 - ((f * 7 + (i * .618 % 1) * 35) % 35);
    a[o] = c * 50 + Math.sin(f * 1.3 + i) * 2; a[o + 1] = y; a[o + 2] = -13;
    return .35 + .65 * (y / 35);
  }],
  ['x-gigante', (i, n, f, e, a, o) => { // duas diagonais, tesoura lenta
    const c = i / (n - 1) * 2 - 1, d = i % 2 ? 1 : -1;
    a[o] = c * 54; a[o + 1] = 20 + d * c * 17 * (.8 + .2 * Math.sin(f * .6));
    a[o + 2] = -14; return .95;
  }],
  ['onda', (i, n, f, e, a, o) => { // onda senoidal viajando no fundo
    const u = i / (n - 1), c = u * 2 - 1;
    a[o] = c * 55; a[o + 1] = 18 + Math.sin(u * TAU * 2 - f * 2.2) * 10 * (.45 + .55 * e);
    a[o + 2] = -13; return .85;
  }],
  ['strobe-pico', (i, n, f, e, a, o) => { // leque parado; brilho gateado no pico
    const c = i / (n - 1) * 2 - 1;
    a[o] = c * 52; a[o + 1] = 29 - Math.abs(c) * 17; a[o + 2] = -12; return 1;
  }],
  ['presas-nas-meninas', (i, n, f, e, a, o) => { // converge atrás de cada uma
    const gx = [-15, 0, 15][i % 3], nivel = Math.floor(i / 3) % 4;
    a[o] = gx + Math.sin(f * 1.2 + i * .9) * 1.6;
    a[o + 1] = 2 + nivel * 5.6; a[o + 2] = -7.5; return .9;
  }],
  ['coroa', (i, n, f, e, a, o) => { // arco por cima das cabeças p/ plateia
    const g = Math.PI * (i / (n - 1)), s = Math.sin(g);
    a[o] = Math.cos(g) * 47; a[o + 1] = 25 + s * 19 + Math.sin(f * .9 + i) * 1.2;
    a[o + 2] = 14 - s * 20; return .9;
  }],
  ['cortina', (i, n, f, e, a, o) => { // cortina vertical ondulando no fundo
    const u = i / (n - 1), c = u * 2 - 1;
    a[o] = c * 49; a[o + 1] = 1.2; a[o + 2] = -15 + Math.sin(f * 1.6 + u * 6) * 3.5;
    return .8 + .2 * Math.sin(f + u * 9);
  }],
  ['catavento', (i, n, f, e, a, o) => { // raios girando atrás delas
    const g = i / n * TAU + f * 1.0;
    a[o] = Math.cos(g) * 43; a[o + 1] = 21 + Math.sin(g) * 19; a[o + 2] = -15;
    return .85 + .15 * Math.sin(g * 3);
  }],
  ['espelho', (i, n, f, e, a, o) => { // metades espelhadas abrem/fecham juntas
    const c = i / (n - 1) * 2 - 1, s = Math.abs(Math.sin(f * .85));
    a[o] = Math.sign(c || 1) * (45 - 31 * s) + c * 6;
    a[o + 1] = 9 + (i % 4) * 7.5 + Math.cos(f * .85) * 4; a[o + 2] = -12;
    return .9;
  }],
  ['explosao', (i, n, f, e, a, o) => { // estrela que abre com a intensidade
    const g = i / n * TAU + (i % 2) * .13;
    const r = (13 + 31 * e) * (.85 + .15 * Math.sin(f * 3 + i * 1.7));
    a[o] = Math.cos(g) * r * 1.3; a[o + 1] = 20 + Math.sin(g) * r * .68;
    a[o + 2] = -14; return .55 + .65 * e;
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
  const geo = new THREE.CylinderGeometry(1, .14, 1, 8, 1, true);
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
        float radial = pow(vFres, 1.6);            // borda macia, sem serrilha
        float longo = smoothstep(0., .05, vUv.y)   // nasce suave no emissor
          * (1. - vUv.y * .35) * smoothstep(1., .74, vUv.y); // e morre na ponta
        vec3 cor = mix(vCor, vec3(1.), uBranco * radial * radial);
        gl_FragColor = vec4(cor, uAlfa * vInt * radial * longo);
      }`,
  });
  // núcleo fino quase branco + meio colorido + halo largo bem fraco
  const camadas = [[.09, .95, .8], [.27, .38, .28], [.7, .09, 0]]
    .map(([raio, alfa, branco]) => {
      const m = new THREE.InstancedMesh(geo, material(alfa, branco), MAX_FEIXES);
      m.count = ativo; m.frustumCulled = false; m.renderOrder = 12;
      m.userData.raio = raio; return m;
    });

  // Glow pontual nos emissores (a "lente" acesa de onde o feixe sai).
  const posGlow = new Float32Array(MAX_FEIXES * 3);
  EMISSORES.forEach((e, i) => posGlow.set(e, i * 3));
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
        gl_PointSize = clamp(260. / -mv.z, 2., 26.);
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

  const grupo = new THREE.Group();
  grupo.add(...camadas, glow);

  const dummy = new THREE.Object3D(), dir = new THREE.Vector3(),
    CIMA = new THREE.Vector3(0, 1, 0), tmpCor = new THREE.Color();
  const alvoA = new Float32Array(3), alvoB = new Float32Array(3);
  // ordem de entrada por feixe: centro do grupo primeiro, pares simétricos
  const ordem = Array.from({ length: MAX_FEIXES },
    (_, i) => Math.abs((i % 8) - 3.5) / 3.5);

  let ultimoBeat = -1, tAnt = null, fase = 0, intensidade = 0, picoAnt = 0;
  let padrao = 0, padraoAnt = 0, fade = 1, desdeTroca = 99, secaoAnt = null;
  let sorteio = 0, estado = { padrao: 0, nomePadrao: PADROES[0][0],
    intensidade: 0, pico: 0, energia: 0 };

  function aplicarCores() {
    for (let i = 0; i < MAX_FEIXES; i++) {
      tmpCor.set(paleta[(i + rotCor) % paleta.length]);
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
      const fracao = .3 + .7 * e;                    // vale: ~1/3 dos feixes
      const base = ganho * (.1 + .9 * Math.pow(e, 1.4)) * (.6 + .55 * pico);
      const raioBase = (reduzido ? .8 : .75 + .55 * e) * (1 + .3 * pico);
      // strobe contido: só neste padrão, só em pico forte, 2,2 Hz
      const strobe = padrao === STROBE && !reduzido
        ? (pico > .6 ? ((t * 2.2) % 1 < .38 ? 1.3 : .05) : .35) : 1;

      for (let i = 0; i < ativo; i++) {
        let brilho = PADROES[padrao][1](i, ativo, fase, e, alvoA, 0);
        if (fade < 1) {
          const bAnt = PADROES[padraoAnt][1](i, ativo, fase, e, alvoB, 0);
          for (let k = 0; k < 3; k++)
            alvoA[k] = alvoB[k] + (alvoA[k] - alvoB[k]) * fFade;
          brilho = bAnt + (brilho - bAnt) * fFade;
        }
        const [ex, ey, ez] = EMISSORES[i];
        dir.set(alvoA[0] - ex, alvoA[1] - ey, alvoA[2] - ez);
        const alcanceTotal = dir.length();
        // REGRA DO BX: corta antes da caixa frontal das meninas
        const frac = cliparFrente(ex, ey, ez, alvoA[0], alvoA[1], alvoA[2]);
        const presenca = Math.min(1, Math.max(0, (fracao * 1.18 - ordem[i]) / .18));
        dummy.position.set(ex, ey, ez);
        dummy.quaternion.setFromUnitVectors(CIMA, dir.normalize());
        for (const m of camadas) {
          const r = m.userData.raio * raioBase;
          dummy.scale.set(r, alcanceTotal * frac, r); dummy.updateMatrix();
          m.setMatrixAt(i, dummy.matrix);
        }
        aInt.setX(i, frac < .15 ? 0
          : base * brilho * presenca * strobe * (reduzido ? .7 : 1));
      }
      for (const m of camadas) m.instanceMatrix.needsUpdate = true;
      aInt.needsUpdate = true;
      matGlow.uniforms.uAlfa.value = ganho * (.12 + .75 * e) * (.7 + .5 * pico);
      estado = { padrao, nomePadrao: PADROES[padrao][0],
        intensidade: e, pico, energia };
      return estado;
    },
    setCores(novas) { paleta = novas; aplicarCores(); },
    setQualidade(q) {
      ativo = FEIXES[q] ?? FEIXES.media;
      for (const m of camadas) m.count = ativo;
      geoGlow.setDrawRange(0, ativo);
    },
    setVisivel(v) { grupo.visible = v; },
    dispose() {
      geo.dispose(); geoGlow.dispose(); matGlow.dispose();
      for (const m of camadas) m.material.dispose();
    },
  };
}
