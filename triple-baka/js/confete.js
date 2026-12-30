// C rodada 3 — Confete também de FORA do palco (bx): canhões altos sobre a
// plateia (z=84, y~50), laterais fora (x=±58) e atrás alto (viga z=-32);
// chuva cai no palco E sobre a plateia (z 60..96).
// Rodada 4 (bx 16:06): NENHUM jorro no centro/performance (x±34, z-20..+18)
// — emissor 'centro', fileira frontal e explosão sobre as meninas removidos;
// todo jato nasce lateral/atrás/sobre a plateia inclinado p/ FORA, e sobre
// o palco só chuva alta dispersa. Na queda, deriva/turbulência espalha bem
// mais (antes só flutter oscilando no lugar).
// (rodada 2:) pool instanciado único, 1 draw
// call, física leve 100% no vertex shader (gravidade com arrasto + queda
// terminal lenta + flutter + tombo). CPU só escreve atributos ao emitir.
// Sincronia por PICOS (BOARD rodada 2): confete é prêmio de pico/drop —
// pico fraco não ganha nada, cooldown longo, vale = zero confete.
//
// Integração (coordenador):
//   import { criarConfete, PADROES_CONFETE } from './confete.js';
//   const confete = criarConfete({ qualidade: S.qualidade, cores: TEMAS.show.parede });
//   palco.add(confete.grupo);
//   // diretor:  criarDiretor({ aoEvento: ev => { fumaca.aoEvento(ev); confete.aoEvento(ev); } })
//   // no loop:  confete.atualizar(audio.currentTime, estadoMusica(audio.currentTime));
//   // manual:   confete.disparar('explosao-dourada', 1);
//   // tema/qualidade/visível: setCores(t.parede) / setQualidade(q) / setVisivel(v)
import * as THREE from 'three';

// Saturadas de festa; setCores troca as 3 primeiras pelas do tema.
const PALETA = ['#39c5bb', '#ff5d8f', '#ffd23f', '#8f7bff', '#3fa9ff', '#ff7b39', '#7dff4d'];
const DOURADO = ['#ffd23f', '#ffb700', '#fff3b0', '#e8e8f2']; // dourado + prata

// Emissores: [x,y,z] — TODOS fora da performance (x±34, z-20..+18):
// cantos/laterais do deck, sobre a plateia, laterais externas, viga de
// trás. 'alto' é só origem nominal da chuva (área sorteada em emitir()).
const EMISSORES = {
  cantoE: [-38, 1, 20], cantoD: [38, 1, 20],
  latE: [-43, 1, -6], latD: [43, 1, -6],
  alto: [0, 32, -6], // chuva alta dispersa (nunca jato)
  plateiaE: [-32, 50, 84], plateiaD: [32, 50, 84], plateiaC: [0, 52, 86],
  foraE: [-58, 8, 34], foraD: [58, 8, 34],
  trasE: [-34, 42, -32], trasD: [34, 42, -32],
};

// Tiro: {emissor|[x,y,z], atraso, dur(emissão), total(partículas), vel,
// dir:[dx,dy,dz] normalizado no uso, espalhamento, tipo:
// 'papel'|'serpentina'|'metalico', cores:'festa'|'dourado'}
const tiro = (emissor, o = {}) => ({ emissor, atraso: 0, dur: .12, total: 260,
  vel: 30, dir: [0, 1, .18], esp: .45, tipo: 'papel', cores: 'festa', ...o });
// Todo jato inclina p/ FORA (bx r4): canto/lateral/externa/viga abrem p/ o
// seu lado; plateia atira rumo ao palco mas divergindo p/ as laterais.
const tiroCanto = (lado, o = {}) => tiro(lado < 0 ? 'cantoE' : 'cantoD',
  { dir: [lado * .38, 1, .14], ...o });
const tiroPlateia = (lado, o = {}) => tiro(lado < 0 ? 'plateiaE' : 'plateiaD',
  { dir: [lado * .32, .3, -1], vel: 36, esp: .4, ...o });
const tiroFora = (lado, o = {}) => tiro(lado < 0 ? 'foraE' : 'foraD',
  { dir: [lado * .62, 1, -.12], vel: 32, ...o });
const tiroTras = (lado, o = {}) => tiro(lado < 0 ? 'trasE' : 'trasD',
  { dir: [lado * .38, .5, .5], vel: 32, esp: .4, ...o });
let ladoUnico = 1; // canhao-unico alterna o lado a cada disparo

const PADROES = {
  'canhao-unico':      () => [tiroFora(ladoUnico *= -1, { total: 360, vel: 34 })],
  'canhoes-laterais':  () => [tiroCanto(-1), tiroCanto(1)],
  'chuva':             () => [tiro('alto', { dur: 2.6, total: 650, vel: 3, dir: [0, .2, 0],
                               esp: 1, chuva: 1 }),
                               tiro('plateiaC', { dur: 2.6, total: 450, vel: 3, dir: [0, .2, 0],
                               esp: 1, chuva: 2 })], // palco (dispersa) + sobre a plateia
  'chuva-plateia':     () => [tiro('plateiaC', { dur: 2.4, total: 800, vel: 3, dir: [0, .2, 0],
                               esp: 1, chuva: 2 })],
  'canhoes-plateia':   () => [tiroPlateia(-1, { total: 380 }), tiroPlateia(1, { total: 380 }),
                               tiroTras(-1, { atraso: .3, total: 240 }),
                               tiroTras(1, { atraso: .3, total: 240 })],
  'laterais-fora':     () => [tiroFora(-1), tiroFora(1),
                               tiroTras(-1, { atraso: .25, total: 220 }),
                               tiroTras(1, { atraso: .25, total: 220 })],
  // explosão nas vigas de trás (alto, atrás das meninas, abrindo p/ fora)
  'explosao-dourada':  () => [-1, 1].map(lado => tiroTras(lado, { total: 280, vel: 17,
                               dir: [lado * .45, .55, -.15], esp: 1,
                               tipo: 'metalico', cores: 'dourado' })),
  'explosao-colorida': () => [-1, 1].map(lado => tiroTras(lado, { total: 300, vel: 18,
                               dir: [lado * .45, .55, -.15], esp: 1 })),
  'serpentina':        () => [tiroCanto(-1, { total: 150, tipo: 'serpentina', vel: 28 }),
                               tiroCanto(1, { total: 150, tipo: 'serpentina', vel: 28 }),
                               tiroPlateia(-1, { atraso: .2, total: 130, tipo: 'serpentina' }),
                               tiroPlateia(1, { atraso: .2, total: 130, tipo: 'serpentina' })],
  'metalico':          () => [tiro('alto', { dur: 2, total: 700, vel: 3, dir: [0, .2, 0],
                               esp: 1, chuva: 1, tipo: 'metalico', cores: 'dourado' })],
  // cascata: pares laterais da frente p/ trás; onda: fileira de trás
  // abrindo do centro p/ as pontas (atrás das meninas, jato p/ fora/trás)
  'cascata':           () => [[40, 20], [44, 8], [46, -6], [42, -20]].flatMap(([x, z], i) =>
                               [-1, 1].map(lado => tiro([lado * x, 1, z],
                                 { atraso: i * .11, total: 130, dir: [lado * .4, 1, .1] }))),
  'onda':              () => [13, -13, 25, -25, 37, -37].map((x, i) =>
                               tiro([x, 1, -27], { atraso: i * .09, total: 150,
                                 dir: [Math.sign(x) * .35, 1, -.3] })),
  'anel':              () => [[-40, 20], [-46, 0], [-40, -22], [-20, -27], [0, -29],
                               [20, -27], [40, -22], [46, 0], [40, 20]]
                               .map(([x, z], i) => tiro([x, 1, z],
                                 { atraso: i * .05, total: 120,
                                   dir: [x / 46 * .55, 1, z / 29 * .4] })),
  'fonte':             () => [-1, 1].map(lado => tiroCanto(lado,
                               { dur: 2.2, total: 420, vel: 21, esp: .2,
                                 dir: [lado * .35, 1, .1] })),
  'pulso':             () => [tiroCanto(-1, { total: 170, dur: .08 }),
                               tiroCanto(1, { total: 170, dur: .08 }),
                               tiro('latE', { total: 150, dur: .08, dir: [-.45, 1, .1] }),
                               tiro('latD', { total: 150, dur: .08, dir: [.45, 1, .1] })],
  'leque':             () => [-1, 1].flatMap(lado => [.15, .5, .85].map((dx, i) =>
                               tiroCanto(lado, { atraso: i * .07, total: 120,
                                 dir: [lado * dx, 1, .14] }))),
  'duplo':             () => [tiroCanto(-1), tiroCanto(1),
                               tiroCanto(-1, { atraso: .38, tipo: 'metalico', cores: 'dourado' }),
                               tiroCanto(1, { atraso: .38, tipo: 'metalico', cores: 'dourado' })],
  'final':             () => [tiroCanto(-1, { total: 380 }), tiroCanto(1, { total: 380 }),
                               tiroPlateia(-1, { atraso: .15, total: 300, tipo: 'metalico', cores: 'dourado' }),
                               tiroPlateia(1, { atraso: .15, total: 300, tipo: 'metalico', cores: 'dourado' }),
                               tiroFora(-1, { atraso: .3, total: 260 }), tiroFora(1, { atraso: .3, total: 260 }),
                               tiroTras(-1, { atraso: .3, total: 260 }), tiroTras(1, { atraso: .3, total: 260 }),
                               tiro('alto', { atraso: .25, dur: 2.4, total: 800, vel: 3,
                                 dir: [0, .2, 0], esp: 1, chuva: 1, tipo: 'metalico', cores: 'dourado' })],
  'brisa':             () => [tiro('latE', { dur: 1.8, total: 130, vel: 15, dir: [-.5, 1, .1] }),
                               tiro('latD', { dur: 1.8, total: 130, vel: 15, dir: [.5, 1, .1] }),
                               tiroFora(-1, { dur: 1.8, total: 110, vel: 18 }),
                               tiroFora(1, { dur: 1.8, total: 110, vel: 18 })],
};
export const PADROES_CONFETE = Object.keys(PADROES);

const MAX = 2600;
const TETO = { baixa: 950, media: 1700, alta: MAX };
const BANDA = { papel: 0, serpentina: 1, metalico: 2 }; // forma via floor(seed)

export function criarConfete({ qualidade = 'media', cores = PALETA.slice(0, 3) } = {}) {
  let paleta = [...cores, ...PALETA.slice(3)].map(c => new THREE.Color(c));
  const dourado = DOURADO.map(c => new THREE.Color(c));
  const uAgora = { value: 0 };
  const grupo = new THREE.Group();

  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(
    new Float32Array([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(
    new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const aOrigem = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  const aVel = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  const aDados = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); // nasc, vida, tam, seed+banda
  const aCor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  for (let i = 0; i < MAX; i++) aDados.array[i * 4] = -999;
  for (const a of [aOrigem, aVel, aDados, aCor]) a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aOrigem', aOrigem); geo.setAttribute('aVel', aVel);
  geo.setAttribute('aDados', aDados); geo.setAttribute('aCor', aCor);
  let teto = TETO[qualidade] ?? TETO.media;
  geo.instanceCount = teto;

  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uAgora },
    vertexShader: `
      attribute vec3 aOrigem, aVel, aCor; attribute vec4 aDados;
      uniform float uAgora;
      varying vec3 vCor; varying vec2 vUv; varying float vAlfa, vBrilho, vForma;
      void main(){
        float idade = uAgora - aDados.x;
        float fase = idade / aDados.y;
        vUv = uv; vCor = aCor; vForma = floor(aDados.w);
        float seed = fract(aDados.w);
        if (idade < 0. || fase > 1.) { gl_Position = vec4(0., 0., -10., 1.); vAlfa = 0.; vBrilho = 0.; return; }
        // gravidade c/ arrasto: sobe freando, cai na velocidade terminal do papel
        float k = .85, e = (1. - exp(-idade * k)) / k;
        float vTerm = mix(2.2, 4.3, seed) * (vForma > .5 && vForma < 1.5 ? .72 : 1.);
        vec3 centro = aOrigem + aVel * e;
        centro.y -= vTerm * max(idade - e, 0.);
        // espalha na queda (bx r4): deriva própria de cada papel (direção e
        // força pelo seed, cresce depois do ápice) + rajada de vento comum;
        // antes era só flutter oscilando — o bolo caía junto, no mesmo lugar
        float queda = smoothstep(.9, 4.2, idade);
        float deriva = queda * mix(4., 13., fract(seed * 5.));
        centro.x += sin(seed * 43.7) * deriva
                  + sin(uAgora * .55 + seed * 6.28) * queda * 2.2;
        centro.z += cos(seed * 37.3) * deriva * .72;
        // flutter: balança mais conforme perde velocidade
        float bal = smoothstep(.25, 1.2, idade) * (vForma > .5 && vForma < 1.5 ? 1.2 : 1.75);
        centro.x += sin(idade * mix(2.2, 4.2, seed) + seed * 40.) * bal;
        centro.z += cos(idade * mix(1.9, 3.6, fract(seed * 7.)) + seed * 31.) * bal * .8;
        // pousa no deck (elipse rx44/rz30) ou na arena rebaixada fora dele
        vec2 el = centro.xz / vec2(44., 30.);
        float piso = mix(-4.4, .16, step(dot(el, el), 1.));
        centro.y = max(centro.y, piso + seed * .08);
        // tombo em 2 eixos; serpentina torce rápido no eixo longo
        float giro = idade * mix(3., 7.5, fract(seed * 13.)) * (vForma > .5 && vForma < 1.5 ? 1.7 : 1.);
        vec3 p = position;
        p.xy *= aDados.z * (vForma > .5 && vForma < 1.5 ? vec2(.3, 1.9)
                 : vForma > 1.5 ? vec2(1., .62) : vec2(1., mix(.45, 1., fract(seed * 3.))));
        float cx = cos(giro + seed * 20.), sx = sin(giro + seed * 20.);
        p = vec3(p.x, p.y * cx, p.y * sx);
        float cy = cos(giro * .63 + seed * 9.), sy = sin(giro * .63 + seed * 9.);
        p = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
        // brilho do tombo; metálico estoura no reflexo
        float reflexo = abs(sin(giro + seed * 20.));
        vBrilho = vForma > 1.5 ? .45 + 1.5 * pow(reflexo, 6.) : .55 + .42 * reflexo;
        vAlfa = smoothstep(0., .05, idade) * (1. - smoothstep(.82, 1., fase));
        gl_Position = projectionMatrix * viewMatrix * vec4(centro + p, 1.);
      }`,
    fragmentShader: `
      varying vec3 vCor; varying vec2 vUv; varying float vAlfa, vBrilho, vForma;
      void main(){ gl_FragColor = vec4(vCor * vBrilho, vAlfa); }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 14; // por cima de pluma/lasers, depthWrite off
  grupo.add(mesh);

  let cursor = 0, tAtual = 0, ultimoT = null, fila = [], ativos = [], emitidas = [];
  let emaFrame = 16, fatorAdapt = 1, ultimoAuto = -99, giro = 0, ultimoReal = performance.now();

  function emitir(s, dt) {
    s.resto += (s.total * s.forca * fatorAdapt * (teto / MAX)) / s.dur * dt;
    let n = Math.floor(s.resto); s.resto -= n;
    const vivas = emitidas.reduce((sum, e) => sum + e[1], 0);
    if (vivas > teto) n = Math.floor(n * Math.max(.1, teto / vivas));
    if (!n) return;
    const [ex, ey, ez] = Array.isArray(s.emissor) ? s.emissor : EMISSORES[s.emissor];
    const coresTiro = s.cores === 'dourado' ? dourado : paleta;
    for (let k = 0; k < n; k++) {
      const i = cursor; cursor = (cursor + 1) % teto;
      let ox = ex, oy = ey, oz = ez;
      // chuva do palco: área bem larga e enviesada p/ trás (x±54, z-28..14,
      // y30..40) — dispersa de verdade, pouca coisa entre câmera e meninas
      if (s.chuva === 1) { ox = (Math.random() - .5) * 108; oy = 30 + Math.random() * 10; oz = -28 + Math.random() * 42; }
      else if (s.chuva === 2) { ox = (Math.random() - .5) * 96; oy = 36 + Math.random() * 10; oz = 60 + Math.random() * 36; }
      let dx = s.dir[0] + (Math.random() - .5) * 2 * s.esp;
      let dy = s.dir[1] + (Math.random() - .5) * 2 * s.esp * .7;
      let dz = s.dir[2] + (Math.random() - .5) * 2 * s.esp;
      const inv = 1 / Math.hypot(dx, dy, dz);
      const vel = s.vel * (.65 + .55 * s.forca) * (.72 + Math.random() * .55);
      aOrigem.array.set([ox + (Math.random() - .5), oy, oz + (Math.random() - .5)], i * 3);
      aVel.array.set([dx * inv * vel, dy * inv * vel, dz * inv * vel], i * 3);
      aDados.array.set([tAtual, 4.4 + Math.random() * 3.0,
        .4 + Math.random() * .38, BANDA[s.tipo] + Math.random() * .999], i * 4);
      const c = coresTiro[(Math.random() * coresTiro.length) | 0];
      aCor.array.set([c.r, c.g, c.b], i * 3);
    }
    emitidas.push([tAtual, n]);
    aOrigem.needsUpdate = aVel.needsUpdate = aDados.needsUpdate = aCor.needsUpdate = true;
  }

  function disparar(padrao, forca = 1, t = tAtual) {
    const fabrica = PADROES[padrao];
    if (!fabrica) return false;
    const f = Math.min(1, Math.max(.05, forca));
    for (const s of fabrica())
      fila.push({ ...s, inicio: t + s.atraso, forca: f, resto: 0, decorrido: 0 });
    return true;
  }

  // Confete é raro de propósito: drop e pico forte, cooldown 4s (drop 2s).
  function aoEvento(ev) {
    if (!ev) return false;
    const f = ev.forca ?? .8, gira = lista => lista[giro++ % lista.length];
    let padrao = null;
    if (ev.tipo === 'drop' && tAtual - ultimoAuto >= 2)
      padrao = gira(['canhoes-laterais', 'explosao-colorida', 'duplo', 'anel', 'canhoes-plateia']);
    else if (ev.tipo === 'pico' && f >= .85 && tAtual - ultimoAuto >= 4)
      padrao = gira(['pulso', 'leque', 'serpentina', 'cascata', 'laterais-fora']);
    else if (ev.tipo === 'frase' && f >= .8 && tAtual - ultimoAuto >= 6)
      padrao = gira(['onda', 'canhao-unico', 'chuva-plateia']);
    else if (ev.tipo === 'break' && tAtual - ultimoAuto >= 8) padrao = 'brisa';
    if (!padrao) return false;
    ultimoAuto = tAtual;
    return disparar(padrao, Math.max(.4, f));
  }

  return {
    grupo, disparar, aoEvento,
    atualizar(tAudio, estado) {
      const agora = performance.now();
      const dtReal = Math.min((agora - ultimoReal) / 1000, .1); ultimoReal = agora;
      emaFrame += (dtReal * 1000 - emaFrame) * .05;
      fatorAdapt += (Math.min(1, Math.max(.4, 19 / emaFrame)) - fatorAdapt) * .04;
      tAtual = tAudio; uAgora.value = tAudio;
      let dt = ultimoT === null ? 0 : tAudio - ultimoT;
      if (dt < 0 || dt > .5) { fila = []; ativos = []; dt = 0; } // seek
      ultimoT = tAudio;
      dt = Math.min(dt, .05);
      fila = fila.filter(s => (s.inicio <= tAudio ? (ativos.push(s), false) : true));
      ativos = ativos.filter(s => {
        s.decorrido += dt;
        if (dt > 0 && s.decorrido <= s.dur + dt) emitir(s, Math.min(dt, s.dur));
        return s.decorrido <= s.dur;
      });
      emitidas = emitidas.filter(e => tAudio - e[0] < 7.4);
      // estado sem diretor: só pico altíssimo em seção forte (não polui);
      // cooldown compartilhado com aoEvento evita dobrar.
      if (estado?.pico > .93 && estado.intensidade > .85 && tAudio - ultimoAuto >= 4) {
        ultimoAuto = tAudio;
        disparar('pulso', estado.pico, tAudio);
      }
    },
    setCores(novas) { paleta = [...novas, ...PALETA.slice(3)].map(c => new THREE.Color(c)); },
    setQualidade(q) { teto = TETO[q] ?? TETO.media; geo.instanceCount = teto; cursor %= teto; },
    setVisivel(v) { grupo.visible = v; },
    dispose() { geo.dispose(); mat.dispose(); },
  };
}
