// E3 rodada 2 + rodada 3 (agente A) — Fumaça ambiente + canhões de CO2.
// Rodada 3: bocais FORA da área de performance (x±34, z-20..+18), raio
// ≥44 do centro, jatos inclinados p/ fora — nada jorrando sobre as
// meninas nem círculo torto cruzando o centro (feedback bx).
// Ambiente/cones: como antes, 1 draw call, movimento no vertex shader.
// CO2: pool instanciado único (1 draw call), partículas nascem rápido,
// expandem e dissipam 100% no shader a partir de (origem, velocidade,
// nascimento) — CPU só escreve atributos ao emitir, nada por frame/partícula.
// Sincronia por PICOS (BOARD rodada 2): quem manda é js/musica.js via
// diretor/estado; aqui só reage. Vale = calmo: pico fraco não dispara nada.
//
// Integração (coordenador):
//   import { criarFumaca, PADROES_CO2 } from './fumaca.js';
//   const fumaca = criarFumaca({ qualidade: S.qualidade, cores: TEMAS.show.parede });
//   palco.add(fumaca.grupo);
//   // diretor:  criarDiretor({ aoEvento: ev => { fumaca.aoEvento(ev); confete.aoEvento(ev); } })
//   // no loop:  fumaca.atualizar(audio.currentTime, estadoMusica(audio.currentTime));
//   // manual:   fumaca.disparar('todos', 1);  // padrão + força 0..1
//   // tema/qualidade/visível: setCores(t.parede) / setQualidade(q) / setVisivel(v)
// atualizar(t) sem estado continua valendo (nível ambiente pelos cues antigos).
import * as THREE from 'three';

// Cues antigos do nível ambiente (fallback sem estadoMusica). [s, nível]
export const CUES_PADRAO = [[0,.2],[3,.55],[5,.95],[70,.95],[71,.65],[73,.95],[147,.95],[148,.7],[150,.95],[162,.5],[164,.1],[173.67,.05]];

export function nivelNosCues(t, cues = CUES_PADRAO) {
  if (t <= cues[0][0]) return cues[0][1];
  for (let i = 1; i < cues.length; i++) {
    if (t <= cues[i][0]) {
      const [t0, n0] = cues[i - 1], [t1, n1] = cues[i];
      const x = (t - t0) / (t1 - t0);
      return n0 + (n1 - n0) * x * x * (3 - 2 * x);
    }
  }
  return cues[cues.length - 1][1];
}

const MAX_PUFFS = 96;
const PUFFS = { baixa: 36, media: 64, alta: 96 };
const CORES_PADRAO = ['#39c5bb', '#ff5d8f', '#ffd23f']; // TEMAS.show.parede

const NOISE = `
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ return noise(p) * .55 + noise(p * 2.13) * .3 + noise(p * 4.41) * .15; }`;

/* ================= canhões de CO2 ================= */
// 12 canhões sobre a arena rebaixada (y=-4,6, boca y=-3,5), todos fora da
// performance e a raio ≥44: 8 em arco frontal no fosso entre deck (frente
// z≈26) e plateia (z≥64) — x±6,1..±35,8, z 25,6..43,6 — + 2 por lateral
// x±46 (z=-8/-24). Direção radial p/ FORA (0,22): pluma sobe e deriva
// p/ plateia/laterais, nunca p/ cima das meninas. [x,y,z,dirX,dirZ]
const FRENTE = [-.95, -.7, -.42, -.14, .14, .42, .7, .95]; // ângulos do arco
const CANHOES = [
  ...FRENTE.map(a => [Math.sin(a) * 44, -3.5, Math.cos(a) * 44, Math.sin(a) * .22, Math.cos(a) * .22]),
  [-46, -3.5, -8, -.25, .05], [-46, -3.5, -24, -.25, -.05],
  [46, -3.5, -8, .25, .05], [46, -3.5, -24, .25, -.05],
];
const TODOS = CANHOES.map((_, i) => i), LAT = [8, 9, 10, 11];
const tiro = (canhoes, o = {}) => ({ canhoes, atraso: 0, dur: .55, taxa: 105, vel: 37, ...o });
const seq = (ordem, passo, o = {}) => ordem.map((c, i) => tiro([c], { atraso: i * passo, ...o }));

// Padrão = lista de tiros {canhoes, atraso(s), dur(s), taxa(part/s/canhão),
// vel, tiltX/tiltZ (inclina o jato), rampa (0→1 ao longo do tiro)}.
const PADROES = {
  'todos':           () => [tiro(TODOS)],                                            // drop
  'cascata':         () => seq([0,1,2,3,4,5,6,7], .07),                             // esq→dir
  'cascata-reversa': () => seq([7,6,5,4,3,2,1,0], .07),
  'alternado':       () => [tiro([0,2,4,6], { dur: .4 }), tiro([1,3,5,7], { atraso: .3, dur: .4 })],
  'onda':            () => seq([3,4,2,5,1,6,0,7], .08),                             // centro→bordas
  'onda-inversa':    () => seq([0,7,1,6,2,5,3,4], .08),                             // bordas→centro
  'laterais':        () => [tiro(LAT, { dur: .8, vel: 38 })],                        // só laterais, p/ fora
  'anel':            () => seq([0,1,2,3,4,5,6,7,10,11,9,8], .045, { dur: .45 }),    // volta no palco
  'pulso':           () => [tiro(TODOS, { dur: .18, taxa: 155, vel: 40 })],           // pico: curto e seco
  'pulso-lateral':   () => [tiro(LAT, { dur: .2, taxa: 140, vel: 40 })],
  'continuo':        () => [tiro(TODOS, { dur: 2.6, taxa: 52, vel: 31, rampa: 1 })], // build crescente
  'cruzado':         () => [tiro([8,9,0,1], { tiltX: -.5, dur: .7, vel: 40 }),       // abre p/ fora (não cruza o palco)
                             tiro([10,11,6,7], { tiltX: .5, dur: .7, vel: 40 })],
  'leque':           () => FRENTE.map((a, i) => tiro([i], { atraso: Math.abs(i - 3.5) * .06,
                             tiltX: (i - 3.5) * .12, dur: .6 })),                   // abre do centro p/ fora
  'duplo':           () => [tiro(TODOS, { dur: .3 }), tiro(TODOS, { atraso: .34, dur: .45, vel: 38 })],
  'centro':          () => [tiro([2,3,4,5], { dur: .7 })],                           // frase, sem exagero
  'respiro':         () => [tiro(LAT, { dur: 1.6, taxa: 36, vel: 26 })],             // break: véu lateral
};
export const PADROES_CO2 = Object.keys(PADROES);

const MAX_JATO = 1400;
const TETO_JATO = { baixa: 520, media: 920, alta: MAX_JATO };

export function criarFumaca({ qualidade = 'media', cores = CORES_PADRAO, cues = CUES_PADRAO } = {}) {
  const uTempo = { value: 0 }, uNivel = { value: nivelNosCues(0, cues) };
  const uCores = { value: cores.map(c => new THREE.Color(c)) };
  const uAgora = { value: 0 }; // relógio do áudio: pausa congela a pluma
  const grupo = new THREE.Group();

  /* ---- fumaça ambiente (leve; vale quase some) ---- */
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(
    new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(
    new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  {
    let s = 1234567;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const seed = new Float32Array(MAX_PUFFS * 4);
    for (let i = 0; i < MAX_PUFFS; i++) { // anel fora da performance: raio 50..84
      const r = 50 + 34 * Math.sqrt(rnd()), a = rnd() * Math.PI * 2;
      seed.set([Math.cos(a) * r, Math.sin(a) * r * .85 + 6, rnd(), rnd()], i * 4);
    }
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  }
  geo.instanceCount = PUFFS[qualidade] ?? PUFFS.media;
  const matFumaca = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTempo, uNivel, uCores },
    vertexShader: `
      attribute vec4 aSeed;
      uniform float uTempo, uNivel;
      varying vec2 vUv; varying float vAlfa, vCor, vY, vSeed;
      void main(){
        float vida = fract(uTempo * mix(.02, .045, aSeed.w) + aSeed.z);
        vec3 centro = vec3(aSeed.x, -3.2 + vida * 8., aSeed.y);
        centro.xz += vec2(.35, .8) * vida * 10.; // deriva p/ plateia, longe das meninas
        centro.x += sin(uTempo * .13 + aSeed.z * 40.) * 2.2;
        float tam = mix(11., 20., aSeed.w) * (.7 + .65 * vida);
        float ang = aSeed.z * 6.283 + uTempo * mix(-.03, .03, aSeed.w);
        vec2 canto = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * position.xy;
        vec3 direita = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 cima    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 mundo = centro + (direita * canto.x + cima * canto.y) * tam * .5;
        vUv = uv; vCor = floor(fract(aSeed.z * 7.13) * 3.); vY = mundo.y; vSeed = aSeed.z;
        vAlfa = pow(sin(3.14159 * vida), 1.5) * (1. - vida * .45);
        gl_Position = projectionMatrix * viewMatrix * vec4(mundo, 1.);
      }`,
    fragmentShader: `
      uniform float uTempo, uNivel; uniform vec3 uCores[3];
      varying vec2 vUv; varying float vAlfa, vCor, vY, vSeed;
      ${NOISE}
      void main(){
        float d = length(vUv - .5) * 2.;
        float forma = smoothstep(1., .1, d) *
          smoothstep(.28, .9, fbm(vUv * 3.2 + vSeed * 17. + uTempo * .008) * 1.25);
        vec3 paleta = mix(uCores[0], uCores[1], step(.5, vCor));
        paleta = mix(paleta, uCores[2], step(1.5, vCor));
        vec3 cor = mix(vec3(.6, .58, .68), paleta, .45) * (.72 + .5 * uNivel)
                 + paleta * uNivel * .22 * smoothstep(1., 0., d);
        float alfa = forma * vAlfa * (.006 + .03 * uNivel) * smoothstep(-1., 2.5, vY);
        if (alfa < .003) discard;
        gl_FragColor = vec4(cor, alfa);
      }`,
  });
  const fumaca = new THREE.Mesh(geo, matFumaca);
  fumaca.frustumCulled = false; fumaca.renderOrder = 10;
  grupo.add(fumaca);

  /* ---- bocais dos canhões (1 InstancedMesh, grounding visual do jato) ---- */
  const bocalGeo = new THREE.CylinderGeometry(.34, .55, 1.1, 10);
  bocalGeo.translate(0, .55, 0); // base na arena y=-4,6, boca y=-3,5
  const bocais = new THREE.InstancedMesh(bocalGeo,
    new THREE.MeshStandardMaterial({ color: 0x2c2c3e, roughness: .4, metalness: .8 }),
    CANHOES.length);
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    CANHOES.forEach(([x, y, z, dx, dz], i) => {
      q.setFromUnitVectors(up, new THREE.Vector3(dx, 1, dz).normalize());
      m.compose(new THREE.Vector3(x, y - 1.1, z), q, new THREE.Vector3(1, 1, 1));
      bocais.setMatrixAt(i, m);
    });
  }
  grupo.add(bocais);

  /* ---- pool do jato: ring buffer, movimento 100% no shader ---- */
  const jGeo = new THREE.InstancedBufferGeometry();
  jGeo.setAttribute('position', geo.attributes.position);
  jGeo.setAttribute('uv', geo.attributes.uv);
  jGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const aOrigem = new THREE.InstancedBufferAttribute(new Float32Array(MAX_JATO * 3), 3);
  const aVel = new THREE.InstancedBufferAttribute(new Float32Array(MAX_JATO * 3), 3);
  const aDados = new THREE.InstancedBufferAttribute(new Float32Array(MAX_JATO * 4), 4); // nasc, vida, tam, seed
  for (let i = 0; i < MAX_JATO; i++) aDados.array[i * 4] = -999; // mortas
  aOrigem.setUsage(THREE.DynamicDrawUsage); aVel.setUsage(THREE.DynamicDrawUsage);
  aDados.setUsage(THREE.DynamicDrawUsage);
  jGeo.setAttribute('aOrigem', aOrigem); jGeo.setAttribute('aVel', aVel);
  jGeo.setAttribute('aDados', aDados);
  let teto = TETO_JATO[qualidade] ?? TETO_JATO.media;
  jGeo.instanceCount = teto;
  const matJato = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uAgora, uCores },
    vertexShader: `
      attribute vec3 aOrigem, aVel; attribute vec4 aDados;
      uniform float uAgora;
      varying vec2 vUv; varying float vAlfa, vSeed, vFase;
      void main(){
        float idade = uAgora - aDados.x;
        float fase = idade / aDados.y;              // 0 nasce, 1 dissipou
        vUv = uv; vSeed = aDados.w; vFase = fase;
        if (idade < 0. || fase > 1.) { gl_Position = vec4(0., 0., -10., 1.); vAlfa = 0.; return; }
        float arrasto = (1. - exp(-idade * 1.45)) / 1.45;   // jato rápido, freia
        vec3 centro = aOrigem + aVel * arrasto;
        centro.y -= pow(max(idade - .55, 0.), 2.) * 1.5;    // CO2 frio despenca
        centro.xz += vec2(sin(idade * 3.1 + aDados.w * 40.),
                          cos(idade * 2.6 + aDados.w * 31.)) * idade * .55; // turbulência
        float tam = aDados.z * (.3 + idade * 2.4);         // expande
        float ang = aDados.w * 6.283 + idade * mix(-.7, .7, fract(aDados.w * 7.));
        vec2 canto = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * position.xy;
        vec3 direita = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 cima    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 mundo = centro + (direita * canto.x + cima * canto.y) * tam * .5;
        vAlfa = smoothstep(0., .07, idade) * pow(1. - fase, 1.35);
        gl_Position = projectionMatrix * viewMatrix * vec4(mundo, 1.);
      }`,
    fragmentShader: `
      uniform vec3 uCores[3];
      varying vec2 vUv; varying float vAlfa, vSeed, vFase;
      ${NOISE}
      void main(){
        float d = length(vUv - .5) * 2.;
        float forma = smoothstep(1., .05, d) *
          (.5 + .5 * smoothstep(.15, .95, fbm(vUv * 3.6 + vSeed * 23. - vFase * 1.4) * 1.3));
        vec3 paleta = mix(uCores[0], uCores[1], step(.5, fract(vSeed * 5.3) * 2.));
        paleta = mix(paleta, uCores[2], step(1.5, fract(vSeed * 5.3) * 3.));
        vec3 cor = mix(vec3(1.), paleta, .16 + .3 * vFase) * (1.12 - .35 * vFase);
        float alfa = forma * vAlfa * .26;
        if (alfa < .004) discard;
        gl_FragColor = vec4(cor, alfa);
      }`,
  });
  const jato = new THREE.Mesh(jGeo, matJato);
  jato.frustumCulled = false; jato.renderOrder = 12; // por cima dos cones
  grupo.add(jato);

  /* ---- cones volumétricos (como antes) ---- */
  let conesLigados = [];
  function ligarCones(cones) {
    desligarCones();
    conesLigados = cones.map(cone => {
      cone.geometry.computeBoundingBox();
      const bb = cone.geometry.boundingBox;
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uTempo, uNivel,
          uCor: { value: cone.material.color.clone() },
          uYMin: { value: bb.min.y }, uAltura: { value: bb.max.y - bb.min.y } },
        vertexShader: `
          uniform float uYMin, uAltura;
          varying float vH, vAng; varying vec3 vN, vV;
          void main(){
            vH = (position.y - uYMin) / uAltura;
            vAng = atan(position.x, position.z);
            vec4 mv = modelViewMatrix * vec4(position, 1.);
            vN = normalMatrix * normal; vV = -mv.xyz;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform vec3 uCor; uniform float uTempo, uNivel;
          varying float vH, vAng; varying vec3 vN, vV;
          ${NOISE}
          void main(){
            float fres = abs(dot(normalize(vN), normalize(vV)));
            float corpo = pow(fres, 1.6);
            float vertical = mix(.22, 1., pow(vH, 1.4))
              * smoothstep(0., .22, vH)
              * (1. - smoothstep(.9, 1., vH) * .55);
            float poeira = .72 + .55 * noise(vec2(vAng * 3., vH * 2.2 - uTempo * .35));
            float alfa = .075 * corpo * vertical * poeira * (.5 + .95 * uNivel);
            gl_FragColor = vec4(uCor, alfa);
          }`,
      });
      const original = cone.material;
      cone.material = mat; cone.renderOrder = 11;
      return { cone, original, mat };
    });
  }
  function desligarCones() {
    for (const { cone, original, mat } of conesLigados) {
      cone.material = original; cone.renderOrder = 0; mat.dispose();
    }
    conesLigados = [];
  }

  /* ---- emissão / agenda / teto adaptativo ---- */
  let cursor = 0, tAtual = 0, ultimoT = null, nivel = uNivel.value, extra = 0;
  let fila = [], ativos = [];            // tiros agendados / emitindo
  let emitidas = [];                     // [t, n] p/ estimar vivas
  let emaFrame = 16, fatorAdapt = 1, ultimoAuto = -99, picoAnterior = 0, giro = 0;
  let ultimoReal = performance.now();

  function emitir(tiroAtivo, dt, forca) {
    const rampa = tiroAtivo.rampa ? .25 + .75 * Math.min(1, tiroAtivo.decorrido / tiroAtivo.dur) : 1;
    tiroAtivo.resto += tiroAtivo.taxa * tiroAtivo.canhoes.length * forca * rampa * fatorAdapt * dt;
    let n = Math.floor(tiroAtivo.resto); tiroAtivo.resto -= n;
    // teto adaptativo: pluma viva estimada acima do teto => corta emissão
    const vivas = emitidas.reduce((s, e) => s + e[1], 0);
    if (vivas > teto) n = Math.floor(n * Math.max(.15, teto / vivas));
    if (!n) return;
    for (let k = 0; k < n; k++) {
      const c = CANHOES[tiroAtivo.canhoes[(Math.random() * tiroAtivo.canhoes.length) | 0]];
      const i = cursor; cursor = (cursor + 1) % teto;
      const esp = .055; // cone do jato
      let dx = c[3] + (tiroAtivo.tiltX || 0) + (Math.random() - .5) * esp * 2;
      let dz = c[4] + (tiroAtivo.tiltZ || 0) + (Math.random() - .5) * esp * 2;
      const inv = 1 / Math.hypot(dx, 1, dz);
      const vel = tiroAtivo.vel * (.72 + .55 * forca) * (.78 + Math.random() * .45);
      aOrigem.array.set([c[0] + (Math.random() - .5) * .4, c[1] + .25, c[2] + (Math.random() - .5) * .4], i * 3);
      aVel.array.set([dx * inv * vel, inv * vel, dz * inv * vel], i * 3);
      aDados.array.set([tAtual, 1.35 + Math.random() * 1.0, 2.1 + Math.random() * 2.6, Math.random()], i * 4);
    }
    emitidas.push([tAtual, n]);
    aOrigem.needsUpdate = aVel.needsUpdate = aDados.needsUpdate = true;
  }

  // disparar(padrao, forca=1, t?) — agenda a partir de t (default: último
  // atualizar). Padrão desconhecido = no-op devolvendo false.
  function disparar(padrao, forca = 1, t = tAtual) {
    const fabrica = PADROES[padrao];
    if (!fabrica) return false;
    const f = Math.min(1, Math.max(.05, forca));
    for (const s of fabrica())
      fila.push({ ...s, inicio: t + s.atraso, forca: f, resto: 0, decorrido: 0 });
    return true;
  }

  // Mapa evento→padrão (diretor do musica.js). Menos poluição: pico fraco
  // nada, cooldown de .9s entre automáticos (drop fura), padrões giram.
  function aoEvento(ev) {
    if (!ev || tAtual - ultimoAuto < .9 && ev.tipo !== 'drop') return false;
    const f = ev.forca ?? .8, gira = lista => lista[giro++ % lista.length];
    let padrao = null;
    if (ev.tipo === 'drop') padrao = gira(['todos', 'onda', 'anel', 'duplo']);
    else if (ev.tipo === 'pico' && f >= .78) padrao = gira(['pulso', 'alternado', 'leque']);
    else if (ev.tipo === 'pico' && f >= .55) padrao = 'pulso-lateral';
    else if (ev.tipo === 'build') padrao = 'continuo';
    else if (ev.tipo === 'frase' && f >= .45) padrao = gira(['cascata', 'cascata-reversa', 'centro']);
    else if (ev.tipo === 'break') padrao = 'respiro';
    if (!padrao) return false;
    ultimoAuto = tAtual;
    return disparar(padrao, Math.max(.35, f));
  }

  return {
    grupo, ligarCones, desligarCones, disparar, aoEvento,
    atualizar(tAudio, estado) {
      const agora = performance.now();
      const dtReal = Math.min((agora - ultimoReal) / 1000, .1); ultimoReal = agora;
      emaFrame += (dtReal * 1000 - emaFrame) * .05;
      fatorAdapt += (Math.min(1, Math.max(.45, 19 / emaFrame)) - fatorAdapt) * .04;
      uTempo.value = agora / 1000;
      tAtual = tAudio; uAgora.value = tAudio;

      // seek/pausa: salto limpa agenda (partículas velhas morrem/nascem no
      // futuro sozinhas pelo shader); dt de emissão é do relógio do áudio.
      let dt = ultimoT === null ? 0 : tAudio - ultimoT;
      if (dt < 0 || dt > .5) { fila = []; ativos = []; dt = 0; }
      ultimoT = tAudio;
      dt = Math.min(dt, .05);

      fila = fila.filter(s => (s.inicio <= tAudio ? (ativos.push(s), false) : true));
      ativos = ativos.filter(s => {
        s.decorrido += dt;
        if (dt > 0 && s.decorrido <= s.dur) emitir(s, dt, s.forca);
        return s.decorrido <= s.dur;
      });
      emitidas = emitidas.filter(e => tAudio - e[0] < 2.1);

      // ambiente: estado do musica.js manda; sem ele, cues antigos.
      const alvo = estado ? Math.min(1, estado.intensidade ?? estado.energiaSuave ?? 0)
                          : nivelNosCues(tAudio, cues);
      nivel += (alvo - nivel) * (1 - Math.exp(-dtReal * 1.4));
      extra *= Math.exp(-dtReal * 2.2);
      uNivel.value = Math.min(nivel + extra, 1.25);

      // sem diretor ligado: borda de subida do envelope de pico dispara
      // pulso (cooldown compartilhado com aoEvento evita dobrar).
      if (estado && estado.pico > .85 && picoAnterior <= .5 && tAudio - ultimoAuto >= .9) {
        ultimoAuto = tAudio;
        disparar(estado.intensidade > .8 ? 'pulso' : 'pulso-lateral', estado.pico, tAudio);
      }
      picoAnterior = estado?.pico ?? 0;
    },
    pulso(v = 1) { extra = Math.min(1, extra + v * .6); }, // compat G2
    setCores(novas) { novas.forEach((c, i) => uCores.value[i]?.set(c)); },
    setQualidade(q) {
      geo.instanceCount = PUFFS[q] ?? PUFFS.media;
      teto = TETO_JATO[q] ?? TETO_JATO.media;
      jGeo.instanceCount = teto; cursor %= teto;
    },
    setVisivel(v) { grupo.visible = v; },
    dispose() {
      desligarCones(); geo.dispose(); matFumaca.dispose();
      jGeo.dispose(); matJato.dispose(); bocalGeo.dispose(); bocais.material.dispose();
    },
  };
}
