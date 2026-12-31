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
  ['leque', (i, n, f, e, a, o) => { // 3 sub-leques: juntam num leque largo, dividem em feixes
    const g = i % 3, k = Math.floor(i / 3), s = k / (Math.ceil(n / 3) - 1) * 2 - 1;
    const div = Math.sin(f * 2.2) * .5 + .5, sep = (.16 + .46 * div) * (.8 + .25 * e);
    a[o] = (g - 1) * sep + s * (.62 - .4 * div) + Math.sin(f * 1.1) * .08;
    a[o + 1] = .56 - Math.abs(a[o]) * .36 + Math.sin(f * 2.3 + g * 2.1) * .07;
    return .85 + .3 * div;
  }],
  ['cruzada', (i, n, f, e, a, o) => { // 2 leques atravessam um pelo outro (X no cruzamento)
    const d = i % 2 ? 1 : -1, k = Math.floor(i / 2);
    const s = k / (Math.ceil(n / 2) - 1) * 2 - 1, sn = Math.sin(f * 1.7), cs = Math.cos(f * 1.7);
    a[o] = d * .62 * sn + s * .28 * (.75 + .45 * Math.abs(cs));
    a[o + 1] = .28 + d * s * .3 * cs + Math.sin(f * 2.1 + d) * .05;
    return .75 + .45 * Math.abs(cs);
  }],
  ['tunel', (i, n, f, e, a, o) => { // 2 anéis contra-girando, expandem alternados
    const d = i % 2 ? 1 : -1, k = Math.floor(i / 2);
    const g = k / Math.ceil(n / 2) * TAU + d * f * 1.6;
    const r = (d > 0 ? .88 : .58) + Math.sin(f * 2.6) * .1 * d;
    a[o] = Math.cos(g) * r; a[o + 1] = .2 + Math.sin(g) * r * .5;
    return .8 + .3 * Math.sin(f * 2.6) * d;
  }],
  ['grade', (i, n, f, e, a, o) => { // grade abre/fecha, linhas deslizam em contra-fase
    const col = i % 6, lin = Math.floor(i / 6) % 4;
    const abre = .3 + .7 * (Math.sin(f * 1.9) * .5 + .5);
    a[o] = (col - 2.5) / 2.5 * .82 * abre + Math.sin(f * 2.2 - lin * 1.4) * .16;
    a[o + 1] = -.22 + lin * .24 + Math.sin(f * 2.2 + col * 1.1) * .09;
    return .7 + .4 * Math.sin(f * 3 - col - lin * 1.5);
  }],
  ['espiral', (i, n, f, e, a, o) => { // 3 braços girando, raio respira, pulso sai pelo braço
    const k = Math.floor(i / 3), s = k / (Math.ceil(n / 3) - 1);
    const g = (i % 3) * TAU / 3 + s * 2.2 - f * 2;
    const r = (.14 + .78 * s) * (.8 + .22 * Math.sin(f * 2.4));
    a[o] = Math.cos(g) * r; a[o + 1] = .2 + Math.sin(g) * r * .52;
    return .7 + .45 * Math.sin(f * 3.2 - s * 6);
  }],
  ['perseguicao', (i, n, f, e, a, o) => { // feixe varre lado a lado, cauda atrasa, 3 fileiras
    const c = i / (n - 1) * 2 - 1, sn = Math.sin(f * 1.9);
    a[o] = Math.sin(f * 1.9 - (c + 1) * .55) * .64 + c * .3;
    a[o + 1] = .2 + Math.sin(f * 2.6 - (c + 1) * 1.6) * .28 + (i % 3 - 1) * .1;
    const d = (c - sn) / .35;
    return .25 + Math.exp(-d * d);
  }],
  ['chuva', (i, n, f, e, a, o) => { // 4 cortinas caindo em sequência, balanço lateral
    const c = i / (n - 1) * 2 - 1, folha = i % 4;
    const queda = (f * .42 + folha * .25 + Math.floor(i / 4) * .03) % 1;
    a[o] = c * .7 + Math.sin(f * 1.7 + folha * 1.57) * .14 + (queda - .5) * .24;
    a[o + 1] = .62 - queda;
    return .45 + .65 * Math.sin(Math.PI * queda);
  }],
  ['x-gigante', (i, n, f, e, a, o) => { // tesoura: X abre deitado, fecha em pé, centro balança
    const d = i % 2 ? 1 : -1, k = Math.floor(i / 2);
    const s = k / (Math.ceil(n / 2) - 1) * 2 - 1;
    const ang = d * (.7 + .55 * Math.sin(f * 2.1));
    a[o] = s * Math.cos(ang) * .88 + Math.sin(f * 1.05) * .12;
    a[o + 1] = .2 + s * Math.sin(ang) * .52;
    return .8 + .35 * Math.abs(Math.cos(f * 2.1));
  }],
  // Rodada 4 (L3): varredura/giro de verdade — f avança ~.2–1.9/s conforme
  // pico/energia, então multiplicadores 1.3–3.1 + amplitudes grandes =
  // movimento visível no vale e show rápido no pico, sincronizado (mesma
  // fase p/ todos, brilho-perseguição viajando junto). u/v nos limites de
  // sempre: nunca entra na caixa frontal (clamp por zona + cliparFrente).
  ['onda', (i, n, f, e, a, o) => { // onda viajando + conjunto varrendo lateral
    const u = i / (n - 1), c = u * 2 - 1, g = u * TAU * 2 - f * 3.1;
    a[o] = c * .82 + Math.sin(f * 1.35) * .16;
    a[o + 1] = .16 + Math.sin(g) * .4 * (.55 + .45 * e) + Math.sin(g * 2.7) * .06;
    return .62 + .5 * Math.max(0, Math.sin(g)); // crista brilha viajando
  }],
  ['strobe-pico', (i, n, f, e, a, o) => { // leque inclinando/varrendo; gate no pico
    const c = i / (n - 1) * 2 - 1, giro = Math.sin(f * 2.3);
    a[o] = Math.sin(f * 1.6) * .26 + c * (.58 + .14 * Math.cos(f * 2.3));
    a[o + 1] = .36 - Math.abs(c) * .28 + c * giro * .24; // cada flash, outra inclinação
    return .9 + .25 * Math.abs(giro);
  }],
  ['presas-nas-meninas', (i, n, f, e, a, o) => { // anel orbitando atrás de cada uma
    const g = f * 2.15 + Math.floor(i / 3) * (TAU / 8) + (i % 3) * 2.09;
    a[o] = [-.42, 0, .42][i % 3] + Math.cos(g) * .27;
    a[o + 1] = .08 + Math.sin(g) * .3;
    return .65 + .5 * (.5 + .5 * Math.sin(g)); // cabeça brilhante gira no anel
  }],
  ['coroa', (i, n, f, e, a, o) => { // arco alto rolando/balançando sobre as cabeças
    const u = i / (n - 1), bal = Math.sin(f * 1.9), g = Math.PI * u + bal * .6;
    a[o] = Math.cos(g) * .86 + bal * .1;
    a[o + 1] = .2 + Math.sin(g) * .44 * (.8 + .2 * e) + Math.cos(f * 1.9) * .07;
    return .68 + .45 * Math.max(0, Math.sin(Math.PI * u - f * 2.6)); // brilho persegue o arco
  }],
  ['cortina', (i, n, f, e, a, o) => { // cortina sobe/desce em onda viajando + balanço
    const u = i / (n - 1), c = u * 2 - 1, g = f * 2.5 - u * TAU * 1.5;
    a[o] = c * .8 + Math.sin(f * 1.7 + u * 5) * .14;
    a[o + 1] = .08 + Math.sin(g) * .34;
    return .62 + .48 * Math.max(0, Math.sin(g)); // faixa brilhante varre a cortina
  }],
  ['catavento', (i, n, f, e, a, o) => { // dois cataventos contra-girando, em rajadas
    const par = i % 2 ? -1 : 1; // quebra a simetria que escondia o giro
    const g = i / n * TAU + par * (f * 1.9 + Math.sin(f * .9) * .55);
    const r = .66 + .24 * Math.sin(f * 1.8 + (i % 2) * Math.PI); // abre/fecha alternado
    a[o] = Math.cos(g) * r + Math.sin(f * 1.1) * .07; // centro varre junto
    a[o + 1] = .2 + Math.sin(g) * r * .5;
    return .6 + .55 * Math.max(0, Math.sin(g * 2 - f * 1.9)); // cabeça gira perseguindo
  }],
  ['espelho', (i, n, f, e, a, o) => { // leque vira pelo centro, virada viaja por linha
    const c = i / (n - 1) * 2 - 1, lin = i % 4, g = f * 1.85 - lin * .38;
    a[o] = c * Math.cos(g) * .96; // metades cruzam e trocam de lado juntas
    a[o + 1] = -.04 + lin * .17 + Math.sin(f * 2.3 + Math.abs(c) * 3.2) * .13;
    return .72 + .5 * (1 - Math.abs(Math.cos(g))); // flash ao cruzar o centro
  }],
  ['explosao', (i, n, f, e, a, o) => { // estrela girando (anéis contra) e pulsando
    const g = i / n * TAU + (i % 2 ? -1 : 1) * f * 1.55 + (i % 2) * .13;
    const pulso = Math.sin(f * 2.9 + i * 1.7);
    const r = (.32 + .58 * e) * (.84 + .24 * pulso);
    a[o] = Math.cos(g) * r; a[o + 1] = .24 + Math.sin(g) * r * .52;
    return .55 + .7 * e + .25 * Math.max(0, pulso); // abre e brilha no mesmo pulso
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
  const geo = new THREE.CylinderGeometry(1, .7, 1, 10, 1, true); // quase paralelo: laser, não cone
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
      varying vec2 vUv; varying vec3 vCor; varying float vInt, vFres, vDist;
      void main(){
        vUv = uv; vCor = aCor; vInt = aIntensidade;
        vec4 mundo = modelMatrix * instanceMatrix * vec4(position, 1.);
        vec3 n = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vFres = abs(dot(n, normalize(cameraPosition - mundo.xyz)));
        vDist = distance(cameraPosition, mundo.xyz);
        gl_Position = projectionMatrix * viewMatrix * mundo;
      }`,
    fragmentShader: `
      uniform float uAlfa, uBranco;
      varying vec2 vUv; varying vec3 vCor; varying float vInt, vFres, vDist;
      void main(){
        float radial = pow(vFres, 2.4);            // luz concentrada no eixo, borda some (rodada 4: fino)
        float longo = smoothstep(0., .025, vUv.y)  // nasce suave no emissor
          * (1. - vUv.y * .15) * smoothstep(1., .93, vUv.y); // visível até a ponta
        // mais brilho p/ compensar a finura e o feixe não sumir no celular
        vec3 cor = mix(vCor * 1.9, vec3(1.5), uBranco * radial * radial);
        // feixe rente à câmera (vista do alto) não toma a tela inteira
        float perto = mix(.3, 1., smoothstep(14., 70., vDist));
        gl_FragColor = vec4(cor, uAlfa * vInt * radial * longo * perto);
      }`,
  });
  // Rodada 4 (bx: grossos demais): núcleo fino quase branco + meio
  // colorido + halo contido — raios ~1/3 dos da rodada 3, alfa mantido/
  // reforçado p/ continuar visível no celular. [raio, alfa, branco]
  const camadas = [[.08, 1, .9], [.18, .55, .3], [.38, .18, 0]]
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
        gl_PointSize = clamp(320. / -mv.z, 2., 24.);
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

  let ultimoBeat = -1, tAnt = null, fase = 0, intensidade = 0;
  let padrao = 0, padraoAnt = 0, fade = 1, fadeDur = .9, desdeTroca = 99, secaoAnt = null;
  // sincronia (rodada 4): acento = piscar do pico (ataque instantâneo,
  // decai ~0,18s), janela de strobe só pós-drop; desdePicoAnt detecta onset
  let acento = 0, ultimoAcento = -9, desdePicoAnt = 99, strobeInicio = -9;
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

  function trocar(novo, dur = .9) {
    if (novo === padrao) return;
    padraoAnt = padrao; padrao = novo; fade = 0; fadeDur = dur; desdeTroca = 0;
    rotCor = (rotCor + 1) % Math.max(1, paleta.length); aplicarCores();
  }
  function sortear(pool) { // determinístico, nunca repete o atual
    for (let k = 0; k < pool.length; k++) {
      sorteio = (sorteio * 1103515245 + 12345) & 0x7fffffff;
      const cand = pool[(sorteio >>> 16) % pool.length]; // bits altos: LCG mod pequeno vicia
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
      if (seek) { fade = 1; desdeTroca = 99; acento = 0; strobeInicio = -9; desdePicoAnt = 99; }

      // direção: objeto {intensidade,ganho,padrao} ou número=ganho
      const dirObj = (direcao && typeof direcao === 'object') ? direcao : null;
      const ganho = dirObj ? (dirObj.ganho ?? 1)
        : (typeof direcao === 'number' ? direcao : 1);

      let energia, alvoInt, pico, secao = null, secaoNome = null;
      let desdePico = 99, proximoPicoEm = 99;
      if (est) {
        energia = est.energiaSuave ?? est.energia ?? 0;
        alvoInt = dirObj?.intensidade ?? est.intensidade ?? energia;
        pico = est.pico ?? 0; secao = est.secao ?? null;
        secaoNome = est.secaoNome ?? secao;
        desdePico = est.desdePico ?? 99;
        proximoPicoEm = est.proximoPicoEm ?? 99;
      } else { // legado sem musica.js: força medida por beat como ponte
        const b = beatEm(t, offset);
        if (aoBater && b.beat === ultimoBeat + 1) aoBater(b.beat, b.forca, b.compasso);
        ultimoBeat = b.beat;
        energia = alvoInt = b.forca; pico = b.pulso * b.forca;
        desdePico = b.fase * BEAT;
      }
      alvoInt = Math.min(1, Math.max(0, alvoInt));
      // ataque rápido, solta devagar: pico explode, vale acalma sem flicker
      intensidade += (alvoInt - intensidade) *
        Math.min(1, dt * (alvoInt > intensidade ? 7 : 1.6) + (dt === 0 && seek ? 1 : 0));
      const e = intensidade;
      // onset de pico/drop: desdePico reseta; força = envelope invertido
      // (pico = força·exp(-desdePico/0,35) em musica.js)
      const novoPico = !seek && desdePico < desdePicoAnt - .01 && desdePico < .12;
      const forcaPico = novoPico
        ? Math.min(1, pico * Math.exp(desdePico / .35)) : 0;
      desdePicoAnt = desdePico;
      if (forcaPico >= .55 && t - ultimoAcento > .34) { // piscar, <3/s
        acento = Math.max(acento, forcaPico); ultimoAcento = t;
      }
      acento *= Math.exp(-dt / .18);
      const acentoGate = acento * (.35 + .65 * e) * (reduzido ? .25 : 1);
      // strobe contido: janela de 0,9s só após drop real (força>=0,85,
      // 6 na música), modulação senoidal 2 Hz piso 0,78 — nunca apaga,
      // abaixo dos 3 flashes/s do WCAG; reduced-motion desliga
      if (est && forcaPico > .82 && !reduzido && t - strobeInicio > 1.8) // .82 separa pico (<=.79) de drop (>=.85)
        strobeInicio = t - desdePico;
      // movimento: fase acelera com energia, chuta no pico e antecipa
      // o drop no build (proximoPicoEm), vale continua lento
      const antecipa = secao === 'build' && proximoPicoEm < 1.5
        ? (1.5 - proximoPicoEm) / 1.5 : 0;
      fase += dt * (reduzido ? .12 // L2/L3 já subiram multiplicadores internos
        : .45 + 1.55 * e + 1.1 * acentoGate + .5 * antecipa);
      desdeTroca += dt;
      if (fade < 1) fade = Math.min(1, fade + dt / fadeDur);

      // troca de padrão nos eventos certos: drop fura dwell (crossfade
      // rápido), fronteira de seção (nome fino) com dwell 2,5s, pico
      // forte com dwell 6s, teto de 10s (~frase) — pool pelo clima da
      // seção, não pela intensidade suavizada que atrasa na fronteira
      const pool = secao === 'refrao' ? POOL_PICO
        : secao === 'verso' || secao === 'build' ||
          (secao === 'outro' && secaoNome !== 'fade') ? POOL_MEDIO
        : secao ? POOL_CALMO
        : e < .32 ? POOL_CALMO : e < .68 ? POOL_MEDIO : POOL_PICO;
      const forcado = dirObj?.padrao;
      if (forcado !== undefined && forcado !== null) {
        const idx = typeof forcado === 'string'
          ? PADROES_LASER.indexOf(forcado) : forcado | 0;
        if (idx >= 0 && idx < PADROES.length) trocar(idx);
      } else if (!reduzido && forcaPico > .82) {
        trocar(sortear(POOL_PICO), .35); // drop: padrão de pico já
      } else if (!reduzido && secaoNome !== null && secaoAnt !== null &&
          secaoNome !== secaoAnt && desdeTroca > 2.5) {
        trocar(sortear(pool), .6);
      } else if (!reduzido && ((desdeTroca > 10 && e > .1) || // teto não troca no vale/fade
          (forcaPico >= .75 && desdeTroca > 6))) {
        trocar(sortear(pool));
      }
      secaoAnt = secaoNome;

      const fFade = fade * fade * (3 - 2 * fade);
      const fracao = Math.min(1, .45 + .55 * e + .25 * acentoGate); // pico: mais feixes
      // piscar no pico: acento instantâneo sobre o envelope, contraste
      // ~2x no drop e nunca apaga (piso .68); vale pisca pouco (gate por e)
      const base = ganho * (.34 + .8 * Math.pow(e, 1.25)) *
        (.68 + .35 * pico + .5 * acentoGate);
      // finura rodada 4: cresce pouco com energia/pico (antes .9–1,69)
      const raioBase = (reduzido ? .8 : .85 + .25 * e) * (1 + .12 * pico);
      const dtStrobe = t - strobeInicio;
      const strobe = reduzido ? 1
        : dtStrobe < .9 // janela pós-drop: 1,22→0,78 senoidal, desvanecendo
          ? 1 + (1 - dtStrobe / .9) * .22 * Math.cos(TAU * 2 * dtStrobe)
        : padrao === STROBE ? .7 + .5 * acentoGate : 1; // fora do drop, pulsa no pico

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
      matGlow.uniforms.uAlfa.value = ganho * (.2 + .8 * e) *
        (.65 + .5 * pico + .6 * acentoGate); // glow pisca junto
      estado = { padrao, nomePadrao: PADROES[padrao][0],
        intensidade: e, pico, energia, acento };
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
